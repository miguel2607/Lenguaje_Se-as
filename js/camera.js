/* =========================================================
   Cámara

   Funciones para encender y apagar la cámara, y para convertir los
   errores técnicos del navegador en mensajes claros en español.
   ========================================================= */

/** Error con un título y un mensaje entendibles para mostrar en pantalla. */
export class FriendlyError extends Error {
  constructor(title, message) {
    super(message);
    this.title = title;
  }
}

/** Revisa que el navegador permita usar la cámara y grabar video. */
function checkBrowserSupport() {
  // La cámara solo funciona en sitios seguros: https:// o localhost.
  if (!window.isSecureContext) {
    throw new FriendlyError(
      'Se necesita una conexión segura (HTTPS)',
      'Por seguridad, los navegadores solo permiten usar la cámara en páginas con HTTPS ' +
      'o en "localhost". Abre la app con un enlace https:// (revisa el README).'
    );
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new FriendlyError(
      'Tu navegador no es compatible',
      'Este navegador no permite usar la cámara desde una página web. ' +
      'Prueba con una versión reciente de Chrome (Android) o Safari (iPhone).'
    );
  }
}

/** Traduce los errores técnicos de la cámara a mensajes en español. */
function cameraErrorToFriendly(error) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new FriendlyError(
        'Permiso de cámara denegado',
        'No diste permiso para usar la cámara. Para activarlo: toca el ícono del candado ' +
        '(o de "ajustes") junto a la dirección de la página, busca "Cámara", elige "Permitir" ' +
        'y luego toca "Intentar de nuevo".'
      );
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new FriendlyError(
        'No encontramos una cámara',
        'Tu dispositivo no tiene una cámara disponible o no cumple lo necesario.'
      );
    case 'NotReadableError':
    case 'AbortError':
      return new FriendlyError(
        'La cámara está ocupada',
        'Otra aplicación (por ejemplo una videollamada) está usando la cámara. ' +
        'Ciérrala y toca "Intentar de nuevo".'
      );
    default:
      return new FriendlyError('No se pudo abrir la cámara', `Detalle técnico: ${error.message}`);
  }
}

/**
 * Pide permiso y enciende la cámara.
 * facingMode: 'user' = frontal (selfie), 'environment' = trasera.
 * size: resolución pedida. 1280x720 (720p) para grabar videos donde se
 * vean bien los dedos; la detección usa 640x480, que es más rápido.
 * Devuelve la transmisión de video (MediaStream).
 */
export async function openCamera(facingMode = 'user', size = { width: 1280, height: 720 }) {
  checkBrowserSupport();
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false, // las señas no necesitan sonido
      video: {
        facingMode,
        width: { ideal: size.width },
        height: { ideal: size.height },
      },
    });
  } catch (error) {
    throw cameraErrorToFriendly(error);
  }
}

/** Apaga la cámara (se apaga la lucecita del celular). */
export function closeCamera(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}
