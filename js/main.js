/* =========================================================
   Señas Conecta — archivo principal

   La app tiene tres pestañas:
   - "Cámara" (detection.js): MediaPipe detecta manos, cara y cuerpo.
     Es la base para reconocer lo que dice en señas la otra persona.
   - "Grabar señas" (recorder.js): grabas el video de cada seña.
   - "Texto a señas" (text-view.js): escribes y se reproducen los
     videos de las señas, uno tras otro.

   Los videos se guardan en el celular con video-store.js.
   Este archivo solo crea las piezas, las conecta y maneja las pestañas.
   ========================================================= */

import { VideoStore } from './video-store.js';
import { initDetection } from './detection.js';
import { initRecorder } from './recorder.js';
import { initTextView } from './text-view.js';

const videos = new VideoStore();
const detection = initDetection();
const recorder = initRecorder({ videos });
const textView = initTextView({ videos });
videos.load();

// ---------- Pestañas ----------

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll('.tab')) {
      const isActive = other === tab;
      other.classList.toggle('active', isActive);
      other.setAttribute('aria-selected', String(isActive));
      document.getElementById(other.dataset.view).hidden = !isActive;
    }
    // Al salir de una pestaña se apaga su cámara o se detiene su video.
    // Solo una pestaña usa la cámara a la vez.
    if (tab.dataset.view !== 'camera-view') detection.pause();
    if (tab.dataset.view !== 'record-view') recorder.pause();
    if (tab.dataset.view !== 'text-view') textView.pause();
    if (tab.dataset.view === 'camera-view') detection.resume();
  });
}

// Si la app pasa a segundo plano (cambias de app o bloqueas el
// celular), apagamos la cámara para no gastar batería.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    detection.pause();
    recorder.pause();
  } else {
    detection.resume();
  }
});
