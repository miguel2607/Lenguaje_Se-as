/* =========================================================
   Vista "Texto a señas"

   - Escribes un texto y se reproduce en señas: con los VIDEOS
     originales (uno tras otro) o con el personaje 3D, según "Mostrar".
     Si una seña no tiene video, la hace el personaje; si no tiene
     movimiento, se muestra su video.
   - Debajo se ve la secuencia: cada palabra con seña grabada aparece
     en verde; las que se deletrean, letra por letra.
   - Al final está la lista de señas guardadas (reproducir, borrar,
     exportar e importar).
   ========================================================= */

import { Avatar } from './avatar.js';
import { createAvatar3D } from './avatar3d.js';
import { SignPlayer } from './sign-player.js';
import { textToSequence, LETTER_PREFIX } from './text-to-sign.js';

const MODE_KEY = 'senas-conecta:mode';

export function initTextView({ library, videos }) {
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
  const videoEl = document.getElementById('sign-video');
  const modeSelect = document.getElementById('mode-select');

  // Recordar si prefieres ver videos o el personaje
  modeSelect.value = localStorage.getItem(MODE_KEY) ?? 'video';
  modeSelect.addEventListener('change', () => localStorage.setItem(MODE_KEY, modeSelect.value));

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

  /** ¿Este elemento se muestra con su video? */
  const usesVideo = (item) => Boolean(item.video) && (modeSelect.value === 'video' || !item.sign);

  /**
   * Agrupa la secuencia en tramos: cada video va solo; los elementos
   * seguidos que hace el personaje van juntos (así pasa de uno a otro
   * sin volver al reposo).
   */
  function splitIntoSegments(items) {
    const segments = [];
    items.forEach((item, index) => {
      const last = segments.at(-1);
      if (usesVideo(item)) segments.push({ video: item.video, start: index, items: [item] });
      else if (last && !last.video) last.items.push(item);
      else segments.push({ video: null, start: index, items: [item] });
    });
    return segments;
  }

  let videoUrl = null;
  function hideVideo() {
    videoEl.pause();
    videoEl.hidden = true;
    videoEl.removeAttribute('src');
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = null;
  }

  /** Reproduce un video guardado y espera a que termine (o a que lo detengan). */
  async function playVideo(key, speed, run) {
    const blob = await videos.get(key);
    if (!blob || run !== runCount) return run === runCount;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(blob);
    videoEl.src = videoUrl;
    videoEl.hidden = false;
    await new Promise((resolve) => {
      videoEl.onended = resolve;
      videoEl.onerror = resolve; // video dañado: seguimos con el siguiente
      videoEl.onpause = () => { if (run !== runCount) resolve(); };
      videoEl.play().then(() => { videoEl.playbackRate = speed; }).catch(resolve);
      videoEl.playbackRate = speed;
    });
    return run === runCount;
  }

  let runCount = 0; // para saber si una reproducción fue reemplazada por otra
  async function playItems(items) {
    const run = ++runCount;
    player?.stop();
    hideVideo();
    await ready; // esperar a que el personaje esté listo
    if (run !== runCount) return;
    stopButton.disabled = false;
    const speed = Number(speedSelect.value);

    for (const segment of splitIntoSegments(items)) {
      let ok;
      if (segment.video) {
        highlight(segment.start, items);
        ok = await playVideo(segment.video, speed, run);
      } else {
        hideVideo();
        ok = await player.play(segment.items, {
          speed,
          onItem: (i) => { if (i >= 0) highlight(segment.start + i, items); },
        });
      }
      if (!ok || run !== runCount) return;
    }
    // Al terminar: se queda el personaje en reposo
    hideVideo();
    highlight(-1);
    stopButton.disabled = true;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault(); // evita que la página se recargue
    const items = textToSequence(textInput.value, library, videos);
    renderSequence(items);
    if (items.length === 0) {
      caption.textContent = 'Escribe algo para traducir.';
      return;
    }
    playItems(items);
  });

  stopButton.addEventListener('click', () => {
    runCount++; // cancela la reproducción en curso
    player?.stop();
    hideVideo();
    highlight(-1);
    stopButton.disabled = true;
  });

  // ---------- Lista de señas guardadas ----------

  /** Todas las señas: las que tienen movimiento y las que solo tienen video. */
  function listEntries() {
    const entries = library.list().map((e) => ({ ...e, video: videos.has(e.key) }));
    const known = new Set(entries.map((e) => e.key));
    for (const key of videos.keys) {
      if (!known.has(key)) entries.push({ key, sign: null, source: 'local', video: true });
    }
    return entries.sort((a, b) => a.key.localeCompare(b.key, 'es'));
  }

  function renderLibrary() {
    const entries = listEntries();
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

    for (const { key, sign, source, video } of entries) {
      const row = document.createElement('li');
      row.className = 'library-row';

      const name = document.createElement('span');
      name.className = 'library-name';
      name.textContent = key.startsWith(LETTER_PREFIX)
        ? `Letra ${key.slice(LETTER_PREFIX.length).toUpperCase()}`
        : key;

      const meta = document.createElement('span');
      meta.className = 'library-meta';
      meta.textContent = [
        video ? '🎥 video' : null,
        sign ? `🧍 ${(sign.duration / 1000).toFixed(1)} s` : null,
        source === 'local' ? 'grabada aquí' : 'incluida en la app',
      ].filter(Boolean).join(' · ');

      const playButton = document.createElement('button');
      playButton.type = 'button';
      playButton.className = 'btn btn-small';
      playButton.textContent = '▶';
      playButton.setAttribute('aria-label', `Reproducir ${name.textContent}`);
      playButton.addEventListener('click', () => {
        const items = [{ kind: 'sign', label: name.textContent, sign, video: video ? key : null }];
        renderSequence(items);
        playItems(items);
        document.querySelector('.avatar-stage').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });

      row.append(name, meta, playButton);

      // Solo se pueden borrar las grabadas en este navegador
      if (source === 'local' || video) {
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'btn btn-small btn-danger';
        deleteButton.textContent = '✕';
        deleteButton.setAttribute('aria-label', `Borrar ${name.textContent}`);
        deleteButton.addEventListener('click', () => {
          if (window.confirm(`¿Borrar la seña "${name.textContent}" (video y movimiento)? No se puede deshacer.`)) {
            if (source === 'local' && sign) library.remove(key);
            videos.remove(key);
          }
        });
        row.append(deleteButton);
      }
      libraryList.append(row);
    }
  }

  library.addEventListener('change', renderLibrary);
  videos.addEventListener('change', renderLibrary);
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
