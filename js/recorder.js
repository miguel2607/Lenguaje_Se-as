/* =========================================================
   Grabador de señas

   Usa la misma detección del paso 1 para guardar cómo se hace una
   seña: durante unos segundos copia, cuadro a cuadro, los puntos de
   manos, cara y cuerpo. Luego los convierte con buildSign() y los
   guarda en la biblioteca con la palabra (o letra) que escribiste.

   Además graba el VIDEO de la cámara al mismo tiempo. Al traducir se
   muestra ese video original; el movimiento guardado lo usa el
   personaje 3D cuando eliges verlo a él.

   También se puede subir un video ya grabado (por ejemplo, con la
   cámara del celular). De ese solo se guarda el video.

   Quien grabe debería ser una persona que conozca bien la LSC.
   ========================================================= */

import { buildSign, captureFrame } from './sign-format.js';
import { makeSignKey } from './sign-library.js';
import { normalizeText } from './text-to-sign.js';
import { BASIC_WORDS, BASIC_LETTERS } from './basic-signs.js';
import { pickVideoFormat } from './video-store.js';

const COUNTDOWN_SECONDS = 3;
const VALID_LETTERS = /^([a-zñ0-9]|ch|ll|rr)$/;
const MAX_UPLOAD_MB = 80;
// Calidad del video grabado: suficiente para ver los dedos sin pesar mucho
const VIDEO_BITS_PER_SECOND = 2_500_000;

/** Graba el video de la cámara. stop() devuelve el archivo (Blob) o null. */
function startVideoRecording(stream) {
  const format = pickVideoFormat();
  if (!stream || format === null) return { stop: async () => null };
  let recorder;
  try {
    recorder = new MediaRecorder(stream, {
      ...(format ? { mimeType: format } : {}),
      videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
    });
  } catch (error) {
    console.warn('No se pudo grabar video:', error);
    return { stop: async () => null };
  }
  const chunks = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  recorder.start();
  return {
    stop: () => new Promise((resolve) => {
      recorder.onstop = () => resolve(chunks.length
        ? new Blob(chunks, { type: recorder.mimeType || format || 'video/webm' })
        : null);
      recorder.stop();
    }),
  };
}

/**
 * Conecta los controles de grabación de la página.
 * - library: la biblioteca de señas (movimientos)
 * - videos: el almacén de videos
 * - getStream(): la transmisión de la cámara (para grabar el video)
 * - isCameraReady(): dice si la cámara y MediaPipe ya están listos
 * - enableAllDetectors(): enciende manos, cara y postura
 * Devuelve handleFrame(results, aspect), que main.js llama en cada cuadro.
 */
export function initRecorder({ library, videos, getStream, isCameraReady, enableAllDetectors }) {
  const typeSelect = document.getElementById('record-type');
  const labelInput = document.getElementById('record-label');
  const durationSelect = document.getElementById('record-duration');
  const recordButton = document.getElementById('record-button');
  const statusText = document.getElementById('record-status');
  const overlay = document.getElementById('record-overlay');
  const uploadInput = document.getElementById('upload-input');

  const hasSign = (key) => Boolean(library.get(key) || videos.has(key));

  // Estado: 'idle' (quieto) → 'countdown' → 'recording'
  let state = 'idle';
  let frames = [];
  let recordStart = 0;
  let recordDurationMs = 0;
  let finishRecording = null;

  function setStatus(message, kind = '') {
    statusText.textContent = message;
    statusText.className = 'record-status ' + kind;
  }

  // Al cambiar entre palabra y letra, ajustamos la ayuda del campo
  typeSelect.addEventListener('change', () => {
    const isLetter = typeSelect.value === 'letter';
    labelInput.placeholder = isLetter ? 'Ej: a, b, ñ, ch' : 'Ej: hola, gracias, buenos días';
    labelInput.maxLength = isLetter ? 2 : 40;
  });

  /** Revisa el texto escrito y devuelve la clave, o null si no es válido. */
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
    return { key: makeSignKey(text, isLetter), label: text };
  }

  async function startRecording() {
    if (state !== 'idle') return;
    if (!isCameraReady()) {
      setStatus('Primero toca "Iniciar cámara" y espera a que cargue.', 'error');
      return;
    }
    const target = validateLabel();
    if (!target) return;

    if (hasSign(target.key) &&
        !window.confirm(`Ya existe una seña para "${target.label}". ¿Quieres reemplazarla?`)) {
      return;
    }

    enableAllDetectors();
    recordButton.disabled = true;

    // Cuenta regresiva para que alcances a ponerte en posición
    state = 'countdown';
    overlay.hidden = false;
    overlay.className = 'record-overlay countdown';
    for (let n = COUNTDOWN_SECONDS; n > 0; n--) {
      overlay.textContent = n;
      setStatus(`Prepárate para hacer la seña de "${target.label}"…`);
      await new Promise((r) => setTimeout(r, 1000));
    }

    // Grabación: handleFrame() va llenando "frames"
    frames = [];
    recordDurationMs = Number(durationSelect.value) * 1000;
    recordStart = performance.now();
    state = 'recording';
    overlay.className = 'record-overlay recording';
    overlay.textContent = '● Grabando';
    setStatus(`Haz la seña de "${target.label}" ahora.`);
    const videoRecording = startVideoRecording(getStream());
    await new Promise((resolve) => {
      finishRecording = resolve;
      // Seguro: si la detección se pausa (cambias de pestaña), terminamos igual
      setTimeout(resolve, recordDurationMs + 1500);
    });
    state = 'saving';
    const videoBlob = await videoRecording.stop();

    // Guardar: primero el video, luego el movimiento para el personaje
    overlay.hidden = true;
    const saved = [];
    const problems = [];
    if (videoBlob) {
      try {
        await videos.save(target.key, videoBlob);
        saved.push(`video de ${(videoBlob.size / 1e6).toFixed(1)} MB`);
      } catch (error) {
        problems.push(error.message);
      }
    } else {
      problems.push('Este navegador no permitió grabar el video.');
    }
    try {
      const sign = buildSign(target.label, frames);
      library.save(target.key, sign);
      saved.push('movimiento para el personaje');
    } catch (error) {
      problems.push(error.message);
    }

    state = 'idle';
    recordButton.disabled = false;
    if (saved.length) {
      setStatus(`✓ Guardada "${target.label}" (${saved.join(' + ')}). ` +
        'Pruébala en la pestaña "Texto a señas".' + (problems.length ? ' Aviso: ' + problems.join(' ') : ''),
        'success');
      labelInput.value = '';
    } else {
      setStatus(problems.join(' '), 'error');
    }
  }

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
    if (!target) return;
    if (hasSign(target.key) &&
        !window.confirm(`Ya existe una seña para "${target.label}". ¿Quieres reemplazarla por este video?`)) {
      return;
    }
    try {
      await videos.save(target.key, file);
      // El movimiento anterior ya no corresponde a este video: se borra
      if (library.local?.[target.key]) library.remove(target.key);
      setStatus(`✓ Video guardado para "${target.label}" (${(file.size / 1e6).toFixed(1)} MB).`, 'success');
      labelInput.value = '';
    } catch (error) {
      setStatus(error.message, 'error');
    }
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
      const recorded = hasSign(makeSignKey(text, isLetter));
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

  library.addEventListener('change', renderBasics);
  videos.addEventListener('change', renderBasics);
  renderBasics();

  recordButton.addEventListener('click', startRecording);
  labelInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') startRecording();
  });

  /** Se llama en cada cuadro detectado. Solo guarda mientras se graba. */
  function handleFrame(results, aspect) {
    if (state !== 'recording') return;
    const elapsed = performance.now() - recordStart;
    frames.push(captureFrame(results, aspect, elapsed));
    const remaining = Math.max(0, (recordDurationMs - elapsed) / 1000);
    overlay.textContent = `● Grabando ${remaining.toFixed(1)} s`;
    if (elapsed >= recordDurationMs) finishRecording();
  }

  return { handleFrame };
}
