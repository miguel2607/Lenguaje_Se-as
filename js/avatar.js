/* =========================================================
   Personaje 2D

   Dibuja en un canvas un personaje caricaturesco a partir de un
   "cuadro" de una seña (ver sign-format.js). Como el personaje usa
   las mismas posiciones que capturó MediaPipe, sus manos, brazos,
   cara y boca se mueven igual que los de la persona que grabó.

   Sin espejo: el personaje se ve como una persona que está frente a
   ti. Si quien grabó usó la mano derecha, el personaje la mueve al
   lado izquierdo de la pantalla, igual que en una conversación real.
   ========================================================= */

import { POSE, POSE_POINT_COUNT } from './sign-format.js';

// Colores del personaje: camisa con los colores de Mocawa Resort
// (morado ciruela con cuello dorado), igual que el resto de la app.
const PALETTE = {
  background: ['#f3e8f1', '#faf7fb'],
  skin: '#f2b48c',
  skinShadow: '#c98a63',
  hair: '#3b2416',
  shirt: '#7b3f6e',       // morado Mocawa
  shirtShadow: '#5e2f54', // morado más oscuro (interior del cuello)
  eyeWhite: '#ffffff',
  pupil: '#1f2937',
  lips: '#c8645a',
  mouthInside: '#5b1d1d',
  cardBg: '#7b3f6e',
  cardText: '#f8fafc',
  nail: '#f8d3bd',
};

// Conexiones de los dedos (índices de los 21 puntos de la mano)
// Orden de dibujo: meñique, anular, medio, índice y al final el pulgar
const FINGER_DRAW_ORDER = [[17, 18, 19, 20], [13, 14, 15, 16], [9, 10, 11, 12], [5, 6, 7, 8], [1, 2, 3, 4]];
const PALM = [0, 1, 5, 9, 13, 17];

// Cuánto se agranda la cabeza respecto al tamaño real (1 = tamaño real)
const HEAD_SCALE = 1.12;

// ---------- Cuadro de reposo (brazos abajo) ----------

function makeIdlePose() {
  // Arreglo de 25 puntos; los que no usamos quedan en la nariz
  const pose = Array.from({ length: POSE_POINT_COUNT }, () => [0, -0.68]);
  const set = (i, x, y) => { pose[i] = [x, y]; };
  // En la imagen, el hombro izquierdo de la persona queda a la DERECHA (x positiva)
  set(POSE.NOSE, 0, -0.68);
  set(POSE.LEFT_EAR, 0.2, -0.73); set(POSE.RIGHT_EAR, -0.2, -0.73);
  set(POSE.LEFT_SHOULDER, 0.5, 0); set(POSE.RIGHT_SHOULDER, -0.5, 0);
  set(POSE.LEFT_ELBOW, 0.62, 0.72); set(POSE.RIGHT_ELBOW, -0.62, 0.72);
  set(POSE.LEFT_WRIST, 0.58, 1.38); set(POSE.RIGHT_WRIST, -0.58, 1.38);
  set(POSE.LEFT_HIP, 0.36, 1.9); set(POSE.RIGHT_HIP, -0.36, 1.9);
  return pose;
}

export const IDLE_FRAME = Object.freeze({ t: 0, pose: makeIdlePose(), hands: [], face: null });

// ---------- Cara por defecto (cuando no hay datos de cara) ----------

function ellipsePoints(cx, cy, rx, ry, count) {
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (i / count) * Math.PI * 2;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
}

/** Cara sencilla y amable centrada respecto a la nariz. */
function makeDefaultFace(nose) {
  const [nx, ny] = nose;
  // Cada parte tiene la misma cantidad de puntos que la cara grabada
  // (ver FACE_FEATURES), para poder mezclarlas punto a punto.
  const brow = (side) => ellipsePoints(nx + side * 0.085, ny - 0.14, 0.045, 0.012, 10);
  return {
    oval: ellipsePoints(nx, ny - 0.04, 0.2, 0.27, 36),
    leftEye: ellipsePoints(nx + 0.08, ny - 0.07, 0.036, 0.02, 16),
    rightEye: ellipsePoints(nx - 0.08, ny - 0.07, 0.036, 0.02, 16),
    leftBrow: brow(1),
    rightBrow: brow(-1),
    mouthOuter: ellipsePoints(nx, ny + 0.1, 0.06, 0.02, 20),
    mouthInner: ellipsePoints(nx, ny + 0.1, 0.05, 0.004, 20),
  };
}

// ---------- Mezcla entre dos cuadros (para movimientos suaves) ----------

// Mezcla dos listas de puntos; funciona con [x, y] y con [x, y, z]
function lerpPoints(a, b, t) {
  return a.map((p, i) => p.map((v, d) => v + ((b[i][d] ?? v) - v) * t));
}

/** Calcula un cuadro intermedio entre a y b (t=0 → a, t=1 → b). */
export function lerpFrame(a, b, t) {
  const pose = a.pose && b.pose ? lerpPoints(a.pose, b.pose, t) : (b.pose ?? a.pose);

  let face = null;
  if (a.face || b.face) {
    // Si a un cuadro le falta la cara, usamos la cara por defecto para que la transición sea suave
    const faceA = a.face ?? makeDefaultFace((a.pose ?? IDLE_FRAME.pose)[POSE.NOSE]);
    const faceB = b.face ?? makeDefaultFace((b.pose ?? IDLE_FRAME.pose)[POSE.NOSE]);
    face = {};
    for (const key of Object.keys(faceB)) face[key] = lerpPoints(faceA[key], faceB[key], t);
  }

  // Las manos se emparejan por lado (izquierda/derecha). Si una mano solo
  // existe en uno de los dos cuadros, la hacemos salir/llegar desde la
  // muñeca del otro cuadro, en vez de aparecer de golpe.
  const hands = [];
  for (const side of ['Left', 'Right']) {
    const ha = a.hands.find((h) => h.side === side);
    const hb = b.hands.find((h) => h.side === side);
    if (ha && hb) {
      hands.push({ side, pts: lerpPoints(ha.pts, hb.pts, t) });
    } else if (hb) {
      const from = moveHandTo(hb.pts, wristOf(a, side));
      hands.push({ side, pts: from ? lerpPoints(from, hb.pts, t) : hb.pts });
    } else if (ha && t < 1) {
      const to = moveHandTo(ha.pts, wristOf(b, side));
      if (to) hands.push({ side, pts: lerpPoints(ha.pts, to, t) });
      else if (t < 0.5) hands.push(ha);
    }
  }
  // Manos sin lado conocido (señas antiguas): se usan tal cual
  for (const h of b.hands) if (h.side !== 'Left' && h.side !== 'Right') hands.push(h);
  // Largo de los brazos de la seña (lo usa el personaje 3D)
  const armLengths = b.armLengths ?? a.armLengths;
  return { pose, hands, face, armLengths };
}

/** Muñeca (punto de postura) de un lado, o null si no hay postura. */
function wristOf(frame, side) {
  const pose = frame.pose;
  if (!pose) return null;
  return pose[side === 'Left' ? POSE.LEFT_WRIST : POSE.RIGHT_WRIST];
}

/** Traslada una mano completa para que su muñeca quede en "wrist". */
function moveHandTo(pts, wrist) {
  if (!wrist) return null;
  const dx = wrist[0] - pts[0][0];
  const dy = wrist[1] - pts[0][1];
  return pts.map(([x, y, ...rest]) => [x + dx, y + dy, ...rest]);
}

// ---------- Utilidades de dibujo ----------

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function centerOf(points) {
  let x = 0, y = 0;
  for (const p of points) { x += p[0]; y += p[1]; }
  return [x / points.length, y / points.length];
}

function boundsOf(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/**
 * Rellena una "extremidad": un tubo que va de a (radio ra) a b (radio rb)
 * con extremos redondeados. Sirve para brazos, cuello y dedos.
 */
function fillLimb(ctx, a, b, ra, rb) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  ctx.beginPath();
  ctx.moveTo(a[0] + nx * ra, a[1] + ny * ra);
  ctx.lineTo(b[0] + nx * rb, b[1] + ny * rb);
  ctx.lineTo(b[0] - nx * rb, b[1] - ny * rb);
  ctx.lineTo(a[0] - nx * ra, a[1] - ny * ra);
  ctx.closePath();
  ctx.fill();
  for (const [p, radius] of [[a, ra], [b, rb]]) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Mano relajada (colgando, dedos un poco doblados) siguiendo la dirección
 * del antebrazo. Se usa cuando no hay datos de la mano.
 */
export function relaxedHand(elbow, wrist, S, bodyCenterX) {
  const len = dist(elbow, wrist) || 1;
  const d = [(wrist[0] - elbow[0]) / len, (wrist[1] - elbow[1]) / len]; // hacia los dedos
  let n = [-d[1], d[0]];
  if (n[0] * (bodyCenterX - wrist[0]) < 0) n = [-n[0], -n[1]]; // pulgar hacia el cuerpo
  const L = S * 0.24;
  const at = (along, across) => [wrist[0] + (d[0] * along + n[0] * across) * L, wrist[1] + (d[1] * along + n[1] * across) * L];
  const pts = [at(0, 0)];
  pts.push(at(0.2, 0.18), at(0.42, 0.3), at(0.6, 0.33), at(0.74, 0.32)); // pulgar
  for (const across of [0.16, 0.05, -0.06, -0.16]) {
    const scale = across === -0.16 ? 0.8 : 1;
    pts.push(at(0.92, across), at(1.22 * scale + 0.02, across * 1.05), at(1.38 * scale + 0.04, across * 1.0), at(1.5 * scale + 0.04, across * 0.9));
  }
  return pts;
}

/** Traza un contorno cerrado suavizado (curvas entre puntos medios). */
function smoothClosedPath(ctx, pts) {
  const n = pts.length;
  ctx.beginPath();
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(pts[n - 1], pts[0]);
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < n; i++) {
    const m = mid(pts[i], pts[(i + 1) % n]);
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
  }
  ctx.closePath();
}

// ---------- El personaje ----------

export class Avatar {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.lastFrame = IDLE_FRAME;
    this.lastOptions = {};
    // Redibujar cuando cambie el tamaño del canvas (girar el celular, etc.)
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  /** Ajusta la resolución interna del canvas a su tamaño en pantalla. */
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.draw(this.lastFrame, this.lastOptions);
  }

  /**
   * Dibuja un cuadro.
   * options.card: texto grande en una tarjeta (para letras aún no grabadas)
   */
  draw(frame, options = {}) {
    this.lastFrame = frame;
    this.lastOptions = options;
    if (!this.width) return;

    const { ctx, width: W, height: H } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Escala: cuántos píxeles mide "un ancho de hombros"
    const S = Math.min(W * 0.3, H * 0.22);
    const ox = W / 2;
    const oy = H * 0.52;
    const P = ([x, y]) => [ox + x * S, oy + y * S]; // espacio del personaje → píxeles

    // Fondo
    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, PALETTE.background[0]);
    gradient.addColorStop(1, PALETTE.background[1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    const pose = (frame.pose ?? IDLE_FRAME.pose).map(P);
    const nose = pose[POSE.NOSE];
    const faceData = frame.face ?? makeDefaultFace((frame.pose ?? IDLE_FRAME.pose)[POSE.NOSE]);
    // La cabeza se dibuja un poco más grande (estilo caricatura), creciendo
    // desde la nariz para que las señas cerca de la cara sigan en su lugar.
    const scaleFromNose = ([x, y]) => [nose[0] + (x - nose[0]) * HEAD_SCALE, nose[1] + (y - nose[1]) * HEAD_SCALE];
    const face = Object.fromEntries(Object.entries(faceData).map(([k, pts]) => [k, pts.map(P).map(scaleFromNose)]));
    const hands = frame.hands.map((h) => ({ side: h.side, pts: h.pts.map(P) }));

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    this.drawTorso(pose, S);
    this.drawHead(face, pose, nose, S);
    this.drawArmsAndHands(pose, hands, S);
    if (options.card) this.drawCard(options.card, W);
  }

  drawTorso(pose, S) {
    const { ctx } = this;
    const ls = pose[POSE.LEFT_SHOULDER], rs = pose[POSE.RIGHT_SHOULDER];
    const nose = pose[POSE.NOSE];
    const bottom = this.height + S; // la camiseta continúa más allá del borde inferior
    const mid = [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2];

    // Ejes del torso: "v" va de un hombro al otro y "u" apunta hacia arriba.
    // Así el torso se inclina si la persona inclinó los hombros.
    const width = dist(ls, rs) || S;
    const v = [(ls[0] - rs[0]) / width, (ls[1] - rs[1]) / width];
    const u = [v[1], -v[0]];
    // pt(a, b): punto a "a" anchos de hombro hacia el lado y "b" hacia arriba
    const pt = (a, b) => [mid[0] + (v[0] * a + u[0] * b) * width, mid[1] + (v[1] * a + u[1] * b) * width];

    // Cuello (con una sombra bajo la barbilla)
    const neckTop = [nose[0], nose[1] + S * 0.2];
    ctx.fillStyle = PALETTE.skin;
    fillLimb(ctx, pt(0, 0.05), neckTop, S * 0.13, S * 0.12);
    ctx.fillStyle = PALETTE.skinShadow;
    ctx.beginPath();
    ctx.ellipse(neckTop[0], neckTop[1] + S * 0.04, S * 0.12, S * 0.06, 0, 0, Math.PI * 2);
    ctx.fill();

    // Camiseta: hombros redondeados que bajan desde el cuello, costados rectos
    const sideR = pt(-0.5, -0.45);
    const sideL = pt(0.5, -0.45);
    ctx.beginPath();
    ctx.moveTo(...pt(-0.15, 0.15));
    ctx.quadraticCurveTo(...pt(-0.4, 0.1), ...pt(-0.53, -0.03));
    ctx.quadraticCurveTo(...pt(-0.6, -0.22), ...sideR);
    ctx.lineTo(sideR[0] + S * 0.04, bottom);
    ctx.lineTo(sideL[0] - S * 0.04, bottom);
    ctx.lineTo(...sideL);
    ctx.quadraticCurveTo(...pt(0.6, -0.22), ...pt(0.53, -0.03));
    ctx.quadraticCurveTo(...pt(0.4, 0.1), ...pt(0.15, 0.15));
    ctx.closePath();
    ctx.fillStyle = PALETTE.shirt;
    ctx.fill();
    ctx.strokeStyle = PALETTE.shirtShadow;
    ctx.lineWidth = Math.max(1.5, S * 0.015);
    ctx.stroke();

    // Cuello de la camiseta (interior un poco más oscuro)
    const collar = pt(0, 0.13);
    const angle = Math.atan2(v[1], v[0]);
    ctx.fillStyle = PALETTE.shirtShadow;
    ctx.beginPath();
    ctx.ellipse(collar[0], collar[1], S * 0.15, S * 0.09, angle, 0, Math.PI);
    ctx.fill();
  }

  drawHead(face, pose, nose, S) {
    const { ctx } = this;
    const b = boundsOf(face.oval);
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    const [cx] = centerOf(face.oval);

    // Pelo de fondo (detrás de la cabeza)
    ctx.fillStyle = PALETTE.hair;
    ctx.beginPath();
    ctx.ellipse(cx, b.minY + h * 0.36, w * 0.58, h * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();

    // Orejas
    ctx.fillStyle = PALETTE.skinShadow;
    for (const x of [b.minX, b.maxX]) {
      ctx.beginPath();
      ctx.ellipse(x, b.minY + h * 0.5, w * 0.08, h * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cara
    ctx.fillStyle = PALETTE.skin;
    smoothClosedPath(ctx, face.oval);
    ctx.fill();

    // Flequillo: pelo recortado dentro de la cara, en la parte de arriba
    ctx.save();
    smoothClosedPath(ctx, face.oval);
    ctx.clip();
    ctx.fillStyle = PALETTE.hair;
    ctx.beginPath();
    ctx.ellipse(cx, b.minY, w * 0.6, h * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Ojos: blanco + pupila recortada dentro del ojo (si el ojo se
    // cierra en la grabación, el personaje también parpadea)
    for (const eye of [face.leftEye, face.rightEye]) {
      const eb = boundsOf(eye);
      const [ex, ey] = centerOf(eye);
      ctx.fillStyle = PALETTE.eyeWhite;
      smoothClosedPath(ctx, eye);
      ctx.fill();
      ctx.save();
      smoothClosedPath(ctx, eye);
      ctx.clip();
      ctx.fillStyle = PALETTE.pupil;
      ctx.beginPath();
      ctx.arc(ex, ey, (eb.maxX - eb.minX) * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Cejas
    ctx.fillStyle = PALETTE.hair;
    ctx.strokeStyle = PALETTE.hair;
    ctx.lineWidth = Math.max(1.5, S * 0.012);
    for (const brow of [face.leftBrow, face.rightBrow]) {
      smoothClosedPath(ctx, brow);
      ctx.fill();
      ctx.stroke();
    }

    // Nariz (un pequeño trazo)
    ctx.strokeStyle = PALETTE.skinShadow;
    ctx.lineWidth = Math.max(1.5, S * 0.015);
    ctx.beginPath();
    ctx.arc(nose[0], nose[1], S * 0.025, 0.2 * Math.PI, 0.8 * Math.PI);
    ctx.stroke();

    // Boca: labios y, si está abierta, el interior oscuro
    ctx.fillStyle = PALETTE.lips;
    smoothClosedPath(ctx, face.mouthOuter);
    ctx.fill();
    ctx.fillStyle = PALETTE.mouthInside;
    smoothClosedPath(ctx, face.mouthInner);
    ctx.fill();
  }

  drawArmsAndHands(pose, hands, S) {
    const arms = [
      { side: 'Left', shoulder: pose[POSE.LEFT_SHOULDER], elbow: pose[POSE.LEFT_ELBOW], wrist: pose[POSE.LEFT_WRIST], hand: null },
      { side: 'Right', shoulder: pose[POSE.RIGHT_SHOULDER], elbow: pose[POSE.RIGHT_ELBOW], wrist: pose[POSE.RIGHT_WRIST], hand: null },
    ];

    // Unir cada mano con el brazo cuya muñeca esté más cerca
    if (hands.length === 1) {
      const h = hands[0];
      const nearest = dist(h.pts[0], arms[0].wrist) < dist(h.pts[0], arms[1].wrist) ? 0 : 1;
      arms[nearest].hand = h;
    } else if (hands.length >= 2) {
      const [h0, h1] = hands;
      const straight = dist(h0.pts[0], arms[0].wrist) + dist(h1.pts[0], arms[1].wrist);
      const crossed = dist(h0.pts[0], arms[1].wrist) + dist(h1.pts[0], arms[0].wrist);
      if (straight <= crossed) { arms[0].hand = h0; arms[1].hand = h1; }
      else { arms[0].hand = h1; arms[1].hand = h0; }
    }

    // Primero el brazo cuya mano está más abajo: así la mano que hace la
    // seña (normalmente la más alta) queda por delante.
    const bodyCenterX = (arms[0].shoulder[0] + arms[1].shoulder[0]) / 2;
    for (const arm of arms) arm.bodyCenterX = bodyCenterX;
    const handY = (arm) => (arm.hand ? arm.hand.pts[0][1] : arm.wrist[1]);
    arms.sort((a, b) => handY(b) - handY(a));
    for (const arm of arms) this.drawArm(arm, S);
  }

  /** Brazo con volumen: hombro → codo → muñeca, manga corta y mano. */
  drawArm({ shoulder, elbow, wrist, hand, bodyCenterX }, S) {
    const { ctx } = this;
    const end = hand ? hand.pts[0] : wrist;
    const outline = Math.max(1.5, S * 0.018);
    const rShoulder = S * 0.11;
    const rElbow = S * 0.09;
    const rWrist = S * 0.065;

    // 1) Borde oscuro y 2) piel encima: el brazo se ve como una sola pieza
    for (const [color, extra] of [[PALETTE.skinShadow, outline], [PALETTE.skin, 0]]) {
      ctx.fillStyle = color;
      fillLimb(ctx, shoulder, elbow, rShoulder + extra, rElbow + extra);
      fillLimb(ctx, elbow, end, rElbow + extra, rWrist + extra);
    }

    // 3) Manga corta de la camiseta (cubre la mitad del brazo)
    const sleeveEnd = [shoulder[0] + (elbow[0] - shoulder[0]) * 0.5, shoulder[1] + (elbow[1] - shoulder[1]) * 0.5];
    for (const [color, extra] of [[PALETTE.shirtShadow, outline], [PALETTE.shirt, 0]]) {
      ctx.fillStyle = color;
      fillLimb(ctx, shoulder, sleeveEnd, rShoulder * 1.25 + extra, rShoulder * 1.15 + extra);
    }

    // Si no hay datos de esa mano, dibujamos una mano relajada
    this.drawHand(hand ? hand.pts : relaxedHand(elbow, wrist, S, bodyCenterX));
  }

  /**
   * Mano detallada: palma y cada dedo por separado, con su propio borde,
   * para que se distinga bien la forma de la mano (clave en la LSC).
   * Los dedos se dibujan del meñique al índice y el pulgar al final.
   */
  drawHand(pts) {
    const { ctx } = this;
    const size = dist(pts[0], pts[9]) || 1; // muñeca → base del dedo medio
    const r = size * 0.115;                  // radio de un dedo
    const outline = Math.max(1.2, size * 0.035);

    // Palma: polígono con esquinas redondeadas (trazo grueso)
    const tracePalm = () => {
      ctx.beginPath();
      PALM.forEach((i, k) => (k === 0 ? ctx.moveTo(...pts[i]) : ctx.lineTo(...pts[i])));
      ctx.closePath();
    };
    ctx.lineJoin = 'round';
    ctx.strokeStyle = PALETTE.skinShadow;
    ctx.lineWidth = r * 2 + outline * 2;
    tracePalm();
    ctx.stroke();
    ctx.fillStyle = PALETTE.skin;
    ctx.strokeStyle = PALETTE.skin;
    ctx.lineWidth = r * 2;
    tracePalm();
    ctx.fill();
    ctx.stroke();

    // Dedos: cada uno se afina hacia la punta
    for (const finger of FINGER_DRAW_ORDER) {
      const isThumb = finger[0] === 1;
      const radii = isThumb ? [1.4, 1.15, 1.0, 0.85] : [1.0, 0.92, 0.85, 0.78];
      for (const [color, extra] of [[PALETTE.skinShadow, outline], [PALETTE.skin, 0]]) {
        ctx.fillStyle = color;
        for (let k = 0; k < finger.length - 1; k++) {
          fillLimb(ctx, pts[finger[k]], pts[finger[k + 1]], r * radii[k] + extra, r * radii[k + 1] + extra);
        }
      }
      // Uña: un pequeño óvalo más claro en la punta
      const tip = pts[finger[finger.length - 1]];
      const prev = pts[finger[finger.length - 2]];
      ctx.fillStyle = PALETTE.nail;
      ctx.beginPath();
      ctx.ellipse(
        tip[0] + (prev[0] - tip[0]) * 0.25, tip[1] + (prev[1] - tip[1]) * 0.25,
        r * 0.42, r * 0.55, Math.atan2(tip[1] - prev[1], tip[0] - prev[0]) + Math.PI / 2, 0, Math.PI * 2,
      );
      ctx.fill();
    }
  }

  /** Tarjeta con una letra (deletreo de letras que aún no tienen seña grabada). */
  drawCard(text, W) {
    const { ctx } = this;
    const size = Math.min(W * 0.26, 110);
    const x = W - size - 12;
    const y = 12;
    ctx.fillStyle = PALETTE.cardBg;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, 16);
    ctx.fill();
    ctx.fillStyle = PALETTE.cardText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${size * (text.length > 1 ? 0.42 : 0.6)}px system-ui, sans-serif`;
    ctx.fillText(text.toUpperCase(), x + size / 2, y + size / 2 + 2);
  }
}
