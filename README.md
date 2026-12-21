# Señas Conecta

Aplicación web (en camino a ser PWA) para que dos personas se comuniquen por videollamada desde el celular, con traducción entre **lengua de señas colombiana (LSC)** y texto.

> **Estado actual:**
> - **Cámara:** detecta **manos, cara y postura** con MediaPipe y **reconoce señas**, escribiéndolas como texto (señas → texto), con un **modelo de IA** que se entrena con ejemplos de varias personas.
> - **Grabar señas:** grabas con el celular el **video** de cada seña (o subes uno de la galería).
> - **Texto a señas:** escribes un texto y se reproducen **los videos de las señas**, uno tras otro.
>
> Todavía **no** hace videollamada. El reconocimiento depende de los datos: **no trae señas aprendidas**, hay que enseñárselas (ver sección 4).

---

## Estructura del proyecto

```
lenguaje_señas/
├── index.html            Página: pestañas "Cámara", "Grabar señas" y "Texto a señas"
├── css/
│   └── styles.css        Estilos (primero para celular en vertical)
├── js/
│   ├── main.js           Crea las piezas, las conecta y maneja las pestañas
│   ├── camera.js         Encender/apagar la cámara y mensajes de error en español
│   ├── detection.js      Pestaña "Cámara": MediaPipe (manos, cara, postura), dibujo y FPS
│   ├── sign-features.js  Convierte los puntos de cada cuadro en rasgos comparables
│   ├── sign-recognizer.js Corta cada seña (manos arriba/abajo) y la compara con ejemplos (DTW)
│   ├── recognition-view.js Pantalla para enseñarle señas y ver el texto reconocido
│   ├── example-store.js  Guarda los ejemplos de señas (IndexedDB), con exportar/importar
│   ├── sign-model.js     Modelo de IA (TensorFlow.js): entrenar, guardar, descargar y reconocer
│   ├── db.js             Base de datos del navegador (videos y ejemplos)
│   ├── recorder.js       Pestaña "Grabar señas": graba o sube el video de cada seña
│   ├── video-store.js    Guarda los videos en el celular (IndexedDB)
│   ├── text-to-sign.js   Convierte texto en una secuencia de videos / letras a deletrear
│   ├── text-view.js      Pestaña "Texto a señas": reproduce los videos y lista "Mis señas"
│   └── basic-signs.js    Lista de señas básicas para grabar (palabras, alfabeto, números)
├── model/
│   ├── LEEME.md          Qué es esta carpeta
│   ├── modelo-senas.json         Modelo de IA incluido (entrenado con LSC70)
│   └── modelo-senas.weights.bin
├── tools/lsc70/          Herramienta para volver a entrenar el modelo con LSC70 (no es parte de la app)
├── assets/
│   └── mocawa-logo.png   Logo de Mocawa Resort (pantalla de espera del reproductor)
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

## 3. Grabar señas y traducir texto: cómo funciona

### La idea

Una persona que sepa LSC **graba un video corto de cada seña**. Al escribir un texto, la app busca el video de cada palabra y los reproduce uno tras otro.

```
Grabar señas                           Texto a señas
cámara → video de "hola" ──┐           "hola ana" → video "hola" → A → N → A
                           ↓
                 videos guardados en el celular
```

### Grabar una seña

1. En la pestaña **Grabar señas**, toca **Abrir cámara** (con **🔄 Cambiar cámara** eliges la frontal o la trasera).
2. Elige **Palabra** o **Letra** y escribe cuál es (por ejemplo `hola` o `a`). También puedes tocar una ficha de la lista de señas básicas.
3. Toca **● Grabar**: hay una cuenta regresiva de 3 segundos y luego graba.
4. Haz la seña y toca **■ Detener** (se detiene sola a los 10 segundos).

**Subir un video ya grabado:** escribe la palabra o letra y toca **📁 Subir un video ya grabado** para elegir uno de la galería (por ejemplo, grabado con la cámara normal del celular, que suele verse mejor). Recórtalo antes para que tenga solo la seña (máximo 80 MB).

**Consejos para grabar bien:** celular apoyado o en trípode, encuadre de la cintura hacia arriba, buena luz de frente, fondo liso, y empezar y terminar con las manos abajo.

La vista previa de la cámara frontal se ve como espejo, pero el **video guardado no**: se ve como te vería otra persona frente a ti.

### Traducir texto

1. En **Texto a señas**, escribe la frase y toca **Traducir**.
2. Cada palabra **con video** se reproduce (ficha morada).
3. Las palabras **sin video** se **deletrean** con el alfabeto manual: cada letra con su video (ficha clara). Si la letra tampoco tiene video, aparece en una tarjeta grande (ficha punteada).
4. Se reconocen frases de hasta 3 palabras: si grabas `buenos dias`, tiene prioridad sobre `buenos` + `dias`.
5. Mayúsculas, tildes y signos no importan (`¡Buenos DÍAS!` = `buenos dias`). La **ñ** sí se respeta.
6. Con **Velocidad 0,5×** los videos van en cámara lenta.

### Dónde se guardan los videos

- Quedan **solo en ese navegador y ese celular**, en IndexedDB (la base de datos del navegador). Cada video pesa entre 0,5 y 1 MB, así que caben cientos.
- Si cambia la dirección (por ejemplo, un enlace nuevo del túnel de Cloudflare), el navegador la trata como otra página y **no verá los videos guardados en la anterior**.
- En **Mis señas**, con **⬇** descargas cada video a tu celular para guardarlo o pasarlo a otro lado.
- Para que se vean en todos lados hará falta publicarlos en internet (por ejemplo, incluirlos en el proyecto y publicarlo en GitHub Pages).

### ⚠️ Limitaciones importantes

- **La app no trae videos incluidos.** No inventé señas de LSC: deben grabarlas personas que conozcan la lengua y, en lo posible, validarlas con la comunidad sorda. El diccionario del **INSOR** es una buena referencia.
- **La traducción es palabra por palabra.** La LSC tiene su propia gramática y su propio orden de palabras, que no son los del español. Esto es un punto de partida y no una traducción real.
- Los videos muestran la cara de quien graba: si los publicas, asegúrate de tener su permiso.

---

## 4. Reconocer señas (señas → texto): cómo funciona

### La idea

La app **ya trae un modelo de IA** entrenado con el conjunto **LSC70** (70 personas, ver más abajo). Reconoce **47 señas**: A–Z (con Ñ), los números 1 y 4–10, y las palabras hola, buenas, días, tardes, noches, yo, nombre, años, gustar, licor, mil y millón. Para otras palabras hay que enseñárselas.

Hay dos formas de reconocer, y la app usa la mejor disponible:

| Forma | Cuándo se usa | Para qué sirve |
|---|---|---|
| **Comparación con ejemplos** | Mientras no haya modelo entrenado | Pruebas rápidas: funciona con 5 ejemplos, pero sobre todo con la persona que los grabó |
| **Modelo de IA** (TensorFlow.js) | Viene incluido (carpeta `model/`), o el que entrenes en tu dispositivo | Lo de verdad: aprende de **varias personas** y reconoce a personas nuevas |

```
Enseñar:   cámara → puntos (MediaPipe) → rasgos → ejemplo guardado ("hola", persona "Ana")
Entrenar:  ejemplos de varias personas → modelo de IA
Reconocer: cámara → puntos → rasgos → modelo → "hola" → texto
```

1. **Rasgos:** de cada cuadro se toman las **manos** (dónde están respecto a los hombros y la forma de los dedos), los **brazos** (codos y muñecas) y la **cara** (cejas, ojos y boca, porque en LSC la expresión también comunica). Todo se mide respecto al cuerpo, así no importa si estás cerca o lejos de la cámara.
2. **Cortar la seña:** una seña empieza cuando **subes las manos** y termina cuando las **bajas** (o las sacas del cuadro). Por eso **entre seña y seña hay que bajar las manos**.
3. **Reconocer:** el modelo da la probabilidad de cada seña. Si la más probable no llega al 60 %, dice "No reconocí esa seña"; si dos están muy cerca, pregunta cuál era.
4. Las **letras seguidas se juntan**: H, O, L, A → `HOLA`.

### El modelo de IA

Una red neuronal pequeña: dos capas **Conv1D** (aprenden movimientos cortos a lo largo de la seña), un promedio en el tiempo y dos capas **Dense** que deciden qué seña es. Cada seña entra como 32 cuadros × 181 números.

- **Se entrena dentro de la app**, en el navegador: no hay que instalar Python ni nada. Es más rápido en una computadora.
- Durante el entrenamiento ve los ejemplos con **pequeñas variaciones** (más rápido o lento, algo corridos, con temblor) y la mitad de las veces **en espejo**, para reconocer también a personas zurdas.
- **Prueba honesta:** guarda aparte a personas que el modelo nunca vio (el 15 % si hay 10 o más personas; una, si hay de 3 a 9) y mide cuánto acierta con ellas. Ese porcentaje aparece en pantalla.
- Si la mayoría de los ejemplos no tiene cara visible (como LSC70, que tiene las caras borrosas), el modelo **aprende sin la cara** y también la ignora al reconocer.
- Se guarda en el dispositivo. Con **⬇ Descargar** obtienes 2 archivos; si los pones en `model/` y publicas la app, **todos** usan ese modelo.

### Cómo recolectar datos y entrenar

1. En **Cámara**, toca **Iniciar cámara**. Que se vean tus hombros, tus manos y tu cara.
2. En **Enseñarle señas**, escribe tu nombre en **Persona**, la palabra (o elige Letra), toca **● Enseñar** y haz la seña **varias veces** bajando las manos después de cada una. Toca **■ Terminar**.
3. Cada persona hace lo mismo en su celular y toca **Exportar**. Tú juntas los archivos con **Importar** en un solo dispositivo (mejor una computadora).
4. En **Modelo de IA**, toca **🧠 Entrenar modelo**. Al terminar verás qué porcentaje acierta.
5. En **Lo que dices en señas**, toca **▶ Reconocer**.

**¿Cuántos datos?** Mínimo 5 ejemplos de 2 señas para que deje entrenar. Para que funcione bien con personas nuevas: **unas 20 repeticiones por seña, de 5 a 10 personas distintas** (idealmente personas sordas que usen LSC). Más personas importa más que más repeticiones de la misma.

### El modelo incluido: LSC70

El modelo de `model/` se entrenó con **LSC70** ("Speak in Colombian Sign Language: A Dynamic LSC70 Database"), de la **Universidad del Cauca**, publicado en [Mendeley Data](https://data.mendeley.com/datasets/9ssyn8tff5/2) con licencia **CC BY 4.0** (se puede usar dando crédito a los autores).

- **70 personas**, cada una hizo cada seña una vez; de cada seña hay 6 fotos de su primer segundo.
- Se pasaron las 19.704 fotos por MediaPipe (la mano se encontró en el 98 %) y se convirtieron con el **mismo** extractor de rasgos que usa la cámara.
- Cada seña dio 2 ejemplos: tal cual y con la mano **subiendo y bajando** (como se ve en vivo). Total: 6.504 ejemplos de 47 señas.
- **Resultado: acierta el 88 % con 11 personas que nunca vio.**

Para volver a entrenarlo (por ejemplo, con más vueltas) está la herramienta `tools/lsc70/entrenar.html`. Los pasos están al principio de ese archivo; las fotos y los puntos detectados se guardan **fuera** del proyecto (pesan 1 GB).

### Limitaciones (importante)

- **Sabe 47 señas.** Las palabras del hotel (habitación, baño, agua, gracias…) no están en LSC70: hay que enseñárselas con ejemplos de varias personas.
- **Si entrenas un modelo en tu dispositivo, reemplaza al incluido** (y olvida las señas de LSC70 que no le enseñes). Para tener las dos cosas hay que entrenar juntando los datos de LSC70 con los tuyos (pendiente).
- LSC70 solo muestra el **primer segundo** de cada seña: las señas largas pueden reconocerse peor en vivo que en la prueba.
- El 88 % se midió con fotos de LSC70, no con la cámara en vivo: hay que probarlo con personas reales.
- Necesita **bajar las manos entre señas**. No reconoce deletreo rápido continuo ni frases sin pausas.
- Señas muy parecidas se pueden confundir: dale más ejemplos de ambas.
- Es una **traducción palabra por palabra**, sin la gramática de la LSC.

---

## 5. Qué verificar (lista de pruebas)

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
| En "Grabar señas", tocar "Grabar" sin abrir la cámara | Mensaje "Primero toca Abrir cámara" |
| Grabar la palabra `hola` | Cuenta 3-2-1, indicador "Grabando", luego "✓ Guardado" |
| Tocar "🔄 Cambiar cámara" | Cambia entre frontal y trasera |
| Subir un video de la galería para `gracias` | "✓ Guardado" y la ficha "gracias" queda con ✓ |
| En "Texto a señas" escribir `hola` y Traducir | Se reproduce tu video; ficha morada resaltada |
| Escribir `hola ana` | Video de `hola` y luego A-N-A deletreado (video o tarjeta) |
| Cambiar la velocidad a 0,5× | Los videos van en cámara lenta |
| Cambiar de pestaña mientras la cámara está prendida | La cámara se apaga y vuelve al regresar a "Cámara" |
| Tocar "▶ Reconocer" sin ejemplos | Mensaje "Todavía no le has enseñado ninguna seña" |
| Enseñar `hola` 5 veces (bajando las manos entre cada una) | "✓ Ejemplo 5 de hola guardado" y aparece en la lista |
| Enseñar 2–3 señas distintas y luego "▶ Reconocer" | Al hacer cada seña aparece escrita en "Lo que dices" |
| Hacer una seña que no le enseñaste | "No reconocí esa seña" |
| Enseñar letras A, N y hacer A-N-A | Aparece `ANA` junto |
| Con 2+ señas de 5+ ejemplos, "🧠 Entrenar modelo" | Barra de progreso y luego "✓ Modelo listo: acierta el X %" |
| Tras entrenar, "▶ Reconocer" | Debajo dice "Usando: modelo de IA" |
| "⬇ Descargar" el modelo | Se descargan `modelo-senas.json` y `modelo-senas.weights.bin` |

**¿Qué FPS son aceptables?** Para reconocer señas en pasos futuros, unos **15 FPS o más** es razonable. Si tu celular va lento, desactiva la cara o la postura y observa cuánto mejora.

---

## 6. Problemas comunes

- **"No se pudo cargar la detección"**: no hay internet o el CDN está bloqueado (algunas redes de universidades o empresas lo hacen). Prueba con otra red o con datos móviles.
- **Permiso negado por error**: en Chrome Android toca el candado junto a la dirección → *Permisos* → *Cámara* → *Permitir*. En iPhone: *Ajustes → Safari → Cámara*.
- **"La cámara está ocupada"**: cierra otras apps que usen la cámara (WhatsApp, Meet, Zoom).
- **Puntos desalineados con el video**: recarga la página; suele pasar al girar el celular durante la carga.
- **Los videos grabados no aparecen**: se guardan por celular y por dirección web. Cada túnel de Cloudflare tiene una dirección nueva, así que los videos grabados con un túnel no aparecen en el siguiente. Descárgalos con ⬇ antes de cerrar el túnel.

---

## 7. Decisiones técnicas (resumen)

- **HTML, CSS y JavaScript sin frameworks ni bundlers**, para que sea fácil de entender.
- **MediaPipe Tasks Vision 1.4.0** con versión fija desde jsDelivr.
- **Tres detectores separados** (`HandLandmarker`, `FaceLandmarker`, `PoseLandmarker`) en vez del "Holistic": son más estables en la web y se pueden apagar uno por uno.
- **GPU primero, CPU de respaldo**.
- **Video 640×480** y modelos livianos: suficiente precisión y mucho más rápido.
- **Vista en espejo** solo con CSS; los datos detectados se guardan sin espejo.
- **Señas como videos** grabados con `MediaRecorder` (mp4 en iPhone, webm en Android), en 720p y sin sonido, guardados en IndexedDB porque `localStorage` solo admite unos 5 MB.
- **Dos motores de reconocimiento**: comparación con ejemplos (vecino más cercano + DTW) mientras no hay modelo, y un **modelo de IA con TensorFlow.js 4.22.0** (cargado desde CDN solo cuando se usa). Se entrena en el navegador para no depender de Python: los mismos rasgos se calculan igual al entrenar y al reconocer, sin riesgo de que no coincidan.
- **Puntos de MediaPipe en vez de video** para el modelo: hacen falta muchos menos datos y el modelo es pequeño (corre en el celular, sin internet y sin enviar video).
- **Una sola cámara a la vez**: al salir de una pestaña se apaga su cámara, para ahorrar batería y evitar choques entre "Cámara" y "Grabar señas".

---

## 8. Git

El repositorio tiene configurado el remoto `origin` (GitHub). Para subir los cambios:

```powershell
git push -u origin main
```
