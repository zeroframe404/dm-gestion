# DM Gestión

Aplicación de escritorio para Windows de **Seguros Daniel Martínez**.
Electron + React + TypeScript + Vite + Tailwind, con base de datos local SQLite.

**Desde la v12.0.0 el GENERAL DE CLIENTES vive en la base de datos del VPS de la agencia**
(el mismo servidor de dmartinezseguros.com): todas las computadoras sincronizan contra ella y la
hoja de Google dejó de ser la fuente de verdad. Ver «La base en el VPS (Fase 12)», más abajo.

## Comandos

```bash
npm install       # instala dependencias (better-sqlite3 trae binarios listos, no compila nada)
npm run dev       # desarrollo con recarga automática (usuarios locales: sin DM_GESTION_VPS_URL no toca ningún servidor)
npm run prueba    # las pruebas propias, sin tocar ninguna base real ni GitHub
npm run prueba:sola -- pruebas/duplicados.prueba.ts   # un solo archivo del banco de pruebas (empaqueta y corre ése)
npm run dist      # genera el instalador NSIS en release/, sin publicarlo (para probarlo local)
npm run dev:demo  # la versión de demostración: servidor simulado, datos de ejemplo y APIs simuladas
npm run dist:demo # el instalador de la demo, sin los datos de la agencia (ver «Versión de demostración»)
npm run humo:usuarios            # la base de usuarios compartida contra la app real y un simulador
npm run humo:usuarios -- --real  # lo mismo contra el repositorio real, en un archivo de prueba que se borra al final
npm run humo:atm                 # ATM Seguros en vivo (cuenta, planes y cotización; ver «ATM Seguros», más abajo)
npm run humo:mercantil           # Mercantil Andina en vivo (token, productor, catálogo y cotización; ver «Mercantil Andina»)
npm run humo:equidad             # La Equidad en vivo (autenticación, listas, catálogo y cotización; ver «La Equidad»)
```

## Primer ingreso

**En la computadora que inicializa la base compartida** (la primera, una sola vez): al arrancar se crea
el usuario **daniel** con la contraseña **cambiar123** (rol SUPER_ADMIN) y la aplicación obliga a
cambiarla al entrar. Después, desde Administración → Usuarios, el botón **Subir usuarios** publica
los usuarios de esa computadora en el servidor de la agencia (ver «Base de usuarios compartida» más
abajo).

**En cualquier otra computadora**: la primera vez hace falta internet, porque el usuario y la
contraseña se comprueban contra la base compartida. A partir de ahí, el último que ingresó con
conexión puede volver a entrar sin internet durante 30 días.

## Las sucursales

Son **cuatro y sólo cuatro**, y la lista vive en un único lugar: `src/shared/sucursales.ts`.

| Sucursal | Cómo aparece escrita en la hoja |
| --- | --- |
| **Dock Sud** | `DOCK SUD`, `DOCKSUD`, `AVELLANEDA` |
| **Lanús** | `LANUS`, `Lanús` |
| **Sarandí** | `SARANDI`, `Sarandí` |
| **Daniel** | `DANIEL` |

**Dock Sud y Avellaneda son el mismo mostrador**: la agencia lo nombra de las dos maneras y la planilla
escribe cualquiera de las dos. Todo lo que entra —la importación, una consulta cargada a mano, un
cliente nuevo, el usuarios.json de GitHub— se guarda con el nombre de la izquierda, así que el
desplegable ofrece cuatro opciones y no una por cada forma de escribirlas.

Un texto que no sea ninguna de las cuatro **no crea una sucursal nueva**:

- En la hoja se guarda tal cual y queda listado en el informe de importación, bajo «SUCURSALES FUERA DE
  CATÁLOGO». La fila se ve igual; lo único que no tiene es el id del catálogo.
- En el `usuarios.json` de GitHub se rechaza el archivo entero con el nombre que no existe, igual que
  un rol inventado. Antes se creaba la sucursal en esa computadora y sólo en esa, y el mismo mostrador
  terminaba partido en dos.

La comparación se hace **en JavaScript, nunca en el SQL**: `UPPER()` y `COLLATE NOCASE` de SQLite sólo
tocan el ASCII, así que `UPPER('Lanús')` devuelve `'LANúS'` y no empata con el `LANUS` de la planilla.

## Las ramas

Son **siete y sólo siete**, y la lista vive en un único lugar: `src/shared/ramas.ts`. Es cómo vende la
agencia, y es lo que ofrece el filtro «Rama» de la Planilla del mes, Bajas, Pólizas, Deudores y
Segmentos.

| Rama | Cómo puede venir escrita |
| --- | --- |
| **AUTO** | `AUTO`, `AUTOMOVIL`, `SEDAN`, `HATCHBACK`, `COUPE`, `CABRIOLET`, `RURAL`, `MONOVOLUMEN`, `SUV` |
| **MOTO** | `MOTO`, `MOTOCICLETA`, `MOTOVEHICULO` |
| **PICK UP** | `PICK UP`, `PICKUP`, `CAMIONETA`, `DOBLE CABINA` |
| **CAMION** | `CAMION`, `CHASIS`, `TRACTOR`, `VOLCADOR` |
| **SCOOTER** | `SCOOTER`, `CICLOMOTOR` |
| **MOTO ELÉCTRICA** | `MOTO ELÉCTRICA`, `MOTO ELECTRICA` (sin tilde), `MOTO E`, `ELECTRICA` |
| **TRAILER** | `TRAILER`, `ACOPLADO`, `REMOLQUE`, `CASA RODANTE` |

**No es lo mismo que la CATEGORÍA.** La categoría (`CATEGORIAS_DE_VEHICULO`, en `tipos.ts`) la decide
el catálogo de vehículos y tiene quince valores de carrocería (SEDAN, HATCHBACK, SUV, FURGON, MICRO…).
La rama es cómo vende el mostrador, y son estas siete. Una es de la base, la otra es de la agencia.

La rama de una fila se deduce en dos pasos, y el orden importa:

1. **Gana el tipo del riesgo** cuando ya nombra una rama concreta. Es lo que escribió la agencia en la
   hoja (`PICK UP`, `TRAILER`, `MOTO ELECTRICA`) y nadie la conoce mejor que ella.
2. **Afina la categoría** cuando el tipo es genérico. Una pick up cargada desde «Nueva póliza» sale del
   catálogo con `tipo = 'AUTO'` y `categoria = 'PICKUP'`: sin este paso el filtro «Pick up»
   encontraría sólo las que vinieron tipeadas de la hoja, y devolvería cero para la mitad de la
   cartera sin ninguna explicación.

Afinar **nunca cruza familias**: un AUTO puede terminar en PICK UP o CAMION, y una MOTO en SCOOTER,
pero una categoría de moto no convierte a un auto en scooter aunque el dato venga mezclado.

Un vehículo que no es de ninguna de las siete —un `HOGAR`, una `BICICLETA`, un `FURGON`— **no crea una
rama nueva**: se guarda tal cual y el desplegable lo lista aparte, abajo de las siete, para que esa
fila siga teniendo una opción que la traiga. Los sinónimos, en cambio, se pliegan antes de armar la
lista: la base puede tener `CAMIONETA` y el desplegable ofrece «PICK UP» y nada más.

La comparación se hace **en JavaScript, nunca en el SQL**, por lo mismo que las sucursales.

## Los filtros eligen de a varias

Todos los desplegables de filtro de la aplicación guardan una **lista**, no un valor: «Compañías: ATM y
Metropol», «Sucursal: Dock Sud y Daniel». El contrato está en `src/shared/filtros.ts` y es uno solo
para las dos puntas:

- **La lista vacía es «todas»**, que es exactamente lo que quería decir el `''` de antes.
- `listaDeFiltro` acepta también un texto suelto, así que un `filtros_json` guardado con la forma
  vieja —o una computadora a medio actualizar— no se queda sin filtro en silencio.
- El control es `FiltroMultiple` (`src/renderer/componentes/`), un botón con panel de casillas. No es
  un `<select multiple>`: ése se maneja con Ctrl, no dice cuántas hay elegidas y no entra en una barra
  de una línea. Con `variante="chips"` (los listados de Cartera) el disparador es un campo con la
  etiqueta arriba y un chip por opción elegida («Todas ×» si no hay ninguna); el panel es el mismo.

Lo que **no** elige de a varios, y por qué:

- **Los contadores y las pestañas** (Vencen hoy, el estado del cliente, el estado del siniestro): cada
  uno muestra su número, y elegir de a varios haría que el cartel y la tabla dijeran cosas distintas.
- **El selector de mes**: elige qué planilla se está mirando, no filtra dentro de ella.
- **El «Vencimiento» de un segmento de Marketing** (vencidas / esta semana / este mes): es un horizonte
  y sus opciones se contienen unas a otras —«esta semana» está adentro de «este mes»—, así que tildar
  dos no acota nada, sólo confunde.

En los resultados que viajan por IPC, `sucursales` y `companias` son **siempre las opciones** del
desplegable; lo elegido se llama `sucursalesElegidas` y `companiasElegidas`.

## Datos locales

Todo queda en la carpeta `%APPDATA%/dm-gestion/`:

- `dm.db`: base de datos SQLite. La tabla `usuarios` es un **espejo sin contraseñas** de la base
  compartida (sólo nombre, rol, sucursal y estado; `clave_hash` queda vacío), porque pagos, tareas,
  siniestros y el historial la referencian por id.
- `credencial.bin`: la credencial del **último usuario que ingresó con internet** en esta computadora,
  cifrada por Windows (`safeStorage`/DPAPI, atada a la cuenta de Windows). Guarda el hash bcrypt de su
  contraseña (nunca la contraseña) y su perfil; permite entrar sin internet por 30 días. Se borra sola si
  ese usuario fue desactivado o le cambiaron la contraseña. Borrar la carpeta `sesion/` la deja ilegible
  (ahí vive la clave de cifrado): hará falta un ingreso con internet.
- `config.json`: credenciales de Google (cuenta de servicio y URL de la hoja; desde la v12 sólo para
  la migración inicial y Drive) y, opcionalmente, un bloque `vps` que pisa la URL o el token del
  puente con el servidor. Nunca va al repositorio.
- `informes/`: una copia en texto de cada informe de importación.
- `adjuntos/<siniestro>/`, `adjuntos/tarea-<id>/` y `adjuntos/poliza-<id>/`: los documentos de cada siniestro, tarea y
  póliza. Desde la 12.6 son una COPIA: el archivo vive en el VPS y las otras computadoras lo bajan cuando lo abren
  (ver «Adjuntos en el VPS»).
- `respaldos/`: los últimos 30 respaldos diarios de la hoja en `.xlsx`.

### Migraciones: una versión publicada NO se edita

El esquema vive en `src/main/db/migraciones.ts`. El runner corre sólo las versiones mayores a
`PRAGMA user_version`, así que **una migración que ya salió en un instalador nunca se vuelve a mirar**. Si
se le agrega una sentencia adentro en vez de escribir una versión nueva, las PCs que ya pasaron por esa
versión se quedan sin ese cambio para siempre, mientras que una instalación desde cero lo tiene. Es lo que
pasó con `filas_crudas.huella`: la base quedó en `user_version = 11` sin la columna, la aplicación abría
normal y la importación fallaba con «table filas_crudas has no column named huella».

Para cambiar el esquema, **agregá una versión nueva al final de `MIGRACIONES`**. Hay dos redes de seguridad:

- `reconciliarEsquema` (`src/main/db/esquema.ts`) corre en cada arranque después de las migraciones: arma
  el esquema esperado en una base en memoria, lo compara con el real y agrega las tablas, columnas e
  índices que falten (y repite las sentencias de datos de esa migración, así una tabla repuesta no vuelve
  vacía). En una base sana no toca nada y tarda menos de 20 ms. Si tuvo que reparar algo lo anota en
  **Administración → Sincronización**.
- `pruebas/esquema.prueba.ts` guarda la huella del esquema que deja cada versión (en
  `pruebas/esquema-congelado.ts`). Si alguien edita una migración vieja, `npm run prueba` falla y explica
  qué hacer. Los comentarios y el formato no cuentan: sólo cambia la huella si cambia el esquema.

## La base en el VPS (Fase 12)

Desde la **v12.0.0** el bus compartido entre las computadoras ya no es la hoja de Google: es la
**base de datos PostgreSQL del VPS de la agencia**, detrás de los endpoints `/api/dmg` del servidor
de `dmartinezseguros.com` (repositorio `Seguros_Daniel_Martinez`, módulo `server/src/modules/dmg/`).

Cómo funciona, en corto:

- **Nada de la lógica cambió.** El servidor expone la misma semántica de grilla que Google
  (pestañas ordenadas, filas numeradas base 1, celdas de texto) y `FuenteVps`
  (`src/main/vps/fuenteVps.ts`) implementa la misma interfaz `FuenteHoja` de siempre: el motor de
  sincronización, la cola, los conflictos y el importador corren tal cual, sólo cambió el transporte.
  (Lo que sí cambió, y en la 14.0: sin internet se **mira** pero no se escribe, ver «Canal en vivo».)
- **La URL y el token van adentro del instalador**: las PCs se actualizan y quedan conectadas sin
  configurar nada. La URL está en `src/main/servicios/config.ts`; **el token no está en el código**
  (este repositorio es público): se pone al armar el instalador, desde un secreto de GitHub Actions
  (ver «Secretos de fábrica»). Tiene que coincidir con el `DMG_SYNC_TOKEN` del `.env` del VPS, y desde
  la v12.4 es también el que abre la base de usuarios: es una sola puerta para todo lo compartido.
- **Primero se actualizan TODAS las computadoras a la v12, después se migra.** Una PC que siga en
  1.0.x escribe en Google sin ningún aviso, y lo que cargue después de la migración no llega al VPS
  (habría que repetirlo a mano en una PC al día). El ciclo de actualización automática es de hasta
  4 horas; con «Acerca de → Buscar actualizaciones» se adelanta en cada PC.
- **La migración inicial se hace una sola vez**, desde una sola PC, en
  **Administración → Base de datos → «Migrar el GENERAL DE CLIENTES al VPS»** (SUPER_ADMIN, con la
  conexión con Google todavía configurada): lee la hoja completa por última vez, la publica en el
  VPS en tres fases y corre una reimportación de alineación. Hasta que la migración no está hecha,
  la sincronización avisa «la base del VPS todavía no está inicializada» y todo sigue local.
- **Google queda para dos cosas**: la migración (una vez) y Drive (respaldos y adjuntos), mientras
  la cuenta de servicio siga cargada. El respaldo diario ahora se arma desde la base del VPS con el
  generador de `.xlsx` propio; la copia a Drive se mantiene si Google está configurado.
- **La hoja de Google se mantiene «pareja» sola, pero desde el servidor** (12.0.2 / servidor 12.1):
  el VPS refleja cada cambio de la base hacia la hoja (espejo de una sola vía, módulo
  `server/src/modules/dmg/espejo.*` del repo web). El programa NUNCA escribe ni lee la hoja: la
  agencia puede seguir mirándola desde Google como copia de lectura, y lo que alguien escriba a
  mano ahí se pisa en la próxima pasada del espejo.
- **La planilla del mes nuevo se crea sola** (12.0.2): la apertura automática del mes (y la primera baja del mes)
  dejan filas para una pestaña que todavía no existe, y el motor la crea al final de la base
  copiando los encabezados de la pestaña más nueva del mismo tipo (`asegurarPestanasDelMes` en
  `src/main/sincronizacion/pestanasApp.ts`). Hasta la v11 esto era «duplicar la pestaña en
  Google»; ya no hay dónde duplicarla.
- **En desarrollo nunca se toca el VPS real**: sin `DM_GESTION_VPS_URL` la sincronización queda
  apagada (como antes sin credenciales de Google) y el humo corre así, local. Las pruebas del
  transporte usan `scripts/vps-simulado.mjs`, el simulador local del puente (mismo patrón que
  `github-simulado.mjs`); `DM_GESTION_VPS_URL`/`DM_GESTION_VPS_TOKEN` permiten apuntar la app de
  desarrollo a ese simulador.
- **En el servidor**: token compartido por encabezado `Authorization`, Postgres sin exponer a
  internet (todo entra por el 443), y la migración inicial rechazada con 409 si ya se hizo.

Las secciones que siguen («Importar desde Google», «Sincronización con Google») describen mecánica
que sigue existiendo tal cual, pero desde la v12 la fuente es la base del VPS: la pantalla de
importación se llama ahora **Reimportar la base** y el ciclo de subida/bajada habla con el servidor.

## Alta desde Excel (agencia nueva)

**Administración → Alta desde Excel** (SUPER_ADMIN) es para una agencia que arranca con su servidor
recién instalado y la **base vacía**: sube su propio .xlsx o .csv y lo carga de una vez.

- **El importador no cambia.** El Excel ajeno se *traduce* al formato de siempre y entra por el mismo
  camino que la migración desde Google (`publicarEnBaseVacia` en `servicios/migracionVps.ts`): una
  pestaña mensual con el mes actual de título (la cartera), `BAJAS <mes>`, `SINIESTROS`, `IMPUTADOS`
  y `RIESGOS VARIOS`, con encabezados que el importador reconoce (`encabezadoParaAgregar`).
  Después del alta, esa base es igual a la de cualquier agencia y la sincronización corre tal cual.
- **Lector propio, sin librerías** (`importacion/lectorDeLibro.ts`): .xlsx (textos compartidos, fechas
  por estilo, hojas ocultas, sistema 1904) y .csv (`;`, `,` o tab, UTF-8 o Latin-1). Usa el lector de
  .zip de `servicios/zip.ts`. El .xls viejo se rechaza con un mensaje para guardarlo como .xlsx.
- **El asistente** (`importacion/altaDesdeExcel.ts`, puro): qué es cada hoja, la fila de encabezados,
  qué campo es cada columna (dos columnas en el mismo campo se juntan), valores fijos para lo que no
  viene y corrección de sucursales fuera del catálogo. Lo que el importador ya reconoce solo viene
  propuesto.
- **Ensayo**: importa las pestañas armadas en una SQLite en memoria contra una `FuenteEnMemoria`, y
  muestra el mismo informe que la reimportación, sin tocar el servidor ni la base local.
- **Publicar** sólo con la base sin inicializar (el servidor lo vuelve a comprobar), nunca desde la
  demo ni desde la beta contra la base real (`proteccionBeta.ts`).
- Pruebas: `pruebas/lector-de-libro.prueba.ts` y `pruebas/alta-desde-excel.prueba.ts` (de punta a
  punta contra `scripts/vps-simulado.mjs`).

## Importar desde Google

**Administración → Importar desde Google** lee completa la hoja configurada en «Conexión con Google».

Cómo funciona, en corto:

- **Las columnas se buscan por el nombre del encabezado de la fila 1**, nunca por su letra: cada mes las
  puso en otro lugar. Los sinónimos están en `src/main/importacion/encabezados.ts`; para aceptar una
  variante nueva («OB. DE COBERTURAS», «LOCAL», «D.N.I.») alcanza con sumarla a la lista del campo.
- **La planilla mensual más nueva define el estado actual**: de ella salen clientes, vehículos y pólizas
  activas. Las planillas viejas sólo aportan sus cuotas del mes, y las pestañas «BAJAS», las bajas.
- **Cada fila recibe un `_ID`** en una columna al final de su pestaña, que después queda oculta. Ése es
  el identificador que permite volver a correr la importación sin duplicar nada, y es la base de la
  sincronización de la Fase 4. La columna se escribe sólo en las filas que todavía no lo tienen.
- **Los valores se guardan tal cual están** («A/D», «---», textos en la cuota). Los espacios sobrantes se
  limpian únicamente para comparar; además se derivan columnas auxiliares (`cuota_monto`, `pago_fecha`)
  que no reemplazan al texto original.
- **Los datos raros no frenan la importación**: fechas imposibles, cuotas no numéricas, DNI repetidos,
  sucursales fuera de catálogo y demás quedan listados en el informe, que se puede descargar.
- Si la cuenta de servicio no tiene permiso de **editor**, no se puede escribir el `_ID`; en ese caso se
  avisa y no se guardan las filas nuevas, porque la corrida siguiente las duplicaría.
- Una fila borrada de la hoja **no se borra de la base**: queda marcada en `filas_crudas.en_la_hoja = 0`
  (el histórico se conserva). Las demás tablas se cruzan con esa marca por `fila_id`.

### Probar con los datos reales, sin credenciales

Si la hoja está compartida por link, se puede bajar una copia y correr el importador contra ella sin
cuenta de servicio y sin escribir una sola celda en Google (el `_ID` se escribe sobre la copia en
memoria). La carpeta tiene que tener un `mapeo.json` con `[{ nombre, archivo }]` y los CSV al lado:

```bash
npm run prueba:copia -- <carpeta> --analizar   # dónde está la fila de encabezados de cada pestaña
npm run prueba:copia -- <carpeta>              # importa y deja informe.txt en esa carpeta
npm run prueba:copia -- <carpeta> --dos-veces  # verifica que volver a importar no duplique nada
```

### Probar sin tocar la hoja real

`npm run prueba` corre el banco de pruebas contra una hoja simulada en memoria que replica la
estructura de la real (`pruebas/hoja-de-prueba.ts`): planillas mensuales con las columnas corridas de un
mes al otro, sus «BAJAS», y AMP, RIESGOS VARIOS, IMPUTADOS, SINIESTROS, CONTADOR, SEGUROS ACT y
COBERTURA, con datos raros a propósito. También levanta un servidor local que simula la API de Google
para probar el cliente sin salir a internet.

## La vista: zoom, columnas y barra lateral

Tres preferencias de **interfaz**, todas guardadas en el `localStorage` de **cada computadora** y no en
el usuario ni en la base. Es a propósito: el mismo usuario entra en la notebook de 14" del mostrador y
en el monitor grande de la oficina, y espera que cada máquina se acuerde de lo suyo. Es el mismo
criterio que ya usaba el volumen de los avisos (`src/renderer/sonidos/index.ts`).

Tres archivos, con una responsabilidad cada uno:

- `src/renderer/vista.ts`: las reglas puras —los pasos del zoom, cómo se lee lo guardado, cuánto hay
  que juntar con la rueda para que valga un paso, qué columnas quedan a la vista—. No toca `window`,
  así que se prueba en Node (`pruebas/vista.prueba.ts`).
- `src/renderer/preferencias.ts`: el único que lee y escribe el `localStorage`, y el único que le pide
  el zoom a la precarga.
- `src/renderer/zoom.ts`: el zoom vivo —cuánto está puesto, quién lo cambia y los atajos—, fuera de
  React.

### Zoom (`dm.vista.zoom`)

Nueve pasos, de 70 % a 200 %, en el control «− 100 % +» de la barra superior. Además andan **Ctrl +**,
**Ctrl −**, **Ctrl 0** y **Ctrl + rueda del mouse**.

El valor vive en `zoom.ts` y no en el estado de un componente, por dos motivos concretos:

- Los atajos tienen que andar **también en la pantalla de ingreso y en la de cambiar la contraseña**,
  donde no hay barra superior. Alguien que dejó la pantalla al 175 % y cerró sesión no tiene ningún
  botón a mano: Ctrl 0 es su única salida, y por eso los listeners se instalan en `main.tsx` y no en
  un componente. Es también la salida cuando el zoom es tan grande que el propio control queda fuera
  de la ventana.
- Se cambia desde tres lugares —los botones, el teclado y la rueda—, así que el número que se muestra
  se suscribe al valor en vez de tener el suyo.

**La rueda junta antes de mover.** `Ctrl + rueda` no avanza un paso por evento sino cada 100 px
acumulados (`RUEDA_POR_PASO`). Con el mouse da lo mismo —una muesca ya son ~100 px— pero en el
touchpad de la notebook, que es justamente la máquina del caso, Chromium manda el pellizco como
decenas de eventos de unos pocos píxeles: un paso por evento hacía que un solo gesto recorriera los
nueve pasos y terminara en el extremo.

Lo hace el zoom de Chromium (`webFrame.setZoomFactor`, en la precarga) y **no** una transformación de
CSS. La diferencia importa: los anchos de la tabla virtual están en píxeles y los diálogos se
posicionan con `fixed`, así que escalar por CSS dejaría la planilla igual de ancha y los carteles fuera
de lugar. Con el zoom del navegador entra todo, incluidas las barras de desplazamiento.

Los atajos se manejan en el renderer y no con un menú de Electron porque la versión publicada arranca
sin menú (`Menu.setApplicationMenu(null)` en `src/main/index.ts`), y sin menú Chromium se queda sin los
Ctrl + / − / 0 de fábrica. Se descarta `Alt` a propósito: en el teclado español AltGr es Ctrl + Alt, y
sin esa salida cualquier símbolo escrito con AltGr haría zoom en el medio de una celda. La escala
guardada se aplica en `main.tsx` antes de dibujar: si se aplicara desde un componente, la pantalla
aparecería al 100 % y saltaría.

`webFrame` está disponible en la precarga aunque la ventana corra con `sandbox: true`: en Electron 43
el módulo `electron` que ve una precarga sandboxeada expone `contextBridge`, `crashReporter`,
`ipcRenderer`, `nativeImage`, `sharedTexture`, `webFrame` y `webUtils`, y nada más.

`window.dm.vista` es lo único de la API de la precarga que **no** pasa por IPC. Mandarlo al proceso
principal sería un viaje de ida y vuelta para algo que se toca con la rueda del mouse.

### Columnas (`dm.vista.columnas.<tabla>`)

El botón **«Columnas»** abre un desplegable con una casilla por columna. Lo que se apaga se guarda por
tabla y por computadora. Está en Cartera, Clientes, Pólizas y Mora —que dibujan la tabla con
`TablaVirtual`— y también en Cobranzas → Caja del día, Siniestros, Renovaciones y Presupuestos, que
tienen su `<table>` escrita a mano: ahí el desplegable usa el mismo `useColumnasElegidas` y cada `<th>`
y cada `<td>` se dibuja según las columnas que quedaron a la vista (claves `cobranzas-caja`,
`siniestros`, `renovaciones` y `presupuestos`).

En todas, la columna que dice de quién es la fila —el asegurado, el cliente— va con `siempre: true` y
no se puede apagar, igual que la última de Renovaciones y Siniestros, que es donde están los botones
que cierran el trámite y la marca de que la fila se abre.

**La columna del nombre es la primera y la única fija** (`fija: true`, `siempre: true` en
`ColumnaTabla`): queda pegada a la izquierda al correr la tabla en horizontal y no se puede apagar. La
planilla del mes tenía cuatro columnas fijas —Alerta, Acciones, Sucursal y Nombre, 702 px— que se
comían la pantalla antes de mostrar un solo dato; ahora la fija es una sola, de 240 px, y el resto pasa
por debajo.

Dos reglas que están probadas y conviene no perder:

- Lo guardado se **sanea** contra las columnas que existen hoy. Si una versión le cambia el id a una
  columna, o convierte en obligatoria una que alguien había escondido, lo viejo se descarta en vez de
  esconder un fantasma.
- Si de tanto apagar no quedara **ninguna** columna, se muestran todas. No se llega ahí tocando el
  desplegable (el nombre no se apaga), pero sí editando el `localStorage` a mano: una tabla sin columnas
  es una pantalla de la que no se sale más.

En `TablaVirtual` las columnas fijas se apilan en el orden en que están declaradas y **tienen que ser
las primeras**: una fija declarada después de una suelta se dibujaría encima de otra.

**General Excel** no tiene este botón a propósito: esa pantalla imita una hoja de cálculo (columna A, B,
C, cursor de celda, copiar un rango) y esconder columnas rompería justamente eso.

### Barra lateral (`dm.vista.barraLateral`)

La flecha de arriba de la barra azul la achica de 272 px a una tira de 64 px con sólo los iconos; el
nombre de cada módulo queda en el `title`. Son dos columnas más de la planilla a la vista en la notebook
del mostrador.

Achicada, un módulo con sublista (Cartera, Cobranzas, Multicotizador) es un solo ícono que abre su primera sección
visible; con el módulo abierto, sus secciones aparecen como íconos chicos debajo, con el nombre en el `title`.

## Cartera (la planilla del mes)

**Cartera es un grupo del menú** con una sublista (`SECCIONES_CARTERA` en `src/renderer/modulos.ts`): *Planilla
del mes* (la de siempre, con todas sus pestañas internas), *Asegurados*, *Grupos*, *Pólizas*, *Siniestros*,
*Vencimientos*, *Índice de Aumentos* y *Rúbrica Digital*. Cada renglón se abre con el permiso del área que ya
existía para ese dato (no hay áreas nuevas): Planilla → Cartera, Asegurados y Grupos → Clientes, Pólizas e
Índice de Aumentos → Pólizas, Siniestros → Siniestros, Vencimientos → Renovaciones, Rúbrica Digital → Reportes. El
grupo se ve si alguna sub-entrada se puede abrir.

- **Enlaces profundos**: `ir('cartera', { seccion })` sigue aceptando las pestañas internas de la planilla
  (`'rechazos'`, `'reglas'`, `'bajas'`…). La sección nula o desconocida es la planilla.
- **Listados** (`src/renderer/pantallas/cartera/listados/`): Asegurados, Pólizas, Siniestros y Vencimientos son
  consultas de sólo lectura (JOINs al leer, sin migraciones ni columnas nuevas) más exportación a Excel local. Su
  contrato (canales `listados:*`, tipos en `src/shared/listados/`, servicios `listado*.ts`) está documentado
  al principio de `src/shared/listados/index.ts`; los componentes compartidos (encabezado, filtros, tabla,
  paginador, chips) viven en `src/renderer/componentes/listados/`.
- **Excel genérico**: `exportarAExcel({ titulo, columnas, filas })` (`src/renderer/exportarAExcel.ts`) manda lo
  que la pantalla ya calculó al canal `listados:exportarExcel`, que guarda un `.xlsx` con el diálogo
  «Guardar como»; no toca la base ni el servidor.
- **Grupos, Índice de Aumentos y Rúbrica Digital** abren «Próximamente»: faltan los datos (grupos de clientes,
  historial de endosos) o la especificación oficial (XML de la SSN). No se simula nada.

**Cartera → Planilla del mes** es la pantalla de todos los días: la misma hoja de Excel, con el semáforo
calculado solo y las acciones de un clic.

- **Tabla virtualizada**: con 2.400 filas abre en ~0,1 s y dibuja sólo las ~20 que se ven.
- **Edición directa**: doble clic en una celda. `FORMA DE PAGO`, `SUCURSAL`, `COMPAÑÍA`, `COBERTURA` y
  `VEHICULO` traen desplegable, pero se puede escribir cualquier cosa (validación suave, como la hoja).
  Cada cambio queda en la tabla `historial` con quién, cuándo, qué campo y qué había antes.
- **Semáforo** (`src/shared/semaforo.ts`, con sus propias pruebas):

  | Color | Cuándo |
  |---|---|
  | 🟢 Al día | la cuota tiene fecha en `CUANDO PAGO` o se registró el pago desde la app |
  | 🔵 Débito automático | `FORMA DE PAGO` es TARJETA o CBU |
  | 🟡 Vence pronto | faltan 4 a 7 días, **o** ya venció pero todavía corre la cobertura financiera |
  | 🟠 Urgente | faltan 1 a 3 días, **o** es el último día de cobertura financiera |
  | 🔴 Vencido | vence hoy, o venció y la compañía ya no lo cubre |

  Los **días de cobertura financiera** son por compañía y se editan en **Administración → Compañías**.
  Vienen cargados con los que usa la agencia (ATM 7, RIVADAVIA 7, EQUIDAD 5, METROPOL 3, AGROSALTA 0…);
  una compañía nueva arranca en 30.
- **Acciones por fila**: «Avisar» abre WhatsApp con la plantilla configurable (`{nombre}`, `{cuota}`,
  `{vencimiento}`) y deja la fila en `ENVIADO` con la fecha; «Avisado» (el tilde) deja exactamente lo
  mismo en la planilla —`ENVIADO`, la fecha de hoy y la fila en AVISADOS HOY— **sin** abrir WhatsApp,
  para cuando ya se avisó por teléfono, en el mostrador o desde el celular (no necesita teléfono
  cargado); «Registrar pago» llena `CUANDO PAGO` y crea el pago; «Avisar rechazo del débito» (el
  triángulo) le manda el aviso a la sucursal del cliente (ver **Rechazos**, más abajo); «Dar de baja»
  pide motivo y nota y mueve la póliza a **Bajas** del mes.
- **Propuesta**: la columna `PROPUESTA`, al lado de `POLIZA`, guarda el número que dan algunas compañías
  antes de emitir. Vive en `polizas.propuesta` (la misma que edita **Pólizas**), así que se ve en la
  ficha del cliente y sigue estando el mes que viene, pero **no se encola**: la hoja no tiene esa
  columna y una entrada sin destino quedaría para siempre en «no se pudo».
- **Filtros**: buscador por nombre, patente, póliza o DNI, y desplegables por sucursal, forma de pago,
  compañía, **tipo de vehículo** (auto, moto, pick up… salen del catálogo `tiposDeVehiculo`) y color de
  alerta.
- **Los contadores de arriba filtran**, como en Siniestros, Tareas, Leads y Presupuestos: se toca
  VENCEN HOY, VENCIDOS, AVISADOS HOY, SE LES TERMINA LA COBERTURA o PAGADOS HOY y la tabla queda con
  esas filas (volver a tocarlo, o TOTAL, muestra el mes entero). El número lo calcula la misma
  condición con la que después se filtra, así el cartel y la tabla no pueden discrepar, y los
  contadores siempre cuentan sobre el mes completo aunque haya un filtro puesto: son el tablero del
  día, no un resumen de lo que se está mirando.
- **«Se les termina la cobertura»**, al lado de AVISADOS HOY: las cuotas ya vencidas y sin pago que la
  compañía **todavía** cubre. Son exactamente las que el semáforo pinta 🟡 «Cubierto N d» y 🟠 «Último
  día cob.», o sea `diasParaVencer < 0` y `finCobertura >= hoy`. Es la lista de a quién hay que llamar
  hoy, porque cuando se termina esa ventana el cliente queda sin seguro. Los días los pone cada
  compañía y salen de la misma configuración que el semáforo (ATM 7, RIVADAVIA 7, RÍO URUGUAY 7,
  EUROAMÉRICA 7, GALENO 7, EQUIDAD 5, METROPOL 3), contados desde la fecha de vencimiento. Las pagas y
  las de débito automático no entran: el semáforo no les calcula fin de cobertura.
- **Bajas** (`Cartera → Bajas`): la lista del mes con su propio buscador (nombre, patente, póliza, DNI,
  compañía, sucursal o teléfono). El selector de mes tiene una opción **«Todos los meses»** que junta
  las bajas de cualquier período en una sola lista: es lo que hace falta para encontrar —y reactivar—
  a alguien que se fue hace rato, sin tener que ir mes por mes. Dar de baja **no borra nada**: el
  cliente, el vehículo y la póliza siguen en la base (la póliza pasa a `activa = 0` y la fila del mes
  a `dada_de_baja = 1`).
  - **La baja guarda la foto completa de la fila**, no sólo nombre, DNI, compañía, póliza, patente,
    sucursal y motivo: también teléfono, email, dirección, localidad, vehículo entero (marca, modelo,
    año, motor, chasis, uso, color), cobertura, propuesta, prima, productor, vigencias, alta, cuota,
    día de vencimiento, forma de pago y observaciones. Se guarda en el momento de la baja porque es
    cómo estaba el día que se fue: si la póliza cambia después, la baja tiene que seguir diciendo lo
    de entonces. Haciendo clic en una fila se abre a la derecha ese panel completo.
  - Las bajas **importadas de la hoja** no tienen esa foto, así que lo que falta se completa con
    `COALESCE` desde la póliza, el cliente y el vehículo (`SELECT_BAJAS` en `servicios/cartera.ts`).
    Lo que ni la hoja ni la base tienen, no aparece: no se inventa.
  - **«Poner vigente»** (ADMIN/SUPER_ADMIN) devuelve la póliza a la cartera sin cargarla de nuevo: es
    el cliente que se fue en julio y vuelve en septiembre. Reactiva la póliza, reusa su fila del mes
    abierto si la tiene o le crea una con los últimos datos que tenía, y saca el renglón de la pestaña
    BAJAS de la hoja. El diálogo deja corregir de una vez **compañía, póliza, propuesta, cuota, fecha
    de vencimiento y forma de pago** —lo que haya cambiado mientras el cliente no estaba—; dejar los
    campos como están es no tocar nada. Cada campo se aplica con `editarCelda`, la misma función que
    usa la planilla para editar una celda. Sirve también para las bajas de la hoja, siempre que la
    baja esté enlazada a una póliza (`bajas.poliza_id`); si no lo está —alguien que se fue antes de la
    planilla más nueva, de quien no quedó ninguna póliza cargada— el botón no aparece y el servicio lo
    explica.
  - **«Deshacer»** es otra cosa y sigue igual: el «me equivoqué» del momento, sólo para las bajas
    hechas en la app, que devuelve la fila al mes del que salió.
- **Meses anteriores**: se ven completos, y de sólo lectura para un EMPLEADO; un ADMIN o SUPER_ADMIN los
  sigue viendo de lectura y escritura, para poder corregir algo (un pago mal cargado, una baja que se
  escapó) sin depender de que el mes siga abierto. La **apertura del mes** (automática, cuando entra un ADMIN/SUPER_ADMIN; ya no hay botón y los empleados esperan) crea el mes
  siguiente copiando las pólizas activas, igual que duplicar la hoja: conserva cuota, vencimiento, forma
  de pago y observaciones, y vacía el pago y el aviso.

### Duplicados (Cartera → Duplicados, 12.6)

Lo repetido, a la vista y con botón, **para todos los roles** (pedido de la agencia: «que se puedan
borrar clientes repetidos, todos pueden»). La pantalla lista cinco cosas:

- **Clientes repetidos**: mismo DNI, un CUIT que envuelve el DNI de otro (20-12345678-3 y 12345678),
  o mismo nombre y misma patente. «Fusionar» elige una ficha que queda y le pasa TODO lo de la otra
  (vehículos, pólizas, cuotas, bajas, pagos, siniestros, tareas, notas, leads, presupuestos…), completa
  lo que la ficha que queda tenía vacío y borra la repetida. Queda en el historial como `fusion`.
- **El mismo auto asegurado dos veces** (12.7.2): dos pólizas del mismo cliente, el mismo dominio y la
  misma compañía (cargada: sin compañía no se agrupa), las dos con renglón vivo en el mismo mes y
  ninguna renovación de la otra. Es la misma póliza cargada con el número
  escrito de dos formas —«40-02-357878» en un renglón y «357878» en el otro, las dos correctas—: como
  la póliza se identifica por su número (`POL:<cía>|<número>`), el importador la toma por dos y el auto
  aparece dos veces en la planilla. «Juntar» deja una sola póliza con todo lo de las dos (renglones,
  pagos, bajas, siniestros, ampliaciones, presupuestos, tareas, adjuntos y la renovación en
  seguimiento) y borra la repetida; queda en el historial como `fusion`.
- **Cuotas repetidas**: la misma póliza dos veces en el mismo mes (dos renglones en la planilla).
- **Bajas repetidas**: la misma póliza dos veces en BAJAS del mismo mes.
- **En los dos lados**: una póliza que está viva en la planilla del mes Y en sus bajas. Se lista y se
  elige a mano cuál sacar; no se toca sola, porque es exactamente lo que deshacer una baja deja por un
  minuto mientras el borrado viaja.

Lo que se repara solo, al arrancar y después de cada importación: los clientes con **exactamente el
mismo DNI y el mismo nombre** se fusionan, y las cuotas y bajas repetidas se dejan en una (siempre la
misma en las cinco computadoras: se decide con la grilla de la base, no con lo que recuerda cada PC).
Las pólizas del mismo auto **no** se juntan solas: dos pólizas del mismo dominio en la misma compañía
pueden ser una renovación hecha a mitad de mes, y eso lo mira una persona. La renovación que se hace
dejando la anterior **Activa** queda excluida del detector por las suyas: ahí las dos pólizas están
vigentes a propósito y las dos hay que cobrarlas, así que el mes muestra dos filas que no son un
duplicado. Se reconocen porque la nueva apunta a la vieja (`poliza_anterior_id`), y alcanza con que un
eslabón de la cadena esté en el grupo para descartarlo entero. Por lo mismo el detector no
compara los números entre sí —que sean distintos es el síntoma, y adivinar que uno «contiene» al otro
juntaría mal dos pólizas de verdad—: mira dominio, compañía, cliente y que choquen en un mes.

Juntar dos pólizas arregla la base de esa computadora, pero **los dos renglones siguen en la hoja**: la
próxima importación volvería a crear la repetida. Por eso el paso que sigue es sacar el renglón que
sobra, que ahora aparece en «La misma póliza dos veces en el mismo mes» —los dos cuelgan de la misma
póliza— y es lo que viaja a la hoja y a las otras cuatro computadoras. Sacarlo ya no avisa que la
póliza se queda fuera de la planilla, porque no se queda: le sigue quedando el otro renglón.

De dónde salían: hasta la 12.5 cada computadora borraba y escribía en la base **por número de
renglón**, con una foto que podía tener un minuto; si otra PC borraba un renglón más arriba en ese
minuto, la primera pisaba al vecino. Desde la 12.6 todo se escribe **por `_ID`** (el servidor
comprueba que el renglón siga siendo ése y, si se corrió, lo busca), la apertura del mes crea la pestaña del
mes que viene contra la base y no contra la memoria local (la segunda PC recibe «otra computadora
acaba de cerrar el mes»), y las métricas cuentan pólizas distintas, no renglones. Con eso agosto ya no
puede tener más bajas que altas por un renglón duplicado, y los números dejan de variar según la PC.

**Deshacer cierre** (super administrador; `deshacerCierreConLaBase`, sincronizacion.ts): vuelve atrás el
última apertura de mes si en el mes nuevo no hay trabajo encima (pagos, avisos, bajas, cambios o filas
agregadas: lo mira `estadoDelCierre`, deshacerCierre.ts) y se hace desde la PC donde se cerró (el
historial local dice cuándo). La base no sabe borrar pestañas: se borran las filas y la pestaña queda
vacía, y la apertura del mes la reutiliza. Como la bajada toma una pestaña que vuelve vacía por un respaldo
restaurado y no la da por borrada, antes de borrar se publica el ajuste compartido `cierres_deshechos`
(`sincronizacion/cierresDeshechos.ts`); el motor lo trae antes de cada bajada y recién ahí las otras PC
sacan el mes. Los adelantos que el cierre había acreditado vuelven a quedar esperando.

### Rechazos del débito automático (Cartera → Rechazos)

El problema: cuando la compañía rebota un débito, quien se entera **no** es quien atiende al cliente. El
archivo lo mira la administración y al cliente lo conoce su sucursal, así que el aviso viajaba por
WhatsApp suelto y se perdía.

- **Se avisa desde la póliza**: botón «Avisar rechazo del débito» arriba de una póliza (`Pólizas` →
  abrir una) y el mismo botón en la columna «Acciones» de la planilla del mes. Pide a qué sucursal
  avisarle (viene puesta la de la póliza), qué pasó (CBU rechazado, sin fondos, cuenta cerrada, CBU mal
  cargado, tarjeta rechazada, otro) y una nota. El aviso se lleva la foto del cliente y la cuota:
  teléfono, compañía, póliza, patente, forma de pago, cuota y mes.
- **Le llega a la sucursal**, no a una persona: un rechazo lo atiende cualquiera del mostrador. Aparece
  en la **campana del triángulo** de la barra de arriba a todos los que trabajan en esa sucursal, con
  el punto rojo mientras nadie lo abrió. Va aparte de la campana de tareas a propósito: una tarea es de
  una persona.
- **Tres estados**: `PENDIENTE` (nadie lo abrió; es el que enciende el punto), `VISTO` (lo abrieron,
  pero el cobro sigue sin resolverse: abrir la campana no es haber cobrado) y `RESUELTO` (se cobró o se
  corrigió el CBU). Se resuelve desde la campana o desde la pantalla, y «Volver a abrir» lo devuelve a
  pendiente.
- **Apretar el botón dos veces no manda dos avisos**: si esa póliza ya tiene uno sin resolver del mismo
  mes, se actualiza el que hay y vuelve a quedar pendiente.
- **Cómo cruza de una computadora a otra.** Cada sucursal tiene su propia base local, así que el aviso
  viaja por la hoja de Google en la pestaña **APP RECHAZOS**. Es la única de las pestañas que escribe la
  aplicación que además **se lee de vuelta a su tabla** (`guardarRechazo` en `importacion/importador.ts`):
  APP TAREAS también se lee de vuelta (ver **Tareas**); APP LEADS y APP PRESUPUESTOS son de ida nada más, para poder mirarlas
  desde Google. Además es la única pestaña de la app que entra en el **ciclo de bajada de todos los
  días** (`pestanasDeTodosLosDias` en `sincronizacion/motor.ts`): un aviso que tardara hasta la próxima
  bajada completa en aparecer no serviría para llamar a nadie. Lo que la sucursal avisada cambia
  después —el estado y la nota— vuelve por la bajada normal (`DESTINOS.APP_RECHAZOS` en `bajada.ts`).
- **`rechazos_debito.estado` no tiene `CHECK` ni `NOT NULL`**, igual que `pagos.resultado`: esa columna
  viaja a la hoja, donde cualquiera puede escribir «resuelto» en minúscula o vaciar la celda. Se guarda
  lo que venga y lo normaliza el servicio; una restricción ahí rompería la bajada.
- **Quién puede qué**: avisar pide edición en Pólizas o en Cartera; mirar los avisos y darlos por
  resueltos, cualquiera de los dos módulos a la vista (es la sucursal la que atiende, no un
  administrador).

### Probar la pantalla

```bash
npm run humo -- <carpeta-de-datos> [usuario] [clave]
```

Abre la aplicación contra esa carpeta de datos (en desarrollo, la variable `DM_GESTION_CARPETA_DATOS`
permite usar una distinta de `%APPDATA%/dm-gestion`), entra, va a Cartera y comprueba que la planilla
abra, que la tabla esté virtualizada, que se desplace fluida y que el mes nuevo se abra solo al entrar un
administrador.

## Sincronización con Google (Fase 4)

La aplicación y la hoja se mantienen iguales solas, usando la columna `_ID` como clave fila a fila.

- **Subida**: cada cambio se anota en `cola_sync` en el mismo momento en que se toca algo, y **anotarlo
  es lo que dispara la subida** (14.0): la cola despierta al motor y la tanda sale con 100 ms de
  respiro —lo justo para que guardar una ficha, que encola el cliente, el vehículo y la póliza, viaje
  en un solo pedido—. Hasta la 13.x la vaciaba un reloj de 10 segundos. Escribe **sólo valores** (no
  toca formatos ni colores) y agrupa todo: una tanda de 200 cambios usa 2 llamadas, no 200. Los
  reintentos son exponenciales (10 s, 20 s, 40 s… hasta 10 minutos) y los errores que no se arreglan
  reintentando («esa pestaña no existe») quedan marcados para que alguien los mire.
- **Bajada**: cuando el canal en vivo avisa que algo cambió (ver «Canal en vivo», más abajo), al abrir
  sesión, cada vez que el canal se reconecta, y con «Sincronizar ahora». **La bajada de seguridad de
  los cinco minutos se fue en la 14.0**: existía para tapar los avisos que el long-poll podía perder,
  y el canal ya no pierde ninguno —si se corta, al volver reconcilia entero—. Compara cada fila contra
  la huella de la última vez y sólo toca lo que cambió: la hoja entera (25 pestañas, 28.000 filas) se
  revisa en ~400 ms con **3 llamadas**. Las filas que alguien cargó a mano en Google se incorporan con
  la importación completa, que es la que les escribe el `_ID` en la hoja.
- **Bajas**: la fila se agrega a la pestaña «BAJAS …» y se elimina de la planilla del mes, igual que el
  cortar y pegar de siempre. **Los borrados ya no esperan** (14.0). El minuto de agrupado
  (`ESPERA_DE_AGRUPADO_MS`) era de la época de Google: borrar una fila allá corre las de abajo y
  obliga a recalcular la planilla entera, así que dando de baja pólizas una atrás de otra la hoja se
  reestructuraba una vez por baja y se le trababa a quien tuviera «el general» abierto. La base del
  VPS es SQL y no recalcula nada, así que ese minuto era lo único que quedaba entre dar de baja una
  póliza y verla desaparecer en la otra computadora. Las bajas de una misma seguidilla siguen saliendo
  juntas —caen en la misma tanda— y las filas contiguas van en un solo borrado (`tramosDeFilas`).
- **Sin internet**: **ver sí, tocar no** (14.0). Se sigue mirando la copia local con todo lo que ya
  estaba bajado, pero **no se escribe**: los botones de guardar se apagan y un banner rojo lo dice.
  Hasta la 13.x se guardaba local y la cola subía al volver, y eso pisaba trabajo ajeno de verdad (ver
  «Conflictos», acá abajo). El indicador de la barra superior dice «En vivo», «Reconectando…», «Sin
  conexión», «Guardando…» o «N cambios sin subir».
- **Conflictos**: **gana la base** (14.0). Cada celda viaja con el valor que esta computadora creía que
  la base tenía (`previo`) y el servidor la escribe **sólo si sigue siendo ése**; si en el medio la
  tocó otra sucursal, la escritura de acá no entra y vuelve rechazada con el valor de verdad. La
  entrada de la cola se cierra con el motivo a la vista, la pestaña se baja en el mismo ciclo —así la
  pantalla muestra el número que ganó, no el que no se guardó— y aparece un aviso. Hasta la 13.x era
  al revés: ganaba el cambio local y lo que había en la base quedaba pisado, anotado en un `historial`
  que en la práctica nadie mira. Lo que no cambió: antes de bajar se vacía la cola, y la fila que igual
  no llegó a subir queda afuera de esa bajada; el resto de la hoja se actualiza igual, un cambio
  trabado no deja a toda la aplicación sin novedades.
- **Respaldos**: son **dos** y son distintos a propósito (ver «Respaldos y rebobinar», más abajo). El
  del **servidor** (12.5) lo hace el VPS solo, una vez por día, y sirve para **volver atrás**. La copia
  **local** sigue existiendo: la primera vez que la aplicación está abierta después de las 20:00
  exporta la base a `.xlsx` en `%APPDATA%/dm-gestion/respaldos/` (conserva 30) y sube una copia a la
  carpeta «Respaldos DM» del Drive; si Drive falla, la copia local igual queda guardada. Ésa sirve para
  abrir en Excel y mirar.

### Canal en vivo (14.0)

Hasta la 13.0 un cambio hecho en una sucursal aparecía en las otras cuando les tocaba el reloj: hasta
**cinco minutos** para la planilla del mes, los clientes, las pólizas, los siniestros y las cobranzas.
La 13.1 acortó eso con un long-poll (el «vigía»), y la 13.2 le colgó las métricas del servidor. En la
14.0 se fueron los dos: hay **un canal abierto de punta a punta de la jornada**, un WebSocket contra el
VPS, y el servidor **avisa** en vez de dejarse preguntar.

**Cómo se conecta.** El proceso principal abre `<el VPS>/api/dmg/vivo` —la URL del puente de siempre
con `http` cambiado por `ws`— apenas se ingresa (`src/main/vivo/canal.ts`) y lo cierra al salir. El renderer nunca abre sockets: toda la red sigue
pasando por el main. El token del puente —el mismo `DMG_SYNC_TOKEN` de siempre— viaja **en el primer
frame y nunca en la URL**, porque la URL queda escrita en los registros del nginx de la agencia. Si el
canal se corta, se reintenta con espera creciente (1 s → 30 s, con un poco de azar para que las cinco
computadoras no vuelvan todas en el mismo milisegundo). Cada lado late cada 20 segundos: cincuenta
segundos de silencio y la conexión se da por muerta, que es la única forma de enterarse de un cable
cortado en el medio —ahí nadie manda un FIN y el socket queda «abierto» para siempre—.

**Qué viaja.** Señales, no datos (el protocolo está en `src/main/vivo/protocolo.ts`, copia exacta del
archivo del repositorio del servidor):

| Frame | Qué significa | Qué hace la computadora |
| --- | --- | --- |
| `hola` | «Soy Ana, de Lanús, con el token X» | Es lo primero que sale al abrir el socket |
| `bienvenida` | La foto de la grilla, los perfiles, quién está y la configuración de las llamadas | Reconcilia (ver abajo) |
| `grilla` | «Algo cambió»: generación, `{pestaña: versión}` y las versiones de las métricas | Compara contra lo que tiene y baja **sólo lo distinto** |
| `mensajes` | «Hay algo tuyo» | Pide `GET /mensajes/novedades?espera=0`, como desde la 12.8 |
| `presencia` | Quién está conectado y en qué está trabajando | Dibuja el glow y las burbujas (ver «Perfiles y presencia») |
| `foco` | Lo único que SUBE por el canal además del saludo: en qué está parada esta computadora | Sale con 100 ms de respiro, y se reenvía al reconectar |
| `perfil` | Alguien cambió su foto o su color | Lo guarda en el espejo y redibuja las caras |
| `reaccion` | La lista completa de reacciones de un mensaje | Reemplaza la que tenía y redibuja el hilo, **sin** sonar (ver «Reacciones», en «Mensajería interna») |
| `llamada` | La señalización de las llamadas de voz (`timbrar`, `aceptar`, `sdp`, `ice`, `colgar`…) | Ver «Llamadas de voz», en «Mensajería interna» |
| `latido` | Signo de vida, cada 20 s | Cincuenta segundos de silencio y la conexión se da por muerta |

Los datos siguen viajando por los endpoints HTTP de siempre. El canal reemplazó a los relojes y a los
long-polls, no al puente.

**La reconciliación al conectar** es lo que reemplaza a la bajada de seguridad de los cinco minutos.
Cada vez que el canal se abre —al ingresar y en cada reconexión— la `bienvenida` trae la foto de cómo
está la base **ahora**, y de compararla contra lo que esta computadora tiene por visto sale exactamente
lo que hay que bajar. Después se apura la cola de subida, y al final se piden los mensajes. El orden no
es casual: primero se BAJA y recién después se SUBE, porque una escritura que salga tiene que viajar
con el valor recién bajado en el `previo` (ver «Conflictos», más arriba). Una pestaña se da por vista
**recién después** de haberla bajado bien; lo que no se pudo bajar queda pendiente y se reintenta solo.

**Ya no hay relojes.** Se fueron los tres `setInterval` del motor (subida cada 10 s, bajada cada 5 min,
carril rápido de tareas cada 30 s), el long-poll del vigía, el bucle del cartero y los cuatro que
tenían las pantallas (las dos campanas, el contexto de tareas y el panel de Sincronización). La subida sale porque `encolar` despierta al
motor; la bajada, porque el servidor avisó. En una jornada entera la aplicación no le pregunta nada al
servidor si nadie escribe.

Lo único que sigue teniendo hora es el REINTENTO: una tanda que falló (un 502 del VPS mientras se
reinicia, por ejemplo) espera 10 s, 20 s, 40 s… antes de volver a intentar, y al terminar cada subida
el motor deja armado un `setTimeout` puntual hasta ese vencimiento. No es un reloj de fondo —muere ni
bien se usa— pero hace falta: sin él, el pago que falló se quedaría en la cola hasta que alguien
volviera a escribir algo, con la persona convencida de que lo guardó. Y mientras quede cola sin subir
la vuelta se repite, porque una tanda sube como mucho 200 entradas y la apertura del mes encola unas 2.400 de
un saque.

**«Ver sí, tocar no».** Sin canal no se escribe. `canal().exigirConexion()` es el único portero, lo
llama `servicios/permisos.ts` en cada operación que modifica algo, y la pantalla acompaña: banner rojo
«Sin conexión», ámbar «Reconectando…» y los botones de guardar apagados con el motivo en el globito. La
barrera de verdad es la del proceso principal; los botones apagados son cortesía. En la máquina de
desarrollo y en el banco de pruebas —donde no hay ningún puente configurado— no exige nada: ahí no hay
servidor al que conectarse y no habría a quién proteger.

**El conflicto lo resuelve la base.** Ver «Conflictos» en la sección de arriba: cada celda viaja con su
`previo` y el servidor rechaza la que ya no coincide. La presencia (ver «Perfiles y presencia», acá
abajo) es el aviso temprano —se ve quién está parado en esa celda antes de escribirla— y el `previo` es
la red que atrapa a los dos que entraron en el mismo instante.

**La pantalla se refresca sola.** El proceso principal avisa `datos:cambiaron` y las pantallas que
viven de la cartera se recargan sin que nadie toque nada. Si el usuario está editando una celda o tiene
un diálogo abierto, **el refresco espera** hasta que lo cierre: no se le pisa lo que está escribiendo.

**Las métricas que calcula el servidor** (13.2) viajan en la misma foto: `metricasVersiones` trae la
versión de cada métrica que el servidor sabe calcular (el podio de sucursales de Inicio, por ahora).
Cuando una versión no coincide con la que esta computadora tiene guardada, se trae aparte
(`GET /api/dmg/metricas/:clave`) y se deja en la tabla local `metricas_cache`; la pantalla que la
muestre se entera por el evento `metricas:actualizaron`. Es la manera de sacarle a cada computadora una
cuenta que antes hacía sola con su propia base —y que por eso podía dar un número distinto en cada
sucursal en el mismo instante— sin inventar un segundo mecanismo de aviso.

**Cómo se prueba sin un VPS.** El simulador (`scripts/vps-simulado.mjs`) levanta el canal de verdad
sobre el mismo servidor http que atiende el puente, con `ws`: entiende el `hola`, reparte un color por
persona, contesta la `bienvenida`, difunde la presencia con cada `foco` y avisa la grilla cada vez que
alguien sube una versión. `pruebas/vivo.prueba.ts` levanta dos computadoras contra él —una escribe, la
otra tiene que verlo en menos de un segundo—, le corta el canal a una con `cerrarConexionesDe` para
comprobar que al volver reconcilia sola, y verifica las dos ramas de `exigirConexion`.
`pruebas/sincronizacion-en-vivo.prueba.ts` prueba la otra mitad —qué se baja y cuándo se da por
vista— sin socket en el medio, pasándole a mano la misma foto. El simulador también atiende los
perfiles (`PUT /api/dmg/perfiles/mio` y `/:clave`, con el 409 del color tomado), las reacciones
(`PUT /api/dmg/mensajes/:id/reaccion`) y el relay completo de las llamadas —el «ocupado», el corte por
falta de respuesta y el renglón que queda en la conversación—, así que las tres vueltas se prueban
enteras contra él. Lo único que no se puede probar en el banco es el AUDIO: eso va en el humo manual,
con dos máquinas y auriculares.

### Perfiles y presencia (14.0)

**Se ve quién está trabajando en qué.** Cada computadora reporta su **foco** —la celda de la planilla,
la ficha abierta, o apenas el módulo donde está parada— y el servidor difunde la foto completa de las
cinco. Es lo que reemplaza a preguntar por teléfono «¿estás vos en la fila de Pérez?»: antes de tocar
algo se ve si hay alguien más ahí, y quién.

**La cara y el color son de la agencia, no de esta computadora.** El perfil vive en el VPS
(`dmg_perfiles`) contra la identidad de siempre —el usuario de ingreso en minúscula, la misma con la
que viajan los mensajes—, y no contra el `id` de la tabla `usuarios`, que es local a cada máquina. Si
fuera de cada computadora habría que cargar la foto cinco veces y cada una podría mostrar algo distinto
de la misma persona. Baja por el canal: la lista entera en el saludo y `{t:'perfil'}` en cada cambio.
Cada computadora la copia además en la tabla `perfiles` del espejo local (migración 29), porque «ver
sí, tocar no» vale también para las caras: sin internet la lista de conversaciones tiene que seguir
siendo reconocible y no una columna de iniciales grises.

- **La foto** se carga en «Mi perfil», el avatar de la barra de arriba: entra cualquier imagen, se
  encuadra arrastrando y con zoom, y sale un cuadrado de 256 × 256 en JPEG de unos 20 KB, nunca más de
  40. Se manda el recorte y no el archivo: esa foto viaja por el canal a las otras cuatro y se guarda
  en una tabla, que no es un depósito de archivos. Un administrador puede cargarle la foto y cambiarle
  el color a otra persona desde **Administración → Usuarios**, con el mismo bloque de pantalla.
- **Sin foto** van las iniciales sobre el color de la persona; **sin perfil todavía** —el canal recién
  saludó, o nunca eligió nada— va Grafito, el neutro de la paleta. Nunca un color deducido del nombre:
  los doce son únicos por persona y los reparte el servidor, así que uno adivinado acá se pisaría con
  el de alguien más y el glow diría mentiras.

**El color es único y lo garantiza el servidor.** Son doce (`src/shared/paleta.ts`), elegidos para
distinguirse entre sí en el tema claro y en el oscuro y para no confundirse con el semáforo de las
cuotas —por eso no hay un amarillo puro ni un verde de los de «pagó»—. Lo que viaja y se guarda es el
**índice**, no el hexadecimal: si algún día se retoca un tono, cambia en las cinco computadoras a la
vez. La columna del servidor tiene `UNIQUE`, así que pedir uno tomado vuelve **409** con el nombre de
quien lo tiene. La grilla del diálogo ya los muestra con candado, pero el que decide es el servidor:
es el único que sabe quién llegó primero cuando dos eligen el mismo en el mismo segundo. El espejo
local **no** tiene ese `UNIQUE` a propósito: refleja lo que el servidor dijo, y un espejo que rechaza
lo que le mandan deja de reflejar.

**Cómo se ve el glow.**

| Dónde | Qué se ve |
| --- | --- |
| Una **celda** de la planilla | El anillo del color por dentro del borde y hasta tres caritas colgadas del costado; el globito dice «Ana está editando» (o «está mirando») |
| Un **renglón** entero (Clientes, Pólizas, Mora, Deudores) | El mismo anillo alrededor de la fila. Una celda se anota dos veces —con su clave y con la de su fila—, así que el renglón se enciende cuando alguien edita **cualquier** celda de esa fila, que es lo que hace falta saber antes de tocarla |
| Una **ficha** abierta (cliente, póliza, siniestro, tarea, lead, presupuesto, el panel de detalle) | Una insignia en el encabezado, con la cara y «Ana está editando» |

El anillo va con `box-shadow` y no con `border`: un borde ocupa lugar y correría el texto de la celda
dos píxeles cada vez que alguien entra o sale, y con cinco personas trabajando la planilla temblaría.
Con varias personas en el mismo lugar los anillos se **apilan** de adentro hacia afuera y las caras se
ponen una al lado de la otra: mostrar sólo a la primera haría que la segunda crea que está sola. Uno
mismo nunca se ve —el glow es «alguien MÁS está acá»—, y el filtro es por persona y no por conexión,
porque la misma puede tener dos ventanas abiertas.

El foco sale con **100 ms de respiro**: moverse por la planilla con las flechas cambia de celda diez
veces por segundo, y lo que las otras necesitan saber es dónde SE QUEDÓ y no por dónde pasó. Y se
reenvía al reconectar, porque **la presencia vive pegada al socket**: cuando se cierra, esa persona
desaparece de la foto de todos sin que nadie tenga que avisar nada y sin dejar celdas pintadas para
siempre; al volver, el servidor la pone de nuevo en la lista pero sin foco, y sin ese reenvío su glow
no aparecería hasta que se moviera.

**Que una celda se trabe** quiere decir que otra computadora la tiene abierta para editar: acá el doble
clic no la abre y el globito dice quién la tiene y que se destraba solo. En una ficha es el **Guardar**
apagado con la misma frase. Es un bloqueo **suave**: no lo hace cumplir nadie —no hay ningún candado en
el servidor— y se suelta solo cuando la otra persona guarda o cierra. Y **no decide un guardado ya
empezado**: el candado es estado vivo, aparece en cuanto la otra entra a la misma fila, y eso puede
pasar con la persona a mitad de una palabra; lo que ya estaba escrito se guarda igual. Tirarlo en
silencio sería perder trabajo sin un solo cartel.

**Por eso hace falta igual la verificación contra la base.** El candado evita el choque que se puede
evitar; no lo impide. Entre que una computadora entra a una celda y las otras cuatro lo ven pasan el
respiro y el viaje al VPS, así que dos que entran en el mismo instante no llegan a verse, y la foto se
pierde entera cada vez que un socket se corta. La barrera de verdad es la de «Conflictos», más arriba:
cada celda viaja con el valor que esta computadora creía que la base tenía (`previo`) y el servidor la
escribe **sólo si sigue siendo ése**; si no, vuelve rechazada, la pestaña se baja en el mismo ciclo y
aparece el aviso. La presencia es el aviso temprano; el `previo` es la red que atrapa a los dos que
entraron juntos.

Código: `src/shared/paleta.ts` y `src/shared/presencia.ts` (la clave de foco es una sola función para
los dos procesos), `src/main/vivo/presencia.ts` y `src/main/usuarios/perfiles.ts` (el buzón del canal,
el espejo y el cliente del servidor), `src/renderer/contexto/Presencia.tsx` y `Perfiles.tsx`,
`src/renderer/componentes/Presencia.tsx` (el glow), `Avatar.tsx` y `DialogoMiPerfil.tsx`. Pruebas:
`pruebas/vivo.prueba.ts` (dos computadoras contra el simulador: el foco de una aparece en la otra, el
cable cortado la borra de la foto, el color tomado vuelve 409) y `pruebas/colaboracion-en-vivo.prueba.ts`
(lo que decide esta computadora sola, y las frases del glow).

### Respaldos y rebobinar (12.5)

Hasta la 12.4 el único respaldo era el `.xlsx` de cada computadora, y tenía dos agujeros: **dependía de
que alguien abriera el programa** después de las 20:00 (un fin de semana largo no había respaldo de
ningún día) y quedaba guardado **en la máquina de la que justamente hay que tener copia**.

Desde la 12.5 el **servidor** guarda una foto por día de `dmg_pestanas` + `dmg_filas`, que es el GENERAL
DE CLIENTES entero. Lo hace su propio reloj (`respaldos.jobs.ts`, cada 6 h por defecto,
`DMG_RESPALDO_INTERVALO_SEGUNDOS`), así que existe aunque no se encienda ninguna computadora.

- **Se guardan 14 y se muestran los últimos 3**, en **Administración → Sincronización → «Respaldos en
  el servidor»**, con día, hora, cuántas pestañas y filas tiene, tamaño y quién lo hizo. Tres alcanzan
  para el caso real —«esto se rompió hoy, volvamos a ayer»— y una lista corta se lee de un vistazo.
- **El volcado va comprimido con gzip** y **NO lleva credenciales**: `dmg_ajustes` y `dmg_usuarios`
  quedan afuera a propósito. Rebobinar la cartera al martes pasado no puede pisar las contraseñas de la
  agencia ni devolverle el acceso a alguien a quien se le sacó.
- **El respaldo del día es idempotente** (la clave es día + motivo), así que el reloj puede correr
  varias veces sin llenar la base de copias iguales, y «Respaldar ahora» tampoco.
- **Restaurar es sólo del `SUPER_ADMIN`**, con el mismo criterio que la papelera: pisa la base de las
  **cinco** computadoras y descarta todo lo cargado desde ese día. El cartel dice qué se lleva puesto y
  el botón se enciende recién a los **cinco segundos**.
- **Antes de rebobinar, el servidor guarda una foto del estado actual** (`ANTES_DE_RESTAURAR`). Es la
  salida para el error más caro: restaurar el respaldo equivocado.
- **El orden de la restauración importa** y está en `servicios/respaldosVps.ts`: se apaga el motor, se
  vacía la cola de subida (lo pendiente es de después del respaldo y volvería a subir, deshaciendo el
  rebobinado a los treinta segundos), se restaura en el servidor, se **reimporta completo** contra él
  —la base local es una copia derivada— y recién ahí se vuelve a encender. Las otras computadoras se
  enteran solas en su próxima bajada. Quién restauró y a qué respaldo queda en `historial`, con la
  acción `restauracion`.

**Cuota de Google**: la subida usa como mucho 4 llamadas por tanda y la bajada 3 por vez. Con la
tanda saliendo por evento (14.0) el pico teórico lo pone el respiro de los 100 ms; en el mostrador
real son unas pocas tandas por minuto, bien por debajo de las ~50 por minuto que permite Google.

**Ojo con la cuenta de servicio y Drive**: una cuenta de servicio no tiene espacio propio en Drive. Para
que el respaldo suba, creá la carpeta «Respaldos DM» con tu cuenta de Google y compartila con el correo
de la cuenta de servicio como editor.

## Clientes, Pólizas y Renovaciones (Fase 5)

Tres módulos nuevos en la barra lateral, más la subpestaña **Cartera → Reglas de cobertura**.

### Clientes

- **Listado** con buscador (nombre, DNI/CUIT, patente, número de póliza o teléfono) y filtros de
  sucursal y compañía. Se ve cuántos resultados hay sobre el total de la cartera.
- **Cuatro vistas de la cartera**, arriba de todo, cada una con su número: **Todos**, **Activos sin
  deuda**, **Activos con deuda** y **Bajas**. Se toca una y el listado queda en esa. Los números se
  calculan con la búsqueda y los filtros puestos, así que dicen de antemano cuántos va a traer cada
  una. («Sin pólizas» aparece sólo si hay alguno: son altas a las que todavía no se les cargó la
  primera póliza.)
- **«Con deuda»** es tener alguna cuota del mes abierto sin pagar que **no** se cobre sola: las de
  TARJETA o CBU nunca figuran con deuda, con la misma regla que usa el semáforo de la planilla.
- **«Baja»** es haber tenido pólizas y no tener ninguna activa. El que nunca tuvo ninguna no es una
  baja: figura como «Sin pólizas».

#### Buscar clientes

El botón **«Buscar clientes»** del listado abre la ventana que arma la lista de a quién hay que
cobrarle. Se tilda lo que haga falta y la lista se rehace sola:

- **Todos | Vencidos | Pagos**, arriba de todo: un toque que separa a las que ya pasaron su fecha de
  vencimiento de las que se cobran solas (débito, CBU, tarjeta, Mercado Pago) y no hay que llamar.
- **Mes**: arranca en el mes abierto (el que se está cobrando) y se puede mirar cualquier mes anterior
  o **todos los meses** juntos, que es donde aparecen las deudas viejas.
- **Sucursal**, **compañía** y **forma de pago**: se tildan de a varias. Sin tildar ninguna entran
  todas.
- **Días de vencimiento**: los 31 días, para tildar **sueltos y en cualquier orden** —«los que vencen
  el 1, el 3 y el 5»—, que es para lo que existe esta ventana. Cada día muestra cuántas deudas tiene,
  así se tilda sabiendo dónde hay algo, y el contador no cambia al tildar otro día.
- **Las que se cobran solas** (débito automático, CBU, tarjeta) quedan afuera por omisión, igual que
  en el resto de la aplicación. Pero **si se tilda una forma de pago, manda lo tildado**: pedir
  TARJETA es querer ver justamente las tarjetas que no entraron.
- Cada fila es una **cuota impaga**, no una persona: quien tiene dos pólizas atrasadas debe dos veces
  y hay que cobrarle las dos. Abajo se dice cuántas deudas son, cuántas personas distintas y el total.
- **Exportar .xlsx** para trabajarlo en Excel y **Exportar .txt** para imprimirlo o mandarlo por
  mensaje (sale en columnas de ancho fijo, con los filtros usados en el encabezado y el total al pie).
  Los dos abren «Guardar como» y salen con los mismos filtros que se ven en pantalla.
- **Ficha** con seis pestañas: Datos (editables), Vehículos, Pólizas, Pagos, Siniestros y Notas.
  Las pólizas van separadas en **Activas** e **Histórico**, y las del histórico muestran el motivo y la
  fecha de la baja.
- **Los ocho datos de la ficha viajan a la base compartida** (13.0.2): nombre, DNI/CUIT, celular,
  sucursal, email, domicilio, localidad y fecha de nacimiento son columnas de la planilla mensual, así
  que se ven en todas las computadoras. Hasta la 13.0.1 los últimos cuatro se guardaban sólo en la
  computadora que los cargaba, y eso los borraba solo: la reimportación —que corre sola cada vez que
  otra computadora agrega una fila— toma la planilla como verdad y les devolvía el valor viejo delante
  de quien los acababa de completar. Además, **una ficha con cambios sin subir ya no la pisa la
  reimportación** (mismo freno que la fila del mes: `sin_subir`), así que tampoco se pierde lo cargado
  sin internet. Lo único que sigue siendo de esta computadora es la dirección **en partes** (calle,
  altura, provincia, código postal): la planilla no tiene esas columnas y lo que viaja es el renglón
  armado con ellas.
- **Alta sin duplicados**: si el DNI/CUIT ya existe, no se crea nada. Aparece el cliente que ya estaba
  —con su sucursal, su teléfono y cuántas pólizas activas tiene— y dos caminos: abrir esa ficha o
  volver a editar sin perder lo cargado. El documento se compara normalizado, así que «20-30111222-3»,
  «30.111.222» y «30111222» son la misma persona.
- Desde la ficha, las cuatro acciones que se hacen con el cliente delante:
  - **Nueva póliza**: abre el formulario de alta con el cliente ya elegido.
  - **Registrar pago**: muestra las cuotas del mes abierto de ese cliente y cobra la que se elija (con
    una sola cuota va directo). Es el mismo pago que la Planilla del mes, así que llena `CUANDO PAGO` y
    queda en verde en la planilla.
  - **Cargar siniestro**: fecha, número, qué pasó, estado e importe, imputado a una de sus pólizas
    vigentes o sin imputar si todavía no se sabe. Queda en la pestaña Siniestros y sube a la pestaña
    SINIESTROS de la hoja. El seguimiento completo llega con el módulo Siniestros.
  - **Nueva tarea**: título, detalle, responsable y vencimiento.

### Pólizas

- **Listado por póliza** (no por cliente) con compañía, número, cobertura, vehículo, cuota, vigencia y
  **estado**. El estado no está en ninguna columna de la hoja: se calcula con `activa`, la vigencia y si
  hay otra póliza que la nombre en `poliza_anterior_id` — ACTIVA, VENCIDA (la vigencia ya pasó),
  **RENOVADA** (siguió con otro número) o BAJA (se dio de baja). Una póliza sin vigencia cargada sigue
  activa: no se puede afirmar que venció.
- **RENOVADA es de la 12.5.** Antes la póliza que se había renovado se leía «Baja», sin motivo, en el
  listado, en la ficha del cliente y en el Excel: indistinguible de una que la compañía anuló. Son lo
  contrario: la cartera no se perdió, siguió. Se reconoce por tener sucesora y **ninguna baja anotada**
  (al renovar se puede elegir mandar la anterior a Bajas, y ahí sí es una baja).
- **Alta y edición en una sola pantalla**: cliente (buscador), riesgo asegurado (uno de los del cliente
  o uno nuevo), compañía, cobertura, forma de pago, cuota, día de vencimiento, número de póliza o
  propuesta, vigencia, AVISAR VTO y observaciones. Compañía, cobertura y forma de pago sugieren lo que
  ya se usa pero dejan escribir cualquier cosa, como la planilla.
- **El riesgo no siempre es un auto.** «Cargar uno nuevo» arranca por el tipo (`TIPOS_DE_RIESGO` en
  `shared/tipos.ts`) y pide sólo lo que ese riesgo necesita:
  - **Auto / Moto**: como siempre (catálogo, patente, uso, color, motor, chasis). Son los únicos que
    van a la validación de antigüedad y los únicos con cobertura obligatoria.
  - **Bicicleta**: marca y número de cuadro (se guarda en `vehiculos.chasis`).
  - **Accidente personal**: las personas cubiertas, cada una con nombre completo y DNI (viene puesto el
    cliente como titular y se agregan las demás). Se guardan como JSON en `vehiculos.integrantes`.
  - **Hogar** e **Integral de comercio**: la dirección del riesgo (`direccion_riesgo`) y a nombre de
    quién está (`titular_nombre`).
  - **Otros**: nombre y DNI de la persona (`titular_nombre`, `titular_documento`).
  Todo vive en la tabla `vehiculos` (migración 19), que pasó a ser «los riesgos del cliente»: `tipo`
  dice qué es y `shared/riesgos.ts` lo nombra en una línea («Hogar · Mitre 1234») para el formulario,
  la ficha del cliente y el listado. A la planilla del mes viajan las columnas que ya existen (TIPO,
  MARCA, CHASIS…); la dirección y los integrantes no tienen columna en la hoja y quedan en la base.
- **Advertencia de antigüedad**: apenas están cargados compañía, cobertura y año del vehículo se
  compara contra la matriz de reglas y, si el vehículo es más viejo de lo que esa compañía acepta,
  aparece el aviso en el momento (por ejemplo: «SANCOR no acepta TERCEROS COMPLETO para un vehículo
  modelo 1995 (31 años de antigüedad): toma desde el modelo 2011»). Se puede continuar igual sólo con
  la confirmación de un ADMIN o SUPER_ADMIN, y queda anotado en el historial.
- La validación **degrada bien a propósito**: sin regla cargada para esa combinación, sin límite en la
  regla, o con el año del vehículo ilegible, no se advierte nada y la póliza se guarda normal.
- **«Avisar rechazo del débito»**, arriba de una póliza ya cargada: le manda el aviso a la sucursal que
  atiende al cliente para que lo llame y lo cobre a mano. Aparece también en las pólizas dadas de baja
  (al que anularon por falta de pago igual hay que llamarlo, y la baja suele ser la consecuencia del
  rechazo). Ver **Rechazos del débito automático**, más arriba.
- **«Dar de baja»** guarda la foto completa de la póliza en `bajas` y la manda a `Cartera → Bajas`. Si
  el cliente vuelve, «Poner vigente» la devuelve a la cartera sin cargarla de nuevo.

### Reglas de cobertura (Cartera → Reglas de cobertura)

La matriz de qué antigüedad acepta cada compañía para cada cobertura. La edita **sólo el SUPER_ADMIN**.

**Arranca vacía de límites, y es correcto**: la pestaña «COBERTURA» de la planilla real no es una tabla
sino una matriz de resumen (compañías en un eje, coberturas en el otro, celdas combinadas) sin
encabezados en la primera fila, así que el importador no la puede mapear y sus filas quedan sólo en los
datos crudos. Intentar interpretarla sería frágil y se rompería en silencio. Entonces:

- La pantalla lista **qué combinaciones de compañía + cobertura ya están en uso en la cartera y todavía
  no tienen regla**, ordenadas por cantidad de pólizas, con un botón para cargarlas. Es lo que hace que
  sirva desde el primer día aunque la matriz esté vacía.
- Un panel plegable **«Lo que dice la hoja»** muestra las filas crudas de esa pestaña, tal cual, para
  copiar los valores sin adivinar.
- Se carga **antigüedad máxima** (en años) **o año mínimo**, no los dos. Vacío significa «esta compañía
  no pone límite», que es un valor válido y frecuente.

### Renovaciones

- **Bandeja** con las pólizas cuya vigencia HASTA cae en los próximos **60 días**, agrupadas por semana
  («Esta semana», «La semana que viene», «Semana del 8 de sep al 14 de sep»). También entran las que
  vencieron hace poco y siguen activas: son las que más urge atender y si no aparecen se pierden.
- **Sólo lo que se renueva a mano.** La mayoría de las compañías renueva sola; las que no, tienen
  cargado cada cuántos meses en `companias.meses_renovacion` (**Administración → Compañías**, columna
  «Renovación (meses)»): AGROSALTA 4, RIO URUGUAY / RUS 6, METROPOL 12, que vienen de fábrica y se
  cambian desde ahí. Vacío = renueva sola. La bandeja arranca mostrando sólo ésas —el desplegable
  «Todas las compañías» muestra el resto— y los contadores de arriba cuentan sobre lo que hay que
  trabajar, no sobre la cartera entera.
- Por fila: **responsable** (un usuario), **estado del trámite** (pendiente / en gestión / renovada / no
  renueva) y **nota**. El seguimiento no se crea hasta que alguien toca la fila: abrir la bandeja no
  escribe en la base.
- **Etiqueta destacada** cuando las observaciones piden aumentar al renovar. Se reconoce la idea, no el
  texto exacto: «20% aumentar cuando se renueva», «aumentar 20 % al renovar» y «SUBE 15% EN LA
  RENOVACION» valen igual.
- **Renovar** carga el número nuevo y crea la vigencia que sigue, enganchada a la anterior por
  `poliza_anterior_id`. Propone todo editable: la vigencia corrida por los meses de la compañía (cuatro
  en Agrosalta, seis en Río Uruguay, doce en Metropol) y la cuota anterior —ya aumentada si las
  observaciones lo piden—, más el número de póliza y el de propuesta. Cuando la compañía no tiene plazo
  cargado, el plazo se deduce de la vigencia que está terminando —«igual eso lo dice la fin de
  vigencia»— siempre que dé uno de los habituales (3, 4, 6 o 12 meses); si no, un año.
- **Qué pasa con la póliza anterior se elige en el mismo cartel (12.5).** Hasta la 12.4 no se
  preguntaba: la vieja salía siempre de la cartera. Casi siempre está bien, pero los otros dos casos
  existen y no tenían salida. Las tres opciones, con la primera ya elegida:

  | Opción | Qué le pasa a la anterior | Su fila del mes |
  | --- | --- | --- |
  | **Renovadas** (por defecto) | `activa = 0`, sin baja con motivo: no se dio de baja, se renovó. Se lee **RENOVADA** en el listado y en la ficha. | Sale de la planilla; la nueva ocupa su lugar |
  | **Bajas** | `activa = 0` **y** entra a Cartera → Bajas con el motivo que se elija, que es donde la agencia mira lo que se perdió en el mes. Es el caso de la compañía que anuló la vieja en vez de renovarla. | Sale de la planilla |
  | **Activas** | Queda **vigente**: las dos pólizas conviven. Es la compañía que todavía no dio de baja la anterior, o la nueva que es de otro riesgo del mismo cliente. | **Se queda**: las dos se cobran |

  En los tres casos el seguimiento de la anterior queda cerrado, así que la bandeja no la vuelve a
  pedir —ni siquiera con «Activas», que sigue vencida— y el destino elegido queda anotado en el
  historial: dentro de un mes la pregunta va a ser por qué esa póliza quedó vigente, y la respuesta
  tiene que estar. Con «Bajas», la fila de BAJAS se encola **antes** de sacar la del mes, que es el
  orden que declara `darDeBaja` en `cartera.ts`: ante una falla en el medio la póliza queda repetida un
  rato, no perdida en los dos lados.
- **No renueva** da de baja la póliza con el motivo elegido y cierra el trámite.

Todo respeta los roles y escribe en `historial` y en `cola_sync`, así que los cambios suben a la hoja
como cualquier otro.

### Probar la Fase 5

```bash
npm run sembrar -- <carpeta>       # arma una carpeta de datos con la hoja simulada ya importada
npm run humo:fase5 -- <carpeta>    # abre la app de verdad y recorre los cuatro criterios (24 pasos)
npm run humo:deudores -- <carpeta> # los estados del listado y «Buscar clientes», con exportación (18 pasos)
```

`sembrar` importa **dos veces** (primero hasta julio, después con agosto) porque es lo que pasa mes a
mes: recién así queda una póliza dada de baja y la ficha tiene histórico. Además acerca cuatro
vencimientos y le pone un límite de antigüedad a una regla, para que la bandeja y la advertencia tengan
algo que mostrar.

**Una limitación heredada del importador, que conviene tener presente**: los clientes, vehículos y
pólizas se crean desde la planilla mensual **más nueva**. Alguien que se fue hace varios meses y nunca
volvió a aparecer queda en la base como filas de meses viejos y como baja, pero sin ficha propia. Los
que se dieron de baja mientras la aplicación venía corriendo sí tienen ficha e histórico completos.

## Cobranzas e Imputados (Fase 6)

El módulo **Cobranzas** mira los mismos pagos de tres maneras: por día (la caja), por mes (la
rendición) y por compañía (las comisiones). Todos salen de la tabla `pagos`, que se llena tanto con
«Registrar pago» de la Cartera como con el alta manual de la caja.

**Cobranzas es un grupo del menú** con una sublista (`SECCIONES_COBRANZAS` en `src/renderer/modulos.ts`): *Panel
de cobranzas* (el módulo de siempre, con sus pestañas internas: Caja del día, Mora, Imputados y Comisiones),
*Vencimientos Cuotas*, *Rechazos* y *Comisiones* (los tres listados nuevos). Las cuatro sub-entradas se abren con el
permiso del área **Cobranzas** (no hay áreas nuevas); *Comisiones* además es sólo para ADMIN y SUPER_ADMIN, igual
que la pestaña del panel y el canal `cobranzas:comisiones`.

- **Enlaces profundos**: `ir('cobranzas', { seccion })` sigue aceptando las pestañas internas del panel (`'caja'`,
  `'mora'`, `'imputados'`, `'comisiones'`). La sección nula o desconocida es el panel. Para no chocar con la
  pestaña `'comisiones'`, el listado nuevo se llama `'comisionesListado'` por dentro.
- **Listados** (`src/renderer/pantallas/cobranzas/listados/`): son consultas de sólo lectura más exportación a Excel
  local, con el mismo contrato que los de Cartera (canales `listados:cuotas`, `listados:rechazos` y
  `listados:comisiones`; tipos en `src/shared/listados/{cuotas,rechazos,comisiones}.ts`; servicios
  `listadoCuotas.ts`, `listadoRechazos.ts` y `listadoComisiones.ts`). Ver `src/shared/listados/index.ts`. Lo que no
  existe en los datos (Vendedores, Grupos) se muestra apagado o como «—»; no se inventa nada.

### Caja del día

Por **sucursal y fecha**: hora, cliente, DNI, compañía, póliza, patente, importe, medio de pago y
quién cobró. Arriba, el total del día y el subtotal por cada medio de pago.

- Abre en el día de hoy y en la sucursal de quien entró, que es el caso normal del mostrador.
- **Quién ve qué caja es una regla de rol** (12.2): SUPER_ADMIN y ADMIN eligen cualquier sucursal o
  «Todas»; un EMPLEADO ve la caja de su mostrador y el desplegable queda fijo. Dos personas de la misma
  sucursal se ven entre sí (lo que cobra una aparece en la caja de la otra, ver «Los pagos viajan por
  APP PAGOS», más abajo). Esto vale **sólo para la caja del día**: la rendición de Imputados la ven
  entera los tres roles (ver «Imputados», más abajo).
- La sucursal de la caja es **la del mostrador donde entró la plata**, no la del cliente: un cliente de
  Lanús que paga en Dock Sud suma a la caja de Dock Sud (`pagos.sucursal_cobro`).
- **Exportar el día** guarda un **.xlsx con la forma de la planilla de caja de la agencia** (12.10):
  las once columnas de siempre —NRO TICKET, PATENTE, DESCRIPCION, DEBE, HABER, POSNET MP, MP, REVISIÓN
  DE PAGO, OBSERVACIONES, CIA ASEGURADA, POLIZA—, la pestaña nombrada como las de la agencia («0209»
  para el 2 de septiembre) y el resumen del pie con las cuentas hechas. Hasta la 12.9 era un CSV con
  otras columnas; la planilla del mes se puede seguir armando con un archivo por día, como hasta ahora.
- **Registrar pago** busca al cliente, ofrece sus cuotas del mes abierto y —si se elige una— cobra por
  el mismo camino que la Cartera, así la fila queda paga y en verde. También admite un pago suelto,
  para un riesgo vario o para alguien que todavía no está en la planilla.
- Los pagos sin importe numérico (un «A/D» venido de la hoja) se listan pero no suman al total, y se
  avisa cuántos son.
- **N° ticket** y **Revisado** son las columnas A y H de la planilla (12.10). El número lo guarda sola
  la ticketeadora al imprimir el comprobante (`tomarNumeroDeTicket` en `preferencias.ts`) y se puede
  escribir a mano en la casilla; el tilde lo pone quien revisa el cobro, y al lado queda quién fue. Las
  dos viajan por APP PAGOS y **sólo cuando tienen algo adentro**, como la columna COBRO: una APP PAGOS
  armada antes de la 12.10 no anota «columna faltante» por cada pago común.

### La caja chica del mostrador (12.10)

La planilla de caja que lleva la agencia tiene dos mitades. Arriba, una fila por cobro: eso ya vivía en
`pagos` y es la lista de la caja del día. Abajo, a partir de la fila 34, un resumen que se hace solo con
las cuentas del cajón. **Esa mitad es la que faltaba**, y es la que ahora hace la aplicación.

Debajo de las tarjetas de la caja del día está el arqueo del mostrador:

```
Caja chica al abrir      $ 36.600   (arrastrada del cierre del 01/09)
+ Cobrado en efectivo    $ 88.300
− Gastos                 $      0
− A la caja fuerte       $100.000
= Debería quedar         $ 24.900
```

- **Lo cobrado no se carga dos veces**: sale de los pagos del día de esa sucursal, y cada uno cae en la
  columna que le toca según su medio —EFECTIVO en el cajón, TARJETA en «POSNET MP», TRANSFERENCIA,
  MERCADO PAGO y CBU en «MP»; lo demás (cuponera, pago en el local de la compañía) suma aparte y a los
  dos lados de la cuenta—. El débito automático **no** es un posnet: lleva la palabra «débito» y se
  mira antes (ver `grupoDelMedio` en `servicios/caja.ts`).
- A mano se cargan sólo cuatro renglones, que son los que la planilla escribe a mano: **la apertura**
  (el cambio del día), **los gastos** (con el concepto: «limpieza», «nafta»), **lo que baja a la caja
  fuerte** y **el cierre** (lo que se cuenta en el cajón). Los cuatro viven en `caja_movimientos`.
- **La apertura se arrastra sola**: es el último cierre contado de ese mostrador, y la pantalla dice de
  qué día viene. Cargarla a mano la pisa para ese día.
- **Cerrar la caja es el arqueo**: lo contado contra lo que dice la cuenta. La diferencia queda a la
  vista —sobra o falta— en vez de taparse escribiendo el número que cierra, que es lo que pasa cuando la
  cuenta se hace en el papel.
- Abajo se repite el cuadre de la planilla: **DEBE** (caja chica al abrir + todo lo cobrado) contra
  **HABER** (posnet + transferencias + otros medios + gastos + lo que bajó a la caja fuerte + lo que
  queda en el cajón). Con el día abierto dan iguales siempre —los dos lados salen de las mismas
  cuentas—; lo único que puede separarlos es **lo que se contó al cerrar**, que es justamente para lo
  que sirve el control, y entonces la pantalla dice cuánto sobra o falta en el cajón.
- **Un cobro IMPUTADO no suma**: la plata no entró, la agencia se la adelantó a la compañía. Es la misma
  regla que el total del día.
- **La caja chica es de UN mostrador**: con varias sucursales a la vista (o con todas) no se muestra, y
  no se suman entre sí. Un empleado carga la de su mostrador y nada más; el administrador, la del que
  elija (`sucursalParaLaCaja`, en `cobranzas.ts`).
- **Viaja como todo lo demás**, por la pestaña **APP CAJA** (FECHA, LOCAL, TIPO, DETALLE, IMPORTE,
  CARGADO POR): el gasto que carga una computadora entra en el arqueo que cierra la otra del mismo
  mostrador, y entra en el ciclo de bajada de todos los días. El `_ID` de la apertura y del cierre se
  arma con el día y la sucursal (`CAJA:2026-09-02:DOCKSUD:CIERRE`), así que dos computadoras que cierren
  la misma caja escriben la **misma** fila de la hoja y no dos que se contradicen.

### Mora

Las cuotas **vencidas sin pago de todos los meses**, ordenadas de la más atrasada a la más nueva, con
días de atraso, cuota, teléfono y el mismo **Avisar** por WhatsApp de la planilla.

- Filtros por sucursal, compañía y rango de atraso: **1-7**, **8-30** y **+30** días. El «+30» sólo
  tiene sentido mirando varios meses: dentro de un mes solo no puede haber atrasos mayores.
- **No entran las pólizas dadas de baja** (a un ex cliente no se lo persigue por WhatsApp) ni las de
  **débito automático**, que se cobran solas; hay una casilla para incluirlas cuando el débito no entró.
- Una cuota de un **mes ya cerrado** se puede avisar igual, pero su planilla no se toca: el aviso queda
  en el historial en vez de escribir ENVIADO en un mes que es de sólo lectura.

### Imputados (la rendición mensual)

La misma pantalla se ve en **Cobranzas → Imputados** y en **Cartera → Imputados**: es el equivalente de
la hoja IMPUTADOS y tiene que ser una sola.

Selector de mes, compañía y sucursal y, por cada pago, fecha, cliente, póliza, importe, medio y
**RESULTADO** editable (vacío, IMPUTADO, OK, REVISAR, MAL), con los contadores arriba. El RESULTADO se
sincroniza con la hoja, y lo que la contadora escriba allá vuelve en la próxima bajada.

**La rendición la ven ENTERA los tres roles (12.5).** Hasta la 12.4 un EMPLEADO veía y rendía sólo los
pagos de su mostrador, con la misma regla de rol que la caja del día. Se sacó a pedido de la agencia, y
la razón es que las dos pantallas no son lo mismo: la caja del día es **plata** —cuánto entró hoy en
cada mostrador— y por eso sigue recortada; la rendición es una **planilla de control** contra la
compañía, una sola cuenta por mes, que la agencia cierra entre todos. Partida por mostrador nadie veía
el total de pendientes: cada sucursal cerraba lo suyo sin saber qué faltaba. Ahora la sucursal es un
filtro más al lado del de compañía (se tildan varias, sin tildar nada entran todas) y cualquiera puede
cargar el RESULTADO de cualquier pago; quién lo tocó queda anotado en el historial de siempre.

Dos cosas que hacen falta saber:

- **Los pagos que cobra la aplicación se agregan a la pestaña de pagos de la base.** Si no, el mes
  siguiente la rendición mostraría sólo lo que alguien cargó a mano, y la caja del día de las otras
  computadoras no los vería nunca.
- **Los pagos viajan por «APP PAGOS» (12.2).** La pestaña IMPUTADOS de la hoja real NO es una tabla por
  fila (es una matriz de resumen con años y totales), y hasta la 12.1 eso dejaba cada pago sólo en la
  computadora que lo cobró: en Lanús, lo que registraba un mostrador no aparecía en el otro. Ahora,
  cuando la base no tiene una IMPUTADOS que sea una tabla, la aplicación crea sola la pestaña
  **APP PAGOS** al final (como APP RECHAZOS) y los pagos van y vuelven por ahí, con la sucursal donde
  se cobró y quién cobró (`COBRADO POR`). Si la agencia tiene una IMPUTADOS por fila, se sigue usando
  ésa. Los pagos de antes de la 12.2 que nunca salieron de su computadora se encolan solos la primera
  vez que arranca la sincronización (`subirPagosRezagados`, en `pagos.ts`).
- **IMPUTADOS sin encabezados (17.7.3).** En la base de la agencia la fila 1 de IMPUTADOS quedó con
  sólo «_ID» y un «PAGO:…» metido (desde fines de agosto). La importación tomaba igual esa fila como
  encabezados, pero la bajada buscaba el _ID por contenido: veía la pestaña «vacía», contaba todas sus
  filas como nuevas en cada ciclo, y la subida daba los resultados y los pagos nuevos por imposibles
  («no tiene columna _ID») o los agregaba sólo con su _ID. Ahora una fila 1 que tiene «_ID» y nada más
  que _ID sueltos cuenta como encabezados también para la sincronización (`layoutDeLaFilaDelId`, en
  `sincronizacion/hoja.ts`), así la subida titula al final las columnas que le faltan. Un pago que la
  base tiene sólo con su _ID **sigue estando**: ni la bajada ni la importación lo dan por borrado (lo
  hubieran borrado de la única computadora que tiene sus datos); queda anotado vacío y
  `reenviarPagosSinDatos` se los vuelve a mandar. Lo que había quedado «No se pudo» contra IMPUTADOS
  vuelve a la cola una sola vez (`reintentarPagosTrabados`, en `reparaciones.ts`).

### Pago adelantado y cobro imputado (12.3)

Las dos cosas que «Registrar pago» pregunta además de fecha, importe y medio (el mismo formulario en
la Planilla del mes, en la ficha del cliente y en la Caja del día; ver `OpcionesDelPago.tsx`):

- **Qué cuota se paga.** Lo normal es la de este mes. Si el cliente viene a pagar dos cuotas el mismo
  mes, se elige «la de este mes y la del mes que viene» (o «sólo la del mes que viene», si ésta ya
  estaba paga). El adelanto es otro pago en `pagos`, con `_ID` fijo `PAGO:ADELANTO:<fila>` (adelantar
  dos veces corrige, no duplica), con el **período del mes que viene** (se rinde en el mes que paga y
  en la hoja viaja con MES y año: «SEPTIEMBRE 2026») y con `adelanto_modo`:
  - `ACREDITAR`: cuando se abra el mes siguiente, esa fila nace paga, con la fecha del cobro
    en CUANDO PAGO, y el pago queda apuntándola (`cuota_fila_id`).
  - `PENDIENTE`: la fila nace sin pagar y en violeta («Adelanto sin imputar»), con el contador
    «Adelantos sin imputar» y un botón de calendario que la imputa a mano (`imputarAdelanto`). Hasta
    entonces la fila **no** figura paga: es lo que pidió la agencia para controlar el general del mes.
- **El estado del cobro: PAGO o IMPUTADO.** Con AGS en Dock Sud primero se le imputa la cuota a la
  compañía (la paga la agencia) y el cliente transfiere después. Un pago `IMPUTADO` (`estado_cobro`)
  **no** escribe CUANDO PAGO, no suma a la caja del día ni a las métricas, y la fila queda en violeta
  («Imputado · falta cobrar»), en el contador «Imputados a cobrar» y en Mora con la marca. Cuando el
  cliente paga se vuelve a registrar como «Pagó» sobre la misma fila (mismo `_ID`, mismo pago) y recién
  ahí queda paga y suma en el día que pagó. El estado viaja por la columna **COBRO** de APP PAGOS, que
  se escribe sólo cuando hay algo que decir (un IMPUTADO, o un IMPUTADO que pasó a PAGO): una APP
  PAGOS armada antes de la 12.3 no la tiene, y así no avisa «columna faltante» por cada pago común.
  Para que el estado llegue a las otras computadoras en una hoja vieja, agregarle a mano la columna
  `COBRO` a APP PAGOS.

La condición «esta cuota tiene un pago que la cubre» (mora, deudores, métricas, ficha del cliente)
vive en un solo lugar, `PAGO_QUE_CUBRE_LA_CUOTA` en `pagos.ts`, y un IMPUTADO no cuenta.

### Comisiones

Sólo para ADMIN y SUPER_ADMIN. El **porcentaje de comisión de cada compañía** se carga en
**Administración → Compañías**, al lado de los días de cobertura financiera; en **Cobranzas →
Comisiones** se ve, por mes y compañía, la suma cobrada y la comisión estimada.

Es una **estimación**: la liquidación de verdad la manda cada compañía y puede diferir. Las compañías
con cobranza en el mes y sin porcentaje cargado se listan aparte, para que no pasen por cero sin que
nadie se entere.

### Ticket (opcional)

**Administración → Impresora** configura la ticketeadora térmica de 80 mm (POS-80): se elige la
impresora de la lista que devuelve Windows, se ajusta el ancho del papel y se puede imprimir una
prueba. Con el ticket activo, cada pago registrado imprime en silencio un comprobante con
«SEGUROS DANIEL MARTÍNEZ», la sucursal, la fecha y hora, el cliente, la patente, la póliza, el importe,
el medio y quién atendió.

**El comprobante se compone más angosto que el rollo.** Una térmica no imprime hasta el borde del
papel: en una POS-80 el cabezal cubre unos 72 de los 80 mm, y lo que se dibuja más allá no sale
—no sale cortado prolijo, directamente no está—. El ticket reserva esos 8 mm más 2 de resguardo, toda
la reserva del lado derecho, y nada queda pegado a ese borde: fecha y hora arrancan las dos desde la
izquierda y el teléfono baja entero de renglón antes que partirse por la mitad. El «ancho del papel»
de la pantalla es el del rollo, no el del texto.

**El ticket nunca puede frenar un cobro**: se manda a imprimir en segundo plano y, si falla, el pago ya
está guardado y el motivo queda anotado en esa misma pantalla. Sin impresora configurada no se imprime
nada y todo funciona igual.

### Probar la Fase 6

```bash
npm run sembrar -- <carpeta>       # la misma carpeta de datos de la Fase 5
npm run humo:fase6 -- <carpeta>    # abre la app de verdad y recorre los criterios (19 pasos)
```

La prueba de humo registra tres pagos, comprueba que la caja los sume bien por medio de pago, revisa
que la mora liste sólo cuotas realmente vencidas y arme el WhatsApp, marca dos pagos como IMPUTADO
desde la pantalla y verifica que el cambio quede camino a la hoja, carga un porcentaje de comisión y,
por último, configura una impresora inexistente para comprobar que el cobro se registra igual.

No hace clic en «Avisar» a propósito: abriría WhatsApp en el navegador de quien corre la prueba.

Las cuentas de la caja chica tienen su propio banco de pruebas, `pruebas/caja.prueba.ts`: reproduce un
día real de la planilla de septiembre de 2026 —se abre con $36.600 de cambio, se cobra una cuota de
$88.300 con un billete de $100.000 que va entero a la caja fuerte y quedan $24.900 en el cajón— y
comprueba que el arqueo dé exactamente lo mismo que la planilla escrita a mano. Que la caja chica llegue
a la otra computadora del mismo mostrador se prueba en `pruebas/dos-computadoras.prueba.ts`.

## Siniestros, Riesgos varios y AMP (Fase 7)

Los siniestros dejan de ser filas sueltas y pasan a ser **fichas con seguimiento**, sin perder la vista
de lista mensual de siempre. Además, **Cartera → Riesgos varios** se vuelve editable y aparece
**Cartera → AMP** con las ampliaciones pendientes.

### Siniestros

**El listado** es la misma tabla de la hoja —sucursal, compañía, póliza, cobertura, asegurado, patente,
fecha de carga, fecha del siniestro, N° de siniestro y observaciones— con selector de mes, buscador
(asegurado, patente, N° de siniestro o de póliza) y filtros por sucursal, compañía y estado.

- **El mes es el de la FECHA DE CARGA**, que es como se lleva la lista en la hoja. Los siniestros que
  vinieron sin esa columna caen en el mes en que ocurrieron, que es lo más cercano que se puede saber.
- **La palabra ROBO va destacada en rojo**, como en la hoja, y hay un filtro «Sólo robos». Se reconoce
  como palabra entera (ROBO, ROBARON, HURTO), así que «BRAZO ROBOTIZADO» no pinta la fila.
- Los contadores de arriba (CARGADO / EN TRÁMITE / ESPERANDO DOCUMENTACIÓN / CERRADO) filtran de un
  clic y cuentan **dentro de lo que se está mirando**, pero sin el filtro de estado: si no, tocar uno
  vaciaría los otros tres y no se podría volver.

**El alta rápida** es la del teléfono sonando: se busca por patente, apellido, DNI o número de póliza y
se elige la póliza; compañía, número, cobertura, patente y sucursal **se completan solos**. Lo único
que hay que escribir es qué pasó y cuándo. Si la póliza figura vencida o dada de baja se avisa en el
momento, pero se puede cargar igual: el siniestro existe aunque la póliza esté discutida.

**La ficha** tiene:

- **Estado del trámite**: CARGADO → EN TRÁMITE → ESPERANDO DOCUMENTACIÓN → CERRADO. La columna ESTADO
  de la hoja trae veinte años de textos distintos («ABIERTO», «PERITADO», «PAGADO», «FALTA
  DOCUMENTACION»), así que se los lleva a esos cuatro con una tabla de sinónimos y el texto original se
  sigue mostrando al lado hasta que alguien toque el desplegable. Lo que no se reconoce se muestra como
  CARGADO: está denunciado y todavía no se sabe más.
- **Línea de tiempo de observaciones**, cada una con su fecha y el usuario que la escribió. No se editan
  ni se borran: se agregan. La denuncia misma es la primera entrada, así la ficha nunca arranca vacía.
  El resumen de la línea de tiempo se escribe en la columna OBSERVACIONES de la hoja (hasta 900
  caracteres), para que quien mire la planilla vea lo mismo que quien mira la ficha.
- **Documentos adjuntos**: se arrastran a la ventana, se pegan con `Ctrl+V` o se eligen, y **suben al
  VPS** (ver «Adjuntos en el VPS»): se ven y se abren desde cualquier computadora, y la línea de tiempo
  del siniestro también viaja entera (antes sólo un resumen de 900 caracteres iba a la columna
  OBSERVACIONES, y la otra PC no lo mostraba en su ficha). La copia local queda en
  `%APPDATA%/dm-gestion/adjuntos/<siniestro>/`. Si hay conexión con Google se sube además una copia a la
  carpeta **«Adjuntos DM»** del Drive; si no la hay, la ficha lo dice (hasta la 12.5 se quedaba callada).
  Dos archivos con el mismo nombre no se pisan: el segundo queda como «(2)». Borrar un documento es
  definitivo, así que lo hacen sólo ADMIN y SUPER_ADMIN.
- **Tareas vinculadas**, con responsable y vencimiento, contadas en el listado mientras estén pendientes.
  Desde la 12.7 la tarea llega a las otras computadoras **enganchada al siniestro** (viaja con la clave
  del vínculo, ver «Lo que viaja y lo que no»); hasta la 12.6 llegaba suelta y la ficha de la otra PC no
  la mostraba.
- Los datos de la hoja se corrigen con **doble clic**. El caso de todos los días es el número de
  siniestro: la compañía lo da dos días después de la denuncia.
- **El abogado y los datos del tercero viajan** (12.7). Hasta la 12.6 vivían sólo en la PC que los
  cargó y la otra los veía vacíos: ahora son columnas de la pestaña SINIESTROS (ABOGADO, COMPAÑIA DEL
  TERCERO, TELEFONO DEL TERCERO, PATENTE DEL TERCERO, TERCEROS LESIONADOS, QUIEN SE LESIONO), que la
  subida agrega sola la primera vez que hacen falta. El renglón en la línea de tiempo se sigue
  escribiendo, y una PC que reciba sólo el renglón (uno viejo, o de una versión anterior) lo aplica a
  la ficha igual.
- **El asegurado nunca queda en blanco** (12.7). Un siniestro que llega de la base con la póliza
  reconocida pero sin nombre (la pestaña no tenía columna para escribirlo) toma el titular de esa
  póliza, al importar y también en una reparación que corre al arrancar. Y la PC que lo cargó vuelve a
  mandar, al arrancar, los datos suyos que no habían llegado a la base (`reenviarSiniestrosIncompletos`,
  en `servicios/reparaciones.ts`).

Desde la pestaña Siniestros de la ficha del cliente se abre la ficha del siniestro con un clic.

**Ojo con la carpeta de Drive**: igual que con los respaldos, una cuenta de servicio no tiene espacio
propio en Drive. Para que los adjuntos suban, creá la carpeta «Adjuntos DM» con tu cuenta de Google y
compartila con el correo de la cuenta de servicio como editor. Sin eso, los documentos quedan
guardados localmente y la ficha lo dice.

### Riesgos varios (Cartera → Riesgos varios)

La tabla de la pestaña RIESGOS VARIOS —sucursal, emisión, titular, riesgo, día de VTO, forma de pago,
compañía, póliza, cuota, desde, hasta, teléfono y observaciones— con **edición directa** (doble clic en
la celda, con desplegable de lo que ya se usa pero dejando escribir cualquier cosa) y **alta simple**.

- El **semáforo azul** es el mismo de la planilla del mes: TARJETA y CBU se cobran solos, así que van
  marcados y no hay que perseguirlos. La regla vive en un solo lugar (`esDebitoAutomatico`).
- No hay período: es una tabla sola que se corrige encima, así que no hay selector de mes ni meses de
  sólo lectura.
- El alta pide **sólo el titular y la compañía**: un riesgo se carga apenas se vende y los papeles
  llegan después. Si el titular ya es cliente de la agencia, el riesgo queda colgado de su ficha.
- Todo cambio queda en `historial` y sale a la hoja por la misma cola que el resto.

### AMP (Cartera → AMP)

La lista chica de ampliaciones pendientes: sucursal, fecha, nombre, forma de pago, patente, marca,
modelo, fecha de vencimiento y qué se amplía. Ordenada por lo que vence antes.

- El **tilde de «resuelto»** saca la fila de la lista. Nada se borra: destildarla la devuelve, y
  «Ver también las resueltas» muestra el histórico completo con quién la resolvió y cuándo.
- **El tilde es de la aplicación.** La pestaña AMP de la hoja no siempre tiene una columna donde
  ponerlo, y no se le van a escribir columnas nuevas a una planilla que no las espera: si la columna
  RESUELTO está, el tilde viaja; si no, queda en DM Gestión y la pantalla lo explica. Volver a importar
  **no destilda** lo que ya se había resuelto acá.

### Probar la Fase 7

```bash
npm run sembrar -- <carpeta>       # la misma carpeta de datos de las fases 5 y 6
npm run humo:fase7 -- <carpeta>    # abre la app de verdad y recorre los criterios (25 pasos)
```

La prueba de humo carga un siniestro buscando por patente y comprueba que los datos de la póliza se
completen solos, le agrega una observación y un adjunto y verifica que queden en la línea de tiempo con
el usuario, cambia el estado, le vincula una tarea, edita un riesgo vario y tilda una ampliación.

Sobre el criterio «el siniestro nuevo aparece en la pestaña SINIESTROS de la hoja»: la carpeta sembrada
no tiene credenciales de Google —a propósito, la prueba no puede escribir en una hoja real—, así que lo
que comprueba es que la fila quedó encolada como «crear» contra esa pestaña, con sus campos ya
traducidos a columnas. Ése es exactamente el mecanismo que la sube en cuanto hay conexión, y es lo mismo
que el banco de pruebas verifica de punta a punta contra la hoja simulada (`npm run prueba`).

## Leads, Presupuestos y Tareas (Fase 8)

Lo comercial que hoy vive en papelitos y en chats sin contestar. Son módulos **nuevos**: no existen en
el Excel de la agencia, así que DM Gestión les crea sus propias pestañas en la hoja (ver más abajo).

### Leads (las consultas)

Tarjetas, no tabla: una consulta son cuatro datos y una charla, y lo que hay que ver de un vistazo es a
quién falta contestarle y qué quería.

- **Lo que se carga**: nombre, teléfono, sucursal, qué quiere asegurar (texto libre, escrito como lo
  dijo) y tipo de vehículo, **cómo llegó** (WhatsApp / vino al local / recomendado / redes / otro) y el
  estado. El DNI/CUIT y el email son optativos, pero cargar el documento vale la pena: es lo que
  después evita duplicar al cliente.
- **El embudo**: NUEVO → EN CHARLA → COTIZADO → GANADO / PERDIDO. Se cambia desde la misma tarjeta. Las
  cerradas (GANADO y PERDIDO) se esconden salvo que se pidan: ya no son trabajo pendiente.
- **Las notas** quedan fechadas y firmadas, y se acumulan. Nada se edita ni se borra: se agrega.
- **Botón de WhatsApp** en cada tarjeta, con el teléfono ya en el formato que espera `wa.me`.
- **«Convertir en cliente»** es el botón que justifica el módulo: crea el cliente con los datos que ya
  están escritos acá y ofrece abrir el formulario de póliza nueva. Si ese DNI/CUIT ya es de un cliente
  **no se duplica**: se usa el que está y se dice por qué (la misma regla del alta de Clientes).

### Presupuestos

Un vehículo y las compañías que se cotizaron para él.

- **Las opciones** son filas que se agregan y se sacan: compañía, cobertura, precio mensual y un
  comentario. La más barata se muestra primero y el listado deja ver el «desde» sin abrir nada.
- **«Enviar por WhatsApp»** arma el mensaje solo —saludo, el vehículo, una línea por opción con su
  comentario, y el cierre— y lo deja en ENVIADO. El mensaje se ve entero en la ficha **antes** de
  mandarlo; sin asteriscos ni negritas, que en WhatsApp de escritorio quedan feas.
- **«Guardar en PDF» / «Imprimir»** sacan una hoja A4 con el nombre de la aseguradora, los datos, la
  tabla de opciones y el pie que aclara que un presupuesto no es cobertura.
- **Al aceptar** se marca cuál eligió el cliente y se ofrece cargar la póliza precargada. Si el
  presupuesto era de una consulta sin convertir, se avisa que primero hay que convertirla.
- **Versiones**: tocar un presupuesto ya ENVIADO **no lo edita**, crea la versión siguiente y deja la
  anterior tal cual, con los precios que el cliente ya recibió. En BORRADOR sí se edita en el lugar:
  todavía no lo vio nadie. El listado muestra sólo la versión vigente; el tilde «con versiones
  anteriores» trae la historia.
- Cargarle un presupuesto a una consulta la deja **COTIZADA** sola.

### Multicotizador

Un auto o una moto cotizados en **todas las compañías con API a la vez** (hoy, Galeno, ATM, Mercantil Andina, Equidad, Río Uruguay y Rivadavia), comparados por
lo que cubre cada cobertura. Tiene su propio permiso (área `multicotizador`).

- **Una solicitud común**: vehículo del catálogo de la agencia, uso, 0 km, GNC, rastreo, suma
  asegurada opcional, código postal y localidad, vigencia, medio de pago y, opcional, el tomador.
- **Un adaptador por compañía** (`src/main/multicotizador/`): traduce la solicitud a los códigos de su
  API. Lo propio de cada compañía —plan comercial, modo de facturación, su código de localidad, la
  versión en su catálogo— lo elige sola y lo devuelve como **ajustes** que se pueden cambiar desde su
  tarjeta. El vehículo se busca por nombre en el catálogo de cada compañía y, si hay dos versiones
  parecidas, se pregunta en vez de adivinar.
- **Una llamada por compañía, en paralelo**: cada tarjeta se llena apenas contesta la suya, y una
  compañía caída vuelve como error en su tarjeta sin frenar a las demás.
- **El comparativo** agrupa todas las coberturas en categorías comunes (RC, terceros con pérdida total,
  terceros completo, premium, todo riesgo) y marca la más barata de cada una.
- Las coberturas tildadas (hasta 12) arman un **presupuesto** normal; las de Galeno se pueden **emitir**
  desde ahí mismo. La comisión sólo viaja a quien ve los números de la agencia.
- **Sumar una compañía** es escribir un archivo que cumpla `CotizadorDeAseguradora`
  (`src/main/multicotizador/aseguradora.ts`, ver `galeno.ts`) y agregarlo a `registro.ts`: la
  pantalla y el servicio no cambian.

#### ATM Seguros

Segunda compañía del multicotizador (`src/main/multicotizador/atm.ts`; el cliente en
`src/main/aseguradoras/atm/`). **Sólo cotiza** (`emite: false`): la póliza se emite por fuera.

- **Sin restricción de IP**: a diferencia de Galeno, que va por el VPS, cada PC le habla directo a ATM
  (SOAP `AUTOS_Cotizar_PHP` para cotizar; REST para vendedores y planes). Ambientes: producción
  (`wsatm.atmseguros.com.ar`) y desarrollo (`wsatm-dev…`, sólo lunes a viernes de 8 a 18).
- **La cuenta** (ambiente, usuario, clave, vendedor de 10 dígitos opcional) se carga en **API
  Aseguradoras → ATM**, queda en el `config.json` de cada PC y viaja a las demás como el ajuste
  compartido `atmApi` (se adopta al arrancar, como `meta`). La clave vacía conserva la guardada.
- **Las tablas de parámetros** (marcas/modelos con código InfoAuto y de uso, sumas, usos, localidades…)
  no vienen por la API: ATM las publica cada noche en un FTP (producción `wsatm.atmseguros.com.ar:2113`,
  desarrollo `wsatm-dev.atmseguros.com.ar:2111`, mismo usuario y clave). Cada PC las baja sola al cotizar
  si tienen más de un día y las guarda en `%APPDATA%/dm-gestion/atm/<ambiente>/`. Si el FTP está
  bloqueado en esa red, se bajan a mano y se cargan con «Importar desde archivos…» en la misma pestaña,
  que muestra el estado de cada tabla y el último error del FTP. Los archivos son texto separado por
  «;» con encabezado (`ws_au_marca_modelo`: `cod_marca;marca;cod_model;modelo;tau_codia;cod_uso;tipo_uso`;
  `ws_au_infoauto`: el formato TAU de InfoAuto con `tau_nmarc`, `tau_nmode`, `tau_codia` y los precios
  por año en miles); el lector también acepta JSON o XML, sueltos o en .zip/.gz, y lo que no entiende lo
  dice por tabla.
- **El vehículo en el pedido**: ATM lo identifica por su **marca y modelo** (`cod_marca` + `cod_model` de
  `ws_au_marca_modelo`) y además lleva el código de InfoAuto (`tau_codia`, que ATM llama
  `cod_infoauto`) y el uso. Con el código de InfoAuto solo contesta «no tiene registrado el vehículo que
  intenta cotizar» aunque esté en sus tablas. Como el manual (D.I.B.I., «Interfase WebService») no se
  pudo leer entero, las etiquetas de marca y modelo se prueban en varias formas (`FORMAS_DEL_PEDIDO` en
  `cotizacion.ts`) y la primera que ATM entiende queda recordada en `%APPDATA%/dm-gestion/atm/forma-<ambiente>.json`;
  «Copiar datos para ATM» muestra la forma usada y cada pedido.
- **Humo en vivo**: `npm run humo:atm` (producción, con `ATM_PROD_USUARIO` / `ATM_PROD_PASSWORD` /
  `ATM_PROD_VENDEDOR`), `-- --desarrollo` (con `ATM_DEV_*`) y `-- --ftp` para exigir además el FTP. Cada
  cotización queda registrada en ATM como una más del vendedor; no es parte de `npm run prueba`.

#### Mercantil Andina

Tercera compañía del multicotizador (`src/main/multicotizador/mercantil.ts`; el cliente en
`src/main/aseguradoras/mercantil/`). **Sólo cotiza autos** (`emite: false`): la póliza se emite desde la
web de Mercantil, y la cotización queda en su sistema con el número que trae «Copiar datos para Mercantil Andina».

- **Su API es un Azure API Management** (`docs/Guia conexion APIs Mercantil Andina.pdf`): todo pedido
  lleva la *subscription key* del portal (`Ocp-Apim-Subscription-Key`) y, salvo el del token, un
  `Authorization: Bearer`. El token sale de `POST credenciales/v2/` con un formulario
  (`client_id=api-clientes-login`, `username`, `password`, `grant_type=password`) y se reusa hasta que
  vence (`cliente.ts`). Ambientes: producción (`api.mercantilandina.com.ar`) y desarrollo
  (`apidev.mercantilandina.com.ar`, al que van las credenciales de test). Sin restricción de IP: cada
  PC le habla directo.
- **La cuenta** (ambiente, usuario, contraseña, clave de suscripción y productor opcional) se carga en
  **API Aseguradoras → Mercantil**, queda en el `config.json` de cada PC y viaja a las demás como el
  ajuste compartido `mercantilApi` (se adopta al arrancar, como `atmApi`). La contraseña y la clave de
  suscripción vacías conservan las guardadas. «Probar conexión» pide el token, lee el productor
  asociado (`productores/v1/`) y cuenta las marcas del catálogo.
- **Las rutas** se confirmaron contra el gateway sin credenciales (contesta 401 «falta la suscripción»
  en las que existen y 404 en las que no): `vehiculos/v1/marcas`, `vehiculos/v1/marcas/{marca}/{anio}`
  (modelos), `vehiculos/v1/marcas/{marca}/{anio}/{modelo}` (versiones con código de InfoAuto),
  `vehiculos/v1/infoauto/{codigo}`, `cotizaciones/v2/automotores` y `productores/v1/`. **La forma de
  lo que devuelven y del cuerpo de la cotización** sale de la documentación del portal (sólo visible
  con la cuenta): el pedido se arma en un solo lugar (`armarPedidoDeCotizacion` en `cotizacion.ts`)
  y las respuestas se leen por lo que son (una lista con código y descripción; filas con un precio),
  así que si Mercantil nombra algo distinto se corrige ahí y «Copiar datos para Mercantil Andina»
  muestra el pedido y la respuesta enteros.
- **El vehículo**: se busca por nombre en su catálogo (marca → modelos del año → versiones), como en
  Galeno; ante la duda se pregunta. Lo elegido a mano queda en la tabla de equivalencias para ese
  vehículo del catálogo (`equivalencias_vehiculos`, aseguradora `MERCANTIL`).
- **Humo en vivo**: `npm run humo:mercantil` (desarrollo, con `MERCANTIL_DEV_USUARIO` /
  `MERCANTIL_DEV_PASSWORD` / `MERCANTIL_DEV_SUSCRIPCION`), `-- --produccion` (con `MERCANTIL_PROD_*`),
  `MERCANTIL_PRODUCTOR` y `MERCANTIL_MARCA` / `_MODELO` / `_VERSION` / `_ANIO` / `_CP` para elegir qué
  cotizar. No es parte de `npm run prueba`.

#### La Equidad

Cuarta compañía del multicotizador (`src/main/multicotizador/equidad.ts`; el cliente en
`src/main/aseguradoras/equidad/`). **Por ahora sólo cotiza autos** (`emite: false`): la API sí emite
(`EmitirCotizacion` → cuestionario de inspección → `EmitirSolicitud`) y queda para una fase siguiente;
mientras tanto la cotización queda en Equidad con el número de solicitud que trae «Copiar datos para Equidad».

- **Su API es la «API GLM»** (GeneXus, de GLM S.A.; la documentación que mandó Equidad está en
  `docs/APIGLM V.1.11/`, un .docx por servicio más «Emision Automotor», que es el índice): cada servicio
  es un servlet con nombre de clase Java (`ar.com.glmsa.seguros.comercial.apiglm.<area>.aws<servicio>`)
  colgado de una **URL base por ambiente** que da la compañía (los ejemplos del documento son
  `http://…/ATM_COM_PRUE/servlet/`). Los GET llevan los query params **en el orden del documento, y los
  opcionales también, vacíos** (`consultaOrdenada` en `cliente.ts`); los POST llevan JSON. Las fechas de
  los query params van AAAAMMDD; las del JSON, aaaa-mm-dd.
- **La seguridad**: `AutenticarUsuario` (POST `{Usuario, Password}`, el «usuario de aplicación») devuelve
  el código de usuario (`UsuCod`, el que piden todas las listas) y un token Bearer. Aparte, la compañía
  puede dar un «usuario de servicio» para el `Authorization: Basic`. El cliente manda el Basic al
  autenticar, el Bearer en el resto y, si un servicio rechaza el Bearer con 401, se autentica de nuevo y
  después prueba con el Basic: el documento no dice cuál de los dos espera cada servicio, y es lo
  primero que hay que confirmar con el usuario de test. Sin restricción de IP: cada PC le habla directo.
- **La cuenta** (ambiente, URL base, usuario de aplicación y contraseña, usuario de servicio y
  contraseña opcionales, productor opcional, rama de automotores —4 si Equidad no indica otra— y código de
  empresa —1—) se carga en **API Aseguradoras → Equidad**, queda en el `config.json` de cada PC y viaja a
  las demás como el ajuste compartido `equidadApi` (se adopta al arrancar, como `atmApi` y `mercantilApi`).
  Las contraseñas vacías conservan las guardadas. «Probar conexión» se autentica, lista los productores
  del usuario (`ListarProductoresDeUsuario`), los tipos de póliza de la rama (`ListarTipoDePoliza`, para
  confirmar que la rama es la de autos) y cuenta las marcas (`ListarMarcaDeVehiculo`).
- **Cotizar es recorrer los combos de su web, en orden**: tipo de póliza → productor → moneda → plan
  comercial (`ListarPlanComercial`) → modo de facturación / vigencia (`ListarModoDeFacturacion`) → forma
  de pago (`ListarFormaDePago`) → condición de pago / cuotas (`ListarCondicionDePago`, la marcada
  `PorDefecto`); más IVA (`ListarCategoriaIVA`), ingresos brutos (`ListarCategoriaIB`), la localidad del
  código postal (`BuscarCodigoPostal`, su subcódigo), la cláusula de ajuste (`ListarClausulaDeAjuste`) y,
  con rastreo, la alarma satelital (`ListarAlarmaSatelital`). Cada lista es un ajuste de la tarjeta (lo
  comercial a la vista, con `dependeDe` en cadena); se guardan media hora en memoria. La bonificación y
  el recargo administrativo van como en Galeno (`PorcentajeBonificacion` y `PorcenjateRecargoAdm`, sic:
  la errata es del documento y es el nombre que la API espera).
- **El vehículo**: Equidad lo identifica por **marca + modelo + submodelo** (`BuscarVehiculos` por año y
  marca; se busca por nombre como en Galeno, ante la duda se pregunta) más la **variante** (tipo/uso:
  capítulo + variante RC + variante AIR, `ListarVariantesDeVehiculo`; la que nombra el uso, si no la
  primera). La suma asegurada es la del formulario o la de `ObtenerSumaAseguradaDeVehiculo`. Lo elegido
  a mano queda en `equivalencias_vehiculos` (aseguradora `EQUIDAD`, código `marca:modelo:submodelo`).
- **La respuesta** de `CotizarAutomotor` se lee tal como la documenta (`cotizacion.ts`): `Coberturas`
  (prima, % y monto de bonificación y de recargo administrativo, recargo financiero, derecho de emisión,
  impuestos, premio, primera cuota, resto de cuotas, comisión), `Excepciones` (avisos, por cobertura o de
  toda la cotización) y `Errores`. La forma real de lo que devuelve cada servicio no se pudo ver sin el
  usuario de test: las listas se leen con tolerancia (mayúsculas, envoltorios) y, si algo no se
  entiende, el error dice con qué vino y «Copiar datos para Equidad» trae pedido y respuesta.
- **Humo en vivo**: `npm run humo:equidad` (prueba, con `EQUIDAD_PRUEBA_URL` / `EQUIDAD_PRUEBA_USUARIO` /
  `EQUIDAD_PRUEBA_PASSWORD`), `-- --produccion` (con `EQUIDAD_PROD_*`), `EQUIDAD_SERVICIO_USUARIO` /
  `EQUIDAD_SERVICIO_PASSWORD` (el Basic), `EQUIDAD_PRODUCTOR` / `_RAMA` / `_EMPRESA` y `EQUIDAD_MARCA` /
  `_MODELO` / `_VERSION` / `_ANIO` / `_CP` / `_LOCALIDAD` para elegir qué cotizar. No es parte de `npm run prueba`.

#### Río Uruguay Seguros (RUS)

Quinta compañía del multicotizador (`src/main/multicotizador/rus.ts`; el cliente en
`src/main/aseguradoras/rus/`). **Cotiza autos y motos y no emite** (`emite: false`): la API tiene
propuestas, emisión, documentos de póliza, inspección previa, cobranzas y siniestros, y quedan para fases
siguientes. La documentación es la de Postman que manda RUS («API-RUS V2 #APIPASSubscriber»,
`documenter.getpostman.com/view/17080944/2s9YBxaGsm`; alquiler entre particulares y accidentes
personales son otras dos colecciones, que no se usan).

- **Su API**: dos entornos con la misma forma, sandbox (`https://api.rus.com.ar/sandbox`) y producción
  (`https://api.rus.com.ar/v2`). **Todo pedido lleva la API-Key** que da el equipo de integraciones
  (`integraciones@riouruguay.com.ar`) en el encabezado `x-api-key`; el token sale de `POST login/token`
  con `{ username, password }` del PAS y viaja como `Bearer` (dura una hora; vencido, 403 «explicit deny»
  y el cliente pide otro y reintenta una vez). Como máximo 5 pedidos a la vez y 20 por segundo. Sin
  restricción de IP: cada PC le habla directo.
- **La cuenta** (ambiente, usuario y contraseña del PAS, API-Key, código de productor —obligatorio: va en
  cada cotización como `codigoProductor`— y productor solicitante opcional) se carga en **API
  Aseguradoras → RUS**, queda en el `config.json` de cada PC y viaja a las demás como el ajuste compartido
  `rusApi` (se adopta al arrancar, como `mercantilApi`; **el VPS tiene que tener `rusApi` en su lista
  blanca**, `server/src/modules/dmg/ajustes.service.ts` de `Seguros_Daniel_Martinez`). La contraseña y la
  API-Key vacías conservan las guardadas. «Probar conexión» pide el token, lee las vigencias de autos
  (`comunes/vigencias?ramo=4`) y cuenta las marcas (`vehiculo/marcas?TipoUnidad=1`).
- **Cotizar** es `POST cotizaciones/automotores` (ramo 4, interés `VEHICULO`) o `cotizaciones/motos`
  (ramo 20, `MOTOVEHICULO`) con la forma del ejemplo de la documentación (`armarPedidoDeCotizacion` en
  `cotizacion.ts`): productor y solicitante, condición fiscal (CF, RI, RMT, EX…), vigencia desde/hasta con
  su `vigenciaPolizaId` (de `comunes/vigencias`; sin respuesta, la del ejemplo: id 1, seis meses), cuotas
  (1 a una por mes de vigencia), ajuste automático (20, 30 o 40) y el vehículo: año, GNC, código postal de
  guarda, `modeloVehiculo` y el uso **por su nombre** (`vehiculo/usos`). A la vista quedan la vigencia,
  las cuotas y el ajuste automático; detrás, la condición fiscal, el uso, la RC en países limítrofes y el
  vehículo.
- **El vehículo**: `modeloVehiculo` es el `id` de la versión en su catálogo: tipo de unidad → marca
  (`vehiculo/marcas`) → modelos del año (`vehiculo/modelos`) → versiones (`vehiculo/versiones`, que vuelve
  en `listUso`, sic). Se busca por nombre como en Mercantil; ante la duda se pregunta. **Las pick-ups son
  otro tipo de unidad** (2 y 3, «PICK-UP A/B»): si el modelo no aparece entre los autos (1) se busca ahí;
  las motos van como 8 (más de 50 cc) o 7. Lo elegido queda en `equivalencias_vehiculos` (aseguradora
  `RUS`, código `tipoDeUnidad:modelo:versión`; el modelo recordado se consulta siempre, aunque por el
  nombre no esté entre los parecidos). Sólo un rechazo del modelo o la versión borra la equivalencia: los
  errores de validación traen la ruta del campo (`#/vehiculos/0/cpLocalidadGuarda…`) y no cuentan. En los
  listados, la base escribe la compañía «RIO URUGUAY», «RUS» o «R.U.S.»: el adaptador declara
  `aliasesEnLaBase` para que las tres sean la misma.
- **La respuesta** trae `cotizaciones`, una fila por combinación de RC (`codigoRC`) y casco
  (`codigoCasco`, vacío = sólo RC) con `premio`, `prima`, `valorCuota`, `franquicia` y `sumaAsegurada`.
  La categoría sale del código de casco (sin casco RC; B pérdida total; C parciales; S «Tercero Completo
  Full»; T todo riesgo con franquicia). Un rechazo es un 400 con `errors: [{ description }]`, que la
  tarjeta muestra con qué revisar; un 401/403 es la cuenta y tira.
- **Humo en vivo**: `npm run humo:rus` (sandbox, con `RUS_SANDBOX_USUARIO` / `RUS_SANDBOX_PASSWORD` /
  `RUS_SANDBOX_APIKEY` y `RUS_PRODUCTOR`), `-- --produccion` (con `RUS_PROD_*`), `RUS_SOLICITANTE`,
  `RUS_TIPO=MOTO` y `RUS_MARCA` / `_MODELO` / `_VERSION` / `_ANIO` / `_CP` para elegir qué cotizar. Lo
  que la documentación no deja claro y hay que confirmar ahí: si las marcas van por `?TipoUnidad=` (como
  dice la ruta) o por `/marcas/{tipo}` (como su ejemplo), y dónde cuelgan los servicios comunes: la
  documentación los escribe en la raíz (`api.rus.com.ar/comunes/…`), así que `getComun` los pide bajo el
  entorno y, si ahí contesta 403/404, en la raíz. Si las vigencias no contestan igual se cotiza, con la del
  ejemplo de RUS y un aviso; lo que corta la cotización es el token. No es parte de `npm run prueba`.

#### Seguros Rivadavia

Sexta compañía del multicotizador (`src/main/multicotizador/rivadavia.ts`; el cliente en
`src/main/aseguradoras/rivadavia/`). **Cotiza autos y motos y no emite** (`emite: false`): la API Broker
también tiene `alta_poliza`, la cartera y el estado de cuenta del productor, que quedan para más adelante.
La documentación es el Swagger de su portal (`apiportaltest.apps.segurosrivadavia.com`, con código de
acceso; los dos servicios son `consulta` y `solicitud`).

- **Su API**: dos entornos, test (`https://apibrokerstest.apps.segurosrivadavia.com`) y producción
  (`https://apibrokers.apps.segurosrivadavia.com`). El token es OAuth2 de Keycloak, `grant_type=password`
  en formulario contra el SSO (`ssotest.` / `sso.apps.segurosrivadavia.com`, realm `api-brokers`) con el
  usuario, la contraseña, el `client_id` y el `client_secret` que da Rivadavia por ambiente. Dura 5 minutos;
  si la API contesta 401 o 403 «AUTHENTICATION FAILED», el cliente pide otro y reintenta una vez. Sin
  restricción de IP: cada PC le habla directo. Las rutas son `consulta/api/emision/v1/consulta/*` y
  `solicitud/api/emision/v1/solicitud/*`.
- **La cuenta** (ambiente, usuario, contraseña, client_id, client_secret, número de productor —hasta 5
  números— y su clave personal —hasta 10 caracteres—) se carga en **API Aseguradoras → Rivadavia**, queda
  en el `config.json` de cada PC y viaja a las demás como el ajuste compartido `rivadaviaApi`. **El VPS tiene
  que tener `rivadaviaApi` en su lista blanca** (`server/src/modules/dmg/ajustes.service.ts` de
  `Seguros_Daniel_Martinez`). Los secretos vacíos conservan los guardados mientras no cambien el ambiente, el
  usuario ni el client_id; la clave del productor, mientras no cambie el productor. «Probar conexión» pide
  el token, lee los planes (`consulta/planes`) y la tarifa de autos particulares del productor
  (`consulta/codigo_vehiculo`); la clave del productor Rivadavia la mira recién al cotizar o pedir un PDF
  (403 «Ud. no esta habilitado para trabajar con WS»).
- **El vehículo va por su código InfoAuto**: Rivadavia no tiene catálogo propio. Se busca por nombre en la
  tabla de InfoAuto que baja ATM (`tablasEnDisco`); si no, se usa el código ya elegido para ATM o Mercantil
  (`equivalencias_vehiculos`), el del formulario o el recordado para `RIVADAVIA`. Con el código se pide
  `consulta/suma_asegurada` (productor, InfoAuto y año): devuelve la suma y el tipo de vehículo de
  Rivadavia; un 409 «No existe valor de tabla para el Cod.Infoauto.» vuelve como ERROR con `revisar:
  'version'`. Después, el uso (`consulta/tipo_uso`) y la tarifa, su «código de vehículo»
  (`consulta/codigo_vehiculo` por productor, tipo y uso).
- **Cotizar** es `POST solicitud/cotizacion` (`armarPedidoDeCotizacion` en `cotizacion.ts`): productor y su
  clave, asegurado (DNI a 8, cuil/cuit, condición de IVA e IIBB —ojo: `EXCENTO`, así en su API—, forma de
  pago), vehículo (InfoAuto, código de vehículo, año, suma, ajuste) y póliza (`nroPoliza` «0», vigencia
  según la facturación, cuotas, provincia, código postal de 4, GNC, alarma satelital y las pólizas
  vinculadas todas en «N»). A la vista quedan la facturación, las cuotas, el ajuste y la forma de pago.
- **La respuesta** trae `nroPresupuesto` y `coberturas: [{ plan, premioTotal, contado, cuotaMensual }]`;
  el nombre del plan sale de `consulta/planes`. La categoría sale del código (A/AC RC; F/B básico; G/C
  completo; M/P/MX premium; D y DF1–DF5 todo riesgo, con la franquicia en el código). Ojo: **una
  cotización exitosa todavía no se vio en vivo** (hace falta un productor y clave reales): la lectura es
  tolerante y sigue el Swagger.
- Pruebas: `pruebas/rivadavia.prueba.ts` (sin red: reemplaza `fetch`).

### Mi link

La página pública de cada persona de la agencia: `https://dmartinezseguros.com/p/<dirección>`, con su
nombre, una línea sobre ella, contactos, links y las coberturas que ofrece. Desde ahí el visitante pide
cotización de auto o moto (con el catálogo de vehículos del VPS), presupuesto de otras coberturas o
denuncia un siniestro con fotos y PDF; DM Gestión lista todo eso y muestra cuánto se visita la página.
Va en la barra lateral después del Multicotizador, con su sublista: **Mi página** (el editor, con
autoguardado), **Solicitudes**, **Siniestros** y **Métricas**.

- **Todo vive en el VPS**, no en la grilla ni en esta computadora: la página la ve cualquiera a
  cualquier hora y las solicitudes entran con todas las PCs apagadas. La app sólo lee y manda por
  `/api/dmg/mi-link/*` (con el token del puente); sin servidor, la pantalla dice que hace falta conexión.
- **El dueño** es la clave de usuario (`claveDeUsuario`, el login en minúscula), la misma de los perfiles:
  el `id` de la base local no sirve entre computadoras. El actor (`actorClave`, `actorNombre`, `actorRol`)
  viaja en el query string de cada pedido y el servidor decide con el rol: cada uno ve lo suyo, y ver lo
  de otros (filtro «Usuario», «todos») es de ADMIN y SUPER_ADMIN.
- **El candado**: la página se guarda con su `version`. Si otra computadora guardó en el medio, el VPS
  contesta 409 y el canal vuelve con `codigo: 'version-vieja'` para que el editor recargue lo último.
  La dirección tomada por otro también es un 409, pero sin esa marca: ahí se corrige la dirección.
- **Permisos**: área propia `miLink`. Ver alcanza para mirar la página, los listados, las métricas y abrir
  adjuntos; guardar la página y el seguimiento (estado y nota) piden editar.
- **Dónde está cada cosa**: el contrato de datos en `src/shared/miLink.ts` (el servidor valida la misma
  forma en `server/src/modules/milink/milink.contenido.ts` del repo Seguros_Daniel_Martinez); los canales
  `miLink:*` en `src/shared/canales.ts`; el proceso principal en `src/main/servicios/miLink.ts` y los
  pedidos en `FuenteVps` (`src/main/vps/fuenteVps.ts`); las pantallas en `src/renderer/pantallas/miLink/`;
  la ayuda en `src/renderer/ayuda/contenido/miLink.ts`. La página HTML pública la arma el servidor
  (Express, `GET /p/:direccion`), no es una ruta de la app ni del sitio.
- **Adjuntos**: «abrir» baja el archivo a la temporal (`dm-gestion-mi-link/<id>-<nombre saneado>`) y lo
  abre con el programa del sistema. **«Ver mi página»** sólo abre direcciones `/p/…` del dominio de Mi
  link (o del servidor configurado: el de pruebas, el de la demo), siempre con `?vista=duenio`, que no
  cuenta la visita.
- **Simulador**: `scripts/vps-simulado.mjs` atiende los mismos endpoints en memoria (la demo y las
  pruebas, `pruebas/mi-link.prueba.ts`); `sembrarMiLink({ solicitudes, denuncias, eventos })` carga lo que
  en el servidor real llega desde la página pública.

**Convivencia con la versión normal.** Las tablas (`dmg_mi_link*`) y las rutas (`/api/dmg/mi-link`,
`/api/mi-link`, `/p/`) son nuevas y aditivas en el VPS: la normal no las llama y no se entera. Lo único
compartido que se toca es la matriz de permisos: la normal no conoce el área `miLink` y la descarta al
leer (`normalizarMatriz`), así que no se rompe; pero **si el superadministrador guarda la matriz desde la
normal, se pierde lo configurado para Mi link y la beta vuelve al valor por defecto** (editar para todos
los roles). Se vuelve a ajustar desde la beta, o se espera a que Mi link llegue a `master`.

### Tareas

Los pendientes del equipo. La tabla existía desde la Fase 5 (se crean desde la ficha del cliente y del
siniestro); acá está el módulo propio.

- **Lo que tiene**: título, descripción, asignado a, sucursal, vence, prioridad (ALTA / NORMAL / BAJA),
  estado (PENDIENTE / EN CURSO / HECHA), comentarios y adjuntos. Desde la 12.6 los comentarios y los
  adjuntos viajan con la tarea: lo que se escribe o se cuelga en un mostrador se ve en el otro (antes
  quedaban sólo en la PC donde se cargaron).
- **El orden no se elige**: primero lo abierto, después lo urgente, después lo que vence antes. Es el
  orden en que hay que hacer las cosas. La pantalla arranca con «Las mías» puesto.
- **Sueltas o vinculadas**: una tarea puede colgar de un cliente, una póliza, un siniestro, una
  renovación, una consulta o un presupuesto. Desde la tarea se salta a la ficha y desde la ficha se ve
  lo que falta hacer.
- **En Inicio**, cada usuario ve sus pendientes apenas entra, con lo vencido en rojo y lo de hoy en
  ámbar. Si no tiene nada, la sección no aparece.
- **La campana** de la barra superior enciende un punto cuando te asignan algo que todavía no viste o
  cuando algo vence hoy; el número que se ve al lado es lo pendiente. Son dos cosas distintas a
  propósito: tener ocho tareas abiertas es normal y no tiene que gritar, que te acaben de asignar una
  sí. Abrirla cuenta como enterarse.
- **El círculo rojo del menú**: el módulo «Tareas» de la barra lateral lleva un globito rojo con el
  número de pendientes en blanco. Con la barra achicada a iconos va pegado al icono, arriba a la
  derecha; con la barra ancha, al final del renglón. Sale del mismo contexto que la campana
  (`contexto/Tareas.tsx`), así que los dos números no se pueden contradecir, y lo que dice el círculo
  también va en el `title` y en el `aria-label`, porque un lector de pantalla no ve un globito.
- **Se asignan entre cualquiera**: la lista de responsables son todos los usuarios activos, sin mirar el
  rol. Un empleado le puede anotar una tarea al superadministrador y al revés; lo único que se rechaza
  es un responsable que no existe o que está dado de baja.
- **Llegan en el momento**: cuando otra computadora anota una tarea, el servidor avisa por el canal en
  vivo y acá se baja **sólo APP TAREAS** (ver «Canal en vivo»). Cuando trae algo emite
  `tareas:cambiaron`, y con ese aviso se vuelven a pedir la campana, el círculo del menú, el listado del
  módulo y las tareas de Inicio, sin esperar a ningún reloj. Hasta la 13.x esto lo hacía un carril
  rápido propio que bajaba esa pestaña cada 30 segundos (`ciclarTareas`); se fue en la 14.0 junto con
  los otros dos relojes del motor, porque el canal trae las tareas igual de rápido y encima trae todo
  lo demás.
- La que uno se pone a sí mismo **no** enciende su propia campana.

### Las pestañas nuevas de la hoja

Leads, presupuestos, tareas y los avisos de rechazo del débito no existen en el Excel de la agencia.
Para que igual se puedan mirar desde Google, DM Gestión crea **«APP LEADS»**, **«APP PRESUPUESTOS»**,
**«APP TAREAS»**, **«APP RECHAZOS»**, **«APP PAGOS»** y **«APP CAJA»** al final del archivo, con sus
encabezados, **la primera vez que hay algo que subir a alguna de ellas**.

- Se crean tarde a propósito: una hoja de una agencia que todavía no cargó ni un lead no tiene por qué
  llenarse de pestañas vacías.
- Se crean **al final**, nunca en el medio: el orden de las pestañas es lo que usa el importador para
  deducir el año de las planillas mensuales que no lo dicen en el título.
- APP LEADS y APP PRESUPUESTOS van en un solo sentido (la aplicación escribe, la hoja mira). Sus filas quedan
  anotadas como conocidas igual que las de cualquier otro módulo, así que volver a importar no las
  duplica ni dispara una importación completa.
- **«APP RECHAZOS», «APP PAGOS» y «APP CAJA» van en los dos sentidos**: se leen de vuelta (a
  `rechazos_debito`, a `pagos` y a `caja_movimientos`) y entran en el ciclo de bajada de todos los días,
  porque son el camino por el que un aviso, un pago o un renglón de la caja chica cargado en una
  sucursal llega a la computadora de la otra. Ver **Rechazos del débito automático** y **Cobranzas e
  Imputados**, más arriba.
- **«APP TAREAS» también se lee de vuelta** desde la v12.4: entra en el ciclo de todos los días y además
  tiene el carril rápido de 30 segundos, que es lo que hace que una tarea asignada desde otra sucursal
  aparezca en el momento. Ver **Tareas**, más arriba.
- Las tareas de la Fase 5 —creadas antes de que la pestaña existiera— se quedan sin subir: no se inventa
  historia en la hoja.

### Probar la Fase 8

```bash
npm run sembrar -- <carpeta>       # la misma carpeta de datos de las fases anteriores
npm run humo:fase8 -- <carpeta>    # abre la app de verdad y recorre los criterios (20 pasos)
```

La carpeta sembrada trae ahora **un segundo usuario** (`lucia`, con la misma contraseña inicial), porque
el criterio de las tareas necesita dos personas: asignarle una a otro y comprobar que le llega.

La prueba de humo carga una consulta y la convierte en cliente comprobando campo por campo que salió con
los mismos datos, arma un presupuesto de tres opciones y verifica el mensaje de WhatsApp línea por
línea, lo manda, lo cambia después de enviado y comprueba que salga la versión 2 con la 1 intacta, le
asigna una tarea a otro usuario con comentario y adjunto, y verifica que las tres pestañas salgan
camino a la hoja.

Sobre el criterio «las pestañas aparecieron en la hoja de PRUEBA»: igual que en la Fase 7, la carpeta
sembrada no tiene credenciales de Google, así que la prueba de humo comprueba que las filas quedaron
encoladas contra APP LEADS, APP PRESUPUESTOS y APP TAREAS. La creación de las pestañas de verdad —al
final del archivo, con sus encabezados— la verifica el banco de pruebas de punta a punta contra la hoja
simulada (`npm run prueba`).

## Métricas, Reportes y Marketing (Fase 9)

Los números que hasta ahora se calculaban a mano en las pestañas **CONTADOR** y **SEGUROS ACT** de la
hoja, la exportación con el formato de siempre, y los mensajes de WhatsApp que la agencia manda todos
los días.

### Métricas

Tablero con dos filtros globales arriba —mes y sucursal— que valen para todo lo que hay debajo:

- **Seguros activos** por compañía y por sucursal, con cantidad y porcentaje. Es el equivalente de
  SEGUROS ACT.
- **Altas del mes**, **bajas del mes** con su desglose por motivo, y la **evolución de los últimos doce
  meses**. Es el equivalente de CONTADOR.
- **Cobranza del mes**: cobrado contra pendiente, y el reparto por medio de pago.
- **Siniestros abiertos** por compañía.

Tres definiciones, que son las que hacen que los números coincidan con la planilla y no con otra cosa:

- **Activos** de un mes = las filas de la planilla de ese mes que no están dadas de baja. Es exactamente
  lo que cuenta un COUNTIF sobre la pestaña del mes. No se filtra por «póliza activa» a propósito: eso
  dice cómo está la póliza **hoy**, y con eso un mes viejo mostraría menos pólizas de las que tuvo.
- **Altas** de un mes = las que están en ese mes y no estaban en el anterior, que es la cuenta que hace
  el contador comparando dos pestañas. La columna ALTA de la hoja está llena a medias y con fechas de
  todos los formatos, así que no sirve. Si no hay mes anterior cargado las altas van en null —un guion
  en la pantalla, nunca un cero— y la pantalla lo dice. Una **renovación no es un alta**: renovar crea
  una póliza nueva, que queda enganchada a la anterior por `poliza_anterior_id`, y las métricas suben
  por esa cadena hasta la primera de la línea antes de comparar. Sin eso, cada renovación se veía como
  cartera nueva y el podio de Inicio le contaba a la sucursal más grande más de cien altas en un mes en
  el que no había entrado casi nadie.

  La cadena sola no alcanzaba (13.0.2, issue #79): `poliza_anterior_id` lo escribe la computadora
  donde se apretó «Renovar» y no viaja por la hoja. Si la compañía deja el mismo número de póliza —lo
  normal— la fila nueva cae igual en la misma clave y la renovación se reconoce en todas las
  computadoras; si el número CAMBIA, la máquina que no renovó la contaba como alta, y el podio del
  mismo mes daba distinto en cada sucursal. Ahora `contadorDeAltas` reconoce además la renovación por
  lo que la fila tiene ESCRITO: una fila cuya línea no estaba el mes anterior pero que asegura el mismo
  riesgo —la misma patente— que una línea del mes anterior que en este mes ya no está, es esa línea que
  sigue, no un alta. Sale de la planilla y por eso da igual en todas las máquinas. Sólo la patente, sin
  compañía ni documento, porque es la identidad con la que el importador engancha las planillas viejas
  cuando el número no coincide, y una instalación de cero tiene que contar lo mismo que una que bajó la
  hoja mes a mes. Un cambio de vehículo es otro riesgo y sigue siendo un alta; un cambio de compañía con
  el mismo auto, no. Una póliza sin patente de verdad («0KM», «SIN PATENTE») no tiene riesgo que
  reconocer: su renovación con número nuevo sigue dependiendo de la cadena, en la máquina que renovó.

  Y el podio dice **de cuándo son sus números**. Hasta la 13.1 cada computadora calculaba el podio con
  su propia base y podía dar un número distinto al de otra sucursal en el mismo instante; desde la 13.2
  la cuenta la hace el **servidor**, una sola vez para toda la agencia (`servicios/metricas.ts` sigue
  teniendo `podioDelMes()`, pero quedó superada: el handler `metricas:podio` ya no la llama). `calculadoEn`
  en `PodioMensual` es cuándo el servidor la calculó y `recibidoEnEstaComputadora` es cuándo le llegó a
  ESTA computadora, por el mismo aviso en vivo que trae los cambios de la grilla (ver «Sincronización en
  vivo», más abajo). Si una computadora se queda sin conexión con el servidor, `frescura` pasa a
  `'DESCONECTADA'` y la pantalla lo dice en vez de mostrar el número viejo como si fuera de ahora.
- **Bajas** de un mes = las filas de la pestaña de BAJAS de ese mes, con su MOTIVO.

Los gráficos están dibujados a mano en SVG (`pantallas/metricas/graficos.tsx`): son cuatro formas
simples y no justifican traerse una librería de gráficos entera. Todos llevan además su lectura en
texto al lado, porque un gráfico que sólo se entiende mirándolo no le sirve a quien trabaja con la
planilla abierta al lado.

### Estadísticas (Cartera → Estadísticas)

Lo mismo, en tabla: por compañía y por sucursal, con activos, altas, bajas y pagos del mes elegido.
Existe para una cosa muy concreta —poner esta pantalla al lado de la hoja de Google y comprobar fila por
fila que los activos coinciden con los COUNTIF—, y por eso es tabular y sin gráficos.

### Reportes

Cada listado del programa ya tiene sus filtros en pantalla; lo que faltaba era poder sacar de ahí un
archivo. Se elige el módulo, se ajustan los filtros, se marcan las columnas que van y sale un **.xlsx**
o un **PDF**. La vista previa muestra las primeras filas antes de guardar nada.

Hay un reporte por listado: planilla del mes, bajas, clientes, pólizas, renovaciones, siniestros,
cobranza, mora, riesgos varios, leads, presupuestos y tareas. Cada uno declara una sola vez qué filtros
entiende y qué columnas tiene (`servicios/reportes.ts`), y el .xlsx y el PDF salen los dos de la misma
lista de filas: no hay dos caminos que puedan divergir.

El **.xlsx se escribe sin librerías**: un .xlsx es un ZIP con unos pocos XML adentro, y Node ya trae el
compresor. Está en `servicios/xlsx.ts` y hace lo que hace falta —varias pestañas, encabezados en negrita
congelados y con filtro, texto y números— y nada más: ni fórmulas, ni colores por celda, ni imágenes.

#### Planilla clásica

El reporte especial. Genera un .xlsx con el **formato exacto de la hoja mensual del GENERAL DE CLIENTES**:
las mismas 32 columnas y en el mismo orden (las de AGOSTO, que es la más completa), una pestaña por mes
elegido y su pestaña de BAJAS al lado, sin título ni resumen arriba. Es lo que se imprime y lo que se le
manda al contador. Se puede filtrar por sucursal, y el nombre del archivo lo dice.

No reemplaza a la hoja de Google ni la modifica: es una copia de lo que hay hoy en DM Gestión, que
incluye los cambios que todavía no se subieron.

### Marketing

**Plantillas.** Los mensajes de WhatsApp que la agencia manda una y otra vez, con las variables
`{nombre}`, `{cuota}`, `{vencimiento}`, `{patente}` y `{compania}`. Cada una muestra al lado cómo le
llega al cliente. La plantilla **«Aviso de vencimiento»** es la que usa el botón «Avisar» de la Cartera y
de la Mora: se le cambia el texto y el botón manda el texto nuevo desde el clic siguiente. Por eso está
marcada y no se puede borrar (sí cambiar). Las edita un ADMIN; el resto del equipo las ve y las usa.

Una variable mal escrita se rechaza al guardar: «{Nombre}» llegaría tal cual al teléfono del cliente.

**Segmentos.** Un filtro guardado sobre la planilla del mes abierto —«forma de pago CUPONERA + vence
esta semana + Lanús»— que devuelve la lista de gente a la que hay que escribirle, con el mensaje ya
armado con la plantilla que se le haya puesto, un botón **Avisar** por fila y el contador de avisados.
Se guarda el filtro, no la lista: cada vez que se abre se recalcula sobre la cartera del momento.

**No hay envío masivo, y no es un olvido.** WhatsApp bloquea las cuentas que mandan tandas automáticas,
y la cuenta de la agencia es la misma con la que atiende todo el día. El envío es siempre uno a uno, con
un clic por persona, igual que el botón «Avisar» de siempre: lo que aporta el segmento es no tener que
buscar a quién le toca.

### Qué cambió en lo que ya estaba

- La plantilla del aviso se mudó de `configuracion.plantilla_aviso` a la tabla `plantillas_mensaje`. La
  migración se lleva el texto que la agencia ya tenía escrito: nadie tiene que volver a escribir su
  mensaje. Administración → Compañías la sigue editando igual que antes.
- `{patente}` y `{compania}` se pueden usar también en el aviso de la Cartera: antes sólo había tres
  variables.
- En Métricas, la sucursal de un pago importado cae a la del cliente cuando el pago no la trae: la
  pestaña IMPUTADOS de la hoja no tiene columna LOCAL, y si no toda la cobranza vieja aparecería junta
  en un «(sin sucursal)» que no le dice nada a nadie.

### Probar la Fase 9

```bash
npm run sembrar -- <carpeta>       # la misma carpeta de datos de las fases anteriores
npm run humo:fase9 -- <carpeta>    # abre la app de verdad y recorre los criterios (28 pasos)
```

La prueba de humo compara los activos por compañía del tablero contra el COUNTIF hecho sobre la misma
planilla del mes, genera la planilla clásica y la vuelve a abrir para verificar sus pestañas y sus 32
columnas, edita la plantilla de aviso y comprueba que «Avisar» mande el texto nuevo, y guarda un
segmento y lo compara contra el filtro equivalente aplicado a mano sobre la Cartera.

Sobre el criterio «la planilla clásica abre en Excel»: la prueba de humo no tiene Excel, así que
comprueba que el archivo sea un .xlsx de verdad y **deja el archivo generado en una carpeta temporal,
con la ruta impresa al final**, para abrirlo de un doble clic y mirarlo. Los canales de exportación
aceptan una ruta explícita justamente para esto: un diálogo «Guardar como» del sistema no se puede
manejar desde afuera (es el mismo mecanismo que usa `siniestros:adjuntar`).

## Instalador y actualizaciones automáticas (Fase 10)

Publicar una versión nueva es un solo comando; las PCs con la app instalada se actualizan solas,
sin que nadie tenga que reinstalar a mano.

### Publicar

Hay dos caminos. **El recomendado es el primero**: no necesita ninguna PC en particular ni tener el
proyecto instalado, y siempre publica lo mismo que hay en `master`.

**a) Desde GitHub (`.github/workflows/publicar.yml`).** Subís la versión en `package.json` y empujás el
tag; el resto lo hace una máquina Windows de GitHub Actions: corre el banco de pruebas, arma el
instalador y crea el Release.

```bash
npm version patch --no-git-tag-version   # 1.0.3 → 1.0.4 (también toca el package-lock.json)
git commit -am "1.0.4"
git push
git tag v1.0.4 && git push origin v1.0.4  # esto dispara la publicación
```

El tag y el `package.json` tienen que decir la misma versión: el workflow lo verifica antes de compilar
y corta si no coinciden. También se puede lanzar a mano desde la pestaña **Actions → Publicar → Run
workflow**, y ahí mismo hay un desplegable **subir_version** (`patch`/`minor`/`major`) para que el propio
workflow suba la versión, la commitee y cree el tag antes de compilar — así no hace falta tocar
`package.json` ni la terminal para nada, todo el ciclo (subir versión, banco de pruebas, instalador,
Release) se dispara desde GitHub. Dejando ese desplegable en blanco, publica la versión que ya está en
`package.json`, igual que antes. No hace falta configurar ningún secreto: usa el `GITHUB_TOKEN` de la
propia corrida.

**b) Desde una PC con Windows**, si preferís tener el instalador a mano:

```powershell
$env:GH_TOKEN = (gh auth token)   # o pegá acá un token personal con permiso "repo"
npm run publicar                  # build + sube la versión del package.json como Release
npm run publicar:parche           # npm version patch (1.0.0 → 1.0.1) + build + publicación, todo junto
```

Los dos caminos terminan en el mismo lugar: `npm run dist` genera el instalador NSIS
(`DM-Gestion-Setup-X.Y.Z.exe`) con `electron-builder --publish never`, y `scripts/publicar.mjs` lo sube,
junto con `latest.yml` y el `.blockmap`, como GitHub Release del repositorio privado
`zeroframe404/dm-gestion` usando `gh release create` (en un solo llamado, que es atómico: con
`electron-builder --publish` se creaban dos Releases para el mismo tag y los archivos se repartían al
azar entre las dos copias). Publicando desde una PC, `GH_TOKEN` necesita permiso de
**escritura** sobre ese repo — como ya hay una sesión de `gh` logueada con scope `repo`, lo más
simple es `$env:GH_TOKEN = (gh auth token)`; también sirve un token personal propio con ese scope.

`npm run publicar:parche` exige el árbol de git limpio (lo pide `npm version`), porque de paso crea
el commit y el tag `vX.Y.Z` de la versión nueva.

### Cómo se actualizan las PCs

Al abrir el programa y cada 15 minutos, si hay una versión nueva la ofrece con un cartel
(`electron-updater`, configurado en `src/main/servicios/updater.ts`) y muestra una barra fina
arriba de todo: «Hay una versión nueva (X.Y.Z). Se instalará al cerrar el programa», con un botón
**Reiniciar ahora** para no esperar. Si la descarga falla (sin internet, por ejemplo), no aparece
ningún aviso molesto: se reintenta solo en el próximo chequeo. **Administración → Acerca de**
muestra la versión actual, el canal y un botón **Buscar actualizaciones** para chequear sin
esperar el ciclo automático.

**De dónde se bajan (18.1.3).** Primero del **servidor de la agencia**
(`https://dmartinezseguros.com/api/dmg-actualizaciones/<estable|beta>/`) y, si no contesta o todavía
no tiene nada, en el acto **de GitHub**, como siempre (la estable, del último Release; la beta, del
Release fijo `beta-canal`). El orden está en `src/main/servicios/origenesDeActualizacion.ts`; cada
chequeo vuelve a probar primero el servidor, y la descarga sale del origen que contestó. Acerca de dice
de cuál vino («desde el servidor de la agencia» / «desde GitHub, de respaldo»).

- **Quién sube al servidor**: `scripts/publicar.mjs` y `scripts/publicar-beta.mjs`, después de
  publicar en GitHub, con `scripts/subir-al-vps.mjs`: instalador, blockmap y por último el `.yml`
  (el servidor rechaza un `.yml` cuyo instalador no esté o no coincida). Usa el secreto
  **`DMG_PUBLICADOR_TOKEN`** de GitHub Actions, que tiene que ser igual al del `.env` del VPS. **No**
  es el token del puente: ese viaja dentro de cada instalador y con él cualquiera podría subir una
  «actualización».
- **Si falla la subida** (o falta el secreto), la publicación no se cae: queda el aviso en el resumen
  de la corrida y las PCs siguen bajando de GitHub, que se publica siempre.
- **Puesta en marcha (una vez)**: generar el token, cargarlo en el `.env` del VPS y en los secretos
  del repositorio, y desplegar el servidor (repo `Seguros_Daniel_Martinez`, `DEPLOY.md`,
  «Actualizaciones de DM Gestion»).
- No hay ningún token de lectura: el repositorio es público y el servidor sirve las actualizaciones
  sin credenciales. (Hasta la v15.3.2 había un `UPDATE_TOKEN` embebido; cuando venció, ninguna PC vio
  versiones nuevas. Por eso no se vuelve a embeber ninguno.)

### Firma del instalador

Sin firma de código, Windows muestra **SmartScreen** («Windows protegió su PC») al instalar. Todo está
listo para firmar (`scripts/firma.mjs`, que usan `npm run dist` y `npm run dist:beta`): apenas se
cargan los secretos en GitHub (Settings → Secrets and variables → Actions), el instalador sale firmado
sin tocar nada más. Mientras no estén, sale sin firmar como siempre y el resumen de la corrida lo avisa.

Dos maneras, se usa la que tenga sus secretos completos:

1. **Certificado OV/EV en archivo `.pfx`** (o exportable): `WIN_CSC_LINK` (el `.pfx` en base64) y
   `WIN_CSC_KEY_PASSWORD`. Ojo: desde 2023 los certificados nuevos vienen en token o en la nube, no en
   `.pfx`; esta vía sirve si el proveedor permite exportarlo.
2. **Azure Trusted Signing** (Artifact Signing, unos 10 USD por mes): `AZURE_TENANT_ID`,
   `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` (una app registrada con el rol «Trusted Signing
   Certificate Profile Signer») y `AZURE_SIGN_ENDPOINT` (p. ej. `https://eus.codesigning.azure.net`),
   `AZURE_SIGN_ACCOUNT`, `AZURE_SIGN_PROFILE`, `AZURE_SIGN_PUBLISHER` (el nombre exacto del editor del
   certificado). Antes de pagar, confirmar que Azure valida empresas de Argentina.

Qué cambia y qué cuidar:

- Con un certificado nuevo SmartScreen puede seguir avisando un tiempo, hasta que el certificado junta
  «reputación» (descargas). Después desaparece.
- **Una vez firmado, no hay vuelta atrás fácil**: electron-builder anota el editor en el
  `app-update.yml` y el actualizador **exige** que las versiones siguientes vengan firmadas por ese mismo
  editor. Si el certificado vence sin renovar o cambia el nombre del titular, las PCs dejan de aceptar
  actualizaciones hasta reinstalarlas a mano. Renovar antes de que venza y con el mismo nombre.
- Las versiones ya instaladas (sin firmar) aceptan la primera firmada sin problema.

En desarrollo (`npm run dev`) las actualizaciones quedan desactivadas: no hay instalador del que
bajar nada, y Acerca de lo dice.

### Probar el ciclo completo

```powershell
npm run publicar                                  # publica 1.0.0
# instalar DM-Gestion-Setup-1.0.0.exe
# ... hacer un cambio ...
npm run publicar:parche                           # publica 1.0.1
# desde la app instalada, Acerca de → Buscar actualizaciones (para no esperar las 4 horas)
# aparece la barra de aviso; Reiniciar ahora deja la app en 1.0.1
```

## Actions en el VPS

Las pruebas, `Promover beta a master` y `Sincronizar beta con master` corren en el runner del VPS cuando existe la variable de repositorio `RUNNER_LINUX` (Settings → Secrets and variables → Actions → Variables); sin ella corren en GitHub. Los PR de forks siempre van a GitHub.

Instalar el runner (a mano, en el VPS): usuario `runner` sin sudo, Node 22, `git`, y el runner de GitHub (Settings → Actions → Runners → New self-hosted runner) como servicio, con la etiqueta que pongas en `RUNNER_LINUX` (por ejemplo `dm-vps`). Si el VPS se cae, borrar la variable: todo vuelve a GitHub.

`Publicar`, `Publicar beta` y `Publicar demo` siguen en `windows-latest`. Para probar si se pueden armar con Wine desde Linux: instalar `wine` en el VPS y lanzar `Probar instalador de Windows en el VPS`. La firma con Azure no corre en Linux (usa PowerShell de Windows); un `.pfx` sí.

## Versión beta (DM Gestión (Beta))

Hay dos programas, y conviven en la misma computadora:

| | **DM Gestión** (original) | **DM Gestión (Beta)** |
|---|---|---|
| Rama | `master` | `beta` |
| Quién lo usa | la agencia | el dueño, para probar las novedades |
| Instalador | `DM-Gestion-Setup-X.Y.Z.exe` | `DM-Gestion-Beta-Setup-X.Y.Z-beta.N.exe` |
| `appId` (lo que Windows ve como «el programa») | `ar.com.dmartinezseguros.gestion` | `ar.com.dmartinezseguros.gestion.beta` |
| Datos locales | `%APPDATA%/dm-gestion/` | `%APPDATA%/dm-gestion-beta/` |
| Se actualiza desde | el último Release (que no sea prerelease) | el Release fijo `beta-canal` (prerelease) |
| Cómo se publica | `Publicar` (a mano, desde `master`) | **solo**, con cada push a `beta` |

La beta lleva un cartel amarillo **BETA** en el ingreso y en la barra lateral, y su ventana se llama
«DM Gestión (Beta)». Instalarla, actualizarla o desinstalarla no toca el programa normal.

### El ciclo de trabajo

```
 cambios  ──►  rama beta  ──►  [Publicar beta, solo]  ──►  probás en DM Gestión (Beta)
                  │
                  └──►  Actions → «Promover beta a master»  ──►  Actions → «Publicar» (desde master)  ──►  la agencia
```

1. **Todo el trabajo va a `beta`** (los pull requests se abren contra `beta`). Cada push dispara
   `.github/workflows/publicar-beta.yml`: corre el banco de pruebas, arma el instalador y lo sube al Release
   [`beta-canal`](https://github.com/zeroframe404/dm-gestion/releases/tag/beta-canal).
2. **La primera vez**, bajá el instalador de ese Release e instalalo. Después se actualiza sola, igual que la
   normal: al abrir y cada 15 minutos avisa, y **Administración → Acerca de → Buscar actualizaciones** lo adelanta.
3. **Cuando lo probado está bien**: *Actions → Promover beta a master → Run workflow*
   (`.github/workflows/promover-beta.yml`). Mergea `beta` en `master`, corre los tipos y el banco de pruebas
   sobre el resultado y recién ahí empuja; si hay conflictos o falla una prueba, no empuja nada.
4. **Y a la agencia**: *Actions → Publicar → Run workflow* desde `master`, el de siempre (con `subir_version` si
   corresponde). La promoción no publica nada ni toca los Releases de versiones.

`.github/workflows/sincronizar-beta.yml` mantiene `beta` al día con `master` (un arreglo urgente hecho directo en
`master`, el número de versión que sube `Publicar`). Si `master` y `beta` tocan lo mismo, queda en rojo para
resolverlo a mano; no fuerza nada.

### La versión de la beta

No se commitea. Cada corrida de `Publicar beta` calcula `<próximo parche de la estable>-beta.<n.º de corrida>`
(`scripts/version-beta.mjs`): con la estable en 17.7.2, la corrida 41 es **17.7.3-beta.41**. El número de corrida
solo crece, así que cada beta es mayor que la anterior para `electron-updater`, y cuando sale una estable nueva la
base sube con ella. **No hay que tocar el `version` del `package.json` en `beta`.** (Por eso el workflow usa
`npm pkg set` y no `npm version`: este último corre `postversion`, que empuja a `master`.)

### Cómo conviven en el VPS

La beta habla con **el mismo VPS** que la normal: la misma base del GENERAL DE CLIENTES, los mismos usuarios y los
mismos ajustes compartidos. Es lo que permite probar una novedad con datos de verdad, y lo que obliga a tener
cuidado. Lo que está resuelto:

- **Nada local se comparte.** Base SQLite (`dm.db`), `config.json`, credencial cifrada, bitácora, cerrojo de «una
  sola instancia»: todo vive en `dm-gestion-beta/`. Una migración de la beta no puede dejar a la normal con un
  esquema que no conoce. Al abrirla por primera vez baja la cartera del VPS, como cualquier PC nueva.
- **La beta no reporta su versión.** El renglón «qué versión tiene cada sucursal» (pantalla de Usuarios) es de la
  sucursal, no de la computadora; una `17.7.3-beta.41` ahí haría creer que la sucursal está al día.
- **Las acciones que alcanzan a todas las PCs están bloqueadas desde la beta** mientras apunte al servidor real:
  restaurar un respaldo (rebobinar) y migrar la base (`servicios/proteccionBeta.ts`). Se hacen desde la normal.
- **Lo que NO está resuelto, y hay que saberlo:** lo que la beta cargue o borre en la cartera, los pagos, las tareas,
  los mensajes o los **ajustes compartidos** (cuentas de ATM, Mercantil, Equidad, Meta, encabezado del ticket) lo ven
  las demás computadoras. Probar con datos reales es probar con datos reales.
- **Compatibilidad hacia atrás.** La normal tiene que seguir entendiendo lo que escribe la beta. Un cambio que
  altere el formato de la grilla, de un ajuste compartido o del protocolo del canal en vivo (`protocolo.ts`) hay que
  hacerlo compatible con lo ya publicado, o publicar la normal primero. El servidor (repo `Seguros_Daniel_Martinez`)
  se despliega con su propio workflow y sirve a las dos.

**Beta contra un servidor aparte.** Si algún día se levanta un servidor de pruebas, la beta se apunta a él sin
publicar nada: en `%APPDATA%/dm-gestion-beta/config.json`, bloque `vps` (`{ "vps": { "urlBase": "https://…", "token": "…" } }`,
el mismo mecanismo de siempre). Con un servidor que no es el de producción, las acciones bloqueadas se permiten.

### Desarrollo

- `npm run dev:beta` abre el programa en modo desarrollo *como beta* (nombre, cartel y carpeta de datos propios).
- `npm run dist:beta` arma el instalador de la beta en una PC con Windows; exige que el `package.json` tenga una
  versión `X.Y.Z-beta.N` (`npm pkg set version=17.7.3-beta.1`, **sin commitear**).
- Cómo está hecho: el canal sale de la versión (`src/shared/canal.ts`, `src/main/canal.ts`); `scripts/dist-beta.mjs`
  pisa `appId`, nombre y nombre de archivo sobre `electron-builder.yml`; la beta lee su feed `generic` en
  `beta-canal/beta.yml` (`src/main/servicios/updater.ts`) y no los Releases por versión, así que no depende de cuál
  sea el Release más nuevo. La normal usa «el último Release que no es prerelease» y por eso nunca ve la beta.
  `scripts/publicar-beta.mjs` sube primero el instalador y recién al final `beta.yml`, y borra los instaladores viejos.

## Versión de demostración (DM Gestión (Demo))

Un tercer programa, para **mostrarle DM Gestión a otras agencias** y venderlo. Es el mismo código que la estable y
la beta; lo que cambia es con quién habla:

| | **DM Gestión (Demo)** |
|---|---|
| Instalador | `DM-Gestion-Demo-Setup-X.Y.Z-demo.N.exe` (`npm run dist:demo`, o *Actions → Publicar demo*) |
| `appId` | `ar.com.dmartinezseguros.gestion.demo`: se instala al lado de la normal y de la beta sin tocarlas |
| Datos locales | `%APPDATA%/dm-gestion-demo/`, **que se vacía en cada arranque** |
| Servidor | uno **simulado adentro del programa** (127.0.0.1), nunca el VPS de la agencia |
| APIs de las compañías | simuladas: cotizaciones, emisión, listados y consultas inventadas, sin salir a internet |
| Se actualiza | no: es un instalador suelto |
| En desarrollo | `npm run dev:demo` (o `DM_GESTION_CANAL=demo` con la app sin empaquetar) |

El canal sale de la versión, como el de la beta: `17.7.3-demo.4` es la demo (`shared/canal.ts`). La versión no se
commitea: `scripts/dist-demo.mjs` la arma (próximo parche + `-demo.<n>`) y la pasa por `extraMetadata`.

### Qué trae

- **Un VPS simulado** (`src/main/demo/servidor.ts`): el mismo `scripts/vps-simulado.mjs` de las pruebas, corriendo
  adentro del proceso principal. El programa no sabe que es una demo: ingresa, baja la base, la importa y sincroniza
  igual que en la agencia, con canal en vivo, presencia, chat, adjuntos y respaldos. No guarda nada en disco: cada
  vez que se abre arranca con los mismos datos de ejemplo.
- **Datos de ejemplo fechados a hoy** (`src/main/demo/datos.ts`, determinista): ~320 clientes, pólizas de las 7
  ramas en las 4 sucursales, 10 meses de planillas con cuotas pagas, impagas, vencidas e imputadas, renovaciones
  próximas, bajas, siniestros en todos los estados, AMP, riesgos varios, reglas de cobertura, pagos, caja, rechazos,
  leads, presupuestos, tareas, comentarios y un catálogo de vehículos. Las pruebas (`pruebas/demo-datos.prueba.ts`)
  comprueban que entra limpio por el importador para varias fechas, incluido el cruce de diciembre a enero.
- **Usuarios de ejemplo** (`src/shared/demo.ts`), uno por rol, todos con la contraseña `demo1234`; la pantalla de
  ingreso los ofrece con un click. Más unas conversaciones de chat y las cuentas de las compañías «cargadas».
- **Las APIs simuladas** (`src/main/demo/aseguradoras.ts`, `galeno.ts`, `apis.ts`, `redes.ts`): Galeno, ATM,
  Mercantil Andina y La Equidad con sus mismos ids (y dos compañías más de ejemplo), precios deterministas que
  dependen del vehículo, la zona, el pago y los ajustes; emisión de Galeno y ATM con número de póliza inventado; y
  las pantallas de API Aseguradoras, redes sociales, control remoto y «Reportar error» respondiendo sin red. Como red
  de seguridad, los clientes HTTP de cada compañía y de Meta se niegan a salir si están en la demo.
- **Administración → Servidor (VPS)**: con qué servidor habla la demo, cómo es la arquitectura, los pasos para poner
  en marcha el servidor de una agencia y un formulario de dirección + token con «Probar conexión» **simulado** (no
  sale a internet; valida lo que se puede validar sin red: https y el largo del token) y el `config.json` armado.
- La franja verde de arriba, la insignia **DEMO** y «Seguros Demo» en lugar del nombre de la agencia.

### Lo que NO lleva el instalador

El código fuente tiene escritas la dirección del VPS de la agencia, la del control remoto y las de vuelta de Meta y
TikTok. La demo no las usa, pero estando en el código viajarían adentro del .exe. `npm run dist:demo` compila el proceso
principal con `DM_GESTION_DEMO=1`, que las reemplaza (`scripts/secretos-de-la-agencia.mjs`, plugin de
`vite.main.config.mts`), y **revisa el resultado**: si alguno de esos valores sigue en el paquete, no arma el instalador.
El token del puente ya no está en el código (ver «Secretos de fábrica»): la demo se compila sin ponerlo, y la revisión
comprueba igual que no haya quedado.

### Cómo se publica

*Actions → Publicar demo → Run workflow* (`.github/workflows/publicar-demo.yml`), eligiendo la rama. Corre el banco
de pruebas, arma el instalador, lo guarda como artefacto y lo sube al Release fijo
[`demo`](https://github.com/zeroframe404/dm-gestion/releases/tag/demo) (prerelease, nunca «Latest»: la estable no lo
ve). Ése es el enlace para mandarle a una agencia interesada.

## Base de usuarios compartida (Fase 11, mudada al VPS en la v12.4)

Los usuarios ya no viven en cada computadora: viven en **el VPS de la agencia**, en el mismo servidor
que el GENERAL DE CLIENTES y detrás del mismo puente `/api/dmg` (endpoints `GET`/`POST
/api/dmg/usuarios`). Un usuario creado en una PC entra en todas; desactivarlo o cambiarle la
contraseña vale para todas. Código: `src/main/usuarios/` (documento, cliente del VPS, cliente de
GitHub, credencial cifrada, espejo local) y `src/main/servicios/baseDeUsuarios.ts` (la orquestación).

### Por qué se mudó, y qué pasó con GitHub

Hasta la v12.3 el documento era **`usuarios.json` del repositorio privado
`zeroframe404/dm-gestion-datos`**, y para llegar a él cada computadora llevaba embebido en el `.exe` un
token con permiso de **escritura** sobre ese repositorio. Andaba, pero repartía una credencial de
GitHub por máquina para leer un archivo que desde la v12 ya podía viajar por el puente que lleva la
cartera entera. Cinco computadoras con un token de escritura es una superficie que no hacía falta
tener.

`AlmacenGitHub` sigue en el código, pero como **semilla de la mudanza y nada más**: la primera
computadora que abre el programa después de actualizar encuentra el VPS sin documento, lee el
`usuarios.json` del repositorio y lo sube tal cual (`AlmacenVps.mudarDesdeLaSemilla`). De ahí en más
manda el VPS y GitHub no se vuelve a tocar. Es automático a propósito: pedirle a alguien que apriete un
botón de migración es pedirle que se acuerde de hacerlo **antes** de que otro intente ingresar.

**Desde la 18.1.3 `TOKEN_DATOS` va vacío**: la mudanza terminó en la v12.4 y el token estuvo escrito en
este repositorio, que es público. Hay que revocarlo en GitHub (Settings → Developer settings → Personal
access tokens) si todavía figura: vaciarlo en el código no lo saca del historial. El repositorio
`dm-gestion-datos` queda como copia histórica, y `AlmacenGitHub` sólo se usa en desarrollo y en las
pruebas, contra el simulador.

**El `sha` ahora es una versión.** Lo único que cambia para el servicio de usuarios: en GitHub era el
hash del blob y acá es el número de versión que devuelve el servidor. Sigue siendo opaco y sigue
haciendo lo mismo —el candado optimista—, así que `baseDeUsuarios.ts` no se enteró de la mudanza.

**En el servidor** (`Seguros_Daniel_Martinez`): tabla `dmg_usuarios`, una sola fila con el documento
entero cifrado con AES-256-GCM (la misma llave que los ajustes compartidos: `DMG_AJUSTES_CLAVE`, o el
`DMG_SYNC_TOKEN` si no está). Adentro hay hashes de bcrypt, que ya son hashes, pero es la lista de
quién entra a la agencia y un `pg_dump` no tiene por qué llevarla en claro.

### Cómo funciona

- **Con internet**, cada ingreso lee el documento del servidor, refresca el espejo local y compara la
  contraseña contra el hash bcrypt del documento.
- **Sin internet** entra sólo el **último usuario que ingresó con conexión en esa PC**, con la credencial
  cifrada (`credencial.bin`) y por 30 días. Los demás ven «Sin internet. En esta computadora sólo puede
  ingresar «daniel»…». Con la sesión abierta, cada 2 minutos se intenta confirmar contra el servidor; al
  confirmarse desaparece «Ingresaste sin internet» de la barra. Si en el medio lo desactivaron o le
  cambiaron la contraseña desde otra PC, la sesión se cierra con un aviso.
- **Administrar usuarios exige internet y una sesión confirmada**: crear, editar, desactivar y resetear
  se escriben en el servidor con el candado optimista de la versión (si otra PC escribió en el medio, se
  relee y se vuelve a aplicar; si la escritura se cortó sin respuesta, se relee y se comprueba si quedó).
  Cada escritura guarda su mensaje —quién, desde qué PC y con qué versión del programa—, el mismo texto
  que antes iba al mensaje del commit.
- **Un usuario nuevo** entra con la contraseña temporal que le puso el administrador y tiene que
  cambiarla con internet; hasta entonces no se guarda credencial para entrar sin conexión.
- Si el archivo está roto o no tiene ningún superadministrador activo, **no se refleja** (el espejo
  anterior se conserva) y el ingreso cae a la credencial guardada con el error a la vista del SUPER_ADMIN.

### Puesta en marcha

En una agencia que ya venía con la base en GitHub **no hay nada que hacer**: la primera computadora que
abra la v12.4 muda el documento sola. Lo único que hay que comprobar después es que Acerca de → «Base
de usuarios» diga «Compartida · VPS dmartinezseguros.com».

En una instalación desde cero:

1. En el `.env` del VPS tiene que estar `DMG_SYNC_TOKEN` (el mismo del puente de la cartera) y conviene
   fijar `DMG_AJUSTES_CLAVE`, que es la llave con la que se cifran el documento y los ajustes. Rotar el
   `DMG_SYNC_TOKEN` sin haber fijado antes `DMG_AJUSTES_CLAVE` deja los dos ilegibles.
2. Correr la migración de Prisma (`dmg_usuarios`).
3. En la computadora que tiene los usuarios de verdad, abrir el programa, ingresar y en
   **Administración → Usuarios → Subir usuarios**. Eso crea el documento. No se hace solo a propósito:
   una PC recién instalada subiría la semilla `daniel/cambiar123` y pisaría a los de verdad. Si la única
   cuenta es `daniel` con la contraseña inicial, primero hay que cambiarla.
4. Comprobar: Usuarios dice «Los usuarios se guardan en la base compartida…», y Acerca de → «Base de
   usuarios» dice «Compartida · VPS dmartinezseguros.com — última comprobación recién». Las demás PCs, al
   actualizarse, ingresan directo contra el servidor (su `daniel` local queda enganchado al de la base;
   los usuarios locales que no estén en la base quedan desactivados, sin contraseña).

### Rotar el token

El token del puente es uno solo: el secreto `DMG_VPS_TOKEN` de GitHub Actions (lo que lleva el
instalador) y el `DMG_SYNC_TOKEN` del `.env` del servidor. Para cambiarlo sin dejar a nadie afuera el
servidor acepta por un tiempo el nuevo y el anterior (`DMG_SYNC_TOKEN_ANTERIOR`); los cinco pasos, en
orden, están en `DEPLOY.md` del repositorio del servidor, «Rotar el token del puente». **Antes de
rotarlo hay que fijar `DMG_AJUSTES_CLAVE`** con el valor viejo, o el documento de usuarios y los ajustes
compartidos quedan cifrados con una llave que ya no se deriva de nada.

### Secretos de fábrica (18.1.3)

**En el código no se escribe ningún secreto.** Este repositorio es público, y hasta la 18.1.2 tuvo
escritos el token del puente con el VPS (con él se lee y se escribe la cartera entera) y un token de
GitHub. Quedaron en el historial: sacarlos del código no los borra de ahí, así que **hay que rotarlos**.

- `VPS_TOKEN` (`src/main/servicios/config.ts`) está vacía en el código. Su valor es el secreto
  **`DMG_VPS_TOKEN`** del repositorio (Settings → Secrets and variables → Actions). Los workflows que
  arman un instalador de la agencia (`Publicar`, `Publicar beta`) se lo pasan a la compilación como
  `DMG_FABRICA_VPS_TOKEN`, y `scripts/secretos-de-fabrica.mjs` (plugin de `vite.main.config.mts`) lo
  pone en su lugar al compilar el proceso principal.
- `scripts/verificar-fabrica.mjs` corta la publicación si el secreto falta (antes de las pruebas) o si el
  programa compilado no lo lleva (antes de empujar la versión): un instalador sin token deja a todas las
  computadoras sin poder ingresar, y se instala solo.
- Para armar un instalador a mano: `DMG_FABRICA_VPS_TOKEN=<el token> npm run dist`. Sin la variable,
  `npm run dist` arma uno que no habla con el servidor (sirve para probar la instalación, no para usar).
- En desarrollo y en las pruebas la constante queda vacía: ahí nunca se habla con el servidor de verdad.
- `pruebas/secretos.prueba.ts` falla si alguien vuelve a escribir un token en el código.

Lo que esto **no** resuelve: el token sigue viajando adentro del .exe, y el .exe se publica en un Release
de este repositorio. Quien quiera lo saca de ahí. Lo que hace que valga poco es el servidor: con
`DMG_EXIGIR_SESION=1` ese token sólo sirve para pedir ingresar, y para eso hace falta la contraseña de
alguien (ver «Cuenta por persona contra el servidor»).

### Recuperación de emergencia

- **El único superadministrador olvidó la contraseña**: `npm run clave-hash -- "contraseña nueva"`
  imprime el hash; hay que pegarlo en `claveHash` de ese usuario dentro del documento y poner
  `debeCambiarClave: true`. Como en el VPS el documento está cifrado, se edita desde el servidor: bajarlo
  con `GET /api/dmg/usuarios` (con el `DMG_SYNC_TOKEN` como Bearer), cambiar el hash y devolverlo con
  `POST /api/dmg/usuarios` mandando el mismo `shaPrevio` que trajo la lectura. Nunca borrar la fila: si
  no existe, las PCs lo tratan como «la base no está inicializada».
- **Una PC no puede entrar sin internet** («la copia guardada no se pudo leer», se borró `sesion/`, se
  cambió la cuenta de Windows): hace falta un ingreso con internet, nada más.
- **Probar la conexión** sin cerrar sesión: Acerca de → «Probar conexión».

### Cuenta por persona contra el servidor (18.1.3)

Hasta la 18.1.2 el servidor no sabía quién estaba sentado en cada computadora: todas le hablaban con el
mismo token y el programa le decía «soy Ana, ADMIN». Desde la 18.1.3, **al ingresar con internet el
servidor comprueba el usuario y la contraseña** (`POST /api/dmg/sesion`) y devuelve un token que es de
esa persona. Mientras la sesión está abierta, todo lo que sale hacia el servidor —la grilla, la
mensajería, los perfiles, el canal en vivo, Galeno, «Reportar error»— lleva ese token y no el compartido.

- **Dónde vive**: `src/main/vps/sesionDelServidor.ts` guarda el token **en memoria** (nunca en disco) y
  es a quien le preguntan todos con qué llave hablar (`tokenParaElServidor`). Lo abre y lo cierra
  `AlmacenVps` (`usuarios/vps.ts`: `ingresar`, `salir`); la orquestación está en
  `servicios/baseDeUsuarios.ts`.
- **El «no» del servidor es definitivo**: si rechaza la contraseña no se prueba después con la credencial
  guardada, y si la contraseña tipeada era la de esa credencial, la credencial se borra (quedó vieja).
- **Sin internet no cambia nada**: entra el último usuario que ingresó con conexión, con `credencial.bin`.
  Su contraseña queda en memoria hasta que vuelva la conexión, ahí se le pide la sesión al servidor y se
  descarta. Si en el medio le cambiaron la contraseña o lo desactivaron, en ese momento queda afuera.
- **Si el servidor cierra la sesión** (lo desactivaron, le cambiaron la contraseña, venció a los 30
  días), el canal en vivo se entera en el próximo latido y la sesión se cierra acá con el motivo.
- **Con un servidor anterior** (o la demo, cuyo servidor interno no tiene sesiones) `POST /sesion`
  contesta 404 y el ingreso sigue exactamente como en la 18.1.2.

Con sesión, el servidor impone el actor de cada pedido, entrega de la lista de usuarios sólo el hash
propio (los demás llegan tapados y se devuelven tapados: el servidor conserva los suyos) y sólo le deja
cambiar la lista al superadministrador; cada uno puede cambiar su contraseña y pedir autorizaciones.

**Lo que falta para cerrar el agujero**: el servidor sigue aceptando el token compartido para todo, porque
la versión normal todavía ingresa así. Se cierra con `DMG_EXIGIR_SESION=1` en el `.env` del VPS, y eso
recién se puede prender cuando **todas** las computadoras tengan una versión con sesiones (ver
`DEPLOY.md` del repositorio del servidor). El simulador (`scripts/vps-simulado.mjs`) lo imita con
`new VpsSimulado({ sesiones: true })` y `exigirSesion`; las pruebas están en
`pruebas/usuarios-sesion.prueba.ts`.

### Qué NO protege esto (decisión de arquitectura, leer antes de confiar en los roles)

**Esto vale mientras el servidor no exija sesión** (`DMG_EXIGIR_SESION` vacía; ver la sección de arriba):

El token del puente viaja dentro del instalador, igual que `UPDATE_TOKEN`, y cualquiera que tenga el
programa puede extraerlo y reescribir el documento desde afuera (agregarse como SUPER_ADMIN, cambiar
contraseñas, bajar los hashes). **Los roles protegen contra errores, no contra un empleado
malintencionado con el instalador.** Es el precio de una sola credencial compartida entre las cinco
computadoras; la alternativa (una cuenta por persona contra el servidor) cambia el alcance.

Lo que sí mejoró con la mudanza: ya no hay un token de **GitHub** con permiso de escritura repartido por
máquina, así que el peor caso es reescribir el documento de usuarios y no tocar un repositorio. Y lo que
se mantiene: el token del puente no sirve para nada más que el puente, cada escritura guarda
quién/dónde/versión, las contraseñas sólo existen como bcrypt, el documento se guarda cifrado en el
servidor, y la sesión sin internet se arma desde la credencial cifrada y no desde la tabla local (que
cualquiera podría editar con un cliente SQLite).

Con el servidor exigiendo sesión, el token del instalador sólo sirve para pedir ingresar: reescribir la
lista de usuarios, bajar los hashes ajenos o declararse otro usuario pide la contraseña de alguien. Lo
que sigue sin proteger el servidor es **qué módulo ve cada rol**: la grilla no sabe de módulos, así que
un usuario activo con un programa modificado puede leer y escribir la cartera entera.

### En desarrollo y en las pruebas

`npm run dev`, `sembrar` y todos los `humo:*` arrancan en **modo local** (usuarios en la tabla, como
antes) salvo que se defina `DM_GESTION_VPS_URL`, que es la misma variable con la que se apunta la
cartera al simulador: nunca al VPS de verdad. `DM_GESTION_VPS_TOKEN` cambia el token (por defecto, el
del simulador). Para la semilla de GitHub siguen valiendo `DM_GESTION_TOKEN_DATOS`,
`DM_GESTION_GITHUB_API` (un simulador local, o un puerto cerrado para «cortar internet») y
`DM_GESTION_ARCHIVO_DATOS` (otro archivo del repo, así `--real` no toca `usuarios.json`). Todas sólo
valen en desarrollo. Los simuladores están en `scripts/vps-simulado.mjs` y `scripts/github-simulado.mjs`,
y los usan las pruebas y el humo.

## Lo que se carga una vez y lo tienen todas (los ajustes compartidos)

Hasta la v12.3, la configuración de los servicios externos vivía en el `config.json` de cada
computadora y el encabezado del ticket en la base local de cada una. Eso significaba ir máquina por
máquina, y con que **una** quedara sin cargar esa sucursal trabajaba distinto sin que nadie se
enterara: la que no tenía la cuenta de Google no subía los adjuntos de los siniestros, la que no tenía
la app de Meta no podía publicar, la que tenía otra dirección de vuelta fallaba el login de Facebook
con un mensaje que no explica nada, y la que tenía el teléfono viejo imprimía comprobantes con un
número que ya no atiende nadie.

Desde la v12.4 todo eso viaja por el **puente de ajustes del VPS** (`src/main/servicios/ajustesCompartidos.ts`):
se carga una vez, el servidor lo guarda cifrado y el resto de las computadoras lo adopta sola al
arrancar.

| Qué | Dónde se carga | Quién lo carga |
| --- | --- | --- |
| Conexión con Google (Drive: respaldos y adjuntos) — **obligatoria** | Administración → Google Drive | Superadministrador |
| App de Meta y **la dirección de vuelta** | Administración → Redes sociales | Superadministrador |
| Catálogo de compañías y la plantilla del aviso | Administración → Compañías | Administrador o superadministrador |
| Encabezado del ticket (dirección y teléfono) | Administración → Impresora | Cualquier rol, **el de su sucursal** |
| Marca: nombre del programa, nombre de la agencia (firma), color y logo (clave `marca`) | Administración → Marca | Superadministrador |
| Sucursales y ramas de vehículo: nombres, sinónimos y orden (clave `catalogos`) | Administración → Sucursales y ramas | Superadministrador |
| Usuario y clave del portal de Galeno | API Aseguradoras → Galeno (novedades) | Superadministrador |
| Cuenta de la API REST de Galeno (WS-Seguros: cotizar, emitir, consultas) | API Aseguradoras → Galeno | ADMIN o superadministrador |

> **La marca** (`src/shared/marca.ts`, `src/main/servicios/marca.ts`) se guarda en el `config.json`. El color se
> reparte en la escala `--color-marino-*` que lee todo el CSS; el nombre firma plantillas, presupuesto y reportes.
> La demo no la usa (Cobertia es fija). **No** cambia el `appId` ni el nombre del instalador: eso sale del build.
> Si el servidor del VPS no tiene `marca` en su lista blanca de ajustes, la marca queda sólo en esa PC
> (se avisa por el error de `publicarSinRomper`, y el programa sigue); la versión normal ignora el ajuste.
>
> **Las sucursales y las ramas** (`src/shared/catalogos.ts`, `catalogosVigentes.ts`, `src/main/servicios/catalogos.ts`)
> eran dos listas fijas (cuatro y siete); ahora esas son lo «de fábrica» y se editan desde Administración →
> Sucursales y ramas. `SUCURSALES` y `RAMAS` siguen existiendo pero son la lista **vigente** (se reemplaza en el
> lugar al cargar el `config.json` —antes de abrir la base— o al adoptar el ajuste `catalogos`): siempre se leen en
> el momento de usarlas, nunca se copian a una constante. **Renombrar no reescribe datos**: el nombre anterior pasa
> a ser sinónimo del nuevo y todo se compara por `sucursalCanonica` / `ramaCanonica`; `ajustarCatalogoDeSucursales`
> une la fila vieja de la tabla `sucursales` con la nueva. Sacar una entrada de la lista no borra nada (queda
> «fuera del catálogo»). Igual que la marca: el VPS necesita `catalogos` en su lista blanca de ajustes, la demo no lo
> usa y la versión normal lo ignora (sigue con las listas de fábrica).

Las dos de Galeno son las únicas de la lista que **no se guardan en esta computadora**: van derecho al
servidor y ninguna PC las adopta. La razón es la misma en las dos, aunque distinta al resto: Galeno
sólo acepta pedidos desde la IP que la agencia le dio de alta —la del VPS, no la de ninguna
sucursal—, así que el que le habla a Galeno es siempre el servidor, y repartir esas credenciales en
las cinco máquinas sería regalar superficie de ataque a cambio de nada.
| Las cuatro listas del módulo Compañías | Compañías → «Publicar para todas» | Superadministrador |

**La conexión con Google es OBLIGATORIA (12.5).** Es la única de la tabla que lo es, y la razón es que
lo que se pierde sin ella no se nota hasta que hace falta: el respaldo diario que sube a Drive y los
adjuntos de los siniestros. Hasta la 12.4 la sucursal sin cuenta cargada no subía nada y nadie se
enteraba. Ahora:

- mientras falte en la agencia, aparece un cartel **rojo** en **Inicio** y en **Administración**, para
  **todo el equipo**. Un empleado no la puede cargar, pero sí puede ver que falta y avisar;
- si está en el servidor pero esta computadora no la tiene —o tiene **otra**—, el cartel es ámbar y
  trae un botón **«Traerla ahora»** que cualquiera puede tocar: bajar el ajuste no es cargarlo;
- el cartel **no lleva ningún dato de la credencial** (ni el correo de la cuenta ni la URL de la hoja):
  sale por `config:googleEnLaAgencia`, que sólo contesta si está y de cuándo es. El detalle sigue
  siendo de administradores, en Administración → Google Drive;
- **obligatoria no es un bloqueo duro.** El programa abre igual, y si el servidor no contesta el cartel
  no aparece: no se le va a decir a nadie que falta una credencial cuando lo único que pasó es que se
  cayó internet. Es la regla que ordena todo este archivo (ver `ajustesCompartidos.ts`).

Tres reglas que ordenan todo esto:

1. **Guardar es guardar para todas.** No hay un segundo botón de «publicar» (salvo en el módulo
   Compañías, donde las listas son largas y se cargan de a poco): apretar «Guardar» escribe acá y sale
   para el servidor en el mismo movimiento.
2. **Que el servidor no conteste no deshace el guardado.** Lo local quedó bien escrito; el motivo
   vuelve en `compartido.error` y la pantalla lo muestra con el aviso de que el resto todavía no se
   enteró. Se reintenta guardando de nuevo.
3. **La adopción del arranque no pisa lo que se cargó acá y no llegó a viajar.** Cada computadora
   recuerda la huella de lo último que sincronizó (`ajuste_sincronizado_<clave>` en `configuracion`); si
   lo que tiene hoy no es esa huella, hay un cambio local sin publicar y el arranque lo respeta. Sin esa
   regla, el teléfono corregido con el servidor caído desaparecía a la mañana siguiente.

**El encabezado del ticket tiene una vuelta más.** Es el único que escriben todos, y cada uno ve sólo el
renglón de su sucursal. Si Lanús publicara la lista entera tal como la tiene guardada, mandaría también
su copia de la dirección de Dock Sud —que puede ser vieja— y borraría la corrección que Dock Sud hizo
esta mañana. Así que al publicar se lee lo que hay en el servidor y se le reemplaza **sólo** el renglón
de la sucursal de quien está guardando (`publicarEncabezadoDelTicket`). El superadministrador es la
excepción: ve las cuatro, así que lo que tiene en pantalla es lo que manda.

**La huella.** El servidor y cada computadora se comparan por el SHA-256 del JSON del valor, así que el
**orden de las claves importa** y por eso está escrito a mano en cada `valorCompartidoDe…`: dos objetos
con los mismos datos en distinto orden darían huellas distintas y la pantalla diría «desactualizada»
para siempre. Por lo mismo, las listas (compañías, direcciones) viajan ordenadas por una clave estable.

## Documentos de la compañía: póliza y cuponera (18.1.10)

En la póliza abierta, el botón **«De la compañía»** baja el PDF de la póliza y la cuponera de pago directo de la
aseguradora y lo abre (`servicios/documentosDeCompania.ts`). Qué se ofrece sale de lo que cada API documenta
(`DOCUMENTOS_POR_COMPANIA` en `shared/tipos.ts`):

| Compañía | Póliza | Cuponera | Cómo |
|---|---|---|---|
| ATM | sí | sí | SOAP `AUTOS_Reportes_PHP` con `POL` / `CUPONERA` (`aseguradoras/atm/documentos.ts`). La sección es obligatoria (3 autos, 4 motos) y la cartera no la guarda: se prueba la 3 y, si ATM no encuentra la póliza, la 4. La cuponera acepta `fecha_vencimiento` (por defecto, 3 meses). |
| La Equidad | no | sí | `ImprimirCuponeraPoliza` (`aseguradoras/equidad/documentos.ts`). Pide rama y número de póliza: se sacan de `VehiculoVigente` por la patente de la póliza. Su API sólo imprime cotizaciones, no la póliza emitida. |
| Galeno | sí | no | `/api/imprimir` (el mismo de API Aseguradoras → Galeno), con el legajo del productor y la rama que se escribe en el diálogo (4 = automotores). Su manual no trae cuponera. |
| Mercantil Andina | no | no | Su integración sólo cotiza; no hay nada documentado para bajar la póliza ni la cuponera. |
| Rus | no | no | Idem: la integración sólo cotiza. |
| Seguros Rivadavia | sí | sí | `GET solicitud/…/poliza_pdf` de su API Broker con `tipoMail=DESCARGAR_PDF` y `tipoDocumentacion` `DOCUMENTACION_POLIZA_COMPLETA` o `RECIBO_DE_PAGO_FACIL_BAPRO_PAGO` (`aseguradoras/rivadavia/documentos.ts`). Pide el número y la clave del productor (los de API Aseguradoras → Rivadavia). El PDF puede venir crudo, en base64 o como lista de bytes: `leerArchivo` lo lee igual. |

El PDF se guarda en `temp/documentos-compania` de la carpeta de datos de ESTA computadora (no es un adjunto ni
viaja al VPS), así que la beta y la normal no se pisan. Pruebas: `pruebas/documentos-de-compania.prueba.ts`.

## Galeno (novedades): la cartera que se sincroniza sola (15.4)

Una póliza de Galeno se cargaba dos veces —en el portal de Galeno y a mano acá— y, peor, cuando en
Galeno la anulaban o le cambiaban la vigencia, en la cartera de la agencia seguía figurando como
estaba. Es distinto de la integración de la API REST de Galeno (cotizar/emitir desde Presupuestos,
más abajo): ésta consulta el PORTAL de Galeno, no su API, y entra por Cartera y API Aseguradoras →
Galeno (novedades), no por Presupuestos.

**Quién hace qué.** El servidor del VPS consulta el portal de productores de Galeno cada quince
minutos, guarda lo que dice y calcula qué cambió (`server/src/modules/galeno/` del otro repositorio).
El **alta** la aplica esta computadora, por `crearPoliza()` / `editarPoliza()`
(`src/main/servicios/galenoNovedades.ts`).

Ese reparto no es casual. La consulta va en el servidor porque está siempre encendido y tiene **una**
sola credencial: si dependiera de que alguien abra el programa, un fin de semana largo no habría
ninguna pasada. Y el alta va acá porque en `polizas.ts` viven las reglas de la agencia —la validación
de cobertura por antigüedad, el catálogo de vehículos, los riesgos, los duplicados, el historial, la
fila del mes— y reimplementarlas del lado del servidor sería tener dos verdades que empiezan iguales y
divergen en tres meses.

Consecuencia a tener presente: con las cinco computadoras apagadas las novedades **se guardan igual**
en el VPS, pero entran a la cartera cuando alguien abre el programa. No se pierde nada: la cola se
drena sola al ingresar (`auth:ingresar`, sólo para quien puede editar la cartera).

**Qué entra solo.** El emparejamiento es **siempre por documento, nunca por nombre** — «PEREZ JUAN» y
«PEREZ, JUAN C.» pueden ser la misma persona o dos distintas y no hay forma de saberlo desde el
nombre. Con un único cliente que coincida por documento (mismo criterio que el alta manual: el CUIT
`20-12345678-3` y el DNI `12345678` son la misma persona), la póliza se da de alta sola. Con ninguno o
con más de uno, espera en **Cartera → Galeno** a que una persona elija o cree el cliente.

**Lo que nunca hace.** Ninguna baja es automática: una póliza anulada en Galeno se marca y se avisa, y
la da de baja una persona desde la póliza, que es donde están el motivo y la fecha. Un error del lado
de Galeno —o del mapeo— no puede borrar datos de la agencia.

**El contrato de Galeno no está documentado.** Se dedujo leyendo el JavaScript público de su portal:
base `/seguros-rest`, OAuth2 password grant y la consulta de pólizas vigentes. Puede cambiar sin
aviso, así que todo está detrás de una interfaz (`ProveedorGaleno`) y el estado de la última pasada se
ve en la pantalla. Cuando deje de sincronizar, lo primero es
`node server/scripts/probar-galeno.mjs` en el repositorio del VPS, que pide usuario y clave por
consola y prueba el login contra el endpoint real.

## Reportar un error (Inicio → «Reportar error»)

Cuando algo fallaba en un mostrador, lo que llegaba era un mensaje de WhatsApp que decía «no anda».
Sin la pantalla, sin la versión, sin la sucursal y casi siempre sin la captura. Con eso no se reproduce
nada, así que la primera respuesta era siempre la misma pregunta y el problema esperaba un día más.

El botón está en Inicio, al lado de «Descargar el manual», y **lo usa cualquier rol**: hacerle pedir
permiso a alguien para avisar de un error es la forma de no enterarse nunca. Abre un cuadro con el
título, la descripción y hasta **cuatro capturas**, que se pegan con `Ctrl+V` —que es donde quedan al
apretar Impr Pant— o se buscan con el explorador. El programa agrega solo quién reporta, desde qué
sucursal, con qué versión y en qué sistema.

**«Sugerir mejora»** (12.6) está al lado, también para cualquier rol, y va por el mismo camino: abre
un issue en GitHub, pero con la etiqueta `enhancement` en vez de `bug`, el título con «Sugerencia: » y
una línea que dice que no es un error. Así el pedido de «estaría bueno que…» no se pierde en un
WhatsApp ni se mezcla con las fallas.

**El programa nunca habla con GitHub.** Manda el reporte al VPS (`POST /api/dmg/incidencias`, con el
token del puente que ya tenía) y **el servidor** abre el issue con un token que vive en su `.env`
(`DMG_INCIDENCIAS_TOKEN`, permiso «Issues: Read and write» y ninguno más). Es la misma lección que dejó
la base de usuarios: un token con permiso de escritura embebido en el `.exe` está en las cinco
computadoras y cualquiera lo puede extraer.

**Las capturas.** Un issue no sabe recibir archivos por API: lo único que entiende es un enlace. Se
guardan en la tabla `dmg_incidencia_imagenes` del VPS y el cuerpo del issue las referencia por una URL
de ese servidor. Esa URL es **pública** —quien lee el issue tiene que poder verlas sin credenciales del
VPS— y lo que la protege es el nombre: un UUID v4, 122 bits al azar, sin forma de enumerar las de al
lado. El endpoint que las sirve está en un router aparte (`/api/dmg-publico`) justamente para que la
frontera se vea y no quede escondida entre los que sí piden token.

Código: `src/main/servicios/soporte.ts` y `src/renderer/componentes/DialogoReportarError.tsx` de este
lado; `server/src/modules/dmg/incidencias.service.ts` del otro.

## Adjuntos en el VPS (12.6)

Hasta la 12.5 la foto del choque adjuntada en Lanús no existía en Dock Sud, y el comentario de una
tarea tampoco: la ficha viajaba por la base, lo que colgaba de ella se quedaba en la PC. Desde la 12.6:

- **El archivo sube al VPS** (`PUT /api/dmg/adjuntos/<id>`, al disco del servidor, bajo el mismo volumen
  que las subidas de la web) en segundo plano, después de la cola, cada diez segundos. Si el servidor
  lo rechaza (muy grande, dañado), espera 1, 2, 4… minutos entre reintentos y al tercero se rinde con el
  motivo a la vista en la ficha («no subió»). Sin conexión, espera sin contar intentos.
- **La ficha viaja por la base**, en dos pestañas nuevas: **APP ADJUNTOS** (fecha, tipo, VINCULO,
  descripción, nombre, categoría, id del archivo, tamaño, SHA-256, quién) y **APP COMENTARIOS** (los
  comentarios de tareas y las observaciones de siniestros). VINCULO es lo que ata el archivo a su ficha
  con una identidad que TODAS las computadoras comparten: `POLIZA:<clave>`, `SINIESTRO:<_ID>` o
  `TAREA:<_ID>`; nunca el id local de la tabla, que es distinto en cada PC. Las lee la importación y
  también el carril rápido de 30 segundos, que las guarda sin pasar por la importación completa.
- **La otra computadora lo baja cuando alguien lo abre** (la primera vez; después queda en su carpeta).
  La ficha muestra si está «en el servidor», «subiendo…» o «no subió». Borrarlo en una PC lo saca de la
  base, del servidor y de las demás. Borrar la ficha madre (una tarea, un siniestro, una póliza) se
  lleva sus adjuntos y comentarios con ella.
- **Fotos en las pólizas**: «Fotos y documentos» en el formulario de la póliza, sin límite de cantidad.
  La pantalla achica las fotos antes de mandarlas (lado largo 2560 px, JPEG al 86 %: una de 6 MB queda en
  menos de 1 MB sin que se note) y las muestra como miniaturas. Los PDF y documentos van tal cual; el
  tope local es de 200 MB por archivo.
- **Drive queda como copia opcional.** La cuenta de Google sirve para Drive aunque no tenga URL de hoja
  (antes se rechazaba y la PC quedaba sin Drive sin decirlo), y lo que quedó sin copia por falta de
  credenciales se reintenta cuando aparecen.
- **Lo cargado con versiones anteriores** se registra al arrancar (`registrarLoQueNoViajo`): recibe su
  `_ID`, sube al servidor y aparece en las otras computadoras.
- **«En el servidor» quiere decir en el servidor** (12.7). La ficha del adjunto viaja apenas se adjunta
  y el archivo en los ciclos siguientes; hasta la 12.6 la otra computadora daba el archivo por subido
  con sólo ver la fila, y al abrirlo el servidor contestaba «ese adjunto no existe». Peor: la PROPIA
  computadora que lo cargó, si corría una importación completa antes de terminar de subirlo, lo
  marcaba como subido y no lo subía nunca más. Ahora la columna **SUBIDO** de APP ADJUNTOS la escribe
  la computadora que subió el archivo, después de subirlo; hasta entonces la otra PC lo muestra como
  «cargado en otra computadora», y si igual lo abre, el mensaje dice qué computadora lo tiene que
  terminar de subir. Al arrancar, cada PC contrasta lo que cree de sus archivos con la lista del
  servidor (`verificarAdjuntosContraElServidor`): lo que figuraba subido sin estarlo vuelve a subir
  solo. Los archivos suben de a diez por ciclo (eran tres) y la subida no se congela mientras corre
  una importación.

Código: `src/main/servicios/adjuntos.ts` (la puerta de entrada y la subida), `src/main/sincronizacion/anexos.ts`
(las filas de las dos pestañas, en los dos sentidos), `src/renderer/componentes/SelectorDeAdjuntos.tsx` y
`src/renderer/imagenes.ts` (arrastrar, pegar, elegir y achicar), `server/src/modules/dmg/adjuntos.service.ts`
del lado del VPS. Pruebas: `pruebas/adjuntos.prueba.ts` (dos computadoras) y el caso de adjuntos en
`pruebas/fuente-vps.prueba.ts`.

## Velocidad (12.6)

Lo que se hizo para que el programa abra y la planilla aparezca antes:

- La base abre con `synchronous = NORMAL` (seguro con WAL), 64 MB de caché y el archivo mapeado en
  memoria, y la revisión del esquema —que armaba una base entera en memoria en cada arranque— corre una
  vez por versión del programa (se anota una huella de las migraciones en `estado_sync`).
- Índices que faltaban: `pagos(cuota_fila_id)`, `cuotas_mes(periodo, dada_de_baja)`, `polizas(compania)`,
  `polizas(activa)`, `polizas(poliza_anterior_id)` y `bajas(poliza_id, fecha_baja_iso)`; y la planilla del
  mes pregunta por los pagos con dos EXISTS que usan esos índices en vez de uno con OR que recorría
  `pagos` entera por cada fila.
- Cada módulo de la interfaz se carga la primera vez que se abre (`React.lazy`): el ingreso ya no espera
  a que el navegador lea Marketing y Reportes. El panel de Sincronización se refresca cada 30 segundos en
  vez de 10 (en la 14.0 ese reloj también se fue: vive del evento `sincronizacion:estado`).

Y en la 12.7, que es donde estaba el problema de verdad:

- **La importación se acota a lo que cambió.** Hasta la 12.6, cada fila nueva que otra computadora
  subía a la base (un siniestro, un pago, una tarea) disparaba en las otras cuatro una importación
  COMPLETA: las 25 pestañas, las 28.000 filas, clientes, vehículos y pólizas de vuelta. Con cinco PCs
  cargando, cada una pasaba buena parte del tiempo importando. Ahora la bajada dice en qué pestañas
  aparecieron filas y la importación (`soloPestanas` en `ejecutarImportacion`) lee y decide todo como
  siempre pero guarda sólo ésas. «Forzar bajada completa» y «Reimportar la base» siguen importando todo.
- **Importar no congela el resto.** Mientras corre una importación, la subida de la cola, la subida de
  archivos y el carril rápido siguen andando (candado `importando` en el motor, distinto de
  `trabajando`). Antes quedaba todo parado hasta que terminara.
- **Lo que se corrige acá no lo pisa la importación.** La importación toma la foto de «lo que esta
  computadora tiene sin subir» antes de guardar cada pestaña (no una sola al principio) y respeta esa
  foto en siniestros, riesgos, AMP, reglas y en los campos editables de la planilla del mes (cuota,
  vencimiento, aviso, pago, observaciones). Antes, un pago recién anotado podía volver a «sin pagar» si
  en el medio corría una importación.
- Los tres relojes del motor (10 s, 30 s, 5 min) ya no vencen juntos, el buscador de Siniestros espera
  200 ms antes de pedir el listado, y los adjuntos suben de a diez por ciclo. (Los tres relojes se
  fueron enteros en la 14.0, ver «Canal en vivo».)

## Lo que viaja y lo que no (12.7)

La regla, desde la 12.7, es una sola: **lo que se ve en una computadora se tiene que ver igual en las
otras cuatro.** Lo que la 12.6 dejaba distinto en cada mostrador, y cómo se cerró:

- **Un campo sin columna en la pestaña ya no se pierde.** La subida escribía sólo los campos para los
  que la pestaña tenía columna; el resto quedaba en la PC de origen con un aviso («columna faltante»),
  y las otras lo importaban en blanco. Así fue como los siniestros aparecieron sin asegurado y sin
  fecha. Ahora la subida **agrega la columna** a la pestaña (`sincronizacion/columnas.ts`): escribe el
  encabezado en la fila de encabezados, en la primera columna vacía en todos los renglones, con un
  título que la aplicación reconoce de vuelta («NOMBRE», «FECHA», «N° SINIESTRO», «ABOGADO»…), y sigue
  en el mismo ciclo. Las otras computadoras ven que la fila de encabezados cambió y rehacen el mapeo
  antes de aplicar nada (`refrescarLayoutSiCambio`). Vale para cualquier pestaña con fila de
  encabezados propia; una BAJAS que usa los encabezados prestados de otra no gana columnas.
- **Las correcciones bajan enteras.** La bajada aplicaba, en filas ya conocidas, sólo un puñado de
  campos por pestaña (`DESTINOS` en `sincronizacion/bajada.ts`); el resto quedaba en los datos crudos
  hasta una reimportación. Ahora bajan todos los que la pantalla deja corregir: en SINIESTROS (fechas,
  asegurado, cobertura, patente, sucursal, abogado, tercero), en RIESGOS VARIOS (los diecisiete), en
  PAGOS (sucursal, mes, quién cobró), en APP RECHAZOS, y en la planilla del mes los que además describen
  la póliza o el vehículo (cobertura, prima, vigencias, marca, modelo, año…) se escriben también en
  `polizas` y `vehiculos`. El atajo que mandaba el teléfono a la ficha del cliente corre sólo en la
  planilla del mes: en un riesgo o un aviso, el teléfono es el de esa fila.
- **Las consultas y los presupuestos llegan.** APP LEADS y APP PRESUPUESTOS se escribían desde cada
  computadora pero nunca se leían de vuelta: cada PC tenía sólo los que había cargado ella. Ahora el
  importador los guarda (`guardarLead`, `guardarPresupuesto`), la bajada los mantiene al día y el ciclo
  de cinco minutos los mira. Las notas del lead viajan por APP COMENTARIOS como las observaciones de un
  siniestro (`LEAD:<_ID>`), y las opciones del presupuesto enteras en la columna OPCIONES JSON (el texto
  legible de OPCIONES queda para Google). Ojo: el número «P-0007» lo elige cada computadora mirando su
  base, así que dos presupuestos cargados a la vez en dos mostradores pueden llevar el mismo número.
- **Las tareas llegan enganchadas.** VINCULO seguía siendo texto para leer («Siniestro S-123 · Pérez»);
  la clave compartida va ahora en VINCULO ID (`SINIESTRO:<_ID>`, `POLIZA:<clave>`, `CLIENTE:<clave>`,
  `LEAD:<_ID>`, `PRESUPUESTO:<_ID>`, `RENOVACION:<clave>|<vence>`, ver `sincronizacion/vinculos.ts`), y
  con ella cada computadora engancha la tarea a su ficha. Las tareas de antes se mandan al arrancar.
- **Lo que se borra allá se borra acá.** Cuando una fila desaparece de la base, la bajada sacaba sólo
  cuotas, bajas y anexos; un siniestro, una tarea, un riesgo, un pago, un aviso, una consulta o un
  presupuesto borrado en una PC seguía en las otras como fantasma. Ahora se va con lo que cuelga de él
  (`alDesaparecerDeLaHoja` en `servicios/filas.ts`), salvo que esta computadora tenga un cambio suyo sin
  subir.
- **Una entrada fallida protege su fila.** La bajada salteaba sólo las filas con entradas pendientes;
  las dadas por perdidas («no se pudo», tras ocho intentos) no, y al apretar «Volver a intentar» el valor
  viejo pisaba en silencio el más nuevo de la otra computadora. Ahora cuentan las dos.
- **El orden también es el mismo.** Los listados desempataban por el `id` local, que es distinto en
  cada base; ahora desempatan por el `_ID` de la fila.
- **Con dos pestañas del mismo tipo** («SINIESTROS» y «SINIESTROS 2025»), todas las computadoras
  escriben en la misma: la que más renglones tiene, y a igual cantidad la primera por nombre.
- **La ficha del cliente viaja entera** (13.0.2, issue #75). El email, el domicilio, la localidad y la
  fecha de nacimiento se guardaban sólo en la computadora que los cargaba, aunque los cuatro son
  columnas de la planilla mensual. En las otras nunca aparecían, y en la propia tampoco duraban: la
  reimportación toma la planilla como verdad para los datos del cliente, así que a la primera fila
  nueva de otra computadora les devolvía el valor viejo. Ahora los ocho datos de la ficha se encolan al
  guardar (`CAMPOS_DEL_CLIENTE` en `servicios/clientes.ts`) y salen también en la fila que abre una
  póliza nueva. Y la importación **no pisa los datos de un cliente cuya fila tiene cambios sin subir**,
  que es el mismo freno (`sin_subir`) que ya protegía a la fila del mes: sin internet, lo que se acaba
  de cargar espera su turno en vez de perderse.

- **Lo que se anota en la planilla del mes llega entero** (después de la 15.4.2). La bajada escribía el
  texto de CUANDO PAGO pero no la fecha interpretada (`pago_fecha`), que es lo que la planilla mira
  para dar la fila por paga: el pago cargado en una sucursal llegaba a las otras y la fila seguía
  «Vencido». Tampoco recalculaba el día de vencimiento numérico (la alerta) ni bajaba OBS PAGO. Ahora
  la bajada deriva lo mismo que la importación y la edición (`DESTINOS.MENSUAL` en
  `sincronizacion/bajada.ts`), el pago que llega de otra computadora se ata a su fila por su `_ID`
  «PAGO:<_ID de la fila>» (`cuotaDelPago`, antes dependía de reconocer la póliza) y, una sola vez por
  base, `repararCuotasBajadasAMedias` completa lo que ya había quedado a medias. Además, una tanda que
  el servidor rechaza y se parte al medio sigue sola (antes esperaba a que alguien volviera a escribir).

Lo que sigue siendo de cada computadora, a propósito: `visto_en` de las tareas (la campana es de cada
persona), quién marcó visto o resuelto un rechazo, el seguimiento de las renovaciones (que no tiene
pestaña en la base) y la dirección del cliente **en partes** (calle, altura, provincia, código postal:
la planilla no tiene esas columnas y lo que viaja es el renglón armado con ellas).

Pruebas: `pruebas/siniestros-entre-computadoras.prueba.ts`, `pruebas/comercial-entre-computadoras.prueba.ts`
y, para la ficha del cliente, `pruebas/dos-computadoras.prueba.ts`.

## La segunda pasada: los caminos que quedaban abiertos (12.7.1)

La 12.7 cerró el agujero grande. Esta pasada revisó, uno por uno, los caminos por los que un dato
todavía podía llegar distinto a cada mostrador, o no llegar. Lo que se arregló:

**Los encabezados de la pestaña.** Un título de columna que la aplicación no reconocía dejaba el dato
afuera igual que antes, sólo que sin aviso.

- «HECHO» en una pestaña de siniestros no mapeaba a nada: el índice de sinónimos lo daba por «resuelto»,
  que en SINIESTROS no existe, y ahí se cortaba. Ahora, cuando el primer campo no corresponde a ese tipo
  de pestaña, se sigue buscando entre los demás que usan ese mismo título (`resolverCampo`).
- Con dos columnas de fecha («FECHA» y «FECHA SINIESTRO») ganaba la de más a la izquierda. Ahora hay
  preferencias **por tipo de pestaña**: en SINIESTROS gana la específica; en PAGOS y en la planilla del
  mes nada cambia (la lista de fechas del siniestro no se aplica ahí).
- Cuarenta títulos más que usa una agencia argentina y antes quedaban en blanco: «APELLIDO Y NOMBRES»,
  «DATOS DEL ASEGURADO», «PROPIETARIO», «FECHA Y HORA DEL SINIESTRO», «FEC. STRO», «FECHA DE ALTA»,
  «N° SINIESTRO COMPAÑÍA», «N° DENUNCIA»…
- La columna que la aplicación agrega a una pestaña de siniestros ya no se llama «FECHA» ni «NOMBRE»
  (ambiguo al lado de «FECHA DE CARGA»), sino **«FECHA SINIESTRO»** y **«ASEGURADO»**.
- Una pestaña titulada «STROS», «STROS 2026» o «DENUNCIAS» ahora se reconoce como de siniestros. «REGISTRO»
  y «MAESTRO» siguen siendo otra cosa.

**Los archivos adjuntos.**

- Un archivo que no terminaba de subir se quedaba primero en la fila para siempre y **frenaba a todos los
  demás**: la vuelta se cortaba al primer error de red. Ahora los que fallaron van al fondo, un corte de
  red no cuenta como intento pero tampoco frena a los que siguen, y una subida que tarda más de diez
  minutos cuenta como intento en vez de repetirse eternamente.
- Un 401, un 429 o un servidor a medio desplegar marcaban el archivo «no subió, no se vuelve a intentar»
  a los tres intentos. Ahora sólo un rechazo del archivo en sí (demasiado grande, tipo no admitido,
  dañado) es definitivo; lo demás espera y reintenta, y lo que la 12.6 dio por perdido se rescata.
- Un archivo ilegible en el disco (abierto por otro programa, antivirus, carpeta de OneDrive «sólo en la
  nube») tumbaba la vuelta entera cada diez segundos.
- Si el servidor no tiene un archivo que la ficha daba por subido, la ficha vuelve a decir «cargado en
  otra computadora» en vez de prometer algo que no está y dar error al abrirlo.
- Adjuntar y borrar sin internet dejaba una ficha fantasma en la base que nadie podía abrir. Y al borrar
  un siniestro, una póliza o una tarea, ahora también se borran sus archivos del servidor.
- Bajar un archivo grande por una conexión lenta cortaba a los noventa segundos con «error inesperado»:
  ahora tiene diez minutos y, si falla, lo dice con todas las letras.
- Nombres reservados de Windows («NUL.pdf», «con.jpg») ya no rompen la descarga en la otra computadora.

**La cola y las columnas nuevas.**

- Si dos computadoras agregaban una columna en el mismo ciclo, las dos elegían el mismo lugar y una
  escribía sus datos bajo el encabezado de la otra. Ahora, después de escribir el título, se relee la
  fila de encabezados y sólo se dan por buenas las columnas que quedaron; si otra ganó, se rehace el
  mapeo y se busca lugar de nuevo.
- Un error del servidor sobre una sola celda marcaba fallidas las doscientas entradas de la tanda. Ahora
  una tanda rechazada se parte al medio hasta aislar a la culpable, y las buenas siguen viajando.

**La importación.**

- Las cabeceras de las veinticinco pestañas se piden en **una** llamada y la grilla en tandas, en vez de
  cincuenta y una llamadas seguidas.
- Una pestaña que vuelve **vacía** (un respaldo restaurado, una pestaña recreada) ya no da de baja todo
  lo que había: se avisa y no se toca nada. Antes, en el peor caso, borraba los archivos locales de las
  cinco computadoras.
- La importación acotada ya no le roba el _ID a una pestaña que no leyó (eso disparaba importaciones en
  bucle), la automática figura como «en curso» (antes se podía largar una manual encima) y las
  reparaciones pesadas corren sólo cuando la pasada tocó algo que las necesita.

**La bajada.** Ya no trae el JSON completo de todas las filas conocidas en cada vuelta (el carril rápido
lo hacía cada 30 segundos sobre pestañas que crecen sin tope), y las consultas se preparan una vez.

**La planilla y la base.** La pregunta «¿esta cuota está paga?» se parte en dos EXISTS que usan índice en
vez de uno con OR que recorría la tabla de pagos entera por cada fila (mora, deudores y métricas). Cambiar
el DNI desde la planilla ahora recalcula el documento normalizado y la clave del cliente, así el buscador
lo encuentra y la próxima importación no lo duplica. Y una corrección se encola contra la pestaña **real**
de esa fila: con dos pestañas de siniestros, la corrección ya no se pierde.

**El servidor de la agencia.** Escribir una tanda hacía dos consultas por celda dentro de una transacción
de cinco segundos: con doscientas filas de quince campos, la transacción expiraba y la tanda entera
volvía como fallida. Ahora se agrupa por renglón (una lectura y una escritura por fila) y las
transacciones que traban una pestaña tienen un minuto.

Pruebas nuevas: `pruebas/encabezados-siniestros.prueba.ts`, más las que se agregaron en
`sincronizacion`, `importador`, `correcciones`, `adjuntos`, `cartera` y `cobranzas`.

## Mensajería interna (12.8)

El chat entre los usuarios de la agencia, adentro del programa. Hasta la 12.7, para avisarle algo a la
otra sucursal había que llamar por teléfono o escribir por WhatsApp desde el celular personal: lo que
se dijo no quedaba en ningún lado, el que atiende al día siguiente no lo puede buscar, y si esa persona
deja la agencia se lleva la conversación con ella. Ahora los mensajes son de la agencia.

**Dónde vive todo.** En la base PostgreSQL del VPS, con sus propias tablas y su propio endpoint
(`/api/dmg/mensajes`), NO en la grilla del GENERAL DE CLIENTES. La grilla es una planilla y sirve muy
bien para lo que es una planilla; un chat necesita tres cosas que una planilla no da: orden estable,
acuse **por destinatario** y una consulta barata de «qué me falta recibir». Cada computadora guarda
además un espejo local en SQLite (migraciones 25 y 26), para poder leer sin internet y para que un mensaje
escrito con la conexión caída tenga dónde esperar.

**Cómo llega en el momento.** Desde la 14.0 lo avisa el canal en vivo: cuando hay algo para esta
persona el servidor manda `{t:'mensajes'}` —una señal, sin el mensaje adentro— y el «cartero»
(`src/main/mensajeria/cartero.ts`) pide las novedades por HTTP como siempre, ahora con `espera: 0`
(`GET /api/dmg/mensajes/novedades`). Los datos no cambiaron de camino; lo que se fue es la espera.

Hasta la 13.x el cartero tenía su propio long-poll: dejaba el pedido abierto hasta 25 segundos y el
servidor contestaba apenas aparecía algo. Funcionaba, pero eran dos pedidos colgados las ocho horas del
día por computadora (éste y el del vigía de la grilla) y dos mecanismos distintos para la misma idea.
El cartero sigue arrancando cuando alguien ingresa y parando cuando cierra sesión o se cierra el
programa; lo que despacha hacia afuera (los acuses y la cola de salida) sale por evento, igual que la
cola de la grilla.

**Las dos confirmaciones.** Cada mensaje deja una fila por destinatario en `dmg_mensaje_estados`, y esa
fila es a la vez el acuse y la cola de reparto:

| En la burbuja | Qué pasó |
| --- | --- |
| reloj | Todavía no salió de esta computadora: no hay internet, o falta que suban sus archivos |
| ✓ | El servidor lo tiene |
| ✓✓ | La computadora del destinatario lo bajó y lo guardó — **confirmación de llegada** |
| ✓✓ en color | El destinatario abrió la conversación con el mensaje a la vista — **confirmación de lectura** |

En un grupo vale el que MENOS avanzó: el doble tilde en color quiere decir «lo vieron todos». Pasando
el mouse por encima aparece el detalle, persona por persona y con la hora.

Mientras `entregado_en` sea NULL, el mensaje le sigue apareciendo pendiente a esa persona. Por eso el
reparto **no usa un contador global**: dos envíos simultáneos toman los números 5 y 6 y el 6 puede
confirmarse antes que el 5, y un lector que avanzara por ese número se saltearía el 5 para siempre.
Con el acuse explícito, una computadora que se apagó antes de guardar el mensaje lo vuelve a recibir
cuando arranca.

**UTF-16 y emojis.** Contar y recortar texto vive en `src/shared/texto.ts` y recorre **puntos de
código** (`Array.from`), nunca `.length` ni `.slice()`. Casi todo emoji ocupa dos unidades UTF-16 (un
par sustituto) y varios —👨‍👩‍👧, 👍🏽, ❤️— son secuencias de varios puntos unidas por modificadores o por
ZWJ: un tope aplicado con `.length` cuenta el doble en un mensaje de emojis, y un recorte por posición
puede partir el par al medio y dejar guardado un carácter que ya no es nada, cosa que se ve recién en
la computadora del otro. El cuerpo es `TEXT` en Postgres (UTF-8: cualquier punto de código) y en
SQLite, sin ningún `varchar(n)` que pueda cortar nada. La caja de escribir acepta cualquier carácter
venga de donde venga; el cajón de emojis (`pantallas/mensajes/emojis.ts`) es una lista propia con
buscador en castellano, porque la CSP no deja bajar una biblioteca de un CDN.

**Los archivos.** Se puede mandar cualquier cosa: fotos, GIF, videos, audios, PDF, planillas. Se
arrastran sobre la caja, se pegan con Ctrl+V (las capturas) o se eligen con el clip. Reusan **la misma
tubería que los adjuntos de pólizas, siniestros y tareas** (`servicios/adjuntos.ts`): la misma tabla
—`mensaje_adjuntos` copia columna por columna a `poliza_adjuntos`—, la misma subida al VPS con esperas
crecientes, la misma bajada la primera vez que alguien los abre y la misma verificación al arrancar. La
única diferencia es que un mensaje **no tiene fila en la planilla**: su ficha viaja adentro del propio
mensaje, por Postgres, y no por APP ADJUNTOS.

Dos cosas a propósito:

- **Un mensaje con archivos sale recién cuando los archivos están arriba.** Mientras tanto se ve con
  el reloj. Si saliera antes, del otro lado aparecería una burbuja con una foto que todavía no se
  puede abrir, y habría que inventar un segundo camino para avisarle cuando llegara.
- **Los GIF, los videos y los audios NO se recomprimen.** Las fotos sí (lado largo 2560 px, JPEG al
  86 %, igual que en el resto del programa): un GIF achicado deja de moverse. En la burbuja, la foto y
  el GIF se ven adentro —el GIF se pide entero, porque su miniatura es un JPEG del primer cuadro y se
  vería quieto—; el video, el audio y los documentos se abren con el programa del sistema, porque un
  mp4 de 40 MB en base64 son 53 MB de texto cruzando el puente con la ventana congelada.

**El sonido.** Cuando llega un mensaje suena **la campana**, el mismo aviso que las notificaciones
normales del programa, más la notificación de Windows y el parpadeo del ícono en la barra de tareas.
Quién decide que suene es `useAvisoNuevo`, el mismo de las tareas: compara los IDENTIFICADORES de lo
que no leíste y no la cantidad, y la primera consulta del día no suena nunca (al abrir el programa hay
mensajes sin leer y ninguno es una novedad). Que se mueva un tilde no hace sonar nada: un chat que
suena cada vez que el otro lee algo es un chat que se termina silenciando.

**El zumbido.** El de Messenger: el botón del altavoz, al lado del cajón de emojis, hace que del otro
lado **suene fuerte y se mueva la ventana**. Es para lo que siempre fue: «mirá esto ahora», cuando el
mensaje ya está escrito y hace veinte minutos que nadie contesta.

Cinco decisiones que lo hacen usable y no una broma pesada:

- **No pasa por la cola.** Es lo único de la mensajería que habla con el servidor en el momento
  (`zumbar()` en `servicios/mensajeria.ts`). Sin conexión no se manda y lo dice; un mensaje escrito, en
  cambio, sigue esperando en la cola como siempre. Un zumbido que sale media hora después sacude una
  ventana por algo que ya pasó.
- **Uno cada diez segundos**, por conversación y por persona. El tope está en los tres lados —el botón
  se apaga y hace la cuenta regresiva, el servicio lo verifica y el servidor lo vuelve a verificar—, y
  el que manda es el del servidor: un botón deshabilitado no frena a nadie que insista.
- **Sacude, pero no rompe nada.** No hay ninguna API de «sacudir»: `sacudirLaVentana()`
  (`servicios/avisos.ts`) mueve la ventana a mano doce pasos de 45 ms con la amplitud bajando, y la
  devuelve EXACTAMENTE a donde estaba (la posición se guarda antes de empezar, no se calcula al final).
  No toca una ventana maximizada ni en pantalla completa —moverla la sacaría de ese estado—, ni una
  minimizada —no se ve; para eso está el parpadeo del ícono—, ni una que ya se está sacudiendo.
- **Suena distinto que la campana** (`sonidos/zumbido.wav`: un zumbido descendente de 0,6 s), un
  escalón más fuerte que el resto de los avisos, porque es lo único que interrumpe a propósito. Sigue
  respetando el volumen y el interruptor de silencio de esa computadora: el botón sirve para llamar la
  atención de alguien, no para saltearle las preferencias.
- **Queda escrito.** Es una fila más en `dmg_mensajes` con `tipo = 'ZUMBIDO'`, con sus dos acuses, en
  el hilo de los dos (un renglón centrado, no una burbuja) y en el registro del superadministrador, que
  lo muestra como «Zumbido» y no como una fila en blanco. En un mes, «me zumbaste tres veces» se puede
  mirar en vez de discutir.

El reparto de tareas entre los procesos es el de siempre: **mover la ventana** lo hace el proceso
principal, que es el único que puede, y **el sonido** lo hace el renderer
(`componentes/AvisoDeZumbido.tsx`), que es donde viven el volumen y el silencio. Los dos arrancan con
el mismo evento (`mensajes:zumbido`).

**El registro del superadministrador.** **Administración → Registro de mensajes**: todos los mensajes
de todas las conversaciones, incluidas aquellas en las que el superadministrador no está, con buscador
por persona, por texto y por fechas. Los mensajes borrados aparecen con su **texto original** y la
marca de quién los borró: borrar un mensaje lo saca de la conversación de la gente y lo deja en el
registro, porque si borrara de verdad el registro no serviría para lo único que sirve. El corte por rol
está en tres lugares —la pestaña no se dibuja, el manejador de IPC pide el rol y el servidor lo vuelve
a pedir—: un dato que llega al renderer ya está afuera, y esconder un botón no protege nada.

**Permisos.** «Mensajes» es un área más de **Administración → Permisos**: con «Sólo ver» una persona
lee lo que le mandan y no puede contestar, y con «Sin acceso» el módulo no le aparece. El registro no
se configura: es siempre y sólo del superadministrador.

**Lo que necesita conexión y lo que no.** Abrir una conversación NUEVA la necesita; mandar en una que
ya existe, no. La conversación directa entre dos personas es una sola en toda la agencia y quien decide
cuál es, es el servidor (índice único sobre `clave_directa`, las dos claves de usuario ordenadas):
dejar que dos computadoras sin internet la creen cada una por su lado sería fabricar el problema de las
dos conversaciones paralelas para después tener que resolverlo.

**Quién es quién.** La identidad que viaja es el **usuario de ingreso en minúscula**, no el `id` de la
tabla `usuarios` (que es local a cada computadora) ni el `remoto_id`: el servidor no tiene forma de
traducir ese número, porque la lista de usuarios vive cifrada en `dmg_usuarios` y el VPS no la abre.
Con el usuario, el registro se lee solo («ana → beto») sin desencriptar nada. Igual que en Redes
sociales, la identidad viaja **declarada** en cada pedido: el puente entero se autentica con un token
compartido por las cinco computadoras, así que el token dice «esta es una PC de la agencia» y el actor
dice «y la está usando Ana». Es el mismo modelo de confianza que ya tiene todo el puente (ver «Qué NO
protege esto»): esto ordena el trabajo de la agencia, no defiende los mensajes de alguien que se ponga
a escribir pedidos a mano con el token en la mano.

Código: `src/main/servicios/mensajeria.ts` (el servicio), `src/main/mensajeria/puente.ts` (el cliente),
`src/main/mensajeria/cartero.ts` (el que despacha y trae, avisado por el canal), `src/renderer/pantallas/mensajes/` (la pantalla),
`src/renderer/componentes/CampanaDeMensajes.tsx` (la campana y el sonido),
`src/renderer/componentes/AvisoDeZumbido.tsx` con `src/main/servicios/avisos.ts` (el zumbido) y
`server/src/modules/dmg/mensajes.service.ts` del repositorio web. Pruebas:
`pruebas/mensajeria.prueba.ts` (dos computadoras contra el servidor simulado) y
`server/src/modules/dmg/mensajes.service.test.ts`.

### Reacciones (14.0)

Como en WhatsApp: pasando el mouse por cualquier mensaje —propio o ajeno— aparece «Reaccionar», con
seis emojis a mano (👍 🙏 😂 ❤️ 😮 ⚠️) y un «+» que abre el cajón completo, el mismo buscador en
castellano de la caja de escribir. Lo que queda es una pastilla debajo de la burbuja con el emoji y la
cuenta, resaltada si la propia está adentro y con los nombres en el globito. La cuenta se muestra
siempre, también cuando es uno: en un grupo de cinco, saber que reaccionó una sola persona es
justamente el dato.

- **Una reacción por persona y por mensaje.** La tabla tiene la clave primaria en (mensaje, persona),
  así que no hay dónde guardar una segunda. De ahí sale **el interruptor**: tocar el emoji que ya
  estaba la saca, tocar otro la reemplaza, y tocar la pastilla propia es la forma corta de sacarla.
  Quien decide es el servidor —la pantalla manda el emoji o `null` y aplica lo que vuelve—, y lo que
  vuelve y lo que se difunde es la lista **completa** del mensaje, no el cambio: dos personas
  reaccionando en el mismo instante no dejan a nadie con la cuenta a medias. A un mensaje borrado no se
  le puede reaccionar, y a uno que todavía no salió de esta computadora tampoco: no tiene id del
  servidor con el que nombrarlo.
- **No pasa por la cola.** Es lo mismo que el zumbido: habla con el servidor en el momento
  (`reaccionarA` en `servicios/mensajeria.ts`) y sin conexión no se manda y lo dice. Una reacción que
  saliera de la cola veinte minutos después llegaría a una conversación que ya siguió de largo; y sobre
  todo, la cola es para lo que se **escribió**, mientras que una reacción es un tilde sobre algo de
  otro. Un mensaje escrito, en cambio, sigue esperando en la cola como siempre.
- **No suena ni mueve la conversación.** El aviso a la pantalla es `mensajes:cambiaron` y no
  `mensajes:llegaron`: el hilo se redibuja sin campana, sin notificación de Windows, sin saltar arriba
  de la lista y sin contar como «sin leer». Es la misma decisión que con los tildes: un chat que suena
  cada vez que alguien pone un pulgar es un chat que se termina silenciando.
- **Viaja por el canal y no por el cartero**, por lo mismo. El servidor difunde `{t:'reaccion'}` a los
  participantes (`PUT /api/dmg/mensajes/:id/reaccion`) y cada computadora la guarda en
  `mensaje_reacciones` (migración 29), la misma tabla que llena el mensaje cuando lo baja con sus
  reacciones adentro. Si el aviso le llega a alguien que todavía no bajó ese mensaje, se descarta sin
  ruido: cuando lo baje va a venir con ellas. En el registro del superadministrador hay una columna
  «Reacciones» con el emoji y la cuenta.
- **El emoji se mide en puntos de código** (tope 16, que alcanza para 👨‍👩‍👧 y para 👍🏽), por lo mismo que
  el cuerpo de los mensajes: ver «UTF-16 y emojis», más arriba.

Código: `src/main/servicios/mensajeria.ts` y `src/main/vivo/reacciones.ts` (el buzón del canal),
`src/renderer/pantallas/mensajes/Burbuja.tsx` (la barra y las pastillas). Pruebas:
`pruebas/mensajeria.prueba.ts` (el interruptor) y `pruebas/vivo.prueba.ts` (uno reacciona, el otro lo
ve).

### Llamadas de voz (14.0)

Llamadas **de a dos**, desde la conversación directa: el botón «Llamar» del encabezado, que en un grupo
no aparece. Del otro lado suena, salta la notificación de Windows y parpadea el ícono en la barra de
tareas, igual que un zumbido: una llamada que suena treinta segundos y nadie ve es una llamada perdida.
Nadie atiende en 45 segundos y se corta sola, de los dos lados.

- **El audio va derecho de una computadora a la otra.** Es WebRTC punto a punto: el servidor sólo las
  **presenta** —reenvía la señalización, `invitar`, `timbrar`, `aceptar`, `sdp`, `ice`, `colgar`— y la
  voz no pasa nunca por el VPS. Dos computadoras de la misma sucursal se escuchan por la red de la
  oficina sin salir a internet, y la conversación no se corta porque el servidor tenga un mal momento.
- **El TURN del VPS es la muleta, y se usa sólo cuando hace falta.** El saludo del canal trae la
  configuración ICE (es lo único de una llamada que la computadora no puede averiguar sola): primero se
  intenta la conexión directa, con un STUN público para que cada punta se entere de con qué dirección
  la ve el mundo; cuando el router de una sucursal no deja armar esa conexión —el caso de siempre en
  redes de oficina—, el audio pasa por el **coturn** del VPS, que lo único que hace es reenviar los
  paquetes de una punta a la otra. Las credenciales del TURN son temporales (vencen a las doce horas) y
  se renuevan solas en el saludo siguiente, así que una llamada larga no se queda sin muleta a mitad de
  camino. Si el VPS no tiene el secreto del TURN configurado, el saludo trae sólo STUN y quedan
  andando nada más las llamadas que se pueden armar directo.
- **QUÉ pasa lo decide el proceso principal** (`src/main/vivo/llamadas.ts`): una sola llamada por
  computadora —el teléfono de la agencia tampoco atiende dos juntas—, el corte por falta de respuesta y
  el «ocupado» automático para la segunda que entre. **SONAR lo hace la ventana**
  (`src/renderer/contexto/Llamada.tsx`): ahí viven la `RTCPeerConnection`, el micrófono y el `<audio>`
  con la voz de la otra punta. El renderer nunca abre sockets: el canal es uno solo y es del main.
- **El micrófono se pide recién al atender**, de los dos lados: nadie quiere el foquito de grabación
  encendido durante un timbre que no contesta nadie. Electron concede `media` de audio y sólo a la
  ventana de la aplicación; todo lo demás se niega. Si el micrófono no está —negado en Windows, la
  ficha desenchufada—, la llamada se corta en el acto y la barra dice por qué: una llamada en la que
  uno de los dos no puede hablar es peor que ninguna.
- **Si se cae el canal en el medio de una llamada** hay dos casos. Si todavía estaba **sonando**, se
  corta ahí mismo: sin canal no puede llegar ni el «atendí» ni la oferta, así que esa llamada no va a
  existir nunca. Si ya se estaba **hablando**, el audio **sigue** —va punto a punto y no depende del
  VPS— y se aguantan quince segundos a que la señalización vuelva; el parpadeo de wifi que se arregla
  antes de que el servidor note el cierre no llega siquiera a enterarse. Pero si el socket llegó a
  cerrarse, la llamada no se retoma: el servidor la cierra, libera el «ocupado» y le manda
  `colgar {desconexion}` a la otra punta, que tira abajo su audio ahí mismo. La reconexión trae una
  conexión nueva y el saludo no dice una palabra de llamadas, así que del otro lado ya no hay nadie:
  esta computadora corta también, en vez de quedarse con la barra verde y el cronómetro corriendo,
  hablándole sola a un silencio y rechazando por «ocupado» todo lo que entre. Cuando la llamada se
  cierra sola —ocupado, rechazada, sin respuesta, desconexión— la barra lo dice unos segundos: sin eso
  las cuatro se ven igual y la persona vuelve a apretar «Llamar».
- **Queda escrito en el hilo.** Cuando termina, el **servidor** —el único que vio los dos lados—
  escribe en la conversación un mensaje con `tipo = 'LLAMADA'` («Llamada de voz · 3:12», «Llamada
  perdida») que llega por el camino normal de la mensajería, con sus acuses, su espejo local y su lugar
  en el registro del superadministrador; el VPS la guarda además en su propia tabla (`dmg_llamadas`),
  con la hora de inicio, la de atención, la de fin y el motivo. En la pantalla es un renglón centrado
  y chico, como el zumbido: no es algo que se dijo, es algo que se hizo. La pantalla muestra ese texto
  tal cual y no lo interpreta, así que un motivo nuevo del servidor aparece solo. En un mes, «te llamé
  tres veces» se puede mirar en vez de discutir.

Código: `src/main/vivo/llamadas.ts` (la máquina de estados), `src/renderer/contexto/Llamada.tsx` (el
audio), `src/renderer/componentes/AvisoDeLlamadaEntrante.tsx` y `BarraDeLlamada.tsx` (lo que se ve),
`src/renderer/pantallas/mensajes/Mensajes.tsx` (el botón) y `Burbuja.tsx` (el renglón). Pruebas:
`pruebas/vivo.prueba.ts` (el relay completo contra el simulador: timbrar, atender, colgar con el
renglón que queda, el timbre que nadie contesta y el cable cortado) y
`pruebas/colaboracion-en-vivo.prueba.ts` (lo que decide esta computadora sola: una sola llamada por
vez, el canal caído que NO corta el audio en el acto y la que no sobrevive a la reconexión). El
**audio** de verdad no se prueba en el banco: eso va en el humo manual, con dos máquinas y auriculares.

## Integración continua

`.github/workflows/pruebas.yml` corre `npm run typecheck` y `npm run prueba` en cada push y en cada pull
request, en Linux (el banco de pruebas no toca Electron ni el instalador). `publicar.yml` sigue corriendo
el banco antes de armar el instalador con cada tag `v*`. Los tres workflows de la beta (`publicar-beta.yml`,
`promover-beta.yml`, `sincronizar-beta.yml`) están explicados en «Versión beta».

## Permisos por rol (Administración → Permisos)

Los tres roles siguen siendo los mismos (EMPLEADO, ADMIN, SUPER_ADMIN), pero ahora **qué ve y qué toca
cada uno se configura**, módulo por módulo, desde **Administración → Permisos** (sólo SUPER_ADMIN).

- Una fila por módulo (el permiso es por módulo; las sub-entradas de Cartera usan el de su área, ver «Cartera», y las de Cobranzas el de Cobranzas;
  13: Cartera, Clientes, Leads, Presupuestos, Pólizas, Renovaciones, Siniestros,
  Cobranzas, Métricas, Reportes, Marketing, Tareas y Administración) y una columna por rol configurable
  (ADMIN y EMPLEADO). Cada cruce vale **`ninguno`** (el módulo no aparece en la barra lateral y sus
  llamados se rechazan), **`ver`** (se abre y se consulta, pero los botones que cambian algo quedan
  apagados) o **`editar`** (como siempre).
- **El SUPER_ADMIN no está en la matriz**: siempre tiene todo. Si pudiera sacarse permisos a sí mismo,
  la agencia se quedaría sin nadie que pueda devolvérselos.
- **Inicio y «Acerca de» no se configuran**: Inicio es la pantalla que queda cuando alguien no tiene
  ningún módulo, y «Acerca de» tiene la versión y el estado del acceso, que es lo primero que se
  pregunta cuando algo falla.
- **La matriz sólo restringe.** Todo lo que ya pedía rol lo sigue pidiendo: cerrar el mes, deshacer una
  baja, ver las comisiones, borrar un documento de un siniestro o de una tarea, cargar la matriz de
  coberturas, tocar las plantillas de Marketing y administrar usuarios siguen siendo de ADMIN o
  SUPER_ADMIN aunque a un empleado se le dé «ver y editar» en ese módulo.
- **Los valores por defecto son exactamente lo que hacía el programa antes**: ADMIN en `editar` en todo
  y EMPLEADO en `editar` en todo menos Administración, que arranca en `ninguno`. Una agencia que no
  entre nunca a esta pantalla no nota ninguna diferencia.

### Dónde vive la matriz

Va en el mismo **`usuarios.json` de GitHub** que los usuarios (campo `permisos`), porque tiene que valer
igual en todas las computadoras: se configura una vez y el resto la toma la próxima vez que lee el
archivo (la revalidación de la sesión, cada 15 minutos, o el ingreso siguiente). Se escribe por el mismo
camino que cualquier otro cambio de usuarios —lectura, aplicación y escritura con el candado del `sha`—
y cada cambio queda además en el `historial` local con quién lo hizo y qué cambió.

Cada lectura del archivo deja una copia en la tabla `configuracion` (`permisos_roles`). Esa copia es la
que rige cuando todavía no se pudo leer GitHub: al arrancar sin internet o al ingresar con la credencial
guardada, valen los permisos del último ingreso con conexión. Sin base compartida (desarrollo, o antes
de subir los usuarios) la copia local es la fuente de verdad, y sube con los usuarios al inicializar la
base compartida.

Código: `src/shared/permisos.ts` (áreas, niveles y valores por defecto; puro y compartido),
`src/main/servicios/permisos.ts` (qué rige ahora, `exigirVista`/`exigirEdicion` y el guardado),
`src/main/servicios/copiaDePermisos.ts` (la copia en `configuracion`) y
`src/renderer/contexto/Permisos.tsx` (lo que usa la interfaz para mostrar u ocultar).

### Roles propios y autorizaciones puntuales

- **Roles propios.** Además de ADMIN y EMPLEADO la agencia crea los que quiera (Permisos → «Nuevo rol»). Un rol
  propio tiene nombre, una `base` (ADMIN o EMPLEADO, fija) y su propia fila de niveles. La `base` es el `rol`
  que se guarda en el usuario: de ella salen todos los controles que **no** son la matriz (cerrar el mes,
  comisiones, sucursal propia). La asignación usuario → rol propio vive en `permisos.asignaciones` del mismo
  `usuarios.json` (no en el registro del usuario, que está en cuatro lugares) y se edita desde Usuarios.
  `resolverGuardado` (shared) impide pisar asignaciones con una pantalla vieja y borrar un rol con gente.
- **Niveles.** `Permitido` (lectura y escritura), `Solo lectura` y `Sin permiso` (`editar`/`ver`/`ninguno`).
- **Autorizaciones puntuales** (`shared/autorizaciones.ts`, `servicios/autorizaciones.ts`). Cada rol tiene
  `opciones.puedeSolicitar` y `opciones.puedeResolver`. Los pedidos y su resolución (con mensaje, vencimiento y
  «visto») viven en `autorizaciones` del `usuarios.json`; sin base compartida, en `configuracion`
  (`autorizaciones_puntuales`). La concesión vigente se **suma** al nivel del rol en `nivelEfectivo`
  (`servicios/permisos.ts`): nunca resta, y quien resuelve no puede dar más de lo que él tiene. La campana
  (`CampanaDeAutorizaciones.tsx`) consulta cada minuto, porque la base de usuarios no tiene canal en vivo.
  Lo resuelto hace más de 30 días se poda al escribir.

> **Al actualizar las PCs:** el formato del archivo sigue siendo el 1 a propósito, así una versión
> anterior del programa lo sigue leyendo. Lo que una versión anterior **no** puede es conservar el campo
> `permisos` cuando escribe: si una PC sin actualizar da de alta o edita un usuario, la matriz vuelve a
> los valores por defecto y hay que volver a guardarla desde una PC al día. Con la actualización
> automática de la Fase 10 esto dura horas, pero conviene tenerlo presente el día que se publica.

### Quién controla qué

El renderer **no decide permisos**: sólo evita ofrecer botones que van a fallar. Cada canal IPC vuelve a
pedirlos en `src/main/ipc.ts` (`exigirVista('cartera')`, `exigirEdicion('siniestros')`…). Los canales que
alimentan a más de un módulo admiten el permiso de cualquiera de ellos, porque las pantallas se cruzan:
el formulario de póliza busca clientes, la ficha del cliente cobra una cuota de la planilla y la
rendición de Imputados se mira desde Cartera y desde Cobranzas.

### Probarlo

```bash
npm run prueba                      # pruebas/permisos.prueba.ts: valores por defecto, recortes,
                                    # copia local, matriz compartida y compatibilidad hacia atrás
npm run sembrar -- "C:\dm-humo"     # carpeta con datos y una empleada («lucia», misma clave inicial)
npm run humo:permisos -- "C:\dm-humo"
```

El humo de permisos hace el recorrido completo: el superadministrador deja al empleado con Cartera en
«sólo ver» y Marketing y Clientes en «sin acceso», entra la empleada y se comprueba que esos módulos
desaparecieron de la barra, que la planilla abre en sólo lectura con las acciones apagadas y sin «Cerrar
mes», que Administración sigue abriendo con «Acerca de», y que el proceso principal rechaza igual la
edición y el acceso aunque se llame al canal a mano (incluida el alta de clientes, que no se cuela por el
permiso de Leads). Después asciende a esa usuaria a ADMIN con Administración en «sólo ver» y comprueba
que las secciones del módulo se ven con los campos apagados. Al final deja los permisos y el rol como
estaban, aunque algún paso haya fallado.

## Compañías (las cinco listas del mostrador)

Un módulo nuevo en la barra lateral, con las cinco cosas que hoy viven en un cuaderno, en una captura de
WhatsApp o en la cabeza del que atiende hace diez años. **No es el catálogo de compañías de
Administración**: aquél guarda los días de cobertura financiera y la comisión, que son cosas de la
agencia. Esto es lo que ofrece cada compañía, y lo mira todo el equipo que atiende.

| Pestaña | Qué contesta |
| --- | --- |
| **Organizadores** | A quién hay que escribirle para pedir precio, en el orden en que se le escribe. |
| **Precios** | Cuánto sale cada cobertura en cada compañía, con la más barata arriba. |
| **Antigüedad** | Se pone el año del vehículo y sale, compañía por compañía, qué le pueden vender. |
| **Grúas** | Cuántos kilómetros de remolque da cada compañía en cada cobertura. |
| **Cobertura** | Qué ampara cada cobertura y qué deja afuera, cláusula por cláusula. |

### Cuatro se cargan a mano y la quinta se calcula

**Antigüedad no tiene datos propios**: lee la matriz de `Cartera → Reglas de cobertura`, que es la misma
que avisa al emitir una póliza. Es a propósito. Si esta pantalla tuviera su propia lista habría dos
respuestas distintas para la misma pregunta, y la que frena una emisión sería la otra. Lo que hace es
leerla al revés: allá se pregunta «¿esta compañía me toma este auto?» con la compañía ya elegida, acá
«¿quién me toma este auto?» con el auto adelante, que es lo que se pregunta el que está cotizando.

Cuando una compañía trabaja en la cartera y no tiene ninguna regla cargada, la pantalla **la nombra
aparte** en vez de dejarla en silencio: que no aparezca no quiere decir que no tome el vehículo, quiere
decir que nadie cargó todavía hasta qué modelo lo toma. Es la diferencia entre «no» y «no sé», y
confundirlas hace perder una venta.

Las otras cuatro (organizadores, precios, grúas y cláusulas) **las carga el superadministrador**, igual
que la matriz de coberturas y por el mismo motivo: son la referencia contra la que se cotiza, y una
lista de precios que cualquiera puede tocar deja de ser una referencia. El resto del equipo las
consulta, y la pantalla lo dice en lugar de aparentar que está rota.

### Tres distinciones que la pantalla se toma en serio

- **Ilimitada no es sin cargar.** Una celda de grúa que dice «ilimitada» es una compañía que no pone
  tope; una que dice «sin cargar» es una pregunta que nadie hizo todavía. Prometer un remolque que no
  existe es peor que decir «dejame que averiguo».
- **Un precio sin fecha es un precio que no sirve.** La columna «Rige desde» es la más importante de
  Precios: un importe de hace cuatro meses se lee igual que uno de hoy. A los sesenta días la fila se
  marca sola, y la que no tiene fecha también.
- **Lo que no ampara está en la misma lista.** «Terceros completo no cubre el granizo» dicho en el
  momento evita un siniestro rechazado seis meses después, así que las exclusiones se cargan al lado de
  las coberturas y no en otro lado.

### Cómo llegan a las otras computadoras

Estas cuatro listas **no tienen pestaña en la planilla** donde escribirse (la que se le parece,
COBERTURA, es un cuadro de resumen con celdas combinadas), así que no viajan con la sincronización de
todos los días. Viajan por el **puente de ajustes del VPS**, el mismo por el que ya viajan la
conexión con Google y la app de Meta: el superadministrador toca «Publicar para todas» y el resto de
las computadoras las adopta sola al arrancar. La barra de arriba del módulo dice en qué estado está.

La adopción del arranque **no pisa lo que se cargó acá y todavía no se publicó**. Sin esa regla, los
precios cargados una noche desaparecían a la mañana siguiente sin que nadie los hubiera borrado. Cuando
las dos puntas difieren, la barra lo dice y la decisión es de una persona: publicar lo de acá, o traer
lo de allá.

### Probarlo

```bash
npm run prueba   # pruebas/referencias.prueba.ts
```

Cubre el orden de los organizadores y sus flechas; que el precio se acepte con coma o con punto y que
el cero se rechace; que no haya dos filas para la misma compañía y cobertura aunque se escriban
distinto; que la grúa vacía sea ilimitada; que la consulta de antigüedad separe lo que se le vende a
ese modelo de lo que no y nombre aparte a las compañías sin reglas; que la huella con la que las
computadoras se comparan no cambie si no cambian los datos; que adoptar reemplace y no mezcle; que una
fila rota de lo publicado se saltee sola en vez de llevarse puesta la adopción entera; y que lo cargado
y no publicado cuente como pendiente.

## Eliminar registros

Hasta acá el programa no borraba nada. Se daba de baja, se deshacía, se ponía vigente, se corregía: todo
reversible, y todo con el historial detrás. Pero un cliente cargado dos veces, un aviso de rechazo mandado
por error o una fila de la planilla que nunca tendría que haber existido no se arreglan dando de baja —dar
de baja es un hecho del negocio, no un botón de deshacer— y quedaban ahí para siempre.

Ahora hay un **botón rojo con una papelera** que borra un registro de la base de verdad.

### Quién puede borrar qué (12.5)

**El cliente lo borran los tres roles.** Lo pidió la agencia y el caso es el de todos los días: el alta
cargada dos veces, el DNI mal tipeado que creó una persona que no existe, la consulta que se cargó como
cliente. Antes había que esperar al superadministrador para sacar una fila que nadie quería, y mientras
tanto esa fila seguía apareciendo en la planilla, en la mora y en los avisos de WhatsApp.

**Todo lo demás sigue siendo del `SUPER_ADMIN`, sin excepción.** Una póliza, una baja o una fila de la
planilla son piezas de la cartera: se dan de baja, se deshacen, se ponen vigentes o se corrigen, y todo
eso un ADMIN ya lo tiene.

Además del rol hace falta poder **editar** el módulo de donde sale el registro (`AREA_ELIMINABLE` en
`src/shared/eliminacion.ts`): a quien tiene Clientes en «sólo ver» no se le abre la papelera de un
cliente. Para el superadministrador esto no cambia nada, porque tiene «editar» en todo.

Sigue **sin ser un permiso configurable**, igual que `veLosNumerosDeLaAgencia`: la lista está escrita en
el código, tipo por tipo, y no hay pantalla que la encienda. Si se pudiera encender desde una pantalla,
alcanzaría con que alguien se distraiga una vez.

### Qué se puede borrar y dónde está el botón

| Tipo | Quién | Dónde | Qué se lleva puesto |
| --- | --- | --- | --- |
| `cliente` | Los tres roles | Clientes → ficha, arriba a la derecha | Vehículos, pólizas, cuotas de todos los meses, pagos, bajas, siniestros con sus documentos, notas, tareas, presupuestos, riesgos varios, AMP y avisos de rechazo |
| `poliza` | Sólo `SUPER_ADMIN` | Pólizas → Editar póliza | Sus cuotas, pagos, bajas, siniestros, AMP, avisos de rechazo, tareas y el seguimiento de renovación |
| `cuota` | Sólo `SUPER_ADMIN` | Cartera → Planilla del mes, panel de la derecha | Los pagos hechos contra esa fila, su baja y su aviso de rechazo |
| `baja` | Sólo `SUPER_ADMIN` | Cartera → Bajas, en la fila y en el panel | Nada más que la baja |
| `rechazo` | Sólo `SUPER_ADMIN` | Cartera → Rechazos, en la fila | Nada más que el aviso |
| `lead` | Sólo `SUPER_ADMIN` | Leads → ficha | Sus notas y sus tareas |
| `presupuesto` | Sólo `SUPER_ADMIN` | Presupuestos → ficha | **Todas** sus versiones, sus opciones y sus tareas |
| `siniestro` | Sólo `SUPER_ADMIN` | Siniestros → ficha | Sus observaciones, sus documentos adjuntos y sus tareas |
| `riesgo` | Sólo `SUPER_ADMIN` | Cartera → Riesgos varios, en la fila | Nada más que el riesgo |
| `amp` | Sólo `SUPER_ADMIN` | Cartera → AMP, en la fila | Nada más que la ampliación |
| `tarea` | Sólo `SUPER_ADMIN` | Tareas → ficha | Sus comentarios y sus adjuntos |

Para quien no puede borrar ese tipo el botón **no se dibuja**: no aparece apagado ni con un cartel de
«no tenés permiso», directamente no está (`BotonEliminar` devuelve `null`). Un botón que no se puede
tocar sólo sirve para que alguien lo intente. El proceso principal lo vuelve a controlar igual, dos
veces: `exigirBorrado` en `ipc.ts` (rol + permiso del módulo) y `exigirRolQuePuedaBorrar` en el servicio,
al lado de lo que borra.

### Los cinco segundos

El cartel de confirmación no es un «¿Estás seguro?». Antes de abrirlo se le pregunta al proceso principal
qué se lleva puesto el borrado y se muestra contado —«3 pólizas, 42 cuotas del mes, 12 pagos»—, con los
renglones que se sacan de la hoja de Google, los archivos que se borran del disco y las advertencias que
correspondan a ese tipo. El botón de confirmar arranca apagado y se enciende **a los cinco segundos**, con
la cuenta a la vista (`SEGUNDOS_PARA_CONFIRMAR`). Es el rato que separa «me equivoqué de fila» de «esto lo
quise borrar», y es más o menos lo que se tarda en leer la lista de arriba.

### Cómo está armado

- `src/shared/eliminacion.ts` — qué se puede borrar, cómo se llama cada cosa y los cinco segundos. Puro
  y compartido, como `permisos.ts`.
- `src/main/servicios/eliminacion.ts` — el trabajo. Cada tipo tiene un **plan**: título, lo que arrastra,
  los renglones de la hoja, los archivos, las advertencias y las sentencias. El mismo plan lo arma
  `vistaPreviaDeEliminacion` (que no lo ejecuta) y `eliminarRegistro` (que sí): lo que el cartel promete y
  lo que el borrado hace **no pueden separarse, son la misma cuenta**.
- `src/renderer/componentes/BotonEliminar.tsx` — el botón y el cartel con la cuenta regresiva.
- Canales `eliminacion:vistaPrevia` y `eliminacion:borrar`, los dos con `exigirBorrado(tipo)` en
  `ipc.ts`, que cruza dos cosas: el rol que corresponde a ese tipo (`rolPuedeEliminar`) y poder **editar**
  el módulo de donde sale (`AREA_ELIMINABLE`). El servicio vuelve a controlar el rol por su cuenta: un
  borrado definitivo se merece que la regla esté escrita al lado de lo que borra.

Cuatro reglas que atraviesan todos los planes:

1. **Se borra lo que existe sólo por el registro y se desenlaza lo que tiene vida propia.** El lead del
   que salió la venta no se borra al borrar el cliente: queda sin cliente asociado, porque es de dónde vino
   una venta y las métricas del mes lo cuentan. Lo mismo el presupuesto que terminó en una póliza. Y el
   vehículo que también está en la póliza de otro cliente —el auto se vendió y el comprador se aseguró
   acá; la clave de un vehículo es la patente a secas— se desenlaza en vez de borrarse.
2. **El historial no se toca nunca.** Además, cada borrado le agrega una entrada con quién lo hizo, cuándo
   y la foto de lo que se fue.
3. **`filas_crudas` tampoco se toca.** Es lo que la bajada usa para reconocer un `_ID` de la hoja. Si se
   borrara, la fila que todavía está en Google se vería como «vino de otra computadora» y dispararía una
   importación completa que volvería a crear todo lo que se acaba de borrar. Queda como lápida hasta que
   la subida saque el renglón.
4. **Las claves foráneas están en ON y eso juega a favor.** Si un plan se olvidara de una tabla que apunta
   al registro, la transacción entera se cae y no se borra nada. Un borrado a medias sería mucho peor que
   uno que no se hizo.

### Lo que el cartel avisa, y por qué

- **La cola de subida.** Los renglones salen de la hoja recién cuando la sincronización llegue a subirlos
  (desde la 14.0 sale enseguida: los borrados ya no esperan su minuto de agrupado). Hasta entonces,
  una importación completa volvería a crear lo que se borró. Sólo se avisa para los tipos que el
  importador sabe reconstruir desde la hoja: leads, presupuestos y tareas no se reimportan.
- **Las otras computadoras.** Cada PC tiene su propia base y lo único que viaja es la hoja. Cuando el
  renglón desaparece, la bajada de la otra máquina lo marca como «ya no está» pero **no borra** lo que ya
  tenía guardado. Hay que borrarlo también desde ahí.
- **Lo pendiente en la cola se cancela antes de encolar el borrado.** No es prolijidad: `subirTanda`
  recorre la cola por id, así que un «crear» pendiente se aplicaría primero y el «borrar» que va detrás
  busca la fila en el mapa de la hoja tal como estaba al empezar la tanda —donde la recién creada no
  figura— y se daría por hecho sin borrar nada. La fila quedaría en Google para siempre.
- **Borrar una baja no devuelve nada a la cartera.** Para eso están «Deshacer» y «Poner vigente». El
  cartel lo dice y manda al botón que corresponde.
- **Borrar la última fila que una póliza vigente tiene en el mes abierto la saca de la cartera para
  siempre.** `cerrarMes` arma el mes que viene copiando desde las filas del mes abierto: una póliza que
  se queda sin fila ahí no tiene de dónde copiarse y no se copia nunca más. Desaparece de la planilla,
  de la mora, de la caja y de los deudores mientras en Pólizas se la sigue viendo activa —nadie le cobra
  y nadie se entera— y para devolverla hay que darla de baja desde Pólizas y después «Poner vigente» en
  Bajas. El aviso es fino a propósito: si la planilla tiene DOS filas de la misma póliza (dos renglones
  en la hoja con distinto _ID), sacar la que sobra es justamente para lo que está la papelera, y ahí no
  corresponde. En un mes ya cerrado tampoco, porque el cierre sólo mira el mes más nuevo.
- **Los adjuntos del Drive no se borran**: la copia local sí, la de Google hay que sacarla desde Google.

### Probarlo

```bash
npm run prueba   # pruebas/eliminacion.prueba.ts
```

Treinta y dos casos. Cubre que un ADMIN y un EMPLEADO no puedan ni borrar ni mirar la vista previa; que
todos los tipos declarados tengan plan; que la cascada del cliente no deje filas huérfanas (con un
`PRAGMA foreign_key_check` al final, que es la única forma de probarlo de verdad); que una tabla nueva
que apunte al cliente y que ningún plan conozca tire la transacción entera sin borrar nada; que el
vehículo compartido y el lead convertido sobrevivan; que lo que el cartel promete sea exactamente lo que
se borra; que el renglón salga de la pestaña donde vive de verdad y no de la que dice la tabla; que lo
que ya no está en la hoja no se cuente; que un «crear» pendiente —o uno ya dado por perdido— salga de la
cola; que un borrado no cree pestañas; que los adjuntos se borren del disco; que el historial sobreviva;
y que la advertencia de la póliza vigente describa lo que de verdad pasa, cerrando el mes para
comprobarlo.

## Catálogo de vehículos (APIs de las aseguradoras)

El catálogo de autos y motos sale de las **APIs de todas las aseguradoras cargadas** (hoy Galeno, autos
—rama 4— y motos —rama 28—). Es la regla general: bajar el catálogo siempre trae la unión de todas las
APIs que haya. Ninguna computadora recorre las APIs por su cuenta:

- **El VPS** (`Seguros_Daniel_Martinez`, `server/src/modules/vehiculos`) recorre una vez por día cada
  API registrada en `fuentes/index.ts` (marcas → modelos → años → versiones), las une —una versión que
  dos compañías llaman igual queda una sola vez— y guarda el resultado en `vehiculos_maestro`, con un
  log por corrida en `vehiculos_importaciones`. Sumar una aseguradora es escribir su fuente (ver
  `fuentes/galeno.ts`) y agregarla a esa lista.
- **Cada PC** baja sólo lo que cambió (`GET /api/dmg/vehiculos/maestro?desde=<revisión>`) a la tabla
  `maestro_vehiculos` de su SQLite: al arrancar, cada 6 horas y con «Actualizar ahora» en
  Administración → Catálogo de vehículos (`src/main/servicios/catalogoVehiculos.ts`). «Leer las APIs
  ahora» le pide al VPS una lectura nueva y sigue su avance hasta bajarla.
- Los desplegables (Marca → Modelo → Versión → Año) leen siempre de la copia local. La categoría sale
  de la carrocería, si la fuente la trae, o de la descripción (`src/main/vehiculos/mapeo.ts`). La clave
  guardada en `vehiculos.catalogo_codigo` es el código de la aseguradora (`GALENO:<rama>:<marca>:<modelo>:<versión>`);
  con él el multicotizador cotiza en Galeno la versión exacta.


## Ciberseguridad → Control de horarios (uso laboral)

**Opcional y apagado de fábrica.** Está en Administración → **Ciberseguridad** (pestaña sólo del superadministrador),
tarjeta «Control de horarios». El superadministrador define, **por sucursal**, de qué hora a qué hora puede trabajar
cada rol (Administradores y Usuarios por separado, en hora de Argentina), **qué días de la semana** y los **feriados**
(fechas puntuales sin trabajo). El superadministrador **no tiene horario** y es el único rol al que no se le puede poner.
La configuración es `{ habilitado, sucursales: { <sucursal>: { ADMIN, EMPLEADO, feriados } } }` (`shared/horario.ts`);
`normalizarConfiguracion` lleva a esta forma lo que venga del servidor o de la base local, incluido el formato anterior
(un horario único, que pasa a ser el mismo en las cuatro sucursales y todos los días).

- **Ingresar fuera de horario** (`servicios/horarioLaboral.ts`, `verificarIngreso`): se comprueba DESPUÉS de
  verificar la contraseña y ANTES de abrir la sesión (`permitirIngreso`, en `servicios/sesion.ts`, llamado desde
  los tres caminos de ingreso). No se arma ni el canal en vivo ni la sincronización. El Login muestra la
  advertencia con «Pedir excepción al super-administrador».
- **Con la sesión abierta** un reloj (cada 20 s) calcula el cierre: a los 30 minutos (y de nuevo a los 5)
  sacude la ventana y emite `horario:aviso`, que muestra la ventana amarilla con «Aceptar» o «Pedir excepción».
  Al llegar la hora cierra la sesión (`cerrarSesionPorHorario`), lo que para el canal, el cartero y la
  sincronización. No borra la credencial guardada para ingresar sin internet.
- **La hora es la del servidor**, no la de la PC: cada lectura guarda el desfase y lo último que se supo vive en
  la tabla `configuracion` (`horario_cache`), así que ni cambiar la hora de Windows ni apagar internet ni
  reiniciar el programa dejan trabajar fuera de horario. Sólo la primera vez, sin nada guardado y sin servidor,
  se deja pasar (no se deja a la agencia afuera por una caída).
- **Pedidos de excepción**: viven en el VPS (`/api/dmg/horario`, servidor `modules/dmg/horario.*`). El servidor
  graba cada pedido con la IP y la localidad que ÉL ve, se apruebe o no, y nada lo borra. El superadministrador
  recibe el aviso en cualquier pantalla (sondeo cada 20 s) y aprueba por 30, 60, 120 o 240 minutos o rechaza. La
  excepción aprobada queda vigente en el servidor: vale también para volver a ingresar en otra PC.
- **Límite conocido**: el VPS no sabe quién es cada PC (un token compartido), así que no corta por usuario: el
  horario lo hace cumplir este programa y el servidor guarda reglas y registro. La versión normal no conoce esta
  función (no la hace cumplir); sólo la beta. Las tablas y rutas del servidor son nuevas y aditivas.
- **Para probar sin VPS**: las pruebas (`pruebas/horario*.prueba.ts`) usan un doble del servidor
  (`usarFuenteDeHorario`); el simulador local (`scripts/vps-simulado.mjs`) todavía no atiende estas rutas.

## Ciberseguridad → Autorizaciones de IP

**Opcional y apagado de fábrica.** Administración → **Ciberseguridad** → tarjeta «Autorizaciones de IP» (sólo
superadministrador). Con el control prendido, el **servidor** sólo atiende a las computadoras de la lista: todo
`/api/dmg/*` (incluida la base de usuarios con la que se ingresa) y el canal en vivo. Así, quien se lleva el programa
con un usuario y su contraseña, o le saca el token con ingeniería inversa, no entra desde otra computadora o red.

- **Qué manda cada PC** (`main/vps/equipo.ts`): las IPv4 de sus placas de red (con las 169.254.x.x, sin loopback)
  en la cabecera `x-dmg-ips-locales` de cada pedido al VPS, y en el campo `ips` del `hola` del canal en vivo (el
  WebSocket no deja mandar cabeceras). La IP pública no se manda: la ve el servidor.
- **Cómo decide el servidor** (repo web, `server/src/modules/dmg/ips.*`): una IP **privada** de la lista se compara
  contra las locales que declara la PC; una **pública**, sólo contra la que ve el servidor. El rechazo es un 403 con
  `codigo: EQUIPO_NO_AUTORIZADO` (y el canal se corta con 4401, código `equipo`).
- **Qué hace el programa con el rechazo** (`servicios/baseDeUsuarios.ts`, lectura `no-autorizado`): no deja ingresar
  —tampoco con la credencial guardada, porque es justamente el caso de un programa copiado o llevado a otra red— y
  cierra la sesión abierta en la próxima revalidación. La pantalla (`pantallas/administracion/AutorizacionesDeIp.tsx`)
  maneja la lista con buscador, el alta con nombre, «Desautorizar» y el recuadro «Esta computadora».
- **Para no quedarse afuera**: el servidor no deja prender el control desde una PC que no está en la lista, ni sacar
  (prendido) la IP que deja entrar a la PC desde la que se trabaja. Salida de emergencia: `DMG_IP_CONTROL_APAGADO=1`
  en el `.env` del VPS (ver DEPLOY.md del repo web).
- **Límites conocidos**: las IP internas (192.168.1.x) se repiten de una casa a otra y la cabecera la arma el
  programa, así que contra alguien que la falsifique sólo protege la IP pública de la sucursal. Y **la versión normal
  no manda `x-dmg-ips-locales`**: prender el control mientras haya PCs con una versión anterior las deja afuera,
  salvo que esté autorizada la IP pública de su sucursal. La migración del servidor arranca con la lista de las PCs
  de la agencia ya cargada.
