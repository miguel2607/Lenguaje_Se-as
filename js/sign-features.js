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
    if (!reference) return { hands: { Left: null, Right: null }, active: false };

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
    return { hands, active };
  };
}

/** Elige N cuadros repartidos a lo largo de la seña (para comparar señas de distinta duración). */
export function resample(frames, count) {
  if (frames.length === 0) return [];
  return Array.from({ length: count }, (_, i) => {
    const index = Math.round((i / Math.max(1, count - 1)) * (frames.length - 1));
    return frames[index].hands;
  });
}
