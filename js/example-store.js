/* =========================================================
   Ejemplos de señas para el reconocimiento

   Cada ejemplo es una seña que hiciste mientras le "enseñabas" a la
   app: { id, key, label, summary, created }. "summary" es el resumen
   del movimiento (24 cuadros con posición y forma de cada mano),
   pesa unos 15 KB.

   Se guardan en IndexedDB (db.js), solo en este celular. Con
   Exportar/Importar se pueden pasar a otro celular o guardar copia.
   ========================================================= */

import { request, store, STORES } from './db.js';
import { SAMPLE_FRAMES } from './sign-recognizer.js';

export class ExampleStore extends EventTarget {
  constructor() {
    super();
    this.examples = [];
  }

  async load() {
    try {
      this.examples = await request((await store(STORES.examples)).getAll());
    } catch (error) {
      console.warn('No se pudieron leer los ejemplos:', error);
    }
    this.notifyChange();
  }

  /** Cuántos ejemplos hay de cada seña: Map(key → { label, count }). */
  counts() {
    const counts = new Map();
    for (const e of this.examples) {
      const entry = counts.get(e.key) ?? { label: e.label, count: 0 };
      entry.count++;
      counts.set(e.key, entry);
    }
    return counts;
  }

  async add(key, label, summary) {
    const example = { id: crypto.randomUUID?.() ?? String(Date.now() + Math.random()), key, label, summary, created: Date.now() };
    try {
      await request((await store(STORES.examples, 'readwrite')).put(example, example.id));
    } catch {
      throw new Error('No hay espacio para guardar más ejemplos en este celular.');
    }
    this.examples.push(example);
    this.notifyChange();
    return example;
  }

  /** Borra todos los ejemplos de una seña. */
  async removeKey(key) {
    const s = await store(STORES.examples, 'readwrite');
    for (const e of this.examples.filter((x) => x.key === key)) s.delete(e.id);
    await new Promise((resolve) => { s.transaction.oncomplete = resolve; s.transaction.onerror = resolve; });
    this.examples = this.examples.filter((x) => x.key !== key);
    this.notifyChange();
  }

  /** Borra el último ejemplo guardado (si quedó mal). */
  async removeLast() {
    const last = this.examples.at(-1);
    if (!last) return null;
    await request((await store(STORES.examples, 'readwrite')).delete(last.id));
    this.examples.pop();
    this.notifyChange();
    return last;
  }

  exportJSON() {
    return JSON.stringify({ app: 'senas-conecta', type: 'examples', version: 1, examples: this.examples });
  }

  /** Agrega los ejemplos de un archivo exportado. Devuelve cuántos agregó. */
  async importJSON(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('El archivo no es un JSON válido.');
    }
    const known = new Set(this.examples.map((e) => e.id));
    const valid = (data?.examples ?? []).filter((e) => e && typeof e.key === 'string' &&
      typeof e.id === 'string' && Array.isArray(e.summary) && e.summary.length === SAMPLE_FRAMES && !known.has(e.id));
    if (valid.length === 0) throw new Error('El archivo no tiene ejemplos nuevos válidos.');
    const s = await store(STORES.examples, 'readwrite');
    for (const e of valid) s.put(e, e.id);
    await new Promise((resolve, reject) => { s.transaction.oncomplete = resolve; s.transaction.onerror = () => reject(s.transaction.error); });
    this.examples.push(...valid);
    this.notifyChange();
    return valid.length;
  }

  notifyChange() {
    this.dispatchEvent(new Event('change'));
  }
}
