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
  shirtTrim: '#f5b305',   // dorado Mocawa (borde del cuello)
  eyeWhite: '#ffffff',
  pupil: '#1f2937',
  lips: '#c8645a',
  mouthInside: '#5b1d1d',
  cardBg: '#7b3f6e',
  cardText: '#f8fafc',
};

// Conexiones de los dedos (índices de los 21 puntos de la mano)
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM = [0, 1, 5, 9, 13, 17];

// ---------- Cuadro de reposo (brazos abajo) ----------

function makeIdlePose() {
  // Arreglo de 25 puntos; los que no usamos quedan en la nariz
  const pose = Array.from({ length: POSE_POINT_COUNT }, () => [0, -0.75]);
  const set = (i, x, y) => { pose[i] = [x, y]; };
  // En la imagen, el hombro izquierdo de la persona queda a la DERECHA (x positiva)
  set(POSE.NOSE, 0, -0.75);
  set(POSE.LEFT_EAR, 0.2, -0.8); set(POSE.RIGHT_EAR, -0.2, -0.8);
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

function lerpPoints(a, b, t) {
  return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t]);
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

  // Las manos se emparejan por lado (izquierda/derecha)
  const hands = b.hands.map((hb) => {
    const ha = a.hands.find((h) => h.side === hb.side);
    return ha ? { side: hb.side, pts: lerpPoints(ha.pts, hb.pts, t) } : hb;
  });
  if (t < 0.5) {
    // Manos que existían en "a" pero no en "b": se mantienen hasta la mitad
    for (const ha of a.hands) if (!hands.some((h) => h.side === ha.side)) hands.push(ha);
  }
  return { pose, hands, face };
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
    const face = Object.fromEntries(Object.entries(faceData).map(([k, pts]) => [k, pts.map(P)]));
    const hands = frame.hands.map((h) => ({ side: h.side, pts: h.pts.map(P) }));

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    this.drawTorso(pose, S, H);
    this.drawHead(face, pose, nose, S);
    this.drawArmsAndHands(pose, hands, S);
    if (options.card) this.drawCard(options.card, W);
  }

  drawTorso(pose, S, H) {
    const { ctx } = this;
    const ls = pose[POSE.LEFT_SHOULDER], rs = pose[POSE.RIGHT_SHOULDER];
    const lh = pose[POSE.LEFT_HIP], rh = pose[POSE.RIGHT_HIP];
    const bottom = H + S; // la camiseta continúa más allá del borde inferior

    // Cuello
    const neckBase = [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2];
    ctx.strokeStyle = PALETTE.skinShadow;
    ctx.lineWidth = S * 0.2;
    ctx.beginPath();
    ctx.moveTo(neckBase[0], neckBase[1]);
    ctx.lineTo(pose[POSE.NOSE][0], pose[POSE.NOSE][1] + S * 0.15);
    ctx.stroke();

    // Camiseta: polígono hombros → caderas → borde inferior, con
    // un trazo grueso del mismo color para redondear los hombros
    ctx.fillStyle = PALETTE.shirt;
    ctx.strokeStyle = PALETTE.shirt;
    ctx.lineWidth = S * 0.24;
    ctx.beginPath();
    ctx.moveTo(rs[0], rs[1]);
    ctx.lineTo(ls[0], ls[1]);
    ctx.lineTo(lh[0] + S * 0.12, lh[1]);
    ctx.lineTo(lh[0] + S * 0.14, bottom);
    ctx.lineTo(rh[0] - S * 0.14, bottom);
    ctx.lineTo(rh[0] - S * 0.12, rh[1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cuello de la camiseta (interior oscuro con borde dorado)
    ctx.fillStyle = PALETTE.shirtShadow;
    ctx.strokeStyle = PALETTE.shirtTrim;
    ctx.lineWidth = Math.max(2, S * 0.035);
    ctx.beginPath();
    ctx.ellipse(neckBase[0], neckBase[1] - S * 0.06, S * 0.13, S * 0.07, 0, 0, Math.PI);
    ctx.fill();
    ctx.stroke();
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
      { side: 'Left', shoulder: pose[POSE.LEFT_SHOULDER], elbow: pose[POSE.LEFT_ELBOW], wrist: pose[POSE.LEFT_WRIST] },
      { side: 'Right', shoulder: pose[POSE.RIGHT_SHOULDER], elbow: pose[POSE.RIGHT_ELBOW], wrist: pose[POSE.RIGHT_WRIST] },
    ];

    // Unir cada mano con el brazo cuya muñeca esté más cerca
    for (const arm of arms) arm.hand = null;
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

    for (const arm of arms) this.drawArm(arm, S);
  }

  drawArm({ shoulder, elbow, wrist, hand }, S) {
    const { ctx } = this;
    const handWrist = hand ? hand.pts[0] : wrist;

    // Brazo (manga) del hombro al codo
    ctx.strokeStyle = PALETTE.shirt;
    ctx.lineWidth = S * 0.2;
    ctx.beginPath();
    ctx.moveTo(shoulder[0], shoulder[1]);
    ctx.lineTo(elbow[0], elbow[1]);
    ctx.stroke();

    // Antebrazo (piel) del codo a la muñeca, con borde
    for (const [color, width] of [[PALETTE.skinShadow, S * 0.16], [PALETTE.skin, S * 0.12]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(elbow[0], elbow[1]);
      ctx.lineTo(handWrist[0], handWrist[1]);
      ctx.stroke();
    }

    if (hand) {
      this.drawHand(hand.pts);
    } else {
      // Mano no detectada: un puño sencillo
      ctx.fillStyle = PALETTE.skin;
      ctx.strokeStyle = PALETTE.skinShadow;
      ctx.lineWidth = Math.max(1.5, S * 0.02);
      ctx.beginPath();
      ctx.arc(wrist[0], wrist[1] + S * 0.05, S * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  /** Mano completa: palma + 5 dedos, con borde oscuro. */
  drawHand(pts) {
    const { ctx } = this;
    const size = dist(pts[0], pts[9]); // muñeca → base del dedo medio
    const fingerWidth = Math.max(3, size * 0.2);
    const outline = Math.max(1.5, size * 0.05);

    const tracePalm = () => {
      ctx.beginPath();
      PALM.forEach((i, k) => (k === 0 ? ctx.moveTo(...pts[i]) : ctx.lineTo(...pts[i])));
      ctx.closePath();
    };
    const traceFingers = () => {
      ctx.beginPath();
      for (const finger of FINGERS) {
        // Cada dedo empieza en su base de la palma (el pulgar en la muñeca)
        const base = finger[0] === 1 ? pts[0] : pts[finger[0]];
        ctx.moveTo(...base);
        for (const i of finger) ctx.lineTo(...pts[i]);
      }
    };

    // 1) Borde: todo un poco más grueso y oscuro
    ctx.strokeStyle = PALETTE.skinShadow;
    ctx.lineWidth = fingerWidth + outline * 2;
    traceFingers();
    ctx.stroke();
    ctx.lineWidth = outline * 2 + fingerWidth * 0.5;
    tracePalm();
    ctx.stroke();

    // 2) Relleno color piel encima
    ctx.fillStyle = PALETTE.skin;
    ctx.strokeStyle = PALETTE.skin;
    ctx.lineWidth = fingerWidth * 0.5;
    tracePalm();
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = fingerWidth;
    traceFingers();
    ctx.stroke();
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
