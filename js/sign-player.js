/* =========================================================
   Reproductor de señas

   Recibe la lista de elementos de textToSequence() y la anima en el
   personaje, uno tras otro:
   - Seña grabada: se reproducen sus cuadros a la velocidad original
     (ajustable), mezclando cuadros vecinos para que se vea fluido.
   - Letra sin grabar: el personaje queda en reposo y muestra la
     letra en una tarjeta.
   Entre una seña y otra hay una transición corta para no "saltar".
   ========================================================= */

import { IDLE_FRAME, lerpFrame } from './avatar.js';
import { prepareSign } from './sign-smoothing.js';

const TRANSITION_MS = 220;     // paso de una seña a la siguiente
const LETTER_CARD_MS = 800;    // tiempo que se muestra una letra sin grabar
const RETURN_TO_IDLE_MS = 400; // volver a reposo al final

/** Busca el cuadro correspondiente a un instante, mezclando los dos más cercanos. */
function frameAt(sign, timeMs) {
  const frames = sign.frames;
  if (timeMs <= 0) return frames[0];
  if (timeMs >= sign.duration) return frames.at(-1);
  let i = 1;
  while (i < frames.length && frames[i].t < timeMs) i++;
  const a = frames[i - 1];
  const b = frames[i];
  const t = (timeMs - a.t) / Math.max(1, b.t - a.t);
  return lerpFrame(a, b, t);
}

export class SignPlayer {
  constructor(avatar) {
    this.avatar = avatar;
    this.current = IDLE_FRAME; // último cuadro mostrado
    this.playId = 0;           // cambia al detener, para cancelar animaciones
    avatar.draw(IDLE_FRAME);
  }

  stop() {
    this.playId++;
    this.show(IDLE_FRAME);
  }

  show(frame, options) {
    this.current = frame;
    this.avatar.draw(frame, options);
  }

  /**
   * Anima durante "durationMs" llamando a drawStep(progreso 0→1) en cada
   * cuadro de pantalla. Devuelve false si alguien detuvo la reproducción.
   */
  animate(durationMs, playId, drawStep) {
    durationMs = Math.max(1, durationMs); // evita dividir entre cero
    return new Promise((resolve) => {
      const start = performance.now();
      const tick = (now) => {
        if (playId !== this.playId) return resolve(false);
        const progress = Math.min(1, (now - start) / durationMs);
        drawStep(progress);
        if (progress < 1) requestAnimationFrame(tick);
        else resolve(true);
      };
      requestAnimationFrame(tick);
    });
  }

  transition(target, durationMs, playId, options) {
    const from = this.current;
    return this.animate(durationMs, playId, (p) => {
      // "ease in-out": arranca y frena suave
      const eased = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      this.show(lerpFrame(from, target, eased), options);
    });
  }

  /**
   * Reproduce la secuencia completa.
   * onItem(índice) se llama al empezar cada elemento (y con -1 al terminar).
   * Devuelve true si terminó, false si se detuvo antes.
   */
  async play(items, { speed = 1, onItem } = {}) {
    const playId = ++this.playId;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      onItem?.(i);
      let ok;
      if (item.sign) {
        const sign = prepareSign(item.sign); // versión suavizada
        ok = await this.transition(sign.frames[0], TRANSITION_MS / speed, playId);
        ok = ok && await this.animate(sign.duration / speed, playId, (p) => {
          this.show(frameAt(sign, p * sign.duration));
        });
      } else {
        // Letra sin seña grabada: reposo + tarjeta con la letra
        const options = { card: item.label };
        ok = await this.transition(IDLE_FRAME, TRANSITION_MS / speed, playId, options);
        ok = ok && await this.animate(LETTER_CARD_MS / speed, playId, () => this.show(IDLE_FRAME, options));
      }
      if (!ok) return false;
    }

    const finished = await this.transition(IDLE_FRAME, RETURN_TO_IDLE_MS / speed, playId);
    onItem?.(-1);
    return finished;
  }

  /** Reproduce una sola seña (para revisar una grabación). */
  playSign(sign, label) {
    return this.play([{ kind: 'sign', label, sign }]);
  }
}
