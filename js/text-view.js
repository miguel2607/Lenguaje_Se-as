/* =========================================================
   Pestaña "Texto a señas"

   - Escribes un texto y se reproducen los videos de las señas, uno
     tras otro.
   - Las palabras sin video se deletrean: cada letra con su video. Si
     una letra tampoco tiene video, se muestra en una tarjeta.
   - Debajo se ve la secuencia y la lista de videos guardados
     (reproducir, descargar y borrar).
   ========================================================= */

import { textToSequence, LETTER_PREFIX } from './text-to-sign.js';

// Tiempo que se muestra la tarjeta de una letra sin video
const CARD_MS = 900;

export function initTextView({ videos }) {
  const videoEl = document.getElementById('sign-video');
  const idlePanel = document.getElementById('player-idle');
  const card = document.getElementById('sign-card');
  const caption = document.getElementById('player-caption');
  const form = document.getElementById('translate-form');
  const textInput = document.getElementById('translate-input');
  const speedSelect = document.getElementById('speed-select');
  const stopButton = document.getElementById('stop-button');
  const sequenceList = document.getElementById('sequence-list');
  const libraryList = document.getElementById('library-list');
  const libraryCount = document.getElementById('library-count');

  /** Nombre para mostrar de una clave: "hola" o "Letra A". */
  const displayName = (key) => (key.startsWith(LETTER_PREFIX)
    ? `Letra ${key.slice(LETTER_PREFIX.length).toUpperCase()}`
    : key);

  // ---------- Secuencia ----------

  /** Muestra la secuencia como "fichas"; resalta la que se está reproduciendo. */
  function renderSequence(items) {
    sequenceList.replaceChildren();
    for (const item of items) {
      const chip = document.createElement('li');
      chip.className = 'chip ' + (item.kind === 'sign' ? 'chip-sign' : 'chip-letter') +
        (item.video ? '' : ' chip-missing');
      chip.textContent = item.kind === 'letter' ? item.label.toUpperCase() : item.label;
      chip.title = item.kind === 'sign' ? 'Palabra con video'
        : item.video ? `Letra con video (deletreo de "${item.word}")`
        : `Letra sin video (deletreo de "${item.word}")`;
      sequenceList.append(chip);
    }
  }

  function highlight(index, items) {
    [...sequenceList.children].forEach((chip, i) => chip.classList.toggle('active', i === index));
    if (index < 0) {
      caption.textContent = '';
      return;
    }
    const item = items[index];
    caption.textContent = item.kind === 'sign'
      ? item.label
      : `${item.word}  ·  letra ${item.label.toUpperCase()}`;
  }

  // ---------- Reproducción ----------

  let videoUrl = null;
  function clearVideo() {
    videoEl.pause();
    videoEl.hidden = true;
    videoEl.removeAttribute('src');
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = null;
  }

  /** Vuelve a la pantalla de espera con el logo. */
  function showIdle() {
    clearVideo();
    card.hidden = true;
    idlePanel.hidden = false;
    highlight(-1);
    stopButton.disabled = true;
  }

  let runCount = 0; // cada reproducción nueva (o "Detener") cancela la anterior
  const isCurrent = (run) => run === runCount;

  /** Reproduce un video guardado y espera a que termine (o a que lo detengan). */
  async function playVideo(key, speed, run) {
    const blob = await videos.get(key);
    if (!blob || !isCurrent(run)) return;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(blob);
    videoEl.src = videoUrl;
    videoEl.hidden = false;
    await new Promise((resolve) => {
      videoEl.onended = resolve;
      videoEl.onerror = resolve; // video dañado: seguimos con el siguiente
      videoEl.onpause = () => { if (!isCurrent(run)) resolve(); };
      videoEl.playbackRate = speed;
      videoEl.play().then(() => { videoEl.playbackRate = speed; }).catch(resolve);
    });
  }

  /** Muestra una tarjeta con el texto (letra sin video) durante un momento. */
  async function showCard(text, speed, run) {
    clearVideo();
    card.textContent = text;
    card.hidden = false;
    await new Promise((r) => setTimeout(r, CARD_MS / speed));
    if (isCurrent(run)) card.hidden = true;
  }

  async function playItems(items) {
    const run = ++runCount;
    const speed = Number(speedSelect.value);
    idlePanel.hidden = true;
    stopButton.disabled = false;

    for (let i = 0; i < items.length; i++) {
      if (!isCurrent(run)) return;
      const item = items[i];
      highlight(i, items);
      if (item.video) await playVideo(item.video, speed, run);
      else await showCard(item.label.toUpperCase(), speed, run);
    }
    if (isCurrent(run)) showIdle();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault(); // evita que la página se recargue
    const items = textToSequence(textInput.value, videos);
    renderSequence(items);
    if (items.length === 0) {
      caption.textContent = 'Escribe algo para traducir.';
      return;
    }
    playItems(items);
  });

  stopButton.addEventListener('click', () => {
    runCount++; // cancela la reproducción en curso
    showIdle();
  });

  // ---------- Lista de videos guardados ----------

  /** Descarga el video al celular (sirve para guardarlo o pasarlo a otro lado). */
  async function download(key) {
    const blob = await videos.get(key);
    if (!blob) return;
    const extension = blob.type.includes('mp4') ? 'mp4' : blob.type.includes('quicktime') ? 'mov' : 'webm';
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${key.replace(':', '-').replace(/ /g, '-')}.${extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function smallButton(text, label, onClick, extraClass = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-small ' + extraClass;
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', onClick);
    return button;
  }

  function renderLibrary() {
    const keys = [...videos.keys].sort((a, b) => a.localeCompare(b, 'es'));
    const letters = keys.filter((k) => k.startsWith(LETTER_PREFIX)).length;
    const words = keys.length - letters;
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    libraryCount.textContent = `${plural(words, 'palabra', 'palabras')} · ${plural(letters, 'letra', 'letras')}`;
    libraryList.replaceChildren();

    if (keys.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'library-empty';
      empty.textContent = 'Aún no hay videos. Grábalos en la pestaña "Grabar señas".';
      libraryList.append(empty);
      return;
    }

    for (const key of keys) {
      const name = displayName(key);
      const row = document.createElement('li');
      row.className = 'library-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'library-name';
      nameEl.textContent = name;

      const play = smallButton('▶', `Reproducir ${name}`, () => {
        const isLetter = key.startsWith(LETTER_PREFIX);
        const label = isLetter ? key.slice(LETTER_PREFIX.length) : key;
        const items = [isLetter
          ? { kind: 'letter', label, word: label, video: key }
          : { kind: 'sign', label, video: key }];
        renderSequence(items);
        playItems(items);
        document.querySelector('.player-stage').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      const save = smallButton('⬇', `Descargar ${name}`, () => download(key));
      const remove = smallButton('✕', `Borrar ${name}`, () => {
        if (window.confirm(`¿Borrar el video de "${name}"? No se puede deshacer.`)) videos.remove(key);
      }, 'btn-danger');

      row.append(nameEl, play, save, remove);
      libraryList.append(row);
    }
  }

  videos.addEventListener('change', renderLibrary);
  renderLibrary();

  /** Al salir de la pestaña se detiene lo que se esté reproduciendo. */
  return {
    pause: () => {
      runCount++;
      showIdle();
    },
  };
}
