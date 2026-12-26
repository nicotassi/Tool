# Renga

Ritmos de batería en compases irregulares para componer encima. Los ritmos se
arman con bloques de 2 y 3 corcheas.

Es una app web instalable que funciona sin internet, sin dependencias.

- `js/rhythm.js`: genera los ritmos (reglas musicales)
- `samples/`: batería grabada (CrocellKit de DrumGizmo.org, CC BY 4.0), generada con `tools/make-samples.mjs`
- `js/samples.js`: carga de las grabaciones
- `js/paint.js`, `js/editor.js`: la pestaña para pintar
- `js/arrange.js`: estilos y rellenos
- `js/sound.js`: sonidos y armado del loop
- `js/wav.js`: exportar a WAV
- `js/transport.js`: reproducción con el reloj de audio
- `js/app.js`: pantalla y botones
- `sw.js`: modo sin internet (subir `VERSION` al cambiar archivos)
- `tests/`: `npm test`
