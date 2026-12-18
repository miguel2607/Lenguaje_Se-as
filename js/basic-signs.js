/* =========================================================
   Lista de señas básicas para empezar

   Es solo la LISTA de qué grabar (no contiene videos). En la
   pestaña "Grabar señas" aparece como fichas: tocas una, se prepara el
   grabador y la grabas. Las ya grabadas se marcan con ✓.

   Puedes agregar o quitar palabras aquí. Las frases de varias
   palabras ("buenos días") se reconocen como una sola seña.
   ========================================================= */

export const BASIC_WORDS = [
  // Saludos y cortesía
  'hola', 'adiós', 'buenos días', 'buenas tardes', 'buenas noches',
  'gracias', 'por favor', 'perdón', 'con gusto',
  // Respuestas
  'sí', 'no', 'bien', 'mal', 'más o menos',
  // Conversación
  'cómo estás', 'nombre', 'yo', 'tú', 'nosotros',
  'entender', 'no entiendo', 'repetir', 'despacio',
  // Preguntas
  'qué', 'dónde', 'cuándo', 'cómo', 'quién', 'cuánto', 'por qué',
  // Personas
  'familia', 'mamá', 'papá', 'hermano', 'amigo', 'sordo', 'oyente',
  // Necesidades
  'ayuda', 'agua', 'comer', 'baño', 'médico', 'dolor', 'emergencia',
  // Tiempo
  'hoy', 'mañana', 'ayer', 'ahora',
  // Otros
  'casa', 'trabajo', 'estudiar', 'te quiero',
];

// Alfabeto manual colombiano (incluye ñ, ch, ll, rr) y números
export const BASIC_LETTERS = [
  ...'abcdefghijklmnñopqrstuvwxyz'.split(''),
  'ch', 'll', 'rr',
  ...'0123456789'.split(''),
];
