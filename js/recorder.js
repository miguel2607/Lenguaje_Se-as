/* =========================================================
   Grabador de señas

   Usa la misma detección del paso 1 para guardar cómo se hace una
   seña: durante unos segundos copia, cuadro a cuadro, los puntos de
   manos, cara y cuerpo. Luego los convierte con buildSign() y los
   guarda en la biblioteca con la palabra (o letra) que escribiste.

   Quien grabe debería ser una persona que conozca bien la LSC: el
   personaje repetirá exactamente los movimientos grabados.
   ========================================================= */

import { buildSign, captureFrame } from './sign-format.js';
import { makeSignKey } from './sign-library.js';
import { normalizeText } from './text-to-sign.js';

const COUNTDOWN_SECONDS = 3;
const VALID_LETTERS = /^([a-zñ0-9]|ch|ll|rr)$/;

/**
 * Conecta los controles de grabación de la página.
 * - library: la biblioteca de señas
 * - isCameraReady(): dice si la cámara y MediaPipe ya están listos
 * - enableAllDetectors(): enciende manos, cara y postura
 * Devuelve handleFrame(results, aspect), que main.js llama en cada cuadro.
 */
export function initRecorder({ library, isCameraReady, enableAllDetectors }) {
  const typeSelect = document.getElementById('record-type');
  const labelInput = document.getElementById('record-label');
  const durationSelect = document.getElementById('record-duration');
  const recordButton = document.getElementById('record-button');
  const statusText = document.getElementById('record-status');
  const overlay = document.getElementById('record-overlay');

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

    if (library.get(target.key) &&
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
    await new Promise((resolve) => {
      finishRecording = resolve;
      // Seguro: si la detección se pausa (cambias de pestaña), terminamos igual
      setTimeout(resolve, recordDurationMs + 1500);
    });

    // Guardar
    state = 'idle';
    overlay.hidden = true;
    recordButton.disabled = false;
    try {
      const sign = buildSign(target.label, frames);
      library.save(target.key, sign);
      const seconds = (sign.duration / 1000).toFixed(1);
      setStatus(`✓ Guardada "${target.label}" (${seconds} s, ${sign.frames.length} cuadros). ` +
        'Pruébala en la pestaña "Texto a señas".', 'success');
      labelInput.value = '';
    } catch (error) {
      setStatus(error.message, 'error');
    }
  }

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
