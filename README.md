# Señas Conecta

Aplicación web (en camino a ser PWA) para que dos personas se comuniquen por videollamada desde el celular, con traducción entre **lengua de señas colombiana (LSC)** y texto.

> **Estado actual:**
> - **Paso 1 — Cámara:** detecta en tiempo real **manos, cara y postura** con MediaPipe, dibuja los puntos sobre el video y muestra los FPS.
> - **Paso 2 — Texto a señas:** escribes un texto y un **personaje 2D** lo dice en señas. Las señas se **graban con la cámara** (paso 1) y el personaje repite los movimientos.
>
> Todavía **no** reconoce señas (señas → texto) ni hace videollamada.

---

## Estructura del proyecto

```
lenguaje_señas/
├── index.html            Página: pestañas "Cámara" y "Texto a señas"
├── css/
│   └── styles.css        Estilos (primero para celular en vertical)
├── js/
│   ├── main.js           Paso 1 (cámara, MediaPipe, dibujo, FPS) + pestañas; conecta todo
│   ├── sign-format.js    Formato de una seña grabada y conversión al "espacio del personaje"
│   ├── recorder.js       Grabador: cuenta regresiva, graba video + movimiento, subir video
│   ├── video-store.js    Guarda los videos de las señas en el celular (IndexedDB)
│   ├── sign-library.js   Biblioteca de señas (data/signs.json + las grabadas en el navegador)
│   ├── text-to-sign.js   Convierte texto en una secuencia de señas / letras a deletrear
│   ├── avatar3d.js       Personaje 3D (Three.js) con el logo de Mocawa en la camisa
│   ├── avatar.js         Personaje 2D de respaldo (si el celular no soporta 3D) y utilidades
│   ├── sign-player.js    Anima la secuencia en el personaje con transiciones suaves
│   ├── sign-smoothing.js Quita el temblor de las grabaciones y rellena huecos cortos
│   ├── basic-signs.js    Lista de señas básicas para grabar (palabras, alfabeto, números)
│   └── text-view.js      Pantalla "Texto a señas": formulario, fichas y lista de señas
├── data/
│   └── signs.json        Señas incluidas con la app (empieza vacío)
├── assets/
│   └── mocawa-logo.png   Logo de Mocawa Resort que va en la camisa del personaje
├── .gitignore            Archivos que git no debe guardar
└── README.md             Este documento
```

No hay que instalar librerías: MediaPipe se descarga desde un CDN (jsDelivr) cuando abres la página. Por eso **necesitas internet** al menos la primera vez.

---

## 1. Probar en la computadora (localhost)

Los navegadores solo permiten la cámara en páginas **HTTPS** o en **localhost**. En tu computadora basta con un servidor local.

> ⚠️ No abras `index.html` con doble clic: la dirección empezaría con `file://` y los módulos de JavaScript no cargan.

Abre una terminal **en la carpeta del proyecto** y usa **una** de estas opciones:

**Opción A — con Python** (ya lo tienes instalado):

```powershell
python -m http.server 8000
```

**Opción B — con Node.js** (ya lo tienes instalado):

```powershell
npx serve -l 8000
```

Luego abre en Chrome o Edge: **http://localhost:8000**

Toca **"Iniciar cámara"**, acepta el permiso y espera a que carguen los modelos (la primera vez puede tardar de 10 a 30 segundos).

Para detener el servidor: `Ctrl + C` en la terminal.

---

## 2. Probar en el celular (HTTPS con un túnel)

El celular no puede usar `localhost` de tu computadora, y si entras por la IP de tu red (`http://192.168...`) el navegador **bloquea la cámara** por no ser HTTPS. La solución es un **túnel**: un servicio que crea una dirección pública `https://...` que apunta a tu servidor local.

Primero deja corriendo el servidor local del paso 1 (puerto 8000). Luego, en **otra** terminal:

### Opción A — Cloudflare Tunnel (recomendada, no requiere cuenta)

1. Instala `cloudflared`:
   ```powershell
   winget install --id Cloudflare.cloudflared
   ```
   (Cierra y vuelve a abrir la terminal después de instalar.)
2. Crea el túnel:
   ```powershell
   cloudflared tunnel --url http://localhost:8000
   ```
3. En la salida aparecerá una dirección parecida a `https://palabras-al-azar.trycloudflare.com`. Ábrela en el celular.

### Opción B — ngrok (requiere cuenta gratuita)

1. Crea una cuenta en https://ngrok.com y copia tu *authtoken* desde el panel.
2. Instala y configura:
   ```powershell
   winget install --id ngrok.ngrok
   ```
   ```powershell
   ngrok config add-authtoken TU_TOKEN
   ```
3. Crea el túnel:
   ```powershell
   ngrok http 8000
   ```
4. Abre en el celular la dirección `https://....ngrok-free.app` que aparece en "Forwarding". La primera vez ngrok muestra una página de aviso: toca "Visit Site".

> 🔒 Cualquiera con el enlace del túnel puede abrir tu página mientras esté activo. Ciérralo (`Ctrl + C`) cuando termines. El video **no** viaja por el túnel: se procesa dentro del celular.

---

## 3. Texto a señas (paso 2): cómo funciona

### La idea

En vez de dibujar a mano cada seña, **una persona que sepa LSC la hace frente a la cámara**: MediaPipe captura cómo se mueven sus manos, brazos y cara, y un **personaje 2D** repite esos movimientos. Para agregar una seña nueva basta con grabarla.

```
Grabar (pestaña Cámara)                    Reproducir (pestaña Texto a señas)
cámara → MediaPipe → puntos → seña  ──→  texto → secuencia → personaje 2D animado
                                ↓
                       biblioteca de señas
```

### Grabar una seña

1. En la pestaña **Cámara**, toca **Iniciar cámara** y espera a ver los puntos.
2. Aléjate hasta que se vean **tus hombros y tus manos**.
3. En **Grabar una seña** elige **Palabra** o **Letra**, escribe cuál es (por ejemplo `hola` o `a`) y la duración.
4. Toca **Grabar**: hay una cuenta regresiva de 3 segundos y luego graba. Haz la seña.
5. Se guardan automáticamente **dos cosas**: el **video original** y el **movimiento** (los puntos) para el personaje 3D.

**Subir un video ya grabado:** escribe la palabra o letra y toca **📁 Subir un video ya grabado** para elegir un video de la galería (por ejemplo, grabado con la cámara normal del celular). De ese video se guarda solo el video, sin movimiento para el personaje. Recórtalo antes para que tenga solo la seña (máximo 80 MB).

**Consejos para grabar bien:** celular apoyado o en trípode, encuadre de la cintura hacia arriba, buena luz de frente, fondo liso, y empezar y terminar con las manos abajo para que las señas encadenen bien.

### Traducir texto

1. En **Texto a señas**, escribe la frase y toca **Traducir**.
2. Cada palabra **con seña grabada** se reproduce (ficha morada). Con **Mostrar → Video original** se ven tus videos uno tras otro; con **Mostrar → Personaje 3D** la hace el personaje. Si una seña no tiene video la hace el personaje, y si solo tiene video se muestra el video.
3. Las palabras **sin seña** se **deletrean** con el alfabeto manual (fichas grises). Si la letra tampoco está grabada, el personaje muestra la letra en una tarjeta (ficha punteada).
4. Se reconocen frases de hasta 3 palabras: si grabas `buenos dias`, tiene prioridad sobre `buenos` + `dias`.
5. Mayúsculas, tildes y signos no importan (`¡Buenos DÍAS!` = `buenos dias`). La **ñ** sí se respeta.

### Dónde se guardan las señas

- Las que grabas quedan **solo en ese navegador y ese dispositivo**. Los movimientos van en `localStorage` (unos 70 KB por seña, caben unas 60–70) y los **videos en IndexedDB** (de 0,5 a 1 MB por seña; caben cientos).
- Si cambia la dirección (por ejemplo, un enlace nuevo del túnel de Cloudflare), el navegador la trata como otra página y **no verá las señas guardadas en la anterior**.
- Con **Exportar** descargas `signs.json` con los **movimientos** (los videos no se incluyen). Con **Importar** los cargas en otro dispositivo.
- Para que **todos** los que usen la app tengan las señas: reemplaza `data/signs.json` del proyecto por el archivo exportado y haz commit.

### ⚠️ Limitaciones importantes

- **La app no trae señas incluidas.** No inventé señas de LSC: deben grabarlas personas que conozcan la lengua y, en lo posible, validarlas con la comunidad sorda. El diccionario del **INSOR** es una buena referencia.
- **La traducción es palabra por palabra.** La LSC tiene su propia gramática y su propio orden de palabras, que no son los del español. Esto es un punto de partida y no una traducción real.
- El personaje refleja lo que capturó MediaPipe: si una mano se perdió más de medio segundo durante la grabación, el personaje mostrará esa mano relajada. Los cortes cortos se rellenan solos. Graba con buena luz y fondo despejado.
- La seña se ve **sin espejo**, como si el personaje estuviera frente a ti: si se grabó con la mano derecha, en pantalla aparece al lado izquierdo.

---

## 4. Qué verificar (lista de pruebas)

| Prueba | Resultado esperado |
|---|---|
| Abrir la página y tocar "Iniciar cámara" | El navegador pide permiso de cámara |
| Aceptar el permiso | Se ve tu imagen como espejo, luego "Cargando…" |
| Mostrar las manos | Líneas verdes sobre dedos y palma (hasta 2 manos) |
| Mirar a la cámara | Contorno azul de cara, ojos, cejas y labios |
| Alejarte para que se vea el torso | Esqueleto naranja en hombros, brazos y cuerpo |
| Mirar el indicador arriba a la izquierda | Verde (≥ 20 FPS), amarillo (12–19) o rojo (< 12) |
| Desactivar "Cara" o "Postura" | Desaparecen esos puntos y suben los FPS |
| Negar el permiso de cámara | Mensaje en español explicando cómo activarlo |
| Abrir por `http://192.168.x.x` en el celular | Mensaje "Se necesita una conexión segura (HTTPS)" |
| Tocar "Grabar" sin haber iniciado la cámara | Mensaje "Primero toca Iniciar cámara…" |
| Grabar la palabra `hola` | Cuenta 3-2-1, indicador rojo "Grabando" y luego "✓ Guardada" |
| En "Texto a señas" escribir `hola` y Traducir | El personaje repite tu seña; ficha verde resaltada |
| Escribir `hola ana` | `hola` en seña y luego A-N-A deletreado (tarjetas con la letra) |
| Cambiar la velocidad a 0,5× | El personaje se mueve más lento |
| Exportar y luego borrar e Importar | La seña vuelve a aparecer en "Mis señas" |

**¿Qué FPS son aceptables?** Para reconocer señas en pasos futuros, unos **15 FPS o más** es razonable. Si tu celular va lento, desactiva la cara o la postura y observa cuánto mejora. Al grabar, los tres detectores se encienden solos.

---

## 5. Problemas comunes

- **"No se pudo cargar la detección"**: no hay internet o el CDN está bloqueado (algunas redes de universidades o empresas lo hacen). Prueba con otra red o con datos móviles.
- **Permiso negado por error**: en Chrome Android toca el candado junto a la dirección → *Permisos* → *Cámara* → *Permitir*. En iPhone: *Ajustes → Safari → Cámara*.
- **"La cámara está ocupada"**: cierra otras apps que usen la cámara (WhatsApp, Meet, Zoom).
- **Puntos desalineados con el video**: recarga la página; suele pasar al girar el celular durante la carga.
- **"No se vio bien tu cuerpo durante la grabación"**: aléjate de la cámara para que se vean los hombros.
- **Las señas grabadas no aparecen en el celular**: se guardan por dispositivo y por dirección web. Cada túnel de Cloudflare tiene una dirección nueva, así que las señas grabadas con un túnel no aparecen en el siguiente. Exporta antes de cerrar el túnel.

---

## 6. Decisiones técnicas (resumen)

- **HTML, CSS y JavaScript sin frameworks ni bundlers**, para que sea fácil de entender.
- **MediaPipe Tasks Vision 1.4.0** con versión fija desde jsDelivr.
- **Tres detectores separados** (`HandLandmarker`, `FaceLandmarker`, `PoseLandmarker`) en vez del "Holistic": son más estables en la web y se pueden apagar uno por uno.
- **GPU primero, CPU de respaldo**.
- **Video 640×480** y modelos livianos: suficiente precisión y mucho más rápido.
- **Vista en espejo** solo con CSS; los datos detectados se guardan sin espejo.
- **Señas como datos y no como imágenes**: cada seña se guarda como puntos (15 cuadros por segundo, en formato compacto de números enteros) en un "espacio del personaje", donde el centro es el punto medio de los hombros y la unidad es el ancho de hombros. Así no importa si quien grabó estaba cerca o lejos de la cámara.
- **Personaje 3D con Three.js** (cargado desde CDN, versión fija 0.187.0): cuerpo hecho con formas simples (torso girado, tubos y esferas), sin modelos para descargar. La profundidad del codo y la mano sale del largo de cada hueso, y desde la versión 2 del formato las señas guardan también la profundidad real (z) del cuerpo y los dedos. Si el celular no soporta 3D (WebGL), se usa automáticamente el personaje 2D. Colores en `COLORS` de `js/avatar3d.js`.
- **Transiciones suaves**: entre cuadros y entre señas se mezclan las posiciones para que el personaje no salte.

---

## 7. Git

El repositorio tiene configurado el remoto `origin` (GitHub). Para subir los cambios:

```powershell
git push -u origin main
```
