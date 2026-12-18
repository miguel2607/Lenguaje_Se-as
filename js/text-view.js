/* =========================================================
   Vista "Texto a señas"

   - Escribes un texto y el personaje lo "dice" en señas.
   - Debajo se ve la secuencia: cada palabra con seña grabada aparece
     en verde; las que se deletrean, letra por letra.
   - Al final está la lista de señas guardadas (reproducir, borrar,
     exportar e importar).
   ========================================================= */

import { Avatar } from './avatar.js';
import { createAvatar3D } from './avatar3d.js';
import { SignPlayer } from './sign-player.js';
import { textToSequence, LETTER_PREFIX } from './text-to-sign.js';

export function initTextView({ library }) {
  const avatarCanvas = document.getElementById('avatar-canvas');
  const caption = document.getElementById('avatar-caption');
  const form = document.getElementById('translate-form');
  const textInput = document.getElementById('translate-input');
  const speedSelect = document.getElementById('speed-select');
  const stopButton = document.getElementById('stop-button');
  const sequenceList = document.getElementById('sequence-list');
  const libraryList = document.getElementById('library-list');
  const libraryCount = document.getElementById('library-count');
  const exportButton = document.getElementById('export-button');
  const importInput = document.getElementById('import-input');
  const libraryStatus = document.getElementById('library-status');

  // Personaje: primero intentamos el 3D. Si el celular no soporta 3D
  // (WebGL) o no carga la librería, usamos el personaje 2D.
  let avatar = null;
  let player = null;
  const ready = (async () => {
    try {
      avatar = await createAvatar3D(avatarCanvas);
    } catch (error) {
      console.warn('Personaje 3D no disponible, se usa el 2D:', error);
      // Un canvas que ya intentó 3D no sirve para 2D: lo cambiamos por uno nuevo
      const fresh = avatarCanvas.cloneNode();
      avatarCanvas.replaceWith(fresh);
      avatar = new Avatar(fresh);
    }
    player = new SignPlayer(avatar);
  })();

  // ---------- Traducir y reproducir ----------

  /** Muestra la secuencia como "fichas"; resalta la que se está reproduciendo. */
  function renderSequence(items) {
    sequenceList.replaceChildren();
    for (const item of items) {
      const chip = document.createElement('li');
      chip.className = 'chip ' + (item.kind === 'sign' ? 'chip-sign' : 'chip-letter') +
        (item.kind === 'letter' && !item.sign ? ' chip-missing' : '');
      chip.textContent = item.kind === 'letter' ? item.label.toUpperCase() : item.label;
      chip.title = item.kind === 'sign' ? 'Seña grabada'
        : item.sign ? `Letra grabada (deletreo de "${item.word}")`
        : `Letra sin grabar (deletreo de "${item.word}")`;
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

  let runCount = 0; // para saber si una reproducción fue reemplazada por otra
  async function playItems(items) {
    const run = ++runCount;
    await ready; // esperar a que el personaje esté listo
    stopButton.disabled = false;
    await player.play(items, {
      speed: Number(speedSelect.value),
      onItem: (i) => highlight(i, items),
    });
    if (run === runCount) stopButton.disabled = true;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault(); // evita que la página se recargue
    const items = textToSequence(textInput.value, library);
    renderSequence(items);
    if (items.length === 0) {
      caption.textContent = 'Escribe algo para traducir.';
      return;
    }
    playItems(items);
  });

  stopButton.addEventListener('click', () => {
    player?.stop();
    highlight(-1);
    stopButton.disabled = true;
  });

  // ---------- Lista de señas guardadas ----------

  function renderLibrary() {
    const entries = library.list();
    const words = entries.filter((e) => !e.key.startsWith(LETTER_PREFIX)).length;
    const letters = entries.length - words;
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    libraryCount.textContent = `${plural(words, 'palabra', 'palabras')} · ${plural(letters, 'letra', 'letras')}`;
    libraryList.replaceChildren();

    if (entries.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'library-empty';
      empty.textContent = 'Aún no hay señas. Grábalas en la pestaña "Cámara".';
      libraryList.append(empty);
      return;
    }

    for (const { key, sign, source } of entries) {
      const row = document.createElement('li');
      row.className = 'library-row';

      const name = document.createElement('span');
      name.className = 'library-name';
      name.textContent = key.startsWith(LETTER_PREFIX)
        ? `Letra ${key.slice(LETTER_PREFIX.length).toUpperCase()}`
        : key;

      const meta = document.createElement('span');
      meta.className = 'library-meta';
      meta.textContent = `${(sign.duration / 1000).toFixed(1)} s · ${source === 'local' ? 'grabada aquí' : 'incluida en la app'}`;

      const playButton = document.createElement('button');
      playButton.type = 'button';
      playButton.className = 'btn btn-small';
      playButton.textContent = '▶';
      playButton.setAttribute('aria-label', `Reproducir ${name.textContent}`);
      playButton.addEventListener('click', () => {
        const items = [{ kind: 'sign', label: name.textContent, sign }];
        renderSequence(items);
        playItems(items);
        document.querySelector('.avatar-stage').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });

      row.append(name, meta, playButton);

      // Solo se pueden borrar las grabadas en este navegador
      if (source === 'local') {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'btn btn-small btn-danger';
        deleteButton.textContent = '✕';
        deleteButton.setAttribute('aria-label', `Borrar ${name.textContent}`);
        deleteButton.addEventListener('click', () => {
          if (window.confirm(`¿Borrar la seña "${name.textContent}"? No se puede deshacer.`)) {
            library.remove(key);
          }
        });
        row.append(deleteButton);
      }
      libraryList.append(row);
    }
  }

  library.addEventListener('change', renderLibrary);
  renderLibrary();

  // ---------- Exportar / importar ----------

  exportButton.addEventListener('click', () => {
    // Crea un archivo en memoria y simula un clic para descargarlo
    const blob = new Blob([library.exportJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'signs.json';
    link.click();
    URL.revokeObjectURL(url);
    libraryStatus.textContent = 'Archivo "signs.json" descargado.';
  });

  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    if (!file) return;
    try {
      const count = library.importJSON(await file.text());
      libraryStatus.textContent = `✓ Se importaron ${count} señas.`;
    } catch (error) {
      libraryStatus.textContent = error.message;
    }
    importInput.value = ''; // permite volver a importar el mismo archivo
  });

  /** Llamar cuando la vista se vuelve visible (el canvas pudo cambiar de tamaño). */
  return { onShow: () => avatar?.resize() };
}
