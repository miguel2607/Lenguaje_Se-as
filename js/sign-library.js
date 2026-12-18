/* =========================================================
   Biblioteca de señas

   Las señas vienen de dos lugares:
   1. data/signs.json → señas "oficiales" que viajan con la app
      (todos los que abran la app las tienen).
   2. localStorage    → señas que grabaste en ESTE navegador.
      Si una palabra está en los dos, gana la grabada aquí.

   Con "Exportar" descargas todas en un archivo .json; si reemplazas
   data/signs.json por ese archivo, quedan incluidas en la app.
   ========================================================= */

import { isValidSign, packSign, unpackSign } from './sign-format.js';
import { normalizeText, LETTER_PREFIX } from './text-to-sign.js';

const STORAGE_KEY = 'senas-conecta:signs';
const BUNDLED_URL = 'data/signs.json';

/** Aplica una función a cada seña de un objeto { clave: seña }. */
function mapSigns(signs, fn) {
  return Object.fromEntries(Object.entries(signs).map(([key, sign]) => [key, fn(sign)]));
}

/** Clave con la que se guarda una palabra o una letra. */
export function makeSignKey(text, isLetter) {
  const normalized = normalizeText(text);
  return isLetter ? LETTER_PREFIX + normalized : normalized;
}

// EventTarget permite avisar "la biblioteca cambió" a quien escuche
export class SignLibrary extends EventTarget {
  constructor() {
    super();
    this.bundled = {}; // señas de data/signs.json
    this.local = {};   // señas grabadas en este navegador
  }

  async load() {
    try {
      const response = await fetch(BUNDLED_URL, { cache: 'no-cache' });
      if (response.ok) {
        const data = await response.json();
        this.bundled = mapSigns(data.signs ?? {}, unpackSign);
      }
    } catch (error) {
      console.warn('No se pudo leer data/signs.json:', error);
    }
    try {
      this.local = mapSigns(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'), unpackSign);
    } catch {
      this.local = {};
    }
    this.notifyChange();
  }

  get(key) {
    return this.local[key] ?? this.bundled[key] ?? null;
  }

  /** Lista de todas las señas: [{ key, sign, source: 'local' | 'app' }] ordenadas. */
  list() {
    const keys = new Set([...Object.keys(this.bundled), ...Object.keys(this.local)]);
    return [...keys].sort((a, b) => a.localeCompare(b, 'es')).map((key) => ({
      key,
      sign: this.get(key),
      source: key in this.local ? 'local' : 'app',
    }));
  }

  save(key, sign) {
    const previous = this.local[key];
    this.local[key] = sign;
    try {
      this.persist();
    } catch (error) {
      // El almacenamiento del navegador es limitado (unos 5 MB)
      if (previous) this.local[key] = previous; else delete this.local[key];
      throw new Error('No hay más espacio para guardar señas en este navegador. ' +
        'Exporta tus señas a un archivo y borra algunas.');
    }
    this.notifyChange();
  }

  remove(key) {
    delete this.local[key];
    this.persist();
    this.notifyChange();
  }

  persist() {
    // Se guarda en formato compacto para que quepan más señas
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mapSigns(this.local, packSign)));
  }

  /** Texto JSON con todas las señas (de la app + locales). */
  exportJSON() {
    const signs = {};
    for (const { key, sign } of this.list()) signs[key] = packSign(sign);
    return JSON.stringify({ version: 1, signs });
  }

  /** Agrega las señas de un archivo exportado. Devuelve cuántas importó. */
  importJSON(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('El archivo no es un JSON válido.');
    }
    const entries = [];
    for (const [key, raw] of Object.entries(data?.signs ?? {})) {
      try {
        const sign = unpackSign(raw);
        if (isValidSign(sign)) entries.push([key, sign]);
      } catch {
        // seña dañada: se ignora
      }
    }
    if (entries.length === 0) throw new Error('El archivo no contiene señas válidas.');

    const backup = { ...this.local };
    for (const [key, sign] of entries) this.local[key] = sign;
    try {
      this.persist();
    } catch {
      this.local = backup;
      throw new Error('Las señas no caben en el almacenamiento del navegador.');
    }
    this.notifyChange();
    return entries.length;
  }

  notifyChange() {
    this.dispatchEvent(new Event('change'));
  }
}
