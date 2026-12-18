/* =========================================================
   Pestaña "Grabar señas"

   Graba el video de cada seña con la cámara del celular y lo guarda
   con la palabra (o letra) que escribiste. También permite subir un
   video que ya tengas en la galería.

   Pasos al grabar:
   1. Abres la cámara (frontal o trasera).
   2. Escribes la palabra y tocas "Grabar".
   3. Cuenta regresiva de 3 segundos para ponerte en posición.
   4. Haces la seña y tocas "Detener" (o se detiene sola a los 10 s).
   5. El video se guarda en el celular (video-store.js).

   Quien grabe debería ser una persona que conozca bien la LSC.
   ========================================================= */

import { openCamera, closeCamera } from './camera.js';
import { pickVideoFormat } from './video-store.js';
import { normalizeText, makeSignKey } from './text-to-sign.js';
import { BASIC_WORDS, BASIC_LETTERS } from './basic-signs.js';

const COUNTDOWN_SECONDS = 3;
const MAX_RECORD_SECONDS = 10;
const MIN_RECORD_SECONDS = 0.5;
const MAX_UPLOAD_MB = 80;
// Calidad del video: suficiente para ver los dedos sin pesar mucho
const VIDEO_BITS_PER_SECOND = 2_500_000;
const VALID_LETTERS = /^([a-zñ0-9]|ch|ll|rr)$/;

/**
 * Conecta la pestaña de grabación.
 * - videos: el almacén de videos
 * Devuelve { pause } para apagar la cámara al salir de la pestaña.
 */
export function initRecorder({ videos }) {
  const video = document.getElementById('rec-camera-video');
  const startPanel = document.getElementById('rec-start-panel');
  const startButton = document.getElementById('rec-start-button');
  const errorPanel = document.getElementById('rec-error-panel');
  const errorTitle = document.getElementById('rec-error-title');
  const errorMessage = document.getElementById('rec-error-message');
  const retryButton = document.getElementById('rec-retry-button');
  const switchButton = document.getElementById('switch-camera');
  const typeSelect = document.getElementById('record-type');
  const labelInput = document.getElementById('record-label');
  const recordButton = document.getElementById('record-button');
  const uploadInput = document.getElementById('upload-input');
  const statusText = document.getElementById('record-status');
  const overlay = document.getElementById('record-overlay');

  let stream = null;
  let facingMode = 'user';
  // Estado: 'idle' (quieto) → 'countdown' → 'recording' → 'saving'
  let state = 'idle';
  let stopRecording = null; // función para detener la grabación en curso
  let cancelled = false;    // si se sale de la pestaña durante la cuenta regresiva

  function setStatus(message, kind = '') {
    statusText.textContent = message;
    statusText.className = 'record-status ' + kind;
  }

  // ---------- Cámara ----------

  function showError(error) {
    errorTitle.textContent = error.title ?? 'Algo salió mal';
    errorMessage.textContent = error.message;
    errorPanel.hidden = false;
    startPanel.hidden = true;
  }

  async function startCamera() {
    errorPanel.hidden = true;
    startPanel.hidden = true;
    try {
      closeCamera(stream);
      stream = await openCamera(facingMode);
      video.srcObject = stream;
      // La cámara frontal se ve como espejo (más natural); la trasera no.
      // El video guardado NO queda en espejo: se ve como te vería otra persona.
      video.classList.toggle('mirror', facingMode === 'user');
      await video.play();
      switchButton.hidden = false;
    } catch (error) {
      stream = null;
      showError(error);
    }
  }

  /** Apaga la cámara (al salir de la pestaña o si la app pasa a segundo plano). */
  function pause() {
    if (state === 'recording') stopRecording?.();
    if (state === 'countdown') cancelled = true;
    if (!stream) return;
    closeCamera(stream);
    stream = null;
    video.srcObject = null;
    switchButton.hidden = true;
    errorPanel.hidden = true;
    startPanel.hidden = false;
  }

  startButton.addEventListener('click', startCamera);
  retryButton.addEventListener('click', startCamera);
  switchButton.addEventListener('click', () => {
    if (state !== 'idle') return;
    facingMode = facingMode === 'user' ? 'environment' : 'user';
    startCamera();
  });

  // ---------- Qué se va a grabar ----------

  // Al cambiar entre palabra y letra, ajustamos la ayuda del campo
  typeSelect.addEventListener('change', () => {
    const isLetter = typeSelect.value === 'letter';
    labelInput.placeholder = isLetter ? 'Ej: a, b, ñ, ch' : 'Ej: hola, gracias, buenos días';
    labelInput.maxLength = isLetter ? 2 : 40;
  });

  /** Revisa el texto escrito y devuelve { key, label }, o null si no es válido. */
  function validateLabel() {
    const isLetter = typeSelect.value === 'letter';
    const text = normalizeText(labelInput.value);
    if (!text) {
      setStatus('Escribe la palabra o letra que vas a grabar.', 'error');
      return null;
    }
    if (isLetter && !VALID_LETTERS.test(text)) {
      setStatus('Para letras escribe solo una letra (a–z, ñ) o ch, ll, rr.', 'error');
      return null;
    }
    return { key: makeSignKey(text, isLetter), label: isLetter ? text.toUpperCase() : text };
  }

  const confirmReplace = (target) => !videos.has(target.key) ||
    window.confirm(`Ya hay un video para "${target.label}". ¿Quieres reemplazarlo?`);

  async function saveVideo(target, blob) {
    try {
      await videos.save(target.key, blob);
      const size = blob.size >= 1e6 ? `${(blob.size / 1e6).toFixed(1)} MB` : `${Math.round(blob.size / 1e3)} KB`;
      setStatus(`✓ Guardado "${target.label}" (${size}). ` +
        'Pruébalo en la pestaña "Texto a señas".', 'success');
      labelInput.value = '';
    } catch (error) {
      setStatus(error.message, 'error');
    }
  }

  // ---------- Grabar ----------

  function setRecordButton(mode) {
    recordButton.textContent = mode === 'stop' ? '■ Detener' : '● Grabar';
    recordButton.disabled = mode === 'disabled';
  }

  function resetAfterRecording(message, kind) {
    state = 'idle';
    overlay.hidden = true;
    setRecordButton('record');
    if (message) setStatus(message, kind);
  }

  async function startRecording() {
    if (!stream) {
      setStatus('Primero toca "Abrir cámara".', 'error');
      return;
    }
    const target = validateLabel();
    if (!target || !confirmReplace(target)) return;

    // Cuenta regresiva para que alcances a ponerte en posición
    state = 'countdown';
    cancelled = false;
    setRecordButton('disabled');
    overlay.hidden = false;
    overlay.className = 'record-overlay countdown';
    for (let n = COUNTDOWN_SECONDS; n > 0 && !cancelled; n--) {
      overlay.textContent = n;
      setStatus(`Prepárate para hacer la seña de "${target.label}"…`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (cancelled || !stream) {
      resetAfterRecording('Grabación cancelada.');
      return;
    }

    // Grabación con MediaRecorder (graba lo que muestra la cámara)
    const format = pickVideoFormat();
    let recorder;
    try {
      recorder = new MediaRecorder(stream, {
        ...(format ? { mimeType: format } : {}),
        videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
      });
    } catch {
      resetAfterRecording('Este navegador no permite grabar video.', 'error');
      return;
    }
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; });

    state = 'recording';
    recorder.start();
    const startTime = performance.now();
    overlay.className = 'record-overlay recording';
    overlay.textContent = '● Grabando 0.0 s';
    setRecordButton('stop');
    setStatus(`Haz la seña de "${target.label}" y toca "Detener" al terminar.`);

    stopRecording = () => {
      if (recorder.state !== 'inactive') recorder.stop();
    };
    // Reloj en pantalla + parada automática
    const timer = setInterval(() => {
      const seconds = (performance.now() - startTime) / 1000;
      overlay.textContent = `● Grabando ${seconds.toFixed(1)} s`;
      if (seconds >= MAX_RECORD_SECONDS) stopRecording();
    }, 100);
    await stopped;
    clearInterval(timer);
    stopRecording = null;

    state = 'saving';
    overlay.hidden = true;
    setRecordButton('disabled');
    const seconds = (performance.now() - startTime) / 1000;
    if (chunks.length === 0 || seconds < MIN_RECORD_SECONDS) {
      setStatus('La grabación quedó vacía o muy corta. Inténtalo de nuevo.', 'error');
    } else {
      await saveVideo(target, new Blob(chunks, { type: recorder.mimeType || format || 'video/webm' }));
    }
    resetAfterRecording();
  }

  recordButton.addEventListener('click', () => {
    if (state === 'recording') stopRecording?.();
    else if (state === 'idle') startRecording();
  });
  labelInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && state === 'idle') startRecording();
  });

  // ---------- Subir un video ya grabado ----------

  uploadInput.addEventListener('change', async () => {
    const file = uploadInput.files[0];
    uploadInput.value = ''; // permite volver a elegir el mismo archivo
    if (!file || state !== 'idle') return;
    if (!file.type.startsWith('video/')) {
      setStatus('El archivo elegido no es un video.', 'error');
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1e6) {
      setStatus(`El video pesa más de ${MAX_UPLOAD_MB} MB. Recórtalo a solo la seña.`, 'error');
      return;
    }
    const target = validateLabel();
    if (!target || !confirmReplace(target)) return;
    await saveVideo(target, file);
  });

  // ---------- Lista guiada de señas básicas ----------

  const wordsList = document.getElementById('basic-words');
  const lettersList = document.getElementById('basic-letters');
  const progress = document.getElementById('basic-progress');

  /** Prepara el grabador con una palabra o letra de la lista. */
  function prepare(text, isLetter) {
    if (state !== 'idle') return;
    typeSelect.value = isLetter ? 'letter' : 'word';
    typeSelect.dispatchEvent(new Event('change'));
    labelInput.value = text;
    setStatus(`Listo para grabar "${isLetter ? text.toUpperCase() : text}". Toca "Grabar".`);
    recordButton.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderChips(list, items, isLetter) {
    let done = 0;
    list.replaceChildren();
    for (const text of items) {
      const recorded = videos.has(makeSignKey(text, isLetter));
      if (recorded) done++;
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip chip-button ' + (recorded ? 'chip-sign' : 'chip-missing');
      button.textContent = (recorded ? '✓ ' : '') + (isLetter ? text.toUpperCase() : text);
      button.addEventListener('click', () => prepare(text, isLetter));
      li.append(button);
      list.append(li);
    }
    return done;
  }

  function renderBasics() {
    const done = renderChips(wordsList, BASIC_WORDS, false) +
      renderChips(lettersList, BASIC_LETTERS, true);
    progress.textContent = `${done} / ${BASIC_WORDS.length + BASIC_LETTERS.length}`;
  }

  videos.addEventListener('change', renderBasics);
  renderBasics();

  return { pause };
}
