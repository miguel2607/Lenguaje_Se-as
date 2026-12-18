/* =========================================================
   Pestaña "Cámara": detección con MediaPipe

   Es la base para reconocer lo que dice en señas la otra persona.
   1. El usuario toca "Iniciar cámara".
   2. Pedimos permiso y encendemos la cámara frontal.
   3. Descargamos MediaPipe y sus 3 modelos (manos, cara, postura).
   4. En cada cuadro del video: detectamos, dibujamos y medimos FPS.

   En cada cuadro se avisa a quien escuche con onFrame(): así el
   reconocimiento de señas (recognition-view.js) recibe los puntos.
   ========================================================= */

import { FriendlyError, openCamera, closeCamera } from './camera.js';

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

// 640x480 es suficiente para detectar y mucho más rápido que 720p
const DETECTION_SIZE = { width: 640, height: 480 };

// Colores de los puntos dibujados
const COLORS = {
  handLines: '#22c55e',
  handPoints: '#bbf7d0',
  face: '#38bdf8',
  poseLines: '#f59e0b',
  posePoints: '#fde68a',
};

export function initDetection() {
  // ---------- Referencias a elementos de la página ----------
  const view = document.getElementById('camera-view');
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

  // ---------- Estado ----------
  let mp = null;               // módulo de MediaPipe (se carga al iniciar)
  let drawingUtils = null;     // ayudante de MediaPipe para dibujar
  const detectors = { hands: null, face: null, pose: null };
  let stream = null;           // la transmisión de la cámara
  let started = false;         // el usuario ya tocó "Iniciar cámara"
  let lastVideoTime = -1;      // para no procesar el mismo cuadro dos veces
  let animationId = null;

  // Últimos resultados detectados, en un formato simple y separado del
  // dibujo para poder reutilizarlos (reconocimiento de señas).
  const latestResults = { hands: [], handedness: [], face: [], pose: [] };

  const fpsCounter = { frames: 0, lastUpdate: performance.now() };
  const frameListeners = [];

  // =========================================================
  // 1. Cámara
  // =========================================================

  async function startCamera() {
    stream = await openCamera('user', DETECTION_SIZE);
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
      detectors.hands = await createDetector(mp.HandLandmarker, vision, MODEL_URLS.hands, { numHands: 2 });

      loadingText.textContent = 'Cargando detector de cara…';
      detectors.face = await createDetector(mp.FaceLandmarker, vision, MODEL_URLS.face, { numFaces: 1 });

      loadingText.textContent = 'Cargando detector de postura…';
      detectors.pose = await createDetector(mp.PoseLandmarker, vision, MODEL_URLS.pose, { numPoses: 1 });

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
      const now = performance.now();
      runDetectors(now);
      const aspect = video.videoWidth / video.videoHeight;
      for (const listener of frameListeners) listener(latestResults, aspect, now);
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
  // 4. Interfaz: paneles, arrancar, pausar y reanudar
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

  async function start() {
    try {
      showPanel(loadingPanel);
      loadingText.textContent = 'Esperando permiso de cámara…';
      // Primero la cámara (así el permiso se pide enseguida tras tocar el botón)
      if (!stream) await startCamera();
      // Luego MediaPipe (solo la primera vez)
      if (!detectors.hands) await loadMediaPipe();

      started = true;
      showPanel(null); // ocultar todos los paneles
      fpsBadge.hidden = false;
      resume();
    } catch (error) {
      showError(error);
    }
  }

  startButton.addEventListener('click', start);
  retryButton.addEventListener('click', start);

  /**
   * Detiene la detección y APAGA la cámara. Se llama al salir de la
   * pestaña: así ahorra batería y la pestaña "Grabar señas" puede usar
   * la cámara sin choques.
   */
  function pause() {
    if (animationId) {
      cancelAnimationFrame(animationId);
      animationId = null;
    }
    if (stream) {
      closeCamera(stream);
      stream = null;
      video.srcObject = null;
      lastVideoTime = -1;
    }
  }

  /** Vuelve a encender la cámara y la detección si ya se habían iniciado. */
  async function resume() {
    if (!started || animationId || document.hidden || view.hidden) return;
    try {
      if (!stream) await startCamera();
      if (!animationId && !view.hidden) detectionLoop();
    } catch (error) {
      started = false;
      showError(error);
    }
  }

  return {
    pause,
    resume,
    /** fn(resultados, aspecto, tiempo) se llama en cada cuadro detectado. */
    onFrame: (fn) => frameListeners.push(fn),
    /** ¿Están la cámara y MediaPipe funcionando? */
    isRunning: () => Boolean(animationId && stream),
    /** El reconocimiento necesita los tres detectores encendidos. */
    enableAllDetectors: () => {
      for (const toggle of Object.values(toggles)) toggle.checked = true;
    },
  };
}
