/* =========================================================
   Almacén de videos de señas

   Los videos pesan mucho para localStorage (solo ~5 MB), así que se
   guardan en IndexedDB, la "base de datos" del navegador, que admite
   cientos de MB. Igual que las señas, quedan solo en ESTE navegador
   y en esta dirección (si cambia el enlace del túnel, no se ven).

   Cada video se guarda con la misma clave que su seña:
   "hola", "buenos dias", "letra:a"…
   ========================================================= */

const DB_NAME = 'senas-conecta';
const STORE = 'videos';

/** Convierte una petición de IndexedDB en una promesa. */
function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class VideoStore extends EventTarget {
  constructor() {
    super();
    this.keys = new Set(); // claves con video (para preguntar rápido)
    this.db = null;
  }

  async load() {
    try {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE);
      this.db = await request(open);
      const keys = await request(this.db.transaction(STORE).objectStore(STORE).getAllKeys());
      this.keys = new Set(keys);
      // Pedir al navegador que no borre los videos si le falta espacio
      navigator.storage?.persist?.().catch(() => {});
    } catch (error) {
      console.warn('No se pudo abrir el almacén de videos:', error);
    }
    this.notifyChange();
  }

  has(key) {
    return this.keys.has(key);
  }

  /** Devuelve el video (Blob) de una seña, o null. */
  async get(key) {
    if (!this.db || !this.has(key)) return null;
    const store = this.db.transaction(STORE).objectStore(STORE);
    return (await request(store.get(key))) ?? null;
  }

  async save(key, blob) {
    if (!this.db) throw new Error('Este navegador no permite guardar videos.');
    try {
      await request(this.db.transaction(STORE, 'readwrite').objectStore(STORE).put(blob, key));
    } catch {
      throw new Error('No hay espacio para guardar más videos en este celular.');
    }
    this.keys.add(key);
    this.notifyChange();
  }

  async remove(key) {
    if (!this.db || !this.has(key)) return;
    await request(this.db.transaction(STORE, 'readwrite').objectStore(STORE).delete(key));
    this.keys.delete(key);
    this.notifyChange();
  }

  notifyChange() {
    this.dispatchEvent(new Event('change'));
  }
}

/** Formato de video que entiende este navegador (iPhone: mp4; Android: webm). */
export function pickVideoFormat() {
  if (typeof MediaRecorder === 'undefined') return null;
  const options = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return options.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}
