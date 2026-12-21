/* =========================================================
   Entrenar el modelo de la app con el conjunto LSC70
   (Universidad del Cauca, licencia CC BY 4.0).

   1. DETECTAR: pasa cada foto por MediaPipe (manos y postura) y guarda
      los puntos en la carpeta "landmarks" (una vez; tarda ~40 min).
   2. CONVERTIR: usa el MISMO extractor de rasgos que la app, así el
      modelo ve los datos igual que los ve la cámara. Las caras de LSC70
      están borrosas, así que no se usan.
      Cada seña genera 2 ejemplos: tal cual y "subiendo" (con la mano
      entrando desde abajo y saliendo), como se ve en vivo.
   3. ENTRENAR con el mismo código de la app (sign-model.js).
   4. GUARDAR en la carpeta "modelo"; luego se copian los 2 archivos a
      model/ del proyecto.
   ========================================================= */

import { createFeatureExtractor, toModelInput } from '../../js/sign-features.js';
import { makeSignKey } from '../../js/text-to-sign.js';
import { SignModel } from '../../js/sign-model.js';

const SERVER = 'http://127.0.0.1:8001';
const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0';
const MODELS = {
  hands: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};
const ASPECT = 640 / 480;

// Nombres de las carpetas de LSC70 → palabras de la app
const WORDS = {
  ANNOS: 'años', BUENAS: 'buenas', DIAS: 'días', GUSTAR: 'gustar', HOLA: 'hola', LICOR: 'licor',
  NOCHES: 'noches', NOMBRE: 'nombre', TARDES: 'tardes', YO: 'yo', MIL: 'mil', MILLON: 'millón',
};

const logBox = document.getElementById('log');
const runButton = document.getElementById('run');
const saveButton = document.getElementById('save');
const log = (text) => { logBox.textContent += text + '\n'; logBox.scrollTop = logBox.scrollHeight; };
const signModel = new SignModel();

function labelFor(sign) {
  if (WORDS[sign]) return { key: makeSignKey(WORDS[sign], false), label: WORDS[sign] };
  const letter = sign === 'NN' ? 'ñ' : sign.toLowerCase();
  return { key: makeSignKey(letter, true), label: letter.toUpperCase() };
}

// ---------- 1. Detectar ----------

async function createDetectors() {
  const mp = await import(`${MEDIAPIPE}/vision_bundle.mjs`);
  const vision = await mp.FilesetResolver.forVisionTasks(`${MEDIAPIPE}/wasm`);
  const make = (Task, url, extra = {}) => Task.createFromOptions(vision, {
    baseOptions: { modelAssetPath: url, delegate: 'GPU' }, runningMode: 'IMAGE', ...extra,
  });
  return { hands: await make(mp.HandLandmarker, MODELS.hands, { numHands: 2 }), pose: await make(mp.PoseLandmarker, MODELS.pose) };
}

function loadImage(path) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo abrir ' + path));
    image.src = `${SERVER}/${path}`;
  });
}

const round = (v) => Math.round(v * 1e4) / 1e4;
const compact = (points) => points.map((p) => [round(p.x), round(p.y), round(p.z)]);

async function detectPerson(detectors, index, person) {
  const out = {};
  for (const sub of ['LSC70W', 'LSC70AN']) {
    for (const [sign, files] of Object.entries(index[sub][person] ?? {})) {
      const frames = [];
      for (const file of files) {
        const image = await loadImage(file);
        const hands = detectors.hands.detect(image);
        const pose = detectors.pose.detect(image);
        frames.push({
          h: hands.landmarks.map(compact),
          hd: hands.handedness.map((h) => h[0].categoryName),
          p: pose.landmarks[0] ? compact(pose.landmarks[0]) : null,
        });
      }
      out[`${sub}/${sign}`] = frames;
    }
  }
  await fetch(`${SERVER}/cache/${person}.json`, { method: 'PUT', body: JSON.stringify(out) });
  return out;
}

// ---------- 2. Convertir ----------

const HANDS_END = 126;   // las dos manos ocupan los primeros 126 números
const POSE_START = 126;  // luego nariz, hombros, codos y muñecas (x, y)
const toPoints = (list) => list.map(([x, y, z]) => ({ x, y, z }));
const hasHand = (vec) => vec[0] === 1 || vec[63] === 1;

/** Si en una foto no se vio la mano, usa la de la foto más cercana. */
function fillMissingHands(vecs) {
  return vecs.map((vec, i) => {
    if (hasHand(vec)) return vec;
    for (let d = 1; d < vecs.length; d++) {
      for (const j of [i - d, i + d]) {
        if (vecs[j] && hasHand(vecs[j])) {
          const copy = Float32Array.from(vec);
          copy.set(vecs[j].subarray(0, HANDS_END), 0);
          return copy;
        }
      }
    }
    return vec;
  });
}

/** El mismo cuadro, pero con las manos y brazos abajo (en reposo). */
function restPose(vec) {
  const rest = Float32Array.from(vec);
  for (const start of [0, 63]) if (rest[start] === 1) rest[start + 2] = Math.max(rest[start + 2], 2.2);
  for (const slot of [5, 6]) rest[POSE_START + slot * 2 + 1] = Math.max(rest[POSE_START + slot * 2 + 1], 2.0); // muñecas
  for (const slot of [3, 4]) rest[POSE_START + slot * 2 + 1] = Math.max(rest[POSE_START + slot * 2 + 1], 1.0); // codos
  return rest;
}

function blend(from, to, amount) {
  const out = new Float32Array(from.length);
  for (let i = 0; i < from.length; i++) {
    out[i] = i === 0 || i === 63 ? to[i] : from[i] + (to[i] - from[i]) * amount;
  }
  return out;
}

/** Agrega la mano subiendo al empezar y bajando al terminar, como en vivo. */
function withTransitions(vecs) {
  const first = vecs[0];
  const last = vecs[vecs.length - 1];
  const start = restPose(first);
  const end = restPose(last);
  return [blend(start, first, 0.35), blend(start, first, 0.7), ...vecs, blend(last, end, 0.35), blend(last, end, 0.7)];
}

function toExamples(person, data) {
  const examples = [];
  let skipped = 0;
  for (const [id, frames] of Object.entries(data)) {
    const sign = id.split('/')[1];
    const extract = createFeatureExtractor();
    let vecs = frames
      .map((f) => extract({ hands: f.h.map(toPoints), handedness: f.hd, pose: f.p ? toPoints(f.p) : null, face: null }, ASPECT).vec)
      .filter(Boolean);
    if (vecs.length < 4 || vecs.filter(hasHand).length < 3) {
      skipped++;
      continue;
    }
    vecs = fillMissingHands(vecs);
    const label = labelFor(sign);
    for (const [variant, list] of [['quieta', vecs], ['subiendo', withTransitions(vecs)]]) {
      examples.push({
        id: `${person}-${sign}-${variant}`, ...label, person: `LSC70-${person}`,
        input: toModelInput(list.map((vec) => ({ vec }))),
      });
    }
  }
  return { examples, skipped };
}

// ---------- Todo junto ----------

runButton.addEventListener('click', async () => {
  runButton.disabled = true;
  saveButton.disabled = true;
  logBox.textContent = '';
  try {
    const index = await fetch(`${SERVER}/index.json`).then((r) => r.json());
    const people = Object.keys(index.LSC70W).sort().slice(0, Number(document.getElementById('people').value));
    const reuse = document.getElementById('skip-detect').checked;
    let detectors = null;
    const examples = [];
    let skipped = 0;
    for (const [i, person] of people.entries()) {
      let data = reuse ? await fetch(`${SERVER}/landmarks/${person}.json`).then((r) => (r.ok ? r.json() : null)) : null;
      if (!data) {
        detectors ??= await createDetectors();
        log(`Detectando puntos de ${person} (${i + 1} de ${people.length})…`);
        data = await detectPerson(detectors, index, person);
      }
      const result = toExamples(person, data);
      examples.push(...result.examples);
      skipped += result.skipped;
    }
    const signs = new Set(examples.map((e) => e.key)).size;
    log(`${examples.length} ejemplos de ${signs} señas y ${people.length} personas (${skipped} señas sin mano suficiente, omitidas).`);

    const info = await signModel.train(examples, (text) => log(text), {
      epochs: Number(document.getElementById('epochs').value), save: false,
    });
    log(`\n✓ Acierta el ${info.accuracy} % con ${info.testedWith}.`);
    saveButton.disabled = false;
  } catch (error) {
    console.error(error);
    log('Error: ' + error.message);
  } finally {
    runButton.disabled = false;
  }
});

saveButton.addEventListener('click', async () => {
  const tf = signModel.tf;
  await signModel.model.save(tf.io.withSaveHandler(async (artifacts) => {
    const manifest = [{ paths: ['./modelo-senas.weights.bin'], weights: artifacts.weightSpecs }];
    const json = {
      modelTopology: artifacts.modelTopology,
      format: artifacts.format,
      generatedBy: artifacts.generatedBy,
      convertedBy: artifacts.convertedBy,
      weightsManifest: manifest,
      userDefinedMetadata: artifacts.userDefinedMetadata,
    };
    await fetch(`${SERVER}/model/modelo-senas.json`, { method: 'PUT', body: JSON.stringify(json) });
    await fetch(`${SERVER}/model/modelo-senas.weights.bin`, { method: 'PUT', body: artifacts.weightData });
    return { modelArtifactsInfo: { dateSaved: new Date(), modelTopologyType: 'JSON' } };
  }));
  log('✓ Guardado en la carpeta "modelo". Copia los 2 archivos a model/ del proyecto.');
});
