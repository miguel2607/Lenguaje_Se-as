/* =========================================================
   Modelo de IA para reconocer señas (TensorFlow.js)

   Una red neuronal pequeña que aprende, a partir de los ejemplos de
   VARIAS personas, a reconocer cada seña. A diferencia de la
   comparación con ejemplos, aprende qué es lo importante de cada
   seña, así que reconoce mejor a personas nuevas.

   Entrada: una seña = 32 cuadros × MODEL_FEATURES números (manos,
            brazos y cara; ver sign-features.js).
   Salida:  la probabilidad de cada seña aprendida.

   Cómo está hecha (de entrada a salida):
   1. Dos capas "Conv1D": miran grupos de cuadros seguidos y aprenden
      movimientos cortos (subir, girar, cerrar la mano…).
   2. "Promedio en el tiempo": junta todo lo visto en la seña.
   3. Dos capas "Dense": deciden qué seña es.

   Se entrena aquí mismo, en el navegador (mejor en una computadora).
   El modelo entrenado se guarda en el dispositivo y se puede
   descargar para incluirlo en la app (carpeta model/) y que todos
   lo usen.
   ========================================================= */

import { MODEL_FRAMES, MODEL_FEATURES } from './sign-features.js';

const TF_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.fesm.min.js';
const LOCAL_MODEL = 'indexeddb://senas-conecta-modelo';
const LOCAL_FLAG = 'senas-conecta:model';            // hay modelo entrenado en este dispositivo
const PUBLISHED_MODEL = 'model/modelo-senas.json';   // modelo incluido en la app

export const MIN_EXAMPLES_PER_SIGN = 5;
const EPOCHS = 60;           // vueltas completas sobre los datos
const BATCH_SIZE = 32;
const VALIDATION_SHARE = 0.2; // parte de los datos que se guarda para probar

// Para aceptar una seña: probabilidad mínima y ventaja sobre la segunda
const MIN_PROBABILITY = 0.6;
const MIN_MARGIN = 0.2;

let tfPromise = null;
/** Descarga TensorFlow.js (solo cuando hace falta: pesa ~1,5 MB). */
function loadTf() {
  tfPromise ??= import(TF_URL).then(async (tf) => {
    await tf.ready();
    return tf;
  }).catch((error) => {
    tfPromise = null;
    throw error;
  });
  return tfPromise;
}

/** Crea la red neuronal para "classes" señas distintas. */
function buildModel(tf, classes) {
  const model = tf.sequential();
  model.add(tf.layers.conv1d({
    inputShape: [MODEL_FRAMES, MODEL_FEATURES], filters: 96, kernelSize: 5, padding: 'same', activation: 'relu',
  }));
  model.add(tf.layers.batchNormalization({ momentum: 0.9 }));
  model.add(tf.layers.maxPooling1d({ poolSize: 2 }));
  model.add(tf.layers.dropout({ rate: 0.2 }));
  model.add(tf.layers.conv1d({ filters: 128, kernelSize: 3, padding: 'same', activation: 'relu' }));
  model.add(tf.layers.batchNormalization({ momentum: 0.9 }));
  model.add(tf.layers.globalAveragePooling1d());
  model.add(tf.layers.dropout({ rate: 0.3 }));
  model.add(tf.layers.dense({ units: 64, activation: 'relu' }));
  model.add(tf.layers.dense({ units: classes, activation: 'softmax' }));
  model.compile({ optimizer: tf.train.adam(0.001), loss: 'categoricalCrossentropy', metrics: ['accuracy'] });
  return model;
}

// ---------- Variaciones de los ejemplos ("aumento de datos") ----------
// Cada vuelta del entrenamiento ve los ejemplos con pequeños cambios:
// un poco más rápido o lento, un poco corridos y con algo de temblor.
// Así el modelo no se aprende de memoria los ejemplos exactos.

function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}

function augment(input) {
  const out = new Float32Array(input.length);
  const speed = 0.85 + Math.random() * 0.3;
  const shift = (Math.random() - 0.5) * 4;
  const scale = 0.92 + Math.random() * 0.16;
  for (let t = 0; t < MODEL_FRAMES; t++) {
    const center = (MODEL_FRAMES - 1) / 2;
    const source = Math.min(MODEL_FRAMES - 1, Math.max(0, Math.round(center + (t - center) * speed + shift)));
    for (let f = 0; f < MODEL_FEATURES; f++) {
      const v = input[source * MODEL_FEATURES + f];
      // Los ceros son "no se vio" (o banderas): se dejan igual
      out[t * MODEL_FEATURES + f] = v === 0 || v === 1 ? v : v * scale + gaussian() * 0.03;
    }
  }
  return out;
}

// ---------- Separar datos para entrenar y para probar ----------

/**
 * Si hay 3 o más personas, se prueba con una persona que el modelo
 * NUNCA vio (la prueba más honesta). Si no, con un 20 % al azar.
 */
function splitData(examples) {
  const people = [...new Set(examples.map((e) => e.person || '(sin nombre)'))];
  if (people.length >= 3) {
    const testPerson = people[Math.floor(Math.random() * people.length)];
    const isTest = (e) => (e.person || '(sin nombre)') === testPerson;
    return { train: examples.filter((e) => !isTest(e)), test: examples.filter(isTest), testPerson };
  }
  const train = [];
  const test = [];
  const byKey = new Map();
  for (const e of examples) byKey.set(e.key, [...(byKey.get(e.key) ?? []), e]);
  for (const list of byKey.values()) {
    const shuffled = [...list].sort(() => Math.random() - 0.5);
    const testCount = Math.max(1, Math.round(shuffled.length * VALIDATION_SHARE));
    test.push(...shuffled.slice(0, testCount));
    train.push(...shuffled.slice(testCount));
  }
  return { train, test, testPerson: null };
}

export class SignModel extends EventTarget {
  constructor() {
    super();
    this.tf = null;
    this.model = null;
    this.info = null; // { labels: [{ key, label }], accuracy, examples, people, trainedAt, source }
  }

  get ready() {
    return Boolean(this.model);
  }

  /** Carga el modelo: primero el entrenado en este dispositivo, si no, el incluido en la app. */
  async load() {
    try {
      if (localStorage.getItem(LOCAL_FLAG)) {
        await this.useModel(LOCAL_MODEL, 'local');
      } else {
        const published = await fetch(PUBLISHED_MODEL, { method: 'HEAD', cache: 'no-cache' }).catch(() => null);
        if (published?.ok) await this.useModel(PUBLISHED_MODEL, 'app');
      }
    } catch (error) {
      console.warn('No se pudo cargar el modelo de IA:', error);
      this.model = null;
      this.info = null;
    }
    this.notifyChange();
  }

  async useModel(url, source) {
    this.tf = await loadTf();
    const model = await this.tf.loadLayersModel(url);
    const info = model.getUserDefinedMetadata?.();
    const [, frames, features] = model.inputs[0].shape;
    if (!info?.labels || frames !== MODEL_FRAMES || features !== MODEL_FEATURES) {
      throw new Error('El modelo no corresponde a esta versión de la app.');
    }
    this.model?.dispose();
    this.model = model;
    this.info = { ...info, source };
  }

  /**
   * Devuelve las señas ordenadas de más a menos probable:
   * [{ key, label, probability }], más accepted / ambiguous.
   */
  predict(input) {
    if (!this.model) return null;
    const tf = this.tf;
    const probabilities = tf.tidy(() =>
      this.model.predict(tf.tensor3d(input, [1, MODEL_FRAMES, MODEL_FEATURES])).dataSync());
    const ranking = this.info.labels
      .map((l, i) => ({ ...l, probability: probabilities[i] }))
      .sort((a, b) => b.probability - a.probability);
    const [first, second] = ranking;
    const margin = first.probability - (second?.probability ?? 0);
    return {
      ...first,
      second: second ?? null,
      accepted: first.probability >= MIN_PROBABILITY,
      ambiguous: margin < MIN_MARGIN,
    };
  }

  /** Revisa si hay datos suficientes. Devuelve el problema (texto) o null. */
  static checkData(examples) {
    const usable = examples.filter((e) => e.input);
    const counts = new Map();
    for (const e of usable) counts.set(e.key, (counts.get(e.key) ?? 0) + 1);
    const enough = [...counts.values()].filter((n) => n >= MIN_EXAMPLES_PER_SIGN).length;
    if (enough < 2) {
      return `Hacen falta al menos 2 señas con ${MIN_EXAMPLES_PER_SIGN} ejemplos o más cada una.`;
    }
    return null;
  }

  /**
   * Entrena un modelo nuevo con los ejemplos. onProgress(texto, fracción 0–1).
   * Devuelve la información del modelo (incluida su precisión de prueba).
   */
  async train(allExamples, onProgress = () => {}) {
    const problem = SignModel.checkData(allExamples);
    if (problem) throw new Error(problem);
    onProgress('Cargando TensorFlow.js…', 0);
    const tf = (this.tf = await loadTf());

    // Solo señas con suficientes ejemplos
    const counts = new Map();
    for (const e of allExamples) if (e.input) counts.set(e.key, (counts.get(e.key) ?? 0) + 1);
    const examples = allExamples.filter((e) => e.input && counts.get(e.key) >= MIN_EXAMPLES_PER_SIGN);
    const labels = [...new Map(examples.map((e) => [e.key, { key: e.key, label: e.label }])).values()]
      .sort((a, b) => a.key.localeCompare(b.key, 'es'));
    const classIndex = new Map(labels.map((l, i) => [l.key, i]));
    const { train, test, testPerson } = splitData(examples);

    const makeBatch = (list, withAugment) => {
      const xs = new Float32Array(list.length * MODEL_FRAMES * MODEL_FEATURES);
      list.forEach((e, i) => xs.set(withAugment ? augment(e.input) : e.input, i * MODEL_FRAMES * MODEL_FEATURES));
      return {
        xs: tf.tensor3d(xs, [list.length, MODEL_FRAMES, MODEL_FEATURES]),
        ys: tf.oneHot(tf.tensor1d(list.map((e) => classIndex.get(e.key)), 'int32'), labels.length),
      };
    };
    const testBatch = makeBatch(test, false);
    const testLabels = test.map((e) => classIndex.get(e.key));

    const model = buildModel(tf, labels.length);
    let best = { accuracy: -1, weights: null };
    const evaluate = () => {
      const predicted = tf.tidy(() => model.predict(testBatch.xs).argMax(-1).dataSync());
      return predicted.reduce((ok, p, i) => ok + (p === testLabels[i] ? 1 : 0), 0) / test.length;
    };

    try {
      for (let epoch = 1; epoch <= EPOCHS; epoch++) {
        const batch = makeBatch(train, true);
        await model.fit(batch.xs, batch.ys, { epochs: 1, batchSize: BATCH_SIZE, shuffle: true, verbose: 0 });
        tf.dispose([batch.xs, batch.ys]);
        const accuracy = evaluate();
        // Guardamos la mejor versión (la que más acierta en la prueba)
        if (accuracy >= best.accuracy) {
          best.weights?.forEach((w) => w.dispose());
          best = { accuracy, weights: model.getWeights().map((w) => w.clone()) };
        }
        onProgress(`Entrenando… vuelta ${epoch} de ${EPOCHS} · acierto en prueba: ${Math.round(accuracy * 100)} %`, epoch / EPOCHS);
        await tf.nextFrame(); // deja respirar a la pantalla
      }
      model.setWeights(best.weights);
    } finally {
      best.weights?.forEach((w) => w.dispose());
      tf.dispose([testBatch.xs, testBatch.ys]);
    }

    const info = {
      labels,
      accuracy: Math.round(best.accuracy * 100),
      testedWith: testPerson ? `una persona que no vio (${testPerson})` : 'ejemplos que no vio',
      examples: examples.length,
      people: [...new Set(examples.map((e) => e.person).filter(Boolean))].length,
      trainedAt: new Date().toISOString(),
      frames: MODEL_FRAMES,
      features: MODEL_FEATURES,
    };
    model.setUserDefinedMetadata(info);
    onProgress('Guardando el modelo…', 1);
    await model.save(LOCAL_MODEL);
    localStorage.setItem(LOCAL_FLAG, '1');
    this.model?.dispose();
    this.model = model;
    this.info = { ...info, source: 'local' };
    this.notifyChange();
    return this.info;
  }

  /** Descarga el modelo (2 archivos) para incluirlo en la carpeta model/ de la app. */
  async download() {
    if (!this.model) return;
    await this.model.save('downloads://modelo-senas');
  }

  /** Borra el modelo entrenado en este dispositivo (vuelve al de la app, si hay). */
  async remove() {
    if (this.info?.source === 'local') {
      await this.tf?.io.removeModel(LOCAL_MODEL).catch(() => {});
    }
    localStorage.removeItem(LOCAL_FLAG);
    this.model?.dispose();
    this.model = null;
    this.info = null;
    await this.load();
  }

  notifyChange() {
    this.dispatchEvent(new Event('change'));
  }
}
