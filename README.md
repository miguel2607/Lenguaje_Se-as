# Señas Conecta

Aplicación web (en camino a ser PWA) para que dos personas se comuniquen por videollamada desde el celular, con traducción entre **lengua de señas colombiana (LSC)** y texto.

> **Estado actual — Paso 1:** abre la cámara y detecta en tiempo real **manos, cara y postura** con MediaPipe, dibujando los puntos sobre el video y mostrando los FPS.
> Todavía **no** reconoce señas, ni hace videollamada, ni traduce texto a señas.

---

## Estructura del proyecto

```
lenguaje_señas/
├── index.html       Página principal: video, canvas, paneles y botones
├── css/
│   └── styles.css   Estilos (primero para celular en vertical)
├── js/
│   └── main.js      Cámara, carga de MediaPipe, detección, dibujo y FPS
├── .gitignore       Archivos que git no debe guardar
└── README.md        Este documento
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

## 3. Qué verificar (lista de pruebas)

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

**¿Qué FPS son aceptables?** Para reconocer señas en pasos futuros, unos **15 FPS o más** es razonable. Si tu celular va lento, desactiva la cara o la postura y observa cuánto mejora.

---

## 4. Problemas comunes

- **"No se pudo cargar la detección"**: no hay internet o el CDN está bloqueado (algunas redes de universidades o empresas lo hacen). Prueba con otra red o con datos móviles.
- **Permiso negado por error**: en Chrome Android toca el candado junto a la dirección → *Permisos* → *Cámara* → *Permitir*. En iPhone: *Ajustes → Safari → Cámara*.
- **"La cámara está ocupada"**: cierra otras apps que usen la cámara (WhatsApp, Meet, Zoom).
- **Puntos desalineados con el video**: recarga la página; suele pasar al girar el celular durante la carga.

---

## 5. Decisiones técnicas (resumen)

- **HTML, CSS y JavaScript sin frameworks ni bundlers**, para que sea fácil de entender.
- **MediaPipe Tasks Vision 1.4.0** con versión fija desde jsDelivr.
- **Tres detectores separados** (`HandLandmarker`, `FaceLandmarker`, `PoseLandmarker`) en vez del "Holistic": son más estables en la web y se pueden apagar uno por uno.
- **GPU primero, CPU de respaldo**.
- **Video 640×480** y modelos livianos: suficiente precisión y mucho más rápido.
- **Vista en espejo** solo con CSS; los datos detectados se guardan sin espejo.
