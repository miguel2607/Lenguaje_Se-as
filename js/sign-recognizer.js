/* =========================================================
   Reconocimiento de señas

   Dos piezas:

   1. Segmenter (cortador): decide dónde empieza y dónde termina cada
      seña. Regla simple: una seña empieza cuando SUBES las manos y
      termina cuando las BAJAS. Por eso, entre seña y seña hay que
      bajar las manos (o sacarlas del cuadro).

   2. Recognizer (comparador): compara la seña que acabas de hacer con
      los EJEMPLOS que le enseñaste y elige la más parecida.
      Usa "DTW" (Dynamic Time Warping): una forma de comparar dos
      movimientos aunque uno sea más rápido o más lento que el otro.
      Si ninguna se parece lo suficiente, dice que no la reconoce.

   No necesita internet ni entrenamiento largo: aprende en el momento
   en que guardas un ejemplo. Funciona mejor con pocas señas (decenas)
   y con la misma persona que grabó los ejemplos.
   ========================================================= */

import { resample } from './sign-features.js';

// ---------- Cortador de señas ----------

const START_FRAMES = 2;      // cuadros seguidos con manos arriba para empezar
const END_PAUSE_MS = 350;    // tiempo con manos abajo para terminar
const MIN_SIGN_MS = 300;     // más corto que esto se ignora (movimiento accidental)
const MAX_SIGN_MS = 6000;    // más largo: se corta igual

export class Segmenter {
  constructor() {
    this.reset();
  }

  /** requireRest: esperar a que las manos bajen antes de aceptar una seña. */
  reset({ requireRest = false } = {}) {
    this.frames = [];
    this.recording = false;
    this.activeCount = 0;
    this.lastActiveTime = 0;
    this.waitingForRest = requireRest;
  }

  /**
   * Recibe los rasgos de cada cuadro. Devuelve:
   * - { event: 'start' } cuando empieza una seña
   * - { event: 'end', frames } cuando termina (frames = la seña completa)
   * - { event: 'discard' } si fue demasiado corta
   * - null el resto del tiempo
   */
  push(features, time) {
    if (this.waitingForRest) {
      if (!features.active) this.waitingForRest = false;
      return null;
    }

    if (!this.recording) {
      this.activeCount = features.active ? this.activeCount + 1 : 0;
      if (this.activeCount >= START_FRAMES) {
        this.recording = true;
        this.startTime = time;
        this.lastActiveTime = time;
        this.frames = [{ time, hands: features.hands, vec: features.vec }];
        return { event: 'start' };
      }
      return null;
    }

    this.frames.push({ time, hands: features.hands, vec: features.vec });
    if (features.active) this.lastActiveTime = time;
    const restedLongEnough = time - this.lastActiveTime >= END_PAUSE_MS;
    const tooLong = time - this.startTime >= MAX_SIGN_MS;
    if (!restedLongEnough && !tooLong) return null;

    // Fin de la seña: quitamos los cuadros finales de "manos bajando"
    const frames = this.frames.filter((f) => f.time <= this.lastActiveTime);
    const duration = this.lastActiveTime - this.startTime;
    this.reset({ requireRest: tooLong });
    if (duration < MIN_SIGN_MS || frames.length < 3) return { event: 'discard' };
    return { event: 'end', frames };
  }
}

// ---------- Comparador ----------

export const SAMPLE_FRAMES = 24;  // cada seña se resume en 24 cuadros
const DTW_WINDOW = 6;             // cuánto se permite adelantar/atrasar un cuadro
const SHAPE_WEIGHT = 2;           // importancia de la forma de la mano vs. su posición
const MISSING_HAND_COST = 1.5;    // costo si una mano está en una seña y no en la otra
const REJECT_FACTOR = 2.2;        // qué tan distinta puede ser para aceptarla
const DEFAULT_LIMIT = 0.9;        // límite cuando hay un solo ejemplo de cada seña
const AMBIGUOUS_RATIO = 0.85;     // si la 2.ª opción está muy cerca, hay duda

/** Convierte una seña cortada en su resumen de tamaño fijo (lo que se guarda). */
export function summarize(frames) {
  return resample(frames, SAMPLE_FRAMES).map((hands) => ({
    Left: compactHand(hands.Left),
    Right: compactHand(hands.Right),
  }));
}

// Redondear a 3 decimales hace los ejemplos mucho más livianos
const round = (v) => Math.round(v * 1000) / 1000;
const compactHand = (hand) => hand && { pos: hand.pos.map(round), shape: hand.shape.map(round) };

/** Diferencia entre dos cuadros (0 = idénticos). */
function frameDistance(a, b) {
  let total = 0;
  for (const side of ['Left', 'Right']) {
    const ha = a[side];
    const hb = b[side];
    if (!ha && !hb) continue;
    if (!ha || !hb) {
      total += MISSING_HAND_COST;
      continue;
    }
    const posD = Math.hypot(ha.pos[0] - hb.pos[0], ha.pos[1] - hb.pos[1]);
    let shapeSum = 0;
    for (let i = 0; i < ha.shape.length; i += 3) {
      shapeSum += (ha.shape[i] - hb.shape[i]) ** 2 +
        (ha.shape[i + 1] - hb.shape[i + 1]) ** 2 +
        (ha.shape[i + 2] - hb.shape[i + 2]) ** 2;
    }
    // Promedio por punto de la mano (raíz cuadrática media)
    const shapeD = Math.sqrt(shapeSum / (ha.shape.length / 3));
    total += posD + SHAPE_WEIGHT * shapeD;
  }
  return total;
}

/** DTW: diferencia entre dos señas permitiendo pequeños cambios de ritmo. */
export function dtwDistance(a, b) {
  const n = a.length;
  const m = b.length;
  const INF = Infinity;
  let prev = new Array(m + 1).fill(INF);
  let curr = new Array(m + 1).fill(INF);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    curr.fill(INF);
    const from = Math.max(1, i - DTW_WINDOW);
    const to = Math.min(m, i + DTW_WINDOW);
    for (let j = from; j <= to; j++) {
      const cost = frameDistance(a[i - 1], b[j - 1]);
      curr[j] = cost + Math.min(prev[j], curr[j - 1], prev[j - 1]);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[m] / (n + m); // promedio por paso
}

export class Recognizer {
  constructor() {
    this.examples = []; // [{ id, key, label, summary }]
    this.limits = new Map(); // límite de aceptación por seña
  }

  setExamples(examples) {
    this.examples = examples;
    this.computeLimits();
  }

  /**
   * Para cada seña calcula qué tan distintos son sus propios ejemplos
   * entre sí. Si tus 5 ejemplos de "hola" ya varían bastante, se acepta
   * más variación al reconocer "hola".
   */
  computeLimits() {
    const byKey = Map.groupBy
      ? Map.groupBy(this.examples, (e) => e.key)
      : this.examples.reduce((map, e) => map.set(e.key, [...(map.get(e.key) ?? []), e]), new Map());
    const spreads = [];
    this.limits = new Map();
    for (const [key, list] of byKey) {
      if (list.length < 2) continue;
      const distances = [];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) distances.push(dtwDistance(list[i].summary, list[j].summary));
      }
      const spread = distances.reduce((s, d) => s + d, 0) / distances.length;
      spreads.push(spread);
      this.limits.set(key, Math.max(spread * REJECT_FACTOR, 0.25));
    }
    // Señas con un solo ejemplo: usar lo típico de las demás
    const typical = spreads.length ? spreads.sort((x, y) => x - y)[Math.floor(spreads.length / 2)] * REJECT_FACTOR : DEFAULT_LIMIT;
    for (const key of byKey.keys()) {
      if (!this.limits.has(key)) this.limits.set(key, typical);
    }
  }

  /**
   * Compara una seña con todos los ejemplos. Devuelve
   * { key, label, distance, confidence, accepted, ambiguous, second } o null si no hay ejemplos.
   */
  classify(summary) {
    if (this.examples.length === 0) return null;
    // Distancia al ejemplo más parecido de cada seña
    const best = new Map();
    for (const example of this.examples) {
      const distance = dtwDistance(summary, example.summary);
      const current = best.get(example.key);
      if (!current || distance < current.distance) best.set(example.key, { ...example, distance });
    }
    const ranking = [...best.values()].sort((a, b) => a.distance - b.distance);
    const [first, second] = ranking;
    const limit = this.limits.get(first.key) ?? DEFAULT_LIMIT;
    const accepted = first.distance <= limit;
    const ambiguous = Boolean(second) && first.distance / second.distance > AMBIGUOUS_RATIO;
    // Confianza aproximada: qué tan lejos queda la 2.ª opción y el límite
    const marginToLimit = Math.max(0, 1 - first.distance / limit);
    const marginToSecond = second ? Math.max(0, 1 - first.distance / second.distance) : 1;
    const confidence = Math.round(100 * Math.min(1, 0.5 * marginToLimit + 0.5 * Math.min(1, marginToSecond * 3)));
    return {
      key: first.key, label: first.label, distance: first.distance, confidence, accepted, ambiguous,
      second: second ? { key: second.key, label: second.label } : null,
    };
  }
}
