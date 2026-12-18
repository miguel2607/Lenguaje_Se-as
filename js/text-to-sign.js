/* =========================================================
   Texto → secuencia de señas

   Reglas (versión inicial, simple a propósito):
   1. Se normaliza el texto: minúsculas, sin tildes (pero la "ñ" se
      conserva) y sin signos de puntuación.
   2. Se buscan videos grabados de hasta 3 palabras seguidas
      ("buenos días" antes que "buenos"), prefiriendo la más larga.
   3. Si una palabra no tiene video, se deletrea con el alfabeto
      manual (dactilología): una seña por letra.

   Importante: la LSC tiene su propia gramática y su propio orden de
   palabras; no es "español con las manos". Esta traducción palabra
   por palabra es solo un punto de partida.
   ========================================================= */

const MAX_PHRASE_WORDS = 3;

// Letras dobles del alfabeto manual colombiano que tienen seña propia
const DIGRAPHS = ['ch', 'll', 'rr'];

/** Letras válidas del alfabeto manual: a–z, ñ, números y ch, ll, rr. */
export const VALID_LETTERS = /^([a-zñ0-9]|ch|ll|rr)$/;

/** Prefijo con el que se guardan las letras en la biblioteca: "letra:a" */
export const LETTER_PREFIX = 'letra:';

/**
 * Normaliza un texto para usarlo como clave de búsqueda.
 * Ejemplo: "¡Buenos DÍAS, Señor!" → "buenos dias señor"
 */
export function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/ñ/g, '\u0000')                 // proteger la ñ
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // quitar tildes
    .replace(/\u0000/g, 'ñ')                 // devolver la ñ
    .replace(/[^a-zñ0-9\s]/g, ' ')           // quitar puntuación
    .replace(/\s+/g, ' ')
    .trim();
}

/** Separa una palabra en letras, juntando ch/ll/rr si tienen seña grabada. */
function splitIntoLetters(word, available) {
  const letters = [];
  for (let i = 0; i < word.length; i++) {
    const pair = word.slice(i, i + 2);
    if (DIGRAPHS.includes(pair) && available(LETTER_PREFIX + pair)) {
      letters.push(pair);
      i++;
    } else {
      letters.push(word[i]);
    }
  }
  return letters;
}

/** Clave con la que se guarda el video de una palabra o una letra. */
export function makeSignKey(text, isLetter) {
  const normalized = normalizeText(text);
  return isLetter ? LETTER_PREFIX + normalized : normalized;
}

/**
 * Convierte un texto en una lista de elementos a reproducir.
 * Cada elemento es:
 *   { kind: 'sign',   label: 'hola', video: 'hola' }                    palabra con video
 *   { kind: 'letter', label: 'a', word: 'ana', video: 'letra:a'|null }  letra deletreada
 * "videos" es el almacén de videos (video-store.js).
 */
export function textToSequence(text, videos) {
  const available = (key) => videos.has(key);
  const words = normalizeText(text).split(' ').filter(Boolean);
  const items = [];
  let i = 0;

  while (i < words.length) {
    let matched = false;
    // Probar primero frases largas (3 palabras), luego 2, luego 1
    for (let n = Math.min(MAX_PHRASE_WORDS, words.length - i); n >= 1; n--) {
      const phrase = words.slice(i, i + n).join(' ');
      if (available(phrase)) {
        items.push({ kind: 'sign', label: phrase, video: phrase });
        i += n;
        matched = true;
        break;
      }
    }

    if (!matched) {
      // Sin video: deletrear la palabra
      const word = words[i];
      for (const letter of splitIntoLetters(word, available)) {
        const key = LETTER_PREFIX + letter;
        items.push({ kind: 'letter', label: letter, word, video: available(key) ? key : null });
      }
      i++;
    }
  }
  return items;
}
