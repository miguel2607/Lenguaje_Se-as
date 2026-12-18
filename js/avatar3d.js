/* =========================================================
   Personaje 3D (Three.js)

   Misma idea que el personaje 2D (avatar.js), pero con volumen:
   - Cuerpo hecho con formas suaves: torso redondeado, brazos y dedos
     como tubos, articulaciones y cabeza como esferas, con luces.
   - Camisa morada con el logo de Mocawa impreso en el pecho.
   - Profundidad: con el largo de cada hueso (brazo, antebrazo) se
     calcula qué tan adelante están el codo y la mano. Las señas
     nuevas guardan además la profundidad real de los dedos (z).
   - Cara expresiva: ojos que parpadean, cejas que suben o bajan,
     boca que se abre y cabeza que gira, tomados de la grabación.

   Coordenadas: el "espacio del personaje" de sign-format.js tiene la
   y hacia ABAJO; en 3D la y va hacia ARRIBA, por eso se invierte.
   ========================================================= */

import { POSE, DEFAULT_ARM } from './sign-format.js';
import { IDLE_FRAME, relaxedHand } from './avatar.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js';
const LOGO_URL = 'assets/mocawa-logo.png';

const COLORS = {
  skin: 0xf2b48c,
  hair: 0x3b2416,
  shirt: '#7b3f6e',   // morado Mocawa
  eyeWhite: 0xffffff,
  pupil: 0x1f2937,
  lips: 0xc8645a,
  mouthInside: 0x5b1d1d,
};

// Radios de las partes del cuerpo (en anchos de hombro)
const RADIUS = {
  upperArm: 0.095, elbow: 0.082, forearm: 0.08, wrist: 0.062,
  sleeve: 0.12, shoulderCap: 0.115, neck: 0.13,
};

// Cabeza: elipsoide de radios (A, B, C) × tamaño de la cabeza
const HEAD_A = 0.92;
const HEAD_B = 1.08;
const HEAD_C = 0.95;
const HEAD_SCALE = 1.3; // más grande que la real (estilo caricatura)

// Mano: dedos (de la base a la punta) y bordes de la palma
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM = [0, 1, 5, 9, 13, 17];
const PALM_EDGES = [[0, 1], [0, 5], [0, 17], [5, 9], [9, 13], [13, 17]];

// Perfil del torso: [radio, altura] (altura 0 = línea de hombros)
const TORSO_PROFILE = [
  [0.15, 0.17], [0.3, 0.13], [0.45, 0.06], [0.53, -0.04], [0.55, -0.18],
  [0.53, -0.45], [0.5, -0.9], [0.47, -1.4], [0.48, -2.6],
];
const TORSO_TOP = 0.17;
const TORSO_BOTTOM = -2.6;
const TORSO_SAMPLES = 56;
const TORSO_DEPTH = 0.55; // el torso es más delgado de adelante hacia atrás

// Logo en el pecho
const LOGO_WIDTH = 0.62;    // ancho en anchos de hombro
const LOGO_HEIGHT_AT = -0.45; // altura del centro del logo

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const dist2D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // sin logo, pero el personaje funciona
    img.src = url;
  });
}

/** Carga Three.js y el logo, y crea el personaje 3D. Falla si no hay WebGL. */
export async function createAvatar3D(canvas) {
  const [THREE, logo] = await Promise.all([import(THREE_URL), loadImage(LOGO_URL)]);
  return new Avatar3D(THREE, canvas, logo);
}

/** Radio del torso a una altura dada (interpolando el perfil). */
function torsoRadiusAt(h) {
  for (let i = 0; i < TORSO_PROFILE.length - 1; i++) {
    const [r1, h1] = TORSO_PROFILE[i];
    const [r2, h2] = TORSO_PROFILE[i + 1];
    if (h <= h1 && h >= h2) return r1 + ((h - h1) / (h2 - h1)) * (r2 - r1);
  }
  return h > TORSO_TOP ? TORSO_PROFILE[0][0] : TORSO_PROFILE.at(-1)[0];
}

/** Posición vertical en la imagen de la camisa (0 = borde de arriba) para una altura del torso. */
function torsoTextureV(h) {
  const j = 1 + ((TORSO_TOP - h) / (TORSO_TOP - TORSO_BOTTOM)) * (TORSO_SAMPLES - 1);
  return j / TORSO_SAMPLES;
}

class Avatar3D {
  constructor(THREE, canvas, logo) {
    const T = THREE;
    this.T = T;
    this.canvas = canvas;
    this.lastFrame = IDLE_FRAME;
    this.lastOptions = {};
    this.up = new T.Vector3(0, 1, 0);
    this.tmp = new T.Vector3();

    // Motor de dibujo 3D. alpha: fondo transparente (el degradado lo pone el CSS)
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(24, 1, 0.1, 60);

    // Luces: ambiente suave + luz principal + relleno + contraluz
    this.scene.add(new T.HemisphereLight(0xffffff, 0xd9c6d4, 1.3));
    const key = new T.DirectionalLight(0xffffff, 1.6);
    key.position.set(2.5, 3, 5);
    const fill = new T.DirectionalLight(0xfff1e6, 0.5);
    fill.position.set(-3, 1, 3);
    const rim = new T.DirectionalLight(0xffffff, 0.7);
    rim.position.set(0, 3, -4);
    this.scene.add(key, fill, rim);

    // Materiales (colores y "textura" de cada parte)
    const std = (color, roughness) => new T.MeshStandardMaterial({ color, roughness, metalness: 0 });
    this.mat = {
      skin: std(COLORS.skin, 0.55),
      palm: Object.assign(std(COLORS.skin, 0.55), { side: T.DoubleSide }),
      hair: std(COLORS.hair, 0.9),
      sleeve: std(COLORS.shirt, 0.85),
      shirt: new T.MeshStandardMaterial({ map: this.makeShirtTexture(logo), roughness: 0.85, metalness: 0 }),
      eyeWhite: std(COLORS.eyeWhite, 0.3),
      pupil: std(COLORS.pupil, 0.25),
      lips: std(COLORS.lips, 0.5),
      mouth: std(COLORS.mouthInside, 0.8),
    };

    // Formas base que se reutilizan (se estiran y giran en cada cuadro)
    this.geo = {
      sphere: new T.SphereGeometry(1, 24, 16),
      tube: new T.CylinderGeometry(1, 1, 1, 16, 1, true),
      taper: new T.CylinderGeometry(0.82, 1, 1, 14, 1, true), // más delgado arriba
    };

    this.buildBody();
    this.buildHead();
    this.arms = { Left: this.buildArm(), Right: this.buildArm() };
    this.hands = { Left: this.buildHand(), Right: this.buildHand() };
    this.cardEl = this.buildCard();

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  // ---------- Construcción ----------

  addMesh(geometry, material, parent = this.scene) {
    const mesh = new this.T.Mesh(geometry, material);
    parent.add(mesh);
    return mesh;
  }

  /** Textura de la camisa: morado con el logo de Mocawa en el pecho. */
  makeShirtTexture(logo) {
    const T = this.T;
    const size = 2048;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = COLORS.shirt;
    ctx.fillRect(0, 0, size, size);

    if (logo) {
      // La textura envuelve el torso: el centro horizontal (u = 0,5) es el
      // frente. Convertimos medidas del cuerpo a píxeles de la textura.
      const radius = torsoRadiusAt(LOGO_HEIGHT_AT);
      const pxPerUnitX = size / (2 * Math.PI * radius);
      const logoHeight = LOGO_WIDTH * (logo.height / logo.width);
      const vTop = torsoTextureV(LOGO_HEIGHT_AT + logoHeight / 2);
      const vBottom = torsoTextureV(LOGO_HEIGHT_AT - logoHeight / 2);
      const w = LOGO_WIDTH * pxPerUnitX;
      ctx.drawImage(logo, size / 2 - w / 2, vTop * size, w, (vBottom - vTop) * size);
    }

    const texture = new T.CanvasTexture(c);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return texture;
  }

  buildBody() {
    const T = this.T;
    // Torso: perfil girado 360° (como en un torno). Empieza atrás (phiStart = π)
    // para que la costura quede en la espalda y el frente en el centro de la textura.
    const points = [new T.Vector2(0.001, TORSO_TOP + 0.02)];
    for (let i = 0; i < TORSO_SAMPLES; i++) {
      const h = TORSO_TOP + (i / (TORSO_SAMPLES - 1)) * (TORSO_BOTTOM - TORSO_TOP);
      points.push(new T.Vector2(torsoRadiusAt(h), h));
    }
    // El torno necesita los puntos de abajo hacia arriba; si no, la superficie
    // queda "al revés" (se vería el interior de la espalda en vez del pecho)
    points.reverse();
    this.torso = this.addMesh(new T.LatheGeometry(points, 48, Math.PI, Math.PI * 2), this.mat.shirt);
    this.neck = this.addMesh(this.geo.taper, this.mat.skin);
  }

  buildHead() {
    const T = this.T;
    const head = new T.Group();
    this.scene.add(head);
    this.head = head;
    const sphere = this.geo.sphere;
    const surfaceZ = (x, y) => HEAD_C * Math.sqrt(Math.max(0, 1 - (x / HEAD_A) ** 2 - (y / HEAD_B) ** 2));

    this.addMesh(sphere, this.mat.skin, head).scale.set(HEAD_A, HEAD_B, HEAD_C);

    // Pelo: casquete de esfera inclinado hacia atrás
    const hair = this.addMesh(new T.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.47), this.mat.hair, head);
    hair.scale.set(HEAD_A * 1.05, HEAD_B * 1.04, HEAD_C * 1.06);
    hair.position.set(0, 0.04, -0.02);
    hair.rotation.x = -0.38;

    // Orejas
    for (const s of [-1, 1]) {
      const ear = this.addMesh(sphere, this.mat.skin, head);
      ear.position.set(s * 0.9, -0.02, -0.05);
      ear.scale.set(0.17, 0.27, 0.13);
    }

    // Nariz
    this.addMesh(sphere, this.mat.skin, head).position.set(0, -0.12, surfaceZ(0, -0.12) - 0.02);
    head.children.at(-1).scale.set(0.11, 0.13, 0.12);

    // Ojos (blanco + pupila). "s" = +1 ojo izquierdo de la persona (a la derecha en pantalla)
    this.eyes = {};
    this.brows = {};
    for (const [side, s] of [['left', 1], ['right', -1]]) {
      const eye = new T.Group();
      eye.position.set(s * 0.34, 0.08, surfaceZ(0.34, 0.08) - 0.05);
      head.add(eye);
      this.addMesh(sphere, this.mat.eyeWhite, eye).scale.set(0.15, 0.13, 0.08);
      const pupil = this.addMesh(sphere, this.mat.pupil, eye);
      pupil.position.z = 0.065;
      pupil.scale.set(0.085, 0.085, 0.04);
      this.eyes[side] = eye;

      const brow = this.addMesh(new T.CapsuleGeometry(0.035, 0.2, 4, 8), this.mat.hair, head);
      brow.rotation.z = Math.PI / 2 + s * 0.12;
      brow.userData.base = new T.Vector3(s * 0.34, 0.3, surfaceZ(0.34, 0.3) + 0.01);
      brow.position.copy(brow.userData.base);
      this.brows[side] = brow;
    }

    // Boca: labios + interior oscuro (se abre según la grabación)
    const mouthY = -0.42;
    this.lips = this.addMesh(sphere, this.mat.lips, head);
    this.lips.position.set(0, mouthY, surfaceZ(0, mouthY) - 0.045);
    this.mouthInside = this.addMesh(sphere, this.mat.mouth, head);
    this.mouthInside.position.set(0, mouthY, surfaceZ(0, mouthY) - 0.015);
  }

  buildArm() {
    return {
      upper: this.addMesh(this.geo.taper, this.mat.skin),
      fore: this.addMesh(this.geo.taper, this.mat.skin),
      elbow: this.addMesh(this.geo.sphere, this.mat.skin),
      wrist: this.addMesh(this.geo.sphere, this.mat.skin),
      sleeve: this.addMesh(this.geo.taper, this.mat.sleeve),
      cap: this.addMesh(this.geo.sphere, this.mat.sleeve),
    };
  }

  buildHand() {
    const T = this.T;
    const joints = Array.from({ length: 21 }, () => this.addMesh(this.geo.sphere, this.mat.skin));
    const bones = [];
    for (const finger of FINGERS) {
      for (let k = 0; k < finger.length - 1; k++) {
        bones.push({ a: finger[k], b: finger[k + 1], thumb: finger[0] === 1, k, mesh: this.addMesh(this.geo.taper, this.mat.skin) });
      }
    }
    for (const [a, b] of PALM_EDGES) {
      bones.push({ a, b, palm: true, mesh: this.addMesh(this.geo.tube, this.mat.skin) });
    }

    // Palma: placa de 6 lados con grosor (se actualiza en cada cuadro)
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(12 * 3), 3));
    const index = [];
    for (let i = 1; i < 5; i++) index.push(0, i, i + 1, 6, 6 + i + 1, 6 + i);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      index.push(i, j, j + 6, i, j + 6, i + 6);
    }
    geometry.setIndex(index);
    const palm = this.addMesh(geometry, this.mat.palm);
    return { joints, bones, palm };
  }

  /** Tarjeta HTML para letras sin grabar (encima del canvas). */
  buildCard() {
    const card = document.createElement('div');
    card.className = 'letter-card';
    card.hidden = true;
    this.canvas.parentElement.append(card);
    return card;
  }

  // ---------- Utilidades de posición ----------

  /** Punto del espacio del personaje → vector 3D (y hacia arriba). */
  vec(p, z = 0) {
    return new this.T.Vector3(p[0], -p[1], z);
  }

  /** Estira y gira un tubo para que vaya de a hasta b. */
  setLimb(mesh, a, b, radius) {
    const dir = this.tmp.subVectors(b, a);
    const len = dir.length();
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.scale.set(radius, Math.max(len, 1e-4), radius);
    if (len > 1e-6) mesh.quaternion.setFromUnitVectors(this.up, dir.normalize());
  }

  setBall(mesh, p, radius) {
    mesh.position.copy(p);
    mesh.scale.setScalar(radius);
  }

  // ---------- Tamaño ----------

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Distancia de la cámara para que quepan cabeza, manos levantadas y torso
    const neededHeight = Math.max(3.7, 2.9 / aspect);
    const distance = neededHeight / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.camera.position.set(0, 0.7, distance);
    this.camera.lookAt(0, 0.2, 0);
    this.camera.updateProjectionMatrix();
    this.draw(this.lastFrame, this.lastOptions);
  }

  // ---------- Dibujar un cuadro ----------

  draw(frame, options = {}) {
    this.lastFrame = frame;
    this.lastOptions = options;

    const pose = frame.pose ?? IDLE_FRAME.pose;
    const z = (p) => clamp(p[2] ?? 0, -0.35, 0.35);
    const ls = this.vec(pose[POSE.LEFT_SHOULDER], z(pose[POSE.LEFT_SHOULDER]));
    const rs = this.vec(pose[POSE.RIGHT_SHOULDER], z(pose[POSE.RIGHT_SHOULDER]));
    const mid = ls.clone().add(rs).multiplyScalar(0.5);
    const scale = clamp(ls.distanceTo(rs), 0.75, 1.3);

    // Torso: sigue la inclinación y el giro de los hombros
    const roll = Math.atan2(ls.y - rs.y, ls.x - rs.x);
    const yaw = -Math.atan2(ls.z - rs.z, ls.x - rs.x);
    this.torso.position.copy(mid);
    this.torso.rotation.set(0, yaw, roll);
    this.torso.scale.set(scale, scale, scale * TORSO_DEPTH);
    const torsoFront = 0.53 * scale * TORSO_DEPTH;

    this.updateHead(frame, pose, mid, scale);
    this.updateArms(frame, pose, mid, scale, torsoFront);

    // Tarjeta de letra
    this.cardEl.hidden = !options.card;
    if (options.card) this.cardEl.textContent = options.card.toUpperCase();

    this.renderer.render(this.scene, this.camera);
  }

  updateHead(frame, pose, mid, scale) {
    const nose = pose[POSE.NOSE];
    const face = frame.face;
    let center2D, radius;
    const expr = { leftEye: 1, rightEye: 1, leftBrow: 0, rightBrow: 0, mouthOpen: 0, mouthWidth: 1, roll: 0, yaw: 0 };

    if (face) {
      const xs = face.oval.map((p) => p[0]);
      const ys = face.oval.map((p) => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      const faceW = maxX - minX;
      const faceH = maxY - minY;
      center2D = [(minX + maxX) / 2, (minY + maxY) / 2 - 0.02];
      radius = clamp((faceW / 2) * HEAD_SCALE / HEAD_A, 0.22, 0.38);

      const bounds = (pts) => {
        const px = pts.map((p) => p[0]);
        const py = pts.map((p) => p[1]);
        return {
          w: Math.max(...px) - Math.min(...px),
          h: Math.max(...py) - Math.min(...py),
          cx: (Math.max(...px) + Math.min(...px)) / 2,
          cy: (Math.max(...py) + Math.min(...py)) / 2,
        };
      };
      const le = bounds(face.leftEye);
      const re = bounds(face.rightEye);
      const lb = bounds(face.leftBrow);
      const rb = bounds(face.rightBrow);
      const mo = bounds(face.mouthOuter);
      const mi = bounds(face.mouthInner);

      // Ojos: qué tan abiertos (alto / ancho comparado con lo normal)
      expr.leftEye = clamp((le.h / Math.max(le.w, 1e-3)) / 0.32, 0.08, 1.3);
      expr.rightEye = clamp((re.h / Math.max(re.w, 1e-3)) / 0.32, 0.08, 1.3);
      // Cejas: distancia ceja-ojo comparada con lo normal (sube en preguntas)
      expr.leftBrow = clamp(((le.cy - lb.cy) / faceH - 0.105) / 0.04, -1, 1.5);
      expr.rightBrow = clamp(((re.cy - rb.cy) / faceH - 0.105) / 0.04, -1, 1.5);
      // Boca
      expr.mouthOpen = clamp(mi.h / faceH, 0, 0.25);
      expr.mouthWidth = clamp((mo.w / faceW) / 0.38, 0.7, 1.5);
      // Inclinación (línea de los ojos) y giro (nariz respecto al centro de la cara)
      expr.roll = -Math.atan2(le.cy - re.cy, le.cx - re.cx);
      expr.yaw = clamp((nose[0] - (minX + maxX) / 2) / (faceW / 2), -0.8, 0.8) * 0.9;
    } else {
      center2D = [nose[0], nose[1] - 0.03];
      radius = 0.29;
    }

    const head = this.head;
    head.position.copy(this.vec(center2D, mid.z + 0.05));
    head.scale.setScalar(radius);
    head.rotation.set(0, expr.yaw, expr.roll);

    this.eyes.left.scale.y = expr.leftEye;
    this.eyes.right.scale.y = expr.rightEye;
    for (const side of ['left', 'right']) {
      const brow = this.brows[side];
      brow.position.copy(brow.userData.base);
      brow.position.y += expr[side + 'Brow'] * 0.09;
    }
    this.lips.scale.set(0.22 * expr.mouthWidth, 0.06 + expr.mouthOpen * 0.9, 0.06);
    this.mouthInside.scale.set(0.17 * expr.mouthWidth, 0.008 + expr.mouthOpen * 1.6, 0.05);

    // Cuello: de los hombros a la base de la cabeza
    const neckBottom = mid.clone().add(new this.T.Vector3(0, 0.08 * scale, 0));
    const neckTop = head.position.clone().add(new this.T.Vector3(0, -radius * 0.55, -radius * 0.2));
    this.setLimb(this.neck, neckBottom, neckTop, RADIUS.neck * scale);
  }

  updateArms(frame, pose, mid, scale, torsoFront) {
    // Emparejar cada mano con el brazo más cercano (por si no trae lado)
    const handFor = { Left: null, Right: null };
    for (const h of frame.hands) {
      if (h.side === 'Left' || h.side === 'Right') {
        if (!handFor[h.side]) handFor[h.side] = h;
      }
    }
    const unassigned = frame.hands.filter((h) => h.side !== 'Left' && h.side !== 'Right');
    for (const h of unassigned) {
      const dl = dist2D(h.pts[0], pose[POSE.LEFT_WRIST]);
      const dr = dist2D(h.pts[0], pose[POSE.RIGHT_WRIST]);
      const side = dl <= dr ? 'Left' : 'Right';
      if (!handFor[side]) handFor[side] = h;
    }

    const lengths = frame.armLengths ?? {};
    const mid2DX = mid.x;
    for (const side of ['Left', 'Right']) {
      const isLeft = side === 'Left';
      const s2 = pose[isLeft ? POSE.LEFT_SHOULDER : POSE.RIGHT_SHOULDER];
      const e2 = pose[isLeft ? POSE.LEFT_ELBOW : POSE.RIGHT_ELBOW];
      const w2pose = pose[isLeft ? POSE.LEFT_WRIST : POSE.RIGHT_WRIST];
      const hand = handFor[side];
      const w2 = hand ? hand.pts[0] : w2pose;
      const [upperLen, foreLen] = lengths[side] ?? [DEFAULT_ARM.upper, DEFAULT_ARM.fore];

      // Profundidad por largo de hueso: si en la imagen el brazo se ve más
      // corto de lo que mide, es porque apunta hacia la cámara (o hacia atrás).
      const towardCamera = (from, to) => {
        if (from.length > 2 && to.length > 2) return to[2] - from[2] < -0.06 ? -1 : 1;
        return 1; // sin datos de z: al señar, codo y mano suelen ir hacia adelante
      };
      const shoulderZ = clamp(s2[2] ?? 0, -0.35, 0.35);
      const dzElbow = Math.sqrt(Math.max(0, upperLen ** 2 - dist2D(s2, e2) ** 2));
      const elbowZ = shoulderZ + towardCamera(s2, e2) * dzElbow * 0.85;
      const dzWrist = Math.sqrt(Math.max(0, foreLen ** 2 - dist2D(e2, w2) ** 2));
      let wristZ = elbowZ + towardCamera(e2, w2pose) * dzWrist;

      // Evitar que la mano se meta dentro del pecho
      const insideTorsoX = Math.abs(w2[0] - mid2DX) < 0.5 * scale;
      const insideTorsoY = -w2[1] < mid.y + 0.1 && -w2[1] > mid.y - 2;
      if (insideTorsoX && insideTorsoY) wristZ = Math.max(wristZ, torsoFront + 0.1);

      const shoulder = this.vec(s2, shoulderZ);
      // La articulación del hombro queda un poco hacia adentro y abajo del
      // borde, para que el brazo salga del torso sin "hombreras"
      shoulder.x += (mid.x - shoulder.x) * 0.1;
      shoulder.y -= 0.07 * scale;
      const elbow = this.vec(e2, elbowZ);
      const wrist = this.vec(w2, wristZ);

      const arm = this.arms[side];
      this.setLimb(arm.upper, shoulder, elbow, RADIUS.upperArm);
      this.setLimb(arm.fore, elbow, wrist, RADIUS.forearm);
      this.setBall(arm.elbow, elbow, RADIUS.elbow);
      this.setBall(arm.wrist, wrist, RADIUS.wrist);
      // Manga corta: cubre la mitad del brazo
      const sleeveEnd = shoulder.clone().lerp(elbow, 0.5);
      this.setLimb(arm.sleeve, shoulder, sleeveEnd, RADIUS.sleeve);
      this.setBall(arm.cap, shoulder, RADIUS.shoulderCap);

      // Mano: la grabada (con su profundidad relativa a la muñeca) o una relajada
      const pts = hand
        ? hand.pts.map((p) => this.vec(p, wristZ + (p[2] ?? 0)))
        : relaxedHand(e2, w2pose, 1, mid2DX).map((p) => this.vec(p, wristZ));
      this.updateHand(this.hands[side], pts);
    }
  }

  /** Coloca las 21 articulaciones, los huesos y la palma de una mano. */
  updateHand(hand, pts) {
    const size = pts[0].distanceTo(pts[9]) || 0.2; // muñeca → base del dedo medio
    const r = size * 0.11;

    hand.joints.forEach((mesh, i) => {
      const isTip = i % 4 === 0 && i > 0;
      const isThumbBase = i === 1 || i === 2;
      this.setBall(mesh, pts[i], r * (isTip ? 0.8 : isThumbBase ? 1.2 : 1));
    });

    const thumbRadii = [1.3, 1.1, 0.95];
    const fingerRadii = [1.0, 0.92, 0.85];
    for (const bone of hand.bones) {
      const radius = bone.palm ? r * 0.95 : r * (bone.thumb ? thumbRadii[bone.k] : fingerRadii[bone.k]);
      this.setLimb(bone.mesh, pts[bone.a], pts[bone.b], radius);
    }

    // Palma: dos caras paralelas separadas por el grosor de la mano
    const T = this.T;
    const n = new T.Vector3()
      .subVectors(pts[5], pts[0])
      .cross(new T.Vector3().subVectors(pts[17], pts[0]))
      .normalize()
      .multiplyScalar(r * 0.85);
    const position = hand.palm.geometry.attributes.position;
    PALM.forEach((idx, k) => {
      const p = pts[idx];
      position.setXYZ(k, p.x + n.x, p.y + n.y, p.z + n.z);
      position.setXYZ(k + 6, p.x - n.x, p.y - n.y, p.z - n.z);
    });
    position.needsUpdate = true;
    hand.palm.geometry.computeVertexNormals();
    hand.palm.geometry.computeBoundingSphere();
  }
}
