/* =========================================================
   Rasgos de una seña

   MediaPipe da cientos de puntos por cuadro, en coordenadas de la
   imagen. Para comparar dos señas hay que quitar lo que NO importa:
   - Dónde estás parado o qué tan cerca de la cámara → todo se mide
     respecto al centro de tus hombros y en "anchos de hombro".
   - El tamaño de tu mano → la forma de la mano se mide respecto a la
     muñeca y en "tamaños de mano".

   Así cada cuadro se convierte en lo que sí importa para una seña:
   - Para cada mano: si está, DÓNDE está (respecto al cuerpo) y su
     FORMA (posición de cada dedo).
   - Para el modelo de IA, además: brazos (codos, muñecas) y algunos
     puntos de la cara (cejas, ojos, boca), porque en LSC la expresión
     también comunica. Todo eso va en "vec", una lista fija de números
     (MODEL_FEATURES por cuadro).
   ========================================================= */

// Índices de MediaPipe Pose
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
// Índices de la mano: 0 = muñeca; 5, 9 y 17 = nudillos del índice,
// medio y meñique. Esos tres no se mueven al cerrar la mano, por eso
// sirven para medir el tamaño de la mano.
const WRIST = 0;
const PALM_POINTS = [5, 9, 17];

/**
 * Línea de "reposo": si la muñeca está más abajo que esto (en anchos de
 * hombro desde los hombros), la mano se considera bajada.
 */
export const REST_LINE = 1.7;

const SIDES = ['Left', 'Right'];

// ---------- Datos para el modelo de IA ----------

// Puntos del cuerpo: nariz, hombros, codos y muñecas
const POSE_POINTS = [0, 11, 12, 13, 14, 15, 16];
// Puntos de la cara (malla de MediaPipe): cejas, ojos y boca
const FACE_POINTS = [
  70, 105, 107, 300, 334, 336,          // cejas
  33, 133, 159, 145, 263, 362, 386, 374, // ojos (esquinas, arriba, abajo)
  61, 291, 0, 17, 13, 14,               // boca (esquinas, labios)
];
const FACE_CENTER = 1;                   // punta de la nariz
const FACE_EDGES = [234, 454];           // bordes de la cara (para su ancho)

const HAND_VALUES = 1 + 2 + 20 * 3;      // ¿está? + posición + forma
/** Cuántos números describe cada cuadro para el modelo. */
export const MODEL_FEATURES = 2 * HAND_VALUES + POSE_POINTS.length * 2 + 1 + FACE_POINTS.length * 2;
/** Cuántos cuadros tiene cada seña para el modelo. */
export const MODEL_FRAMES = 32;
/** Dónde empieza la parte de la cara dentro de cada cuadro. */
export const FACE_START = 2 * HAND_VALUES + POSE_POINTS.length * 2;

// Pares izquierda/derecha (posiciones dentro de POSE_POINTS y FACE_POINTS)
const POSE_PAIRS = [[1, 2], [3, 4], [5, 6]];
const FACE_PAIRS = [[0, 3], [1, 4], [2, 5], [6, 10], [7, 11], [8, 12], [9, 13], [14, 15]];

/**
 * Crea un extractor de rasgos. Recuerda la última posición de los
 * hombros por si en algún cuadro MediaPipe no los ve.
 */
export function createFeatureExtractor() {
  let reference = null; // { cx, cy, size }

  /**
   * results: { hands, handedness, pose } de MediaPipe (coordenadas 0–1)
   * aspect:  ancho / alto del video (para que x e y midan lo mismo)
   * Devuelve { hands: { Left, Right }, active } donde cada mano es
   * { pos: [x, y], shape: [x, y, z, ...] } o null.
   */
  return function extract(results, aspect) {
    const pose = results.pose;
    if (pose?.length > RIGHT_SHOULDER) {
      const l = pose[LEFT_SHOULDER];
      const r = pose[RIGHT_SHOULDER];
      const size = Math.hypot((l.x - r.x) * aspect, l.y - r.y);
      if (size > 0.02) {
        reference = { cx: ((l.x + r.x) / 2) * aspect, cy: (l.y + r.y) / 2, size };
      }
    }
    if (!reference) return { hands: { Left: null, Right: null }, active: false, vec: null };

    // Ordenar las manos por lado. Si MediaPipe dice el mismo lado para
    // las dos (pasa a veces), se decide por su posición en la imagen.
    const found = (results.hands ?? []).map((points, i) => ({ points, side: results.handedness?.[i] }));
    if (found.length === 2 && found[0].side === found[1].side) {
      // MediaPipe supone imagen en espejo: en el video sin espejo, la que
      // llama "Left" suele ser la que está más a la izquierda.
      found.sort((a, b) => a.points[WRIST].x - b.points[WRIST].x);
      found[0].side = 'Left';
      found[1].side = 'Right';
    }

    const hands = { Left: null, Right: null };
    let active = false;
    for (const { points, side } of found) {
      if (!SIDES.includes(side) || hands[side]) continue;
      const wrist = points[WRIST];
      const pos = [
        (wrist.x * aspect - reference.cx) / reference.size,
        (wrist.y - reference.cy) / reference.size,
      ];
      // Tamaño de la mano: distancia promedio de la muñeca a los nudillos
      const handSize = PALM_POINTS.reduce((sum, i) => sum + Math.hypot(
        (points[i].x - wrist.x) * aspect,
        points[i].y - wrist.y,
      ), 0) / PALM_POINTS.length || 1e-3;
      const shape = [];
      for (let i = 1; i < points.length; i++) {
        const p = points[i];
        shape.push(
          ((p.x - wrist.x) * aspect) / handSize,
          (p.y - wrist.y) / handSize,
          ((p.z - wrist.z) * aspect) / handSize,
        );
      }
      hands[side] = { pos, shape };
      if (pos[1] < REST_LINE) active = true; // mano levantada = está señando
    }
    return { hands, active, vec: modelVector(hands, results, aspect, reference) };
  };
}

/** Lista fija de números de un cuadro para el modelo (ceros donde falta algo). */
function modelVector(hands, results, aspect, reference) {
  const vec = new Float32Array(MODEL_FEATURES);
  let k = 0;
  for (const side of SIDES) {
    const hand = hands[side];
    if (hand) {
      vec[k] = 1;
      vec.set(hand.pos, k + 1);
      vec.set(hand.shape, k + 3);
    }
    k += HAND_VALUES;
  }
  const pose = results.pose;
  for (const i of POSE_POINTS) {
    const p = pose?.[i];
    if (p) {
      vec[k] = (p.x * aspect - reference.cx) / reference.size;
      vec[k + 1] = (p.y - reference.cy) / reference.size;
    }
    k += 2;
  }
  const face = results.face;
  if (face?.length > 454) {
    const center = face[FACE_CENTER];
    const [a, b] = FACE_EDGES.map((i) => face[i]);
    const width = Math.hypot((a.x - b.x) * aspect, a.y - b.y) || 1e-3;
    vec[k] = 1;
    FACE_POINTS.forEach((i, j) => {
      vec[k + 1 + j * 2] = ((face[i].x - center.x) * aspect) / width;
      vec[k + 2 + j * 2] = (face[i].y - center.y) / width;
    });
  }
  return vec;
}

/**
 * La misma seña vista en espejo (como si la hiciera una persona zurda):
 * cambia izquierda por derecha. Sirve para entrenar con más variedad.
 */
export function mirrorModelInput(input) {
  const out = new Float32Array(input.length);
  const swapPoints = (from, to, pairs, start) => {
    for (const [a, b] of pairs) {
      for (const [x, y] of [[a, b], [b, a]]) {
        to[start + x * 2] = -from[start + y * 2];
        to[start + x * 2 + 1] = from[start + y * 2 + 1];
      }
    }
  };
  for (let t = 0; t < input.length / MODEL_FEATURES; t++) {
    const frame = input.subarray(t * MODEL_FEATURES, (t + 1) * MODEL_FEATURES);
    const mirrored = out.subarray(t * MODEL_FEATURES, (t + 1) * MODEL_FEATURES);
    mirrored.set(frame);
    // Manos: la izquierda pasa a ser la derecha, con x al revés
    for (let side = 0; side < 2; side++) {
      const from = (1 - side) * HAND_VALUES;
      const to = side * HAND_VALUES;
      mirrored[to] = frame[from];
      for (let i = 1; i < HAND_VALUES; i++) {
        const isX = i === 1 || (i >= 3 && (i - 3) % 3 === 0);
        mirrored[to + i] = isX ? -frame[from + i] : frame[from + i];
      }
    }
    // Cuerpo y cara: x al revés y se cambian los puntos izquierdos por los derechos
    const poseStart = 2 * HAND_VALUES;
    for (let i = 0; i < POSE_POINTS.length; i++) mirrored[poseStart + i * 2] = -frame[poseStart + i * 2];
    swapPoints(frame, mirrored, POSE_PAIRS, poseStart);
    const faceStart = FACE_START + 1;
    for (let i = 0; i < FACE_POINTS.length; i++) mirrored[faceStart + i * 2] = -frame[faceStart + i * 2];
    swapPoints(frame, mirrored, FACE_PAIRS, faceStart);
  }
  return out;
}

/** Datos de una seña para el modelo: MODEL_FRAMES cuadros seguidos en una sola lista. */
export function toModelInput(frames) {
  const data = new Float32Array(MODEL_FRAMES * MODEL_FEATURES);
  const withVec = frames.filter((f) => f.vec);
  if (withVec.length === 0) return data;
  for (let i = 0; i < MODEL_FRAMES; i++) {
    const index = Math.round((i / (MODEL_FRAMES - 1)) * (withVec.length - 1));
    data.set(withVec[index].vec, i * MODEL_FEATURES);
  }
  return data;
}

/** Elige N cuadros repartidos a lo largo de la seña (para comparar señas de distinta duración). */
export function resample(frames, count) {
  if (frames.length === 0) return [];
  return Array.from({ length: count }, (_, i) => {
    const index = Math.round((i / Math.max(1, count - 1)) * (frames.length - 1));
    return frames[index].hands;
  });
}
