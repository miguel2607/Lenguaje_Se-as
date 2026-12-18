/* =========================================================
   Formato de una seña grabada

   Una seña es una lista de "cuadros" (frames). Cada cuadro guarda
   las posiciones de cuerpo, manos y cara en un momento dado.

   Para que una seña grabada con cualquier celular (cerca, lejos,
   a la izquierda…) se vea igual en el personaje, convertimos todo
   a un "espacio del personaje":
     - el origen (0,0) es el punto medio entre los hombros
     - 1 unidad = el ancho de hombros de quien grabó
     - y crece hacia abajo (como en las pantallas)
   ========================================================= */

// Índices de la malla facial de MediaPipe (478 puntos) que forman cada
// parte de la cara, ya ordenados como contornos cerrados.
// Nota: "left"/"right" son la izquierda/derecha DE LA PERSONA, no del espectador.
export const FACE_FEATURES = {
  oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
    152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
  leftEye: [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
  rightEye: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  leftBrow: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
  rightBrow: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  mouthOuter: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
  mouthInner: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
};

// De los 33 puntos de postura solo guardamos los 25 primeros (cabeza,
// brazos y cadera). Piernas y pies no se usan para señar.
export const POSE_POINT_COUNT = 25;

// Largo normal de los huesos del brazo, en anchos de hombro. El personaje
// 3D los usa para calcular la profundidad del codo y la mano.
export const DEFAULT_ARM = { upper: 0.74, fore: 0.68 };

// Cuadros por segundo que se guardan de cada seña
const STORED_FPS = 15;

// Nombres de los puntos de postura que usamos (numeración de MediaPipe)
export const POSE = {
  NOSE: 0,
  LEFT_EAR: 7, RIGHT_EAR: 8,
  LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13, RIGHT_ELBOW: 14,
  LEFT_WRIST: 15, RIGHT_WRIST: 16,
  LEFT_HIP: 23, RIGHT_HIP: 24,
};

/**
 * Toma los resultados de MediaPipe de un cuadro y los copia en un
 * formato simple: listas de puntos. La x se multiplica por la
 * proporción del video (ancho/alto) para que las distancias
 * horizontales y verticales usen la misma escala.
 * Cuerpo y manos guardan además la profundidad z ([x, y, z]), que usa
 * el personaje 3D; la cara solo [x, y].
 */
export function captureFrame(results, aspect, timeMs) {
  const toXY = (lm) => [lm.x * aspect, lm.y];
  // MediaPipe da z en la misma escala que x
  const toXYZ = (lm) => [lm.x * aspect, lm.y, (lm.z ?? 0) * aspect];
  let face = null;
  if (results.face.length) {
    face = {};
    for (const [name, indices] of Object.entries(FACE_FEATURES)) {
      face[name] = indices.map((i) => toXY(results.face[i]));
    }
  }
  return {
    t: timeMs,
    pose: results.pose.length ? results.pose.slice(0, POSE_POINT_COUNT).map(toXYZ) : null,
    hands: results.hands.map((hand, i) => ({
      side: results.handedness[i] ?? '',
      pts: hand.map(toXYZ),
    })),
    face,
  };
}

/**
 * Convierte los cuadros capturados en una seña lista para guardar:
 * recorta los momentos sin manos al inicio y al final, rellena
 * cuadros donde no se vio el cuerpo y pasa todo al espacio del personaje.
 */
export function buildSign(label, rawFrames) {
  const withPose = rawFrames.filter((f) => f.pose);
  if (withPose.length < rawFrames.length * 0.5 || withPose.length === 0) {
    throw new Error('No se vio bien tu cuerpo durante la grabación. ' +
      'Aléjate un poco para que se vean tus hombros y vuelve a grabar.');
  }

  // Recortar inicio y fin sin manos (dejando un pequeño margen)
  let first = rawFrames.findIndex((f) => f.hands.length > 0);
  let last = rawFrames.findLastIndex((f) => f.hands.length > 0);
  if (first === -1) {
    throw new Error('No se detectaron tus manos durante la grabación. ' +
      'Asegúrate de que estén dentro de la imagen y con buena luz.');
  }
  first = Math.max(0, first - 2);
  last = Math.min(rawFrames.length - 1, last + 2);

  // Guardar como máximo STORED_FPS cuadros por segundo: al reproducir se
  // mezclan cuadros vecinos, así que se ve fluido y el archivo pesa menos.
  const minGap = 1000 / STORED_FPS - 5;
  const frames = [];
  for (let i = first; i <= last; i++) {
    const f = rawFrames[i];
    if (frames.length === 0 || i === last || f.t - frames.at(-1).t >= minGap) frames.push(f);
  }

  // Rellenar huecos: si en un cuadro no se vio el cuerpo o la cara,
  // usamos el último valor conocido (y el primero conocido al inicio).
  for (const key of ['pose', 'face']) {
    let lastKnown = frames.find((f) => f[key])?.[key] ?? null;
    for (const f of frames) {
      if (f[key]) lastKnown = f[key];
      else f[key] = lastKnown;
    }
  }

  // Referencia: promedio de la posición y el ancho de los hombros
  let cx = 0, cy = 0, width = 0;
  for (const f of frames) {
    const l = f.pose[POSE.LEFT_SHOULDER];
    const r = f.pose[POSE.RIGHT_SHOULDER];
    cx += (l[0] + r[0]) / 2;
    cy += (l[1] + r[1]) / 2;
    width += Math.hypot(l[0] - r[0], l[1] - r[1]);
  }
  cx /= frames.length; cy /= frames.length; width /= frames.length;

  // Redondeamos a 3 decimales para que el archivo pese menos
  const round = (n) => Math.round(n * 1000) / 1000;
  // Profundidad: en MediaPipe un z MENOR es más cerca de la cámara; en el
  // personaje usamos z POSITIVO = hacia la cámara, por eso se invierte.
  // zRef es el punto de referencia (hombros para el cuerpo, muñeca para la mano).
  const toCharacter = ([x, y, z], zRef = 0) => (z === undefined
    ? [round((x - cx) / width), round((y - cy) / width)]
    : [round((x - cx) / width), round((y - cy) / width), round(-(z - zRef) / width)]);

  const t0 = frames[0].t;
  const converted = frames.map((f) => {
    const ls = f.pose[POSE.LEFT_SHOULDER];
    const rs = f.pose[POSE.RIGHT_SHOULDER];
    const shoulderZ = ((ls[2] ?? 0) + (rs[2] ?? 0)) / 2;
    return {
    t: Math.round(f.t - t0),
    pose: f.pose.map((p) => toCharacter(p, shoulderZ)),
    hands: f.hands.map((h) => ({ side: h.side, pts: h.pts.map((p) => toCharacter(p, h.pts[0][2] ?? 0)) })),
    face: f.face
      ? Object.fromEntries(Object.entries(f.face).map(([k, pts]) => [k, pts.map(toCharacter)]))
      : null,
    };
  });

  return {
    version: 2, // versión 2: cuerpo y manos con profundidad z
    label,
    duration: converted.at(-1).t,
    createdAt: new Date().toISOString(),
    frames: converted,
  };
}

// ---------- Formato compacto para guardar ----------
// En memoria cada punto es [0.123, -0.456] o [0.123, -0.456, 0.05].
// Para guardar usamos enteros en una lista plana. Desde la versión 2 el
// primer número dice cuántos valores tiene cada punto (2 o 3):
// [3, 123, -456, 50, ...]. La versión 1 no lo tenía (siempre 2).

const PACK_SCALE = 1000;

function packPoints(points) {
  const dims = points[0]?.length ?? 2;
  return [dims, ...points.flatMap((p) => p.map((v) => Math.round(v * PACK_SCALE)))];
}

function makeUnpacker(version) {
  return (flat) => {
    const dims = version >= 2 ? flat[0] : 2;
    const start = version >= 2 ? 1 : 0;
    const points = [];
    for (let i = start; i < flat.length; i += dims) {
      points.push(flat.slice(i, i + dims).map((v) => v / PACK_SCALE));
    }
    return points;
  };
}

/** Aplica una función a todas las listas de puntos de un cuadro. */
function mapFramePoints(frame, fn) {
  return {
    t: frame.t,
    pose: frame.pose ? fn(frame.pose) : null,
    hands: frame.hands.map((h) => ({ side: h.side, pts: fn(h.pts) })),
    face: frame.face
      ? Object.fromEntries(Object.entries(frame.face).map(([k, pts]) => [k, fn(pts)]))
      : null,
  };
}

/** Seña → formato compacto (para localStorage y archivos exportados). */
export function packSign(sign) {
  if (sign.packed) return sign;
  // Al empaquetar siempre se escribe el formato nuevo (con el número de
  // valores por punto), así que la versión pasa a ser al menos 2
  return {
    ...sign,
    version: Math.max(2, sign.version ?? 1),
    packed: true,
    frames: sign.frames.map((f) => mapFramePoints(f, packPoints)),
  };
}

/** Formato compacto → seña lista para usar. */
export function unpackSign(sign) {
  if (!sign?.packed) return sign;
  const { packed, ...rest } = sign;
  const unpackPoints = makeUnpacker(sign.version ?? 1);
  return { ...rest, frames: sign.frames.map((f) => mapFramePoints(f, unpackPoints)) };
}

/** Revisa que un objeto tenga la forma de una seña válida (al importar archivos). */
export function isValidSign(sign) {
  return Boolean(sign && Array.isArray(sign.frames) && sign.frames.length > 0 &&
    sign.frames.every((f) => typeof f.t === 'number' && Array.isArray(f.hands)));
}
