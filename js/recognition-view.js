/* =========================================================
   Reconocer señas (pestaña "Cámara")

   Dos modos, ambos con la cámara y MediaPipe encendidos:

   - ENSEÑAR: escribes una palabra (ej. "hola") y la haces varias
     veces. Cada vez que subes y bajas las manos se guarda un ejemplo,
     con el nombre de quien la hizo.
   - RECONOCER: cada seña que haces se reconoce y se escribe en
     "Lo que dices". Se usa el MODELO DE IA si ya está entrenado
     (sign-model.js); si no, la comparación con ejemplos.

   Además maneja la tarjeta "Modelo de IA": entrenar, descargar, borrar.

   Las letras reconocidas seguidas se juntan en una palabra:
   H, O, L, A → "HOLA".
   ========================================================= */

import { createFeatureExtractor, toModelInput } from './sign-features.js';
import { Segmenter, Recognizer, summarize } from './sign-recognizer.js';
import { SignModel, MIN_EXAMPLES_PER_SIGN } from './sign-model.js';
import { normalizeText, makeSignKey, VALID_LETTERS, LETTER_PREFIX } from './text-to-sign.js';

const TARGET_EXAMPLES = 5;   // ejemplos recomendados por seña
const GAP_RESET_MS = 1000;   // si no llegan cuadros en este tiempo, se reinicia el corte
const PERSON_KEY = 'senas-conecta:person';

export function initRecognitionView({ detection, examples, signModel }) {
  const stateEl = document.getElementById('recognize-state');
  const transcriptEl = document.getElementById('transcript');
  const recognizeStatus = document.getElementById('recognize-status');
  const recognizeButton = document.getElementById('recognize-button');
  const clearButton = document.getElementById('clear-transcript');
  const badge = document.getElementById('sign-badge');
  const teachType = document.getElementById('teach-type');
  const teachLabel = document.getElementById('teach-label');
  const teachButton = document.getElementById('teach-button');
  const teachStatus = document.getElementById('teach-status');
  const learnedList = document.getElementById('learned-list');
  const undoButton = document.getElementById('undo-example');
  const exportButton = document.getElementById('export-examples');
  const importInput = document.getElementById('import-examples');
  const personInput = document.getElementById('teach-person');
  const engineInfo = document.getElementById('engine-info');
  const modelInfo = document.getElementById('model-info');
  const trainButton = document.getElementById('train-button');
  const downloadModelButton = document.getElementById('download-model');
  const deleteModelButton = document.getElementById('delete-model');
  const trainProgress = document.getElementById('train-progress');
  const trainStatus = document.getElementById('train-status');

  // Recordar quién está grabando
  personInput.value = localStorage.getItem(PERSON_KEY) ?? '';
  personInput.addEventListener('change', () => localStorage.setItem(PERSON_KEY, personInput.value.trim()));

  const extract = createFeatureExtractor();
  const segmenter = new Segmenter();
  const recognizer = new Recognizer();

  // Modo: 'off' (apagado) | 'recognize' (reconocer) | 'teach' (enseñar)
  let mode = 'off';
  let teachTarget = null; // { key, label } mientras se enseña
  let lastFrameTime = 0;
  const transcript = []; // [{ text, isLetter }]

  const setStatus = (el, message, kind = '') => {
    el.textContent = message;
    el.className = 'record-status ' + kind;
  };

  // ---------- Cambiar de modo ----------

  function setMode(newMode) {
    mode = newMode;
    segmenter.reset({ requireRest: true }); // empezar con las manos abajo
    badge.hidden = true;
    stateEl.textContent = { off: 'Apagado', recognize: 'Reconociendo', teach: 'Enseñando' }[mode];
    stateEl.className = 'state-pill ' + ({ recognize: 'on', teach: 'teach' }[mode] ?? '');
    recognizeButton.textContent = mode === 'recognize' ? '■ Pausar' : '▶ Reconocer';
    teachButton.textContent = mode === 'teach' ? '■ Terminar' : '● Enseñar';
    if (mode !== 'teach') teachTarget = null;
  }

  /** Revisa que la cámara esté lista antes de enseñar o reconocer. */
  function cameraReady(statusEl) {
    if (detection.isRunning()) {
      detection.enableAllDetectors();
      return true;
    }
    setStatus(statusEl, 'Primero toca "Iniciar cámara" arriba y espera a que carguen los detectores.', 'error');
    return false;
  }

  recognizeButton.addEventListener('click', () => {
    if (mode === 'recognize') {
      setMode('off');
      setStatus(recognizeStatus, 'Reconocimiento en pausa.');
      return;
    }
    if (!cameraReady(recognizeStatus)) return;
    if (examples.examples.length === 0 && !signModel.ready) {
      setStatus(recognizeStatus, 'Todavía no le has enseñado ninguna seña. Usa "Enseñarle señas" abajo.', 'error');
      return;
    }
    setMode('recognize');
    setStatus(recognizeStatus, 'Listo. Haz una seña y baja las manos al terminar.');
  });

  clearButton.addEventListener('click', () => {
    transcript.length = 0;
    renderTranscript();
  });

  // ---------- Enseñar ----------

  teachType.addEventListener('change', () => {
    const isLetter = teachType.value === 'letter';
    teachLabel.placeholder = isLetter ? 'Ej: a, b, ñ' : 'Ej: hola, gracias';
    teachLabel.maxLength = isLetter ? 2 : 40;
  });

  function startTeaching() {
    const isLetter = teachType.value === 'letter';
    const text = normalizeText(teachLabel.value);
    if (!text) {
      setStatus(teachStatus, 'Escribe la palabra o letra que vas a enseñar.', 'error');
      return;
    }
    if (isLetter && !VALID_LETTERS.test(text)) {
      setStatus(teachStatus, 'Para letras escribe solo una letra (a–z, ñ) o ch, ll, rr.', 'error');
      return;
    }
    if (!personInput.value.trim()) {
      setStatus(teachStatus, 'Escribe tu nombre en "Persona" (sirve para que el modelo aprenda de varias personas).', 'error');
      personInput.focus();
      return;
    }
    if (!cameraReady(teachStatus)) return;
    localStorage.setItem(PERSON_KEY, personInput.value.trim());
    setMode('teach');
    teachTarget = { key: makeSignKey(text, isLetter), label: isLetter ? text.toUpperCase() : text };
    const have = examples.counts().get(teachTarget.key)?.count ?? 0;
    setStatus(teachStatus, `Haz la seña de "${teachTarget.label}" y baja las manos. ` +
      `Ejemplos: ${have} de ${TARGET_EXAMPLES}. Repite hasta tener ${TARGET_EXAMPLES}.`);
  }

  teachButton.addEventListener('click', () => {
    if (mode === 'teach') {
      setMode('off');
      setStatus(teachStatus, 'Listo. Ya puedes tocar "▶ Reconocer" arriba.', 'success');
    } else {
      startTeaching();
    }
  });
  teachLabel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && mode !== 'teach') startTeaching();
  });

  async function saveExample(summary, frames) {
    const target = teachTarget;
    try {
      await examples.add(target.key, target.label, summary, {
        person: personInput.value.trim(),
        input: toModelInput(frames),
      });
      const have = examples.counts().get(target.key)?.count ?? 0;
      const done = have >= TARGET_EXAMPLES;
      setStatus(teachStatus, `✓ Ejemplo ${have} de "${target.label}" guardado. ` +
        (done ? 'Ya tiene suficientes: toca "■ Terminar" o sigue para que aprenda mejor.'
          : `Repite la seña (meta: ${TARGET_EXAMPLES}).`), 'success');
    } catch (error) {
      setStatus(teachStatus, error.message, 'error');
    }
  }

  undoButton.addEventListener('click', async () => {
    const removed = await examples.removeLast();
    setStatus(teachStatus, removed ? `Se borró el último ejemplo de "${removed.label}".` : 'No hay ejemplos.');
  });

  // ---------- Cada cuadro de la cámara ----------

  detection.onFrame((results, aspect, time) => {
    if (mode === 'off') return;
    // Si hubo una pausa (cambiaste de pestaña), empezar de nuevo
    if (time - lastFrameTime > GAP_RESET_MS) segmenter.reset({ requireRest: true });
    lastFrameTime = time;

    const outcome = segmenter.push(extract(results, aspect), time);
    if (!outcome) return;
    if (outcome.event === 'start') {
      badge.hidden = false;
      return;
    }
    badge.hidden = true;
    if (outcome.event !== 'end') return; // muy corta: se ignora

    const summary = summarize(outcome.frames);
    if (mode === 'teach' && teachTarget) saveExample(summary, outcome.frames);
    else if (mode === 'recognize') handleRecognition(summary, outcome.frames);
  });

  /** Reconoce con el modelo de IA si existe; si no, comparando con los ejemplos. */
  function recognize(summary, frames) {
    if (signModel.ready) {
      const result = signModel.predict(toModelInput(frames));
      return result && { ...result, confidence: Math.round(result.probability * 100) };
    }
    return recognizer.classify(summary);
  }

  function handleRecognition(summary, frames) {
    const result = recognize(summary, frames);
    if (!result) return;
    if (!result.accepted) {
      setStatus(recognizeStatus, `No reconocí esa seña (lo más parecido: "${result.label}"). ` +
        'Inténtalo de nuevo o enséñale más ejemplos.', 'error');
      return;
    }
    if (result.ambiguous && result.second) {
      setStatus(recognizeStatus, `¿"${result.label}" o "${result.second.label}"? Repítela, ` +
        'o enséñale más ejemplos de las dos para que las distinga.', 'error');
      return;
    }
    const isLetter = result.key.startsWith(LETTER_PREFIX);
    transcript.push({ text: isLetter ? result.key.slice(LETTER_PREFIX.length) : result.label, isLetter });
    renderTranscript();
    setStatus(recognizeStatus, `✓ "${result.label}" (seguridad ${result.confidence} %)`, 'success');
  }

  /** Las letras seguidas se juntan en una palabra (H-O-L-A → HOLA). */
  function renderTranscript() {
    let text = '';
    transcript.forEach((token, i) => {
      const glued = token.isLetter && transcript[i - 1]?.isLetter;
      text += (i === 0 || glued ? '' : ' ') + (token.isLetter ? token.text.toUpperCase() : token.text);
    });
    transcriptEl.textContent = text;
  }

  // ---------- Lista de señas aprendidas ----------

  function renderLearned() {
    recognizer.setExamples(examples.examples);
    learnedList.replaceChildren();
    const counts = [...examples.counts()].sort(([a], [b]) => a.localeCompare(b, 'es'));
    if (counts.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'library-empty';
      empty.textContent = 'Aún no le has enseñado señas.';
      learnedList.append(empty);
      return;
    }
    for (const [key, { label, count }] of counts) {
      const row = document.createElement('li');
      row.className = 'library-row learned-row';
      const name = document.createElement('span');
      name.className = 'library-name';
      name.textContent = key.startsWith(LETTER_PREFIX) ? `Letra ${label}` : label;
      const meta = document.createElement('span');
      meta.className = 'library-meta' + (count < MIN_EXAMPLES_PER_SIGN ? ' count-low' : '');
      const peopleCount = examples.counts().get(key)?.people.size ?? 0;
      meta.textContent = `${count} ${count === 1 ? 'ejemplo' : 'ejemplos'}` +
        (peopleCount ? ` · ${peopleCount} ${peopleCount === 1 ? 'persona' : 'personas'}` : '');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-small btn-danger';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', `Olvidar ${name.textContent}`);
      remove.addEventListener('click', () => {
        if (window.confirm(`¿Olvidar la seña "${name.textContent}" (${count} ejemplos)?`)) examples.removeKey(key);
      });
      row.append(name, meta, remove);
      learnedList.append(row);
    }
  }

  examples.addEventListener('change', () => {
    renderLearned();
    renderModel();
  });
  renderLearned();

  // ---------- Modelo de IA ----------

  function renderModel() {
    const info = signModel.info;
    if (info) {
      const where = info.source === 'app' ? 'incluido en la app' : 'entrenado en este dispositivo';
      modelInfo.textContent = `✓ Modelo ${where}: ${info.labels.length} señas, ${info.examples} ejemplos` +
        (info.people ? ` de ${info.people} ${info.people === 1 ? 'persona' : 'personas'}` : '') +
        `. Acertó el ${info.accuracy} % con ${info.testedWith}.`;
      engineInfo.textContent = `Usando: modelo de IA (${info.labels.length} señas).`;
    } else {
      modelInfo.textContent = 'Todavía no hay modelo. Cuando tengas ejemplos de varias personas, entrénalo aquí.';
      engineInfo.textContent = 'Usando: comparación con tus ejemplos (sin modelo de IA).';
    }
    downloadModelButton.disabled = !info;
    deleteModelButton.disabled = info?.source !== 'local';
    const total = examples.examples.filter((e) => e.input).length;
    const people = examples.people().length;
    trainButton.title = `${total} ejemplos de ${people} personas`;
  }

  signModel.addEventListener('change', renderModel);
  renderModel();

  trainButton.addEventListener('click', async () => {
    const problem = SignModel.checkData(examples.examples);
    if (problem) {
      setStatus(trainStatus, problem, 'error');
      return;
    }
    const wasMode = mode;
    setMode('off'); // no reconocer mientras entrena
    trainButton.disabled = true;
    trainProgress.hidden = false;
    trainProgress.value = 0;
    try {
      const info = await signModel.train(examples.examples, (text, fraction) => {
        setStatus(trainStatus, text);
        trainProgress.value = fraction;
      });
      setStatus(trainStatus, `✓ Modelo listo: acierta el ${info.accuracy} % con ${info.testedWith}.` +
        (info.accuracy < 80 ? ' Para mejorarlo, agrega más ejemplos y de más personas.' : ''), 'success');
    } catch (error) {
      console.error(error);
      setStatus(trainStatus, 'No se pudo entrenar: ' + error.message, 'error');
    } finally {
      trainButton.disabled = false;
      trainProgress.hidden = true;
      if (wasMode === 'recognize') setMode('recognize');
    }
  });

  downloadModelButton.addEventListener('click', () => {
    signModel.download();
    setStatus(trainStatus, 'Se descargan 2 archivos: modelo-senas.json y modelo-senas.weights.bin. ' +
      'Ponlos en la carpeta "model" del proyecto para que la app los use en todos los celulares.');
  });

  deleteModelButton.addEventListener('click', async () => {
    if (!window.confirm('¿Borrar el modelo entrenado en este dispositivo? Los ejemplos no se borran.')) return;
    await signModel.remove();
    setStatus(trainStatus, 'Modelo borrado.');
  });

  // ---------- Exportar / importar ejemplos ----------

  exportButton.addEventListener('click', () => {
    const blob = new Blob([examples.exportJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ejemplos-senas.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus(teachStatus, 'Archivo "ejemplos-senas.json" descargado.');
  });

  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    importInput.value = '';
    if (!file) return;
    try {
      const count = await examples.importJSON(await file.text());
      setStatus(teachStatus, `✓ Se importaron ${count} ejemplos.`, 'success');
    } catch (error) {
      setStatus(teachStatus, error.message, 'error');
    }
  });

  return {
    /** Al salir de la pestaña se apaga el modo actual. */
    pause: () => {
      if (mode !== 'off') setMode('off');
    },
  };
}
