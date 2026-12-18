/* =========================================================
   Suavizado de señas grabadas

   Lo que captura MediaPipe "tiembla" un poco de cuadro a cuadro y a
   veces pierde la mano por un instante. Antes de reproducir una seña
   la preparamos así:
   1. Cada mano se asigna al brazo cuya muñeca está más cerca. Así
      "izquierda" y "derecha" no se intercambian a mitad de la seña.
   2. Si una mano desaparece pocos cuadros, se rellena el hueco
      interpolando entre antes y después.
   3. Se promedia cada punto con sus vecinos en el tiempo (pesos
      1-2-3-2-1) para quitar el temblor sin perder el movimiento.

   No cambia lo guardado: se hace al reproducir, y el resultado se
   recuerda para no recalcularlo cada vez.
   ========================================================= */

import { POSE, DEFAULT_ARM } from './sign-format.js';

const WEIGHTS = [1, 2, 3, 2, 1];
const MAX_GAP_FRAMES = 5; // a 15 cuadros/s, unos 0,3 segundos
const SIDES = ['Left', 'Right'];

const cache = new WeakMap();

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Devuelve { Left: puntos|null, Right: puntos|null } para un cuadro. */
function assignHands(frame) {
  const result = { Left: null, Right: null };
  const hands = frame.hands;
  if (!hands.length) return result;
  if (!frame.pose) {
    for (const h of hands) if (h.side in result) result[h.side] = h.pts;
    return result;
  }
  const lw = frame.pose[POSE.LEFT_WRIST];
  const rw = frame.pose[POSE.RIGHT_WRIST];
  if (hands.length === 1) {
    const h = hands[0].pts;
    result[dist(h[0], lw) <= dist(h[0], rw) ? 'Left' : 'Right'] = h;
  } else {
    const [a, b] = hands;
    const straight = dist(a.pts[0], lw) + dist(b.pts[0], rw);
    const crossed = dist(a.pts[0], rw) + dist(b.pts[0], lw);
    if (straight <= crossed) { result.Left = a.pts; result.Right = b.pts; }
    else { result.Left = b.pts; result.Right = a.pts; }
  }
  return result;
}

/** Rellena huecos cortos (null) interpolando entre el antes y el después. */
function fillGaps(track) {
  const out = [...track];
  let i = 0;
  while (i < out.length) {
    if (out[i]) { i++; continue; }
    const start = i;
    while (i < out.length && !out[i]) i++;
    const before = out[start - 1];
    const after = out[i];
    const gap = i - start;
    if (before && after && gap <= MAX_GAP_FRAMES) {
      for (let k = 0; k < gap; k++) {
        const t = (k + 1) / (gap + 1);
        out[start + k] = before.map((p, j) => p.map((v, d) => v + ((after[j][d] ?? v) - v) * t));
      }
    }
  }
  return out;
}

/** Promedio ponderado de cada punto con sus vecinos en el tiempo. */
function smoothTrack(track) {
  return track.map((points, i) => {
    if (!points) return null;
    // Funciona con puntos [x, y] y [x, y, z]
    const acc = points.map((p) => p.map(() => 0));
    let total = 0;
    for (let k = -2; k <= 2; k++) {
      const neighbor = track[i + k];
      if (!neighbor || neighbor.length !== points.length) continue;
      const w = WEIGHTS[k + 2];
      total += w;
      neighbor.forEach((p, j) => acc[j].forEach((_, d) => { acc[j][d] += (p[d] ?? 0) * w; }));
    }
    return acc.map((p) => p.map((v) => v / total));
  });
}

/** Devuelve una versión suavizada de la seña, lista para reproducir. */
export function prepareSign(sign) {
  if (cache.has(sign)) return cache.get(sign);

  const frames = sign.frames;
  const pose = smoothTrack(frames.map((f) => f.pose));

  const faceKeys = Object.keys(frames.find((f) => f.face)?.face ?? {});
  const face = {};
  for (const key of faceKeys) face[key] = smoothTrack(frames.map((f) => f.face?.[key] ?? null));

  const assigned = frames.map(assignHands);
  const hands = {};
  for (const side of SIDES) hands[side] = smoothTrack(fillGaps(assigned.map((a) => a[side])));

  // Largo de los brazos de quien grabó: el más largo que se vio en la
  // imagen (cuando el brazo estaba de lado, se ve completo). Lo usa el
  // personaje 3D para saber cuánto se acerca la mano a la cámara.
  const armLengths = {};
  for (const side of SIDES) {
    const [s, e, w] = side === 'Left'
      ? [POSE.LEFT_SHOULDER, POSE.LEFT_ELBOW, POSE.LEFT_WRIST]
      : [POSE.RIGHT_SHOULDER, POSE.RIGHT_ELBOW, POSE.RIGHT_WRIST];
    let upper = DEFAULT_ARM.upper;
    let fore = DEFAULT_ARM.fore;
    pose.forEach((p, i) => {
      if (!p) return;
      const wrist = hands[side][i]?.[0] ?? p[w];
      upper = Math.max(upper, dist(p[s], p[e]));
      fore = Math.max(fore, dist(p[e], wrist));
    });
    armLengths[side] = [upper, fore];
  }

  const prepared = {
    ...sign,
    frames: frames.map((f, i) => ({
      t: f.t,
      pose: pose[i],
      face: faceKeys.length && f.face ? Object.fromEntries(faceKeys.map((k) => [k, face[k][i]])) : null,
      hands: SIDES.filter((side) => hands[side][i]).map((side) => ({ side, pts: hands[side][i] })),
      armLengths,
    })),
  };
  cache.set(sign, prepared);
  return prepared;
}
