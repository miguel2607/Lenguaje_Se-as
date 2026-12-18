/* =========================================================
   Base de datos del navegador (IndexedDB)

   Guarda cosas grandes que no caben en localStorage (~5 MB):
   - "videos":   los videos de las señas (pestaña "Grabar señas")
   - "examples": los ejemplos de señas para el reconocimiento
                 (pestaña "Cámara")

   Todo queda SOLO en este celular y en esta dirección web.
   ========================================================= */

const DB_NAME = 'senas-conecta';
// Al agregar un "cajón" (store) nuevo hay que subir este número
const DB_VERSION = 2;
export const STORES = { videos: 'videos', examples: 'examples' };

let dbPromise = null;

/** Convierte una petición de IndexedDB en una promesa. */
export function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Abre la base de datos (una sola vez) y crea los cajones que falten. */
export function openDb() {
  if (!dbPromise) {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      for (const name of Object.values(STORES)) {
        if (!open.result.objectStoreNames.contains(name)) open.result.createObjectStore(name);
      }
    };
    dbPromise = request(open).then((db) => {
      // Pedir al navegador que no borre los datos si le falta espacio
      navigator.storage?.persist?.().catch(() => {});
      return db;
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

/** Devuelve el cajón (store) para leer o escribir. */
export async function store(name, mode = 'readonly') {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}
