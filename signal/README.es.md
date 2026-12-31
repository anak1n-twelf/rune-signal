<div align="center">

# Signal para OpenCode Rune

**Un Home mínimo y un New session vivo para OpenCode Rune: tu actividad, tu ritmo y tu uso de un vistazo, dibujados con el tipo y el color de la app.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-1.22%2B-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![Platform](https://img.shields.io/badge/platform-Windows%2FLinux%2FmacOS-2ea44f)](#compatibilidad)

[Lo que hace](#lo-que-hace) · [Instalación](#instalación) · [Usar Signal](#usar-signal) · [Qué lee Signal](#qué-lee-signal) · [Privacidad](#privacidad) · [Desarrollo](#desarrollo) · [English](README.md)

</div>

![Signal](docs/images/hero.jpg)

Signal pone dos cosas en el shell y nada más: un bloque encima de la lista de sesiones en Home, y un campo
vivo de matriz de puntos bajo el composer de una sesión nueva. Lee las sesiones y los modelos que la app ya
tiene y los dibuja con sus propios tokens de tipo y color, así que parece parte de la app y no un panel
atornillado encima.

- **Dos slots.** `home.main` y `new-session.composer.after`; sin pestañas extra ni dashboard.
- **Tus datos son tuyos.** Los conteos y costes salen de las sesiones y modelos que la app ya tiene, y los límites de Go del mismo servidor de OpenCode; las lecturas de cinco horas que Signal muestrea viven en `hourly.json` dentro de su propia carpeta de datos del plugin, así que las barras de 5 h sobreviven a una recarga.
- **Solo APIs oficiales** (contrato `1.22`): Sessions, Models, Servers, Server (solo `GET`), `Images.CreateSurface`, `App.Route` y sus archivos de datos, `ui.slider` y el Store del plugin.
- **Sin red.** Las preferencias viven en el store de plugins de Rune; el historial horario se queda en la carpeta de datos del plugin de Signal; no se envía nada a ningún sitio.

## Lo que hace

### Un Home de un vistazo

![El bloque de Home](docs/images/home.png)

Un bloque encima de la lista de sesiones: un cuadro de tinta, el saludo (o `SIGNAL`), el número de sesiones a
la derecha y la fecha y la hora. Debajo, el hero muestra una sola cifra atenuada — los tokens de hoy, las
sesiones de hoy o el gasto de hoy — con las demás como datos cortos junto a la racha, 14 días de barras de un
píxel con hoy sólido, y el cuadro de sesión que brilla mientras las sesiones piensan. La última sesión cierra
el bloque con cuánto tiempo hace que corrió.

### Un campo vivo en New session

![New session](docs/images/new-session.png)

Bajo el composer, el mismo hero con su propio centro, sus propios widgets y su propio fondo. El campo es una
superficie del plugin que se redibuja en cada tick: niebla `aurora`, puntos `swarm` sobre un flujo con
remolinos, `contours`, `halftone`, `dither`, `ripple`, `constellation`, `rain`, `lattice`, `scan`, `orbits`,
`trails`, `synapse`, `plexus`, `globe`, o `None`. Se mueve más rápido y más brillante mientras las sesiones
piensan, y se congela cuando el sistema pide menos movimiento.

El bloque cuelga bajo el composer sin ocupar sitio en el diseño de la pantalla, así que nunca empuja el
composer hacia abajo: en una ventana baja se corta su parte inferior, nunca el composer. Sus filas no se
parten, y una ventana estrecha pone la cifra arriba con las tarjetas en dos columnas. **Rows › First row only**
deja una sola fila.

### Settings › Signal, con vista previa en vivo

![Settings › Signal](docs/images/settings.png)

La página es Settings nativo. La vista previa es un mapa en miniatura de la pantalla real — tres columnas en
Home, cuatro en New session, el flanco junto a la cifra ahí — y sigue al tema, a Depth, a Separators y al fondo
mientras los cambias. **Home** y **New session** son dos pestañas sobre la vista previa: solo se ven las filas de la
pantalla elegida.

### Veintidós widgets, seis slots

![Widgets](docs/images/widgets.png)

Home tiene seis slots y New session cuatro. El selector ofrece veintidós widgets — models, week, días activos,
gasto, cuadrícula de actividad, ritmo por hora, tokens, racha, reloj, sesiones recientes, ventana de contexto,
pulso en vivo, estados de sesión, día de la semana, proyectos, línea de hoy, calendario del mes, ritmo diario,
barras de modelos, barras de gasto, límites de Go e historial de 5 h — y `None` deja un slot vacío. Cada tarjeta
usa la misma anatomía y el mismo ancho, así que una rejilla mixta se lee como una sola superficie tranquila.

### Temas sobre un mismo diseño

![Temas](docs/images/themes.png)

`None` (Ninguno) no añade color: el look monocromo de tinta electrónica. El campo vivo se elige aparte. `Aurora` pone un lavado de color a la deriva bajo el campo
vivo y cristal en las tarjetas que la página deja ver. `Lava lamp` mantiene el cristal y cambia el lavado por
gotas de cera cálidas que suben, bajan y se funden. `Blood` (Sangre) se mueve igual, como un líquido rojo oscuro,
espeso y con brillo húmedo. `Hyperjump` (Hipersalto) es el salto a la velocidad de la luz, en calma: las líneas
no se mueven y un destello lento recorre cada una. `Starfield` (Cielo estrellado) es
un cielo nocturno vivo donde una nave lo cruza, se va y vuelve a los diez segundos. `Terminator1` es metal líquido: gotas de cromo que se
funden y se separan sobre un charco, y de vez en cuando una forma se yergue de él y vuelve a fundirse.
El tipo, los tamaños y la colocación son iguales en todos, así que cambiar de tema nunca mueve un widget.

La nave es un Destructor Estelar de Star Wars, © Lucasfilm Ltd. Aquí es un guiño de fans, no la cubre la licencia MIT
de este plugin, y Signal no tiene relación con Lucasfilm ni con Disney.

**Pantalla completa** (Ajustes › Signal) decide hasta dónde llega un tema: encendido, llena toda la página detrás del
texto y las tarjetas; apagado, se queda alrededor de los widgets de Signal, con bordes suaves, como en la imagen de
arriba. Signal lo hace él solo, en temas oscuros. Si también está [Minimal Pond](https://github.com/anak1n-twelf/rune-minimal-pond)
(nuestro plugin de wallpaper), los dos se ponen de acuerdo y Pond pinta el tema junto con la foto; ninguno necesita al otro.

## Instalación

**Requisitos**

- **OpenCode Rune 1.22 o superior.** Signal usa solo APIs oficiales (contrato `1.22`).
- **Windows, Linux o macOS.** Signal no tiene código específico de plataforma: lee las sesiones y los modelos que
  Rune ya tiene, el reloj del sistema y el servidor de Rune, así que la misma carpeta corre en los tres. Home y
  New session renderizan en macOS (Apple Silicon, [#2](https://github.com/anak1n-twelf/rune-signal/issues/2)); los
  scripts de ayuda del zip (`dev/update.ps1`, `dev/check.ps1`) necesitan PowerShell.

**Instalar**

```sh
opencode plugin add github:anak1n-twelf/rune-signal#main
```

Con `#main`, OpenCode Desktop comprueba si hay actualizaciones al arrancar y cada 24 horas, instala un commit más
nuevo y recarga el plugin. En el primer arranque, confirma Signal cuando OpenCode Desktop pida sus capacidades.
Después abre **Settings › Extensions › Plugins**, activa **Signal** si está apagado y recárgalo ahí o reinicia Rune
si no aparece. Abre **Settings › Signal** para poner el nombre, la cifra central, los widgets, el fondo y el tema.

Signal es un paquete solo de GUI: no tiene parte de servidor, ni dependencia de `@opencode/plugin`, ni skills aparte
que copiar. El paquete incluye todos los módulos del plugin, todos los locales (inglés, español y chino simplificado), la documentación y todas las imágenes
bajo `signal/`.

**Quitar el paquete**

```sh
opencode plugin remove github:anak1n-twelf/rune-signal#main
```

**¿Vienes de un zip o de una copia manual?** Borra `%APPDATA%\rune-opencode\plugins\signal` en Windows
(`~/.local/share/rune-opencode/plugins/signal` en Linux, `~/Library/Application Support/rune-opencode/plugins/signal`
en macOS) y cualquier `--plugin-dir` que apunte a Signal antes de
instalar el paquete. Signal es solo de GUI, así que una copia local olvidada no da error: la app carga esa copia y
el paquete y sus actualizaciones no se usan hasta que la copia se borra.

**Instalación manual (zip)**

1. Descarga `signal-*.zip` de la [última release](https://github.com/anak1n-twelf/rune-signal/releases/latest) y
   extráelo en `%APPDATA%\rune-opencode\plugins` en Windows (`~/.local/share/rune-opencode/plugins` en Linux,
   `~/Library/Application Support/rune-opencode/plugins` en macOS), de modo que exista `plugins/signal/plugin.toml`.
2. Reinicia Rune.
3. Abre **Settings › Extensions › Plugins** y activa **Signal**.
4. Abre **Settings › Signal** para poner el nombre, la cifra central, los widgets y el fondo.

`dev/update.ps1` es solo para instalaciones por zip; se niega a ejecutarse mientras Signal está configurado como
paquete.

## Instalar con un agente

Copia este prompt en OpenCode (o en cualquier agente con acceso a shell) en la máquina donde corre OpenCode Rune.
GitHub añade un botón de copiar al bloque.

```text
Instala el plugin Signal para OpenCode Rune en esta máquina.

Origen: https://github.com/anak1n-twelf/rune-signal (rama main)

1. Busca una copia vieja del zip o manual en %APPDATA%\rune-opencode\plugins\signal (Linux:
   ~/.local/share/rune-opencode/plugins/signal, macOS: ~/Library/Application Support/rune-opencode/plugins/signal). Si es un junction o reparse point, para y avísame: es un checkout
   de desarrollo. Si es una carpeta normal, para y pregúntame antes de borrarla; una copia local olvidada de este
   plugin solo de GUI no da error: tapa el paquete y sus actualizaciones.
2. Ejecuta: opencode plugin add github:anak1n-twelf/rune-signal#main
   Si opencode no está en el PATH, usa la CLI de opencode que viene con OpenCode Rune.
3. No edites otros plugins ni toques otros archivos de la carpeta de configuración de OpenCode
   (%USERPROFILE%\.config\opencode en Windows, ~/.config/opencode en Linux y macOS). No arranques, reinicies ni
   reconfigures Rune. Dime que confirme Signal cuando OpenCode Desktop pida sus capacidades en el primer arranque,
   y que active Signal en Settings > Extensions > Plugins y lo recargue ahí (o reinicie Rune) si no está activo.
4. Dime el resultado y la versión instalada si opencode plugin list la muestra.

Si algo falla, para y muéstrame el error.
```

El agente necesita acceso a la red; no necesita admin. No toca tus sesiones.

## Actualización

Con `#main`, OpenCode Desktop comprueba si hay actualizaciones al arrancar y cada 24 horas, instala un commit más
nuevo y recarga el plugin. Si la versión nueva falla al cargar, la anterior sigue funcionando y sigue instalada. Sin
`#main`, ejecuta `opencode plugin update`. Para quitar el paquete: `opencode plugin remove github:anak1n-twelf/rune-signal#main`.

Signal guarda sus ajustes en el store de plugins de Rune y su historial de cinco horas de Go muestreado en
`hourly.json` dentro de su propia carpeta de datos del plugin, ambos fuera de la carpeta del plugin y de la caché de
paquetes, así que las actualizaciones los conservan. Mira [CHANGELOG.md](CHANGELOG.md) para ver qué cambió.

Una instalación por zip es la alternativa manual: extrae el nuevo `signal-*.zip` sobre `plugins/signal` y recarga, o
desde un checkout ejecuta:

```powershell
powershell -ExecutionPolicy Bypass -File dev/update.ps1 -Check
powershell -ExecutionPolicy Bypass -File dev/update.ps1
```

Descarga el asset de la última release, guarda una copia de la carpeta instalada, reemplaza `plugins\signal` e
indica el paso de recarga. `dev/update.ps1` es solo para instalaciones por zip: se niega a ejecutarse mientras Signal
está configurado como paquete, así que no puede añadir una segunda copia.



## Usar Signal

- **Home** muestra el bloque encima de la lista de sesiones; **New session** muestra el campo bajo el
  composer. Cada uno tiene su interruptor en Settings › Signal, y el comando **Toggle Signal** cambia los dos.
- **La cifra central** de cada pantalla es tokens, sesiones, gasto, o nada para que los widgets lleven el hero
  solos. New session puede poner sus widgets junto a la cifra (el flanco) o debajo; Home siempre los apila.
  **Rows** en New session muestra todas las tarjetas o solo la primera fila, para ventanas bajas.
- **El cuadro de sesión** brilla con el color de estado mientras las sesiones piensan y luego pasa a gris
  después de los segundos que elijas.
- **Depth** levanta cada tarjeta sobre una placa suave y desvanece el campo vivo en sus bordes;
  **Separators** dibuja filetes alrededor del hero y barras entre los datos. **Intensidad del fondo** y
  **Paso a gris** son sliders nativos con lectura numérica y soporte de teclado.
- **Reset to defaults**, al final de la página, restaura todos los ajustes; **Signal settings** en la paleta
  de comandos abre la página directamente.

## Qué lee Signal

| Pieza | De dónde sale |
| --- | --- |
| Bloque de Home | `Sessions.List`, `Models.Get` y el reloj y el desfase UTC del sistema |
| Campo vivo | `Images.CreateSurface` y `UpdateRgba`, coloreados con los tokens del tema |
| Tokens y gasto | las estadísticas diarias de sesiones del servidor con el que trabaja tu pestaña, en caché de 14 días y separadas por servidor |
| Límites de Go e historial de 5 h | `GET /api/experimental/usage/limits` en el servidor con el que trabaja tu pestaña, leído cada 30 s mientras una pantalla de Signal visible tenga un widget Límites o Historial de 5 h (nunca si no) y guardado como última lectura buena; el historial solo contiene lecturas que Signal ha tomado él mismo, guardado en `hourly.json` dentro de su carpeta de datos del plugin (últimas cinco horas, restaurado al arrancar) |
| Preferencias | el store `prefs` del plugin, validado por `prefs.js` |
| Vista previa | el mismo camino de render que el bloque real, a una fracción del tamaño |

- Los tokens son todo lo que procesó el proveedor (entrada, salida, razonamiento y caché). El uso de una
  sesión es el contexto de su último paso, así que Signal nunca lo suma.
- Las sesiones se vuelven a leer cuando cambia alguna, como mucho una vez por segundo, y si no cada diez segundos. El
  campo se mueve hasta 60 veces por segundo mientras una pantalla de Signal está visible y se queda quieto con
  movimiento reducido. El bloque se dibuja dos veces por segundo, 30 mientras trabaja una sesión, y solo se
  reconstruyen las partes que cambiaron. En cualquier otra pantalla Signal solo mira cuatro veces por segundo si ha
  vuelto una de las suyas, y con la ventana oculta no pinta nada.

## Compatibilidad

- **Contrato `1.22`.** Requiere OpenCode Rune 1.22 o superior; los hosts 1.15–1.21 ya no lo cargan.
- **Solo JavaScript.** `plugin.toml` no lleva clave `entry`. La carpeta trae `init.js` y sus módulos `.js`
  para el runtime JavaScript que cargan Rune dev-1391 y posteriores. El árbol `.luau` se retiró el 2026-12-08.
- **Una capacidad privilegiada: `shaders`.** Los temas los pinta detrás de la página un shader de ventana
  (`page.js`). Trabaja con la imagen de la ventana en tu tarjeta gráfica y nada sale de ahí. Sin luz que pintar ni
  siquiera se conecta. Por lo demás, Signal solo lee sesiones,
  modelos y las estadísticas diarias y límites de uso del servidor (`GET`), dibuja con `Images`, guarda las preferencias en el
  store de plugins de Rune, escribe su propio `hourly.json` en la carpeta de datos del plugin de Signal y usa
  `App.Route` y `ui.slider`; nada de eso pide una capacidad.
- **Windows, Linux y macOS.** Una carpeta, sin código de plataforma. Solo `dev/update.ps1` y `dev/check.ps1`
  necesitan PowerShell; las comprobaciones de `tests/` corren en cualquier sitio con Node.
- Signal usa solo slots oficiales: sin overlays propios, sin pestañas extra y sin segundo dashboard.

## Privacidad

Signal lo guarda todo en esta máquina. Lee las sesiones y los modelos que la app ya tiene, guarda sus
preferencias en el store de plugins de Rune y solo pregunta al servidor de OpenCode con el que trabaja tu pestaña. Detalle completo:
[PRIVACY.md](PRIVACY.md).

## Desarrollo

| Ruta | Qué es |
| --- | --- |
| `plugin.toml` | Manifiesto: id `signal`, contrato `1.22`, store `prefs`; sin clave `entry` |
| `init.js` | Mitad de ventana: preferencias, el driver de animación guiado por ruta, los dos slots, la página de ajustes y los dos comandos |
| `light.js` | Cómo se dibujan los temas en toda la página (WGSL); se lo entrega a Minimal Pond |
| `art.js` | La nave de `Starfield` |
| `page.js` | El shader de ventana propio de Signal: el tema detrás de la página, sin otro plugin |
| `backdrop.js` | El enlace con Minimal Pond: lo que Signal cede mientras hay un wallpaper |
| `planner.js` | La única tarea detrás de todo lo que se mueve o se refresca, y cuándo le toca a cada parte |
| `signal.js` | El bloque de Home y la pantalla de New session: escaneo, hero, cifra central, fondos vivos y persistencia del historial horario |
| `settings.js` | Página Settings › Signal (con sliders nativos) y su vista previa |
| `widgets.js` | Los veintidós widgets; cada uno es un `define({ ... })` con id, icono y render |
| `prefs.js` | Valores por defecto, validación, nombres de color y lista de movimientos |
| `utf8.js` | Solo JavaScript: longitudes y cortes en bytes (Psychoscript no tiene `Buffer`) |
| `locales/` | Textos en inglés, español y chino simplificado; cada clave nueva va en todos los archivos |
| `tests/` | Comprobaciones offline: los módulos puros (`node tests/prefs.js`) y el plugin entero sobre un pequeño doble de Rune (`node tests/overhaul.js`) |
| `docs/images/` | Las capturas de este README |

El plugin no tiene build. Edita el JavaScript, recarga el plugin en **Settings › Extensions › Plugins** y mira la app. Para un
cambio que toque la carga, ejecuta el comprobador aislado desde la raíz del repo:

```powershell
powershell -ExecutionPolicy Bypass -File dev/check.ps1
```

Sin lanzar Rune, `node tests/prefs.js` comprueba los helpers de bytes, los valores por defecto y los límites de las
preferencias, que todos los locales tengan las mismas claves, el contrato del manifiesto, la puerta de visibilidad por
ruta, el parser del historial horario y las filas con slider nativo; `node tests/overhaul.js` hace
correr el plugin entero con un reloj movido a mano y comprueba lo que dibuja, pide y guarda. La CI además ejecuta `node --check` sobre cada módulo.
No hay tests de UI automáticos: carga el plugin y mira las pantallas. Mantén los cambios pequeños y añade
cada texto nuevo a todos los locales.

## Contribuir

Issues y pull requests son bienvenidos. Ver
[CONTRIBUTING.md](https://github.com/anak1n-twelf/rune-signal/blob/main/CONTRIBUTING.md).

## Licencia

MIT. Ver [`LICENSE`](LICENSE). Avisos de seguridad:
[SECURITY.md](https://github.com/anak1n-twelf/rune-signal/blob/main/SECURITY.md).
