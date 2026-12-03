# Signal para OpenCode Rune

**Un Home mínimo.** Signal añade un bloque tranquilo encima de la lista de sesiones con tu actividad, tu ritmo y tu uso de un vistazo, y un campo vivo de puntos bajo el composer de una sesión nueva.

## Qué hace

- **Bloque de Home.** Actividad reciente y ritmo de tus sesiones, dibujado con los tokens de tipo y color de la app, encima de la lista de sesiones.
- **Uso de un vistazo.** Lo que cuestan el modelo y la sesión, sin abrir un informe.
- **Un campo vivo.** Una animación de matriz de puntos bajo el composer de New session que reacciona al puntero y se asienta cuando escribes.
- **Nada más.** Dos slots, sin pestañas extra ni dashboard: está pensado para formar parte del shell.

## Instalar

1. Copia esta carpeta en la carpeta de plugins de Rune:
   - Windows: `%APPDATA%\rune-opencode\plugins\signal`
2. Abre **Settings › Extensions › Plugins** y activa **Signal**.
3. Recarga la app si el bloque de Home no aparece.

Requiere OpenCode Rune 1.13 o superior; usa solo APIs oficiales (contrato 1.15). El plugin trae los módulos `.js` que cargan Rune dev-1391 y posteriores, junto al árbol `.luau` que cargan las versiones anteriores.

## Privacidad

Todo se queda en esta máquina. Signal lee las sesiones y modelos que la app ya tiene y guarda sus preferencias en el store de plugins de Rune; no envía nada a ningún sitio.

## Licencia

MIT. Ver [LICENSE](LICENSE).
