/* =========================================================
   Señas Conecta — archivo principal

   Paso 1: cámara + detección con MediaPipe
   1. El usuario toca "Iniciar cámara".
   2. Comprobamos que el navegador soporte la cámara (y HTTPS).
   3. Pedimos permiso y encendemos la cámara frontal.
   4. Descargamos MediaPipe y sus 3 modelos (manos, cara, postura).
   5. En cada cuadro del video: detectamos, dibujamos y medimos FPS.

   Paso 2: texto a señas (el código está en otros archivos)
   - recorder.js:  graba señas usando la detección de este archivo
   - text-view.js: vista donde escribes y el personaje hace las señas
   Este archivo además maneja las pestañas y conecta todo.
   ========================================================= */

import { SignLibrary } from './sign-library.js';
import { initRecorder } from './recorder.js';
import { VideoStore } from './video-store.js';
import { initTextView } from './text-view.js';

// ---------- Configuración ----------

// Versión fija de MediaPipe Tasks Vision. Fijarla evita que una
// actualización futura de la librería rompa la app sin avisar.
const MEDIAPIPE_VERSION = '1.4.0';
const MEDIAPIPE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`;

// Modelos oficiales de Google. Usamos las versiones livianas ("lite"/float16)
// porque en celulares importa más la velocidad que la máxima precisión.
const MODEL_URLS = {
  hands: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};

// Colores de los puntos dibujados
const COLORS = {
  handLines: '#22c55e',
  handPoints: '#bbf7d0',
  face: '#38bdf8',
  poseLines: '#f59e0b',
  posePoints: '#fde68a',
};

// ---------- Referencias a elementos de la página ----------
const video = document.getElementById('camera-video');
const canvas = document.getElementById('overlay-canvas');
const ctx = canvas.getContext('2d');
const fpsBadge = document.getElementById('fps-badge');
const startPanel = document.getElementById('start-panel');
const startButton = document.getElementById('start-button');
const loadingPanel = document.getElementById('loading-panel');
const loadingText = document.getElementById('loading-text');
const errorPanel = document.getElementById('error-panel');
const errorTitle = document.getElementById('error-title');
const errorMessage = document.getElementById('error-message');
const retryButton = document.getElementById('retry-button');
const toggles = {
  hands: document.getElementById('toggle-hands'),
  face: document.getElementById('toggle-face'),
  pose: document.getElementById('toggle-pose'),
};

// ---------- Estado de la aplicación ----------
let mp = null;               // módulo de MediaPipe (se carga al iniciar)
let drawingUtils = null;     // ayudante de MediaPipe para dibujar
const detectors = { hands: null, face: null, pose: null };
let stream = null;           // la transmisión de la cámara
let lastVideoTime = -1;      // para no procesar el mismo cuadro dos veces
let animationId = null;

// Últimos resultados detectados. Se guardan en un formato simple y separado
// del dibujo para poder reutilizarlos en pasos futuros (grabar señas,
// reconocimiento, etc.).
const latestResults = { hands: [], handedness: [], face: [], pose: [] };

// Contador de FPS
const fpsCounter = { frames: 0, lastUpdate: performance.now() };

// =========================================================
// 1. Comprobaciones y encendido de la cámara
// =========================================================

/** Lanza un error con un título y mensaje en español entendibles. */
class FriendlyError extends Error {
  constructor(title, message) {
    super(message);
    this.title = title;
  }
}

/** Revisa que el navegador permita usar la cámara. */
function checkBrowserSupport() {
  // La cámara solo funciona en sitios seguros: https:// o localhost.
  if (!window.isSecureContext) {
    throw new FriendlyError(
      'Se necesita una conexión segura (HTTPS)',
      'Por seguridad, los navegadores solo permiten usar la cámara en páginas con HTTPS ' +
      'o en "localhost". Abre la app con un enlace https:// (revisa el README).'
    );
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new FriendlyError(
      'Tu navegador no es compatible',
      'Este navegador no permite usar la cámara desde una página web. ' +
      'Prueba con una versión reciente de Chrome (Android) o Safari (iPhone).'
    );
  }
}

/** Traduce los errores técnicos de la cámara a mensajes en español. */
function cameraErrorToFriendly(error) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new FriendlyError(
        'Permiso de cámara denegado',
        'No diste permiso para usar la cámara. Para activarlo: toca el ícono del candado ' +
        '(o de "ajustes") junto a la dirección de la página, busca "Cámara", elige "Permitir" ' +
        'y luego toca "Intentar de nuevo".'
      );
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new FriendlyError(
        'No encontramos una cámara',
        'Tu dispositivo no tiene una cámara disponible o no cumple lo necesario.'
      );
    case 'NotReadableError':
    case 'AbortError':
      return new FriendlyError(
        'La cámara está ocupada',
        'Otra aplicación (por ejemplo una videollamada) está usando la cámara. ' +
        'Ciérrala y toca "Intentar de nuevo".'
      );
    default:
      return new FriendlyError('No se pudo abrir la cámara', `Detalle técnico: ${error.message}`);
  }
}

/** Pide permiso y enciende la cámara frontal. */
async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',      // cámara frontal (la de las selfies)
        width: { ideal: 640 },   // 640x480 es suficiente para detectar y
        height: { ideal: 480 },  // mucho más rápido que Full HD
      },
    });
  } catch (error) {
    throw cameraErrorToFriendly(error);
  }

  video.srcObject = stream;
  // Esperamos a que el video sepa su tamaño real antes de seguir
  await new Promise((resolve) => {
    if (video.readyState >= 1) resolve();
    else video.onloadedmetadata = () => resolve();
  });
  await video.play();
  resizeCanvasToVideo();
}

/** El canvas debe tener la misma resolución que el video para que los puntos coincidan. */
function resizeCanvasToVideo() {
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
}

// =========================================================
// 2. Carga de MediaPipe y de los modelos
// =========================================================

/** Crea un detector intentando usar la GPU; si falla, usa la CPU. */
async function createDetector(DetectorClass, vision, modelUrl, extraOptions) {
  for (const delegate of ['GPU', 'CPU']) {
    try {
      return await DetectorClass.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelUrl, delegate },
        runningMode: 'VIDEO', // modo para procesar video cuadro a cuadro
        ...extraOptions,
      });
    } catch (error) {
      console.warn(`No se pudo crear el detector con ${delegate}:`, error);
    }
  }
  throw new Error('No se pudo crear el detector ni con GPU ni con CPU');
}

async function loadMediaPipe() {
  try {
    loadingText.textContent = 'Cargando MediaPipe…';
    // import() dinámico: si falla (sin internet), lo podemos atrapar y explicar
    mp = await import(`${MEDIAPIPE_URL}/vision_bundle.mjs`);
    const vision = await mp.FilesetResolver.forVisionTasks(`${MEDIAPIPE_URL}/wasm`);

    loadingText.textContent = 'Cargando detector de manos…';
    detectors.hands = await createDetector(mp.HandLandmarker, vision, MODEL_URLS.hands, {
      numHands: 2,
    });

    loadingText.textContent = 'Cargando detector de cara…';
    detectors.face = await createDetector(mp.FaceLandmarker, vision, MODEL_URLS.face, {
      numFaces: 1,
    });

    loadingText.textContent = 'Cargando detector de postura…';
    detectors.pose = await createDetector(mp.PoseLandmarker, vision, MODEL_URLS.pose, {
      numPoses: 1,
    });

    drawingUtils = new mp.DrawingUtils(ctx);
  } catch (error) {
    console.error(error);
    throw new FriendlyError(
      'No se pudo cargar la detección',
      'Falló la descarga de MediaPipe o de sus modelos. Revisa tu conexión a internet ' +
      'y toca "Intentar de nuevo". La primera carga puede tardar un poco.'
    );
  }
}

// =========================================================
// 3. Ciclo de detección y dibujo
// =========================================================

function detectionLoop() {
  // Solo procesamos si el video avanzó a un cuadro nuevo
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    resizeCanvasToVideo();
    runDetectors(performance.now());
    // Si se está grabando una seña, el grabador guarda este cuadro
    recorder.handleFrame(latestResults, video.videoWidth / video.videoHeight);
    drawResults();
    updateFps();
  }
  animationId = requestAnimationFrame(detectionLoop);
}

/** Ejecuta los detectores activados y guarda los resultados. */
function runDetectors(timestamp) {
  if (toggles.hands.checked) {
    const result = detectors.hands.detectForVideo(video, timestamp);
    latestResults.hands = result.landmarks;
    latestResults.handedness = result.handedness.map((h) => h[0]?.categoryName ?? '');
  } else {
    latestResults.hands = [];
    latestResults.handedness = [];
  }

  if (toggles.face.checked) {
    const result = detectors.face.detectForVideo(video, timestamp);
    latestResults.face = result.faceLandmarks[0] ?? [];
  } else {
    latestResults.face = [];
  }

  if (toggles.pose.checked) {
    const result = detectors.pose.detectForVideo(video, timestamp);
    latestResults.pose = result.landmarks[0] ?? [];
  } else {
    latestResults.pose = [];
  }
}

/** Dibuja sobre el canvas los puntos de la última detección. */
function drawResults() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Grosor de líneas proporcional al tamaño del video
  const lineWidth = Math.max(2, canvas.width / 220);

  // Postura (cuerpo)
  if (latestResults.pose.length) {
    drawingUtils.drawConnectors(latestResults.pose, mp.PoseLandmarker.POSE_CONNECTIONS, {
      color: COLORS.poseLines, lineWidth,
    });
    drawingUtils.drawLandmarks(latestResults.pose, {
      color: COLORS.posePoints, radius: lineWidth, lineWidth: 1,
    });
  }

  // Cara: la malla completa tiene 478 puntos; dibujamos solo los contornos
  // importantes (óvalo, ojos, cejas y labios) para no saturar ni ir lento.
  if (latestResults.face.length) {
    const F = mp.FaceLandmarker;
    for (const connections of [
      F.FACE_LANDMARKS_FACE_OVAL,
      F.FACE_LANDMARKS_LEFT_EYE, F.FACE_LANDMARKS_RIGHT_EYE,
      F.FACE_LANDMARKS_LEFT_EYEBROW, F.FACE_LANDMARKS_RIGHT_EYEBROW,
      F.FACE_LANDMARKS_LIPS,
    ]) {
      drawingUtils.drawConnectors(latestResults.face, connections, {
        color: COLORS.face, lineWidth: lineWidth * 0.7,
      });
    }
  }

  // Manos (21 puntos cada una)
  for (const hand of latestResults.hands) {
    drawingUtils.drawConnectors(hand, mp.HandLandmarker.HAND_CONNECTIONS, {
      color: COLORS.handLines, lineWidth,
    });
    drawingUtils.drawLandmarks(hand, {
      color: COLORS.handPoints, radius: lineWidth * 0.9, lineWidth: 1,
    });
  }
}

/** Cuenta cuadros procesados y actualiza el indicador cada medio segundo. */
function updateFps() {
  fpsCounter.frames++;
  const now = performance.now();
  const elapsed = now - fpsCounter.lastUpdate;
  if (elapsed >= 500) {
    const fps = Math.round((fpsCounter.frames * 1000) / elapsed);
    fpsBadge.textContent = `${fps} FPS`;
    // Color según rendimiento: verde bueno, amarillo aceptable, rojo lento
    fpsBadge.className = 'fps-badge ' + (fps >= 20 ? 'good' : fps >= 12 ? 'ok' : 'bad');
    fpsCounter.frames = 0;
    fpsCounter.lastUpdate = now;
  }
}

// =========================================================
// 4. Interfaz: mostrar/ocultar paneles y arrancar
// =========================================================

function showPanel(panel) {
  for (const p of [startPanel, loadingPanel, errorPanel]) p.hidden = p !== panel;
}

function showError(error) {
  console.error(error);
  errorTitle.textContent = error.title ?? 'Algo salió mal';
  errorMessage.textContent = error.message;
  showPanel(errorPanel);
}

async function startApp() {
  try {
    checkBrowserSupport();
    showPanel(loadingPanel);
    loadingText.textContent = 'Esperando permiso de cámara…';
    // Primero la cámara (así el permiso se pide enseguida tras tocar el botón)
    if (!stream) await startCamera();
    // Luego MediaPipe (solo la primera vez)
    if (!detectors.hands) await loadMediaPipe();

    showPanel(null); // ocultar todos los paneles
    fpsBadge.hidden = false;
    resumeDetection();
  } catch (error) {
    showError(error);
  }
}

startButton.addEventListener('click', startApp);
retryButton.addEventListener('click', startApp);

// ---------- Pausar / reanudar la detección ----------
// La detección gasta batería, así que solo corre cuando la vista de
// cámara está visible y la app está en primer plano.

const cameraView = document.getElementById('camera-view');

function pauseDetection() {
  if (animationId) {
    cancelAnimationFrame(animationId);
    animationId = null;
  }
}

function resumeDetection() {
  const ready = detectors.hands && stream;
  if (ready && !animationId && !document.hidden && !cameraView.hidden) detectionLoop();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseDetection();
  else resumeDetection();
});

// =========================================================
// 5. Paso 2: biblioteca de señas, grabador, texto a señas y pestañas
// =========================================================

const library = new SignLibrary();
const videos = new VideoStore();

const recorder = initRecorder({
  library,
  videos,
  getStream: () => stream,
  isCameraReady: () => Boolean(stream && detectors.hands && animationId),
  // Para grabar necesitamos los tres detectores encendidos
  enableAllDetectors: () => {
    for (const toggle of Object.values(toggles)) toggle.checked = true;
  },
});

const textView = initTextView({ library, videos });
library.load();
videos.load();

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll('.tab')) {
      const isActive = other === tab;
      other.classList.toggle('active', isActive);
      other.setAttribute('aria-selected', String(isActive));
      document.getElementById(other.dataset.view).hidden = !isActive;
    }
    if (cameraView.hidden) {
      pauseDetection();
    } else {
      resumeDetection();
    }
    if (tab.dataset.view === 'text-view') textView.onShow();
  });
}
