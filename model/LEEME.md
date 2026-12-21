# Carpeta del modelo de IA

Aquí va el modelo de IA que reconoce señas, para que **todos** los que abran la app lo usen.

## Modelo actual

- Entrenado con **LSC70** — "Speak in Colombian Sign Language: A Dynamic LSC70 Database", Universidad del Cauca, [Mendeley Data](https://data.mendeley.com/datasets/9ssyn8tff5/2), licencia **CC BY 4.0**.
- 47 señas (A–Z con Ñ, números 1 y 4–10, hola, buenas, días, tardes, noches, yo, nombre, años, gustar, licor, mil, millón).
- 70 personas; acierta el 88 % con 11 personas que no vio.

## Cambiarlo

1. Entrena un modelo (en la app, **Cámara → Modelo de IA**, o con `tools/lsc70/entrenar.html`) y descárgalo.
2. Son 2 archivos: `modelo-senas.json` y `modelo-senas.weights.bin`.
3. Cópialos a esta carpeta, sin cambiarles el nombre, y publica la app.

Si esta carpeta no tiene modelo, la app usa el que se haya entrenado en el propio celular o, si no hay ninguno, la comparación con ejemplos.
