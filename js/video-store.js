/* =========================================================
   Almacén de videos de señas

   Los videos pesan mucho para localStorage (solo ~5 MB), así que se
   guardan en IndexedDB (ver db.js), que admite cientos de MB. Quedan
   solo en ESTE navegador y en esta dirección (si cambia el enlace del
   túnel, no se ven).

   Cada video se guarda con la clave de su seña:
   "hola", "buenos dias", "letra:a"…
   ========================================================= */

import { request, store, STORES } from './db.js';

export class VideoStore extends EventTarget {
  constructor() {
    super();
    this.keys = new Set(); // claves con video (para preguntar rápido)
    this.ready = false;
  }

  async load() {
    try {
      const keys = await request((await store(STORES.videos)).getAllKeys());
      this.keys = new Set(keys);
      this.ready = true;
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
    if (!this.has(key)) return null;
    return (await request((await store(STORES.videos)).get(key))) ?? null;
  }

  async save(key, blob) {
    if (!this.ready) throw new Error('Este navegador no permite guardar videos.');
    try {
      await request((await store(STORES.videos, 'readwrite')).put(blob, key));
    } catch {
      throw new Error('No hay espacio para guardar más videos en este celular.');
    }
    this.keys.add(key);
    this.notifyChange();
  }

  async remove(key) {
    if (!this.has(key)) return;
    await request((await store(STORES.videos, 'readwrite')).delete(key));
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
