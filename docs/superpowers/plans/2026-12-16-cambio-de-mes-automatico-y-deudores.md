# Cambio de mes automático y marca de deudores — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El mes nuevo se abre solo (sin botón «Cerrar mes») y, al abrirse, la planilla muestra la lista de deudores desde noviembre 2026, con etiqueta «DEUDOR» en sus filas y «Dar de baja» a mano.

**Architecture:** Se reutiliza `cerrarMesConLaBase` (la base es el árbitro y ya frena el doble cierre) detrás de una función nueva `abrirMesSiCorresponde`, que el renderer dispara al ingresar y cada 30 minutos. La deuda se calcula con `deudasAnteriores` (la regla de la Mora), recortada a noviembre 2026 en adelante. La lista es un diálogo de la planilla que usa la baja existente.

**Tech Stack:** Electron + TypeScript + React, better-sqlite3, node:test (`npm run prueba:sola -- pruebas/<archivo>.prueba.ts`; antes de publicar `npm run prueba` y `npm run typecheck`).

**Spec:** `docs/superpowers/specs/2026-12-16-cambio-de-mes-automatico-y-deudores-design.md`

## Global Constraints

- Todo va a la rama `beta` (PR con base `beta`). No se toca la `version` del `package.json` (hoy `18.1.13`).
- `PRIMER_MES_DE_DEUDORES = '2026-11'`: nada anterior se marca ni se lista.
- «Impaga» es la regla de la Mora (`deudasAnteriores`): sin pago, ya vencida, sin débito automático. No se redefine.
- El sistema NO da de baja a nadie solo: la baja es siempre un clic en «Dar de baja» (acción existente `cartera:darDeBaja`).
- No se duplica nunca un mes: toda apertura pasa por `cerrarMesConLaBase`. La versión normal conserva su botón; beta y normal conviven sobre el mismo VPS.
- DECIDIDO POR LA AGENCIA: el mes lo abre SOLO un administrador (ADMIN o SUPER_ADMIN), automáticamente cuando entra; un EMPLEADO no puede trabajar en Cartera mientras el mes de hoy no esté abierto. El mes no se abre antes de tiempo: se mantiene el freno de `periodoACerrar`.
- Textos para la agencia, en castellano rioplatense, sin jerga técnica.
- Cartel «Cambios recientes»: renglones nuevos en la entrada `'18.1.14'` de `src/shared/cambios.ts` (ya existe, por «Deshacer cierre»); se agregan, no se crea otra.

## Review Focus

- Un EMPLEADO entra primero el día 1 y el mes todavía no se abrió: ve «esperando que el administrador abra el mes», no puede cargar nada (ni por la pantalla ni por el canal), y apenas el administrador entra el mes se abre y el empleado puede trabajar sin reiniciar.
- Sin conexión con la base: no aparece error ni cartel; no se abre nada y se reintenta a los 30 minutos.
- El programa estuvo cerrado varios meses: se abren todos los meses que faltan, en orden, hasta el actual, y no más.
- Dos computadoras abren a la vez: la segunda no crea nada, no muestra error y la planilla no duplica pólizas.
- Una póliza que debe sólo meses anteriores a noviembre 2026, o paga por débito automático, no aparece en la lista ni lleva «DEUDOR».
- Un deudor dado de baja desde el cartel desaparece de la lista y de la marca.
- Una persona con dos pólizas atrasadas figura dos veces (una fila por póliza), como en la Mora.

---

### Task 1: Regla compartida «es deudor»

**Files:**
- Modify: `src/shared/semaforo.ts`
- Test: `pruebas/semaforo.prueba.ts`

**Interfaces:**
- Produces: `export const PRIMER_MES_DE_DEUDORES = '2026-11'` y `export function cuotasDeDeudor<T extends { periodo: string }>(deuda: ReadonlyArray<T>, desde = PRIMER_MES_DE_DEUDORES): T[]` (las cuotas con `periodo >= desde`). «Es deudor» = `cuotasDeDeudor(fila.deudaAnterior).length > 0`.

- [ ] **Step 1: Test** `cuotasDeDeudor deja sólo desde noviembre 2026` en `pruebas/semaforo.prueba.ts`: con `[{periodo:'2026-10'},{periodo:'2026-11'},{periodo:'2026-12'}]` devuelve los de `'2026-11'` y `'2026-12'`; con `[{periodo:'2026-10'}]` devuelve `[]`; con `desde='2026-10'` devuelve las tres.
- [ ] **Step 2:** Correr `npm run prueba:sola -- pruebas/semaforo.prueba.ts`; falla porque no existe.
- [ ] **Step 3:** Implementar las dos exportaciones en `src/shared/semaforo.ts` (junto a `periodoDeHoy`).
- [ ] **Step 4:** Correr de nuevo; pasa.
- [ ] **Step 5: Commit** `git add src/shared/semaforo.ts pruebas/semaforo.prueba.ts && git commit -m "Regla compartida: cuotas de deudor desde noviembre 2026"`.

### Task 2: Lista de deudores del mes (servicio + canal)

**Files:**
- Modify: `src/shared/tipos.ts`, `src/shared/canales.ts`, `src/shared/api.ts`, `src/preload/index.ts`, `src/main/ipc.ts`, `src/main/servicios/cartera.ts`
- Test: `pruebas/cartera.prueba.ts`

**Interfaces:**
- Consumes: `deudasAnteriores(periodo, null, hoy)`, `cuotasDeDeudor`, `SELECT_PLANILLA`, `aFila`.
- Produces (tipos.ts): `interface DeudorDelMes { filaId: string; polizaId: number; nombre: string | null; documento: string | null; compania: string | null; numeroPoliza: string | null; patente: string | null; sucursal: string | null; cuotas: CuotaAdeudada[]; total: number | null }` (`filaId` es la fila del mes abierto, la que recibe «Dar de baja»; `total` = suma de `cuotaMonto`, `null` si alguna no tiene monto) y `interface ListaDeDeudoresDelMes { periodo: string; deudores: DeudorDelMes[] }`.
- Produces (cartera.ts): `export function deudoresDelMes(periodo: string | null, opciones?: { hoy?: string; desde?: string }): ListaDeDeudoresDelMes`, ordenada por nombre. Toma las filas no dadas de baja del `periodo` (por defecto el abierto) y deja las que tienen cuotas de deudor.
- Produces (canal): `'cartera:deudoresDelMes': (periodo: string | null) => Resultado<ListaDeDeudoresDelMes>`; en el handler `exigirVista('cartera')`; expuesto como `window.dm.cartera.deudoresDelMes`.

- [ ] **Step 1: Tests** en `pruebas/cartera.prueba.ts` (con `carteraDePrueba()` y el patrón de «los meses van encadenados»):
  - `deudoresDelMes lista a los que dejaron impago el mes anterior`: tras `cerrarMes(DANIEL)`, `deudoresDelMes('2026-09', { hoy: '2026-09-20', desde: '2026-08' })` incluye a Suárez y Rodríguez con `cuotas.map(c => c.periodo)` igual a `['2026-08']`, y NO incluye a Martínez (débito automático) ni a González (pagó); cada `filaId` es el de la fila de septiembre.
  - `con el límite de noviembre 2026 no aparece lo viejo`: sin pasar `desde`, la misma consulta devuelve `deudores: []`.
  - `un deudor dado de baja sale de la lista`: `darDeBaja(filaDeSuarezEnSeptiembre, { motivo: 'OTRO', nota: '' }, DANIEL)` y la lista ya no lo trae (verificar el valor de `MOTIVOS_DE_BAJA` en `tipos.ts`).
- [ ] **Step 2:** Correr `npm run prueba:sola -- pruebas/cartera.prueba.ts`; fallan por función inexistente.
- [ ] **Step 3:** Implementar tipos, `deudoresDelMes` (usar `deudasAnteriores(periodo, null, hoy)` y mapear por `polizaId`), canal, preload, api e `ipc.ts`.
- [ ] **Step 4:** Correr; pasan.
- [ ] **Step 5: Commit** `"Lista de deudores del mes (servicio y canal)"`.

### Task 3: Apertura automática del mes

**Files:**
- Modify: `src/main/servicios/sincronizacion.ts`, `src/shared/canales.ts`, `src/shared/api.ts`, `src/preload/index.ts`, `src/main/ipc.ts`
- Test: `pruebas/dos-computadoras.prueba.ts`

**Interfaces:**
- Consumes: `cerrarMesConLaBase`, `OpcionesDeCierreConLaBase`, `periodosDisponibles`, `periodoDeHoy`, `ErrorDeNegocio`, `anotarEvento`.
- Produces: `export async function abrirMesSiCorresponde(actor: SesionUsuario, opciones?: OpcionesDeCierreConLaBase): Promise<ResumenCierreDeMes | null>`: mientras el mes más nuevo sea menor que `periodoDeHoy()`, llama a `cerrarMesConLaBase` (tope de 12 vueltas); devuelve el resumen del último mes abierto, o `null` si no hacía falta o si una vuelta falló con `ErrorDeNegocio` (sin conexión, otra computadora ya lo abrió, planilla vacía), que se anota con `anotarEvento('pestana', …)` y se corta el ciclo sin relanzar. Otros errores se relanzan.
- Produces (canal): `'cartera:abrirMesAutomatico': () => Resultado<ResumenCierreDeMes | null>`; handler: `exigirEdicion('cartera')` y `exigirRol('SUPER_ADMIN', 'ADMIN')`, igual que el viejo `cartera:cerrarMes`. Expuesto como `window.dm.cartera.abrirMesAutomatico`.

- [ ] **Step 1: Tests** en `pruebas/dos-computadoras.prueba.ts` (patrón de «dos computadoras cierran el mes», con `dosComputadoras()`):
  - `abrirMesSiCorresponde abre todos los meses que faltan hasta el actual`: desde agosto, `abrirMesSiCorresponde(DANIEL, { fuente: hoja, sincronizar: () => lanus1.motor.sincronizarAhora(true) })` devuelve un resumen cuyo `periodo === periodoDeHoy()`; `planillaDelMes(null).periodo === periodoDeHoy()`; una segunda llamada devuelve `null` y no crea filas.
  - `sin conexión no tira error`: `abrirMesSiCorresponde(DANIEL, { fuente: null })` resuelve `null` y no cambia los períodos.
  - `la segunda computadora no duplica`: tras abrir en `lanus1`, en `lanus2` con `hoja.estructura` filtrada como en el test existente, la llamada resuelve `null` (no rechaza) y `periodosDisponibles()` no tiene el mes.
- [ ] **Step 2:** Correr `npm run prueba:sola -- pruebas/dos-computadoras.prueba.ts`; fallan.
- [ ] **Step 3:** Implementar `abrirMesSiCorresponde` y el canal/handler.
- [ ] **Step 4:** Correr; pasan, y `cerrarMesConLaBase` sigue pasando sus tests viejos.
- [ ] **Step 5: Commit** `"Apertura automática del mes con la base como árbitro"`.

### Task 4: Pantalla sin «Cerrar mes», con apertura automática

**Files:**
- Create: `src/renderer/componentes/AperturaAutomaticaDeMes.tsx`
- Modify: `src/renderer/App.tsx`, `src/renderer/pantallas/cartera/PlanillaDelMes.tsx`

**Interfaces:**
- Consumes: `window.dm.cartera.abrirMesAutomatico`, `usePuedeEditar('cartera')`.
- Produces: componente `AperturaAutomaticaDeMes` (sin props): si `usePuedeEditar('cartera')` y el rol no es `EMPLEADO`, llama al canal al montarse y cada 30 minutos; si devuelve un resumen, hace `window.dispatchEvent(new CustomEvent('dm:mes-abierto', { detail: resumen }))`. Errores del canal se ignoran (no se muestran).

- [ ] **Step 1:** Crear el componente y montarlo en `App.tsx` junto a `<CartelCambiosRecientes />` (misma zona de avisos globales).
- [ ] **Step 2:** En `PlanillaDelMes.tsx`: escuchar `dm:mes-abierto` (en un `useEffect` con limpieza) → `cargar(null)` y `setAviso('Se abrió <mes> con <n> pólizas.')` (reutilizar el texto actual de `cerrarMes`, incluidos los adelantos). Borrar el botón «Cerrar mes», el `useCallback cerrarMes`, `puedeCerrarMes`, el estado `cerrando` y su uso en `postergar` (línea ~302). «Deshacer cierre» queda como está.
- [ ] **Step 3:** `npm run typecheck` sin errores. Verificar a mano con `/run` que la planilla abre y que no hay botón «Cerrar mes».
- [ ] **Step 4: Commit** `"Planilla: el mes se abre solo, sin botón Cerrar mes"`.

### Task 4b: Los empleados esperan al administrador

**Files:**
- Modify: `src/main/servicios/cartera.ts`, `src/shared/tipos.ts`, `src/renderer/pantallas/cartera/PlanillaDelMes.tsx`
- Test: `pruebas/cartera.prueba.ts`

**Interfaces:**
- Consumes: `periodosDisponibles()`, `periodoDeHoy()`, `exigirMesAbierto`, el evento `dm:mes-abierto` (Task 4).
- Produces: `export function mesPendienteDeApertura(): boolean` en `cartera.ts` (true si el mes más nuevo es menor que `periodoDeHoy()`); `PlanillaDelMes` (tipo en `tipos.ts`) gana `esperandoApertura: boolean`, true sólo para un EMPLEADO cuando `mesPendienteDeApertura()`. Para un EMPLEADO `exigirMesAbierto` también lanza `ErrorDeNegocio('El mes todavía no se abrió: esperá a que un administrador lo abra.')` cuando `mesPendienteDeApertura()`. Administradores no cambian.

- [ ] **Step 1: Tests** en `pruebas/cartera.prueba.ts`: con `carteraDePrueba()` (último mes agosto 2026, anterior a hoy): `planillaDelMes(null, MARIA).esperandoApertura === true`, `planillaDelMes(null, DANIEL).esperandoApertura === false`, y `registrarPago(…, MARIA)` y `editarCelda(…, MARIA)` lanzan `/todavía no se abrió/`; luego se abren los meses con `cerrarMes(DANIEL)` hasta `periodoDeHoy()` y MARIA ya puede `registrarPago` en el mes actual (`esperandoApertura === false`).
- [ ] **Step 2:** Ajustar los tests existentes de EMPLEADO (`cartera.prueba.ts` ~111-120 y ~469-484), que hoy trabajan en 2026-08: abrir antes los meses hasta `periodoDeHoy()` con `cerrarMes(DANIEL)` y apuntar a ese mes, para que sigan probando lo mismo (mes anterior de sólo lectura, cobrar una deuda vieja permitido).
- [ ] **Step 3:** Correr `npm run prueba:sola -- pruebas/cartera.prueba.ts`; fallan los nuevos.
- [ ] **Step 4:** Implementar `mesPendienteDeApertura`, el campo y el chequeo en `exigirMesAbierto`; revisar que `registrarPago` (que a propósito no llama a `exigirMesAbierto`) también refuse a un EMPLEADO mientras `mesPendienteDeApertura()`.
- [ ] **Step 5:** En `PlanillaDelMes.tsx`, si `datos.esperandoApertura`, mostrar en lugar de la tabla un aviso «Todavía no se abrió el mes de <mes de hoy>. Un administrador lo abre automáticamente al ingresar; apenas lo haga vas a poder trabajar.» y recargar cuando llegue `dm:mes-abierto` o con el refresco en vivo existente. Correr `npm run typecheck`.
- [ ] **Step 6: Commit** `"Los empleados esperan a que el administrador abra el mes"`.

### Task 5: Etiqueta «DEUDOR» y cartel de deudores

**Files:**
- Create: `src/renderer/pantallas/cartera/DialogoDeDeudores.tsx`
- Modify: `src/renderer/pantallas/cartera/PlanillaDelMes.tsx`

**Interfaces:**
- Consumes: `window.dm.cartera.deudoresDelMes(periodo)`, `cuotasDeDeudor`, `DeudorDelMes`, el estado `bajaDe`/`setBajaDe(fila)` y el diálogo de baja existentes; patrón de `DialogoDeshacerCierre.tsx` (`Dialogo`, `Boton`, `Alerta`, `Cargando` de `../../componentes/ui`).
- Produces: `DialogoDeDeudores({ abierto, deudores, alDarDeBaja(filaId: string), alCerrar })`: tabla con nombre, compañía, póliza, meses que debe (`nombreDePeriodo`) e importe total; por fila el botón «Dar de baja»; pie con «Decidir después».

- [ ] **Step 1:** En la celda del semáforo (línea ~562 de `PlanillaDelMes.tsx`, donde se pinta `alerta.etiqueta`) agregar, si `cuotasDeDeudor(fila.deudaAnterior).length > 0`, una insignia roja «DEUDOR» con `title="Debe cuotas de meses anteriores: se puede dar de baja"`.
- [ ] **Step 2:** Crear `DialogoDeDeudores.tsx`. En la planilla: cuando `datos` está cargado, es el mes más nuevo (`datos.periodos[0].periodo === datos.periodo`), el usuario no es EMPLEADO, puede editar cartera y `localStorage['dm-deudores-vistos:<usuarioId>']` (en `try/catch`, como `CartelCambiosRecientes`) es distinto del período, pedir `deudoresDelMes(datos.periodo)`; si hay deudores abrir el diálogo. Al cerrar («Decidir después» o la X) guardar el período como visto. «Dar de baja» cierra el diálogo y hace `setBajaDe(filaDelMes)` buscando la fila por `filaId` en `datos.filas`; al terminar la baja, volver a pedir la lista y reabrir si queda alguien.
- [ ] **Step 3:** `npm run typecheck`; verificar a mano con `/run` con datos de prueba (la demo) que sale la etiqueta, el cartel se muestra una sola vez por mes y la baja funciona.
- [ ] **Step 4: Commit** `"Planilla: etiqueta DEUDOR y cartel de deudores del mes"`.

### Task 6: Cartel de cambios, ayuda y banco completo

**Files:**
- Modify: `src/shared/cambios.ts`, `src/renderer/ayuda/contenido/cartera.ts` (líneas ~39 y ~93), `README.md` (sección «Versión beta» o la de Cartera donde se nombra «Cerrar mes»)

- [ ] **Step 1:** En la entrada `'18.1.14'` de `src/shared/cambios.ts` agregar: `modificado` — «Cartera → Planilla del mes: el mes nuevo se abre solo cuando entra un administrador el día 1, ya no hace falta apretar «Cerrar mes» (el botón se sacó). Hasta que el administrador lo abra, los empleados no pueden trabajar en la planilla y el programa se los avisa.»; `agregado` — «Cartera → Planilla del mes: al abrirse un mes aparece la lista de quienes dejaron impaga una cuota de meses anteriores (desde noviembre 2026), con el botón «Dar de baja» en cada uno. Esas pólizas llevan la etiqueta «DEUDOR» en la planilla hasta que pagan o se dan de baja.»
- [ ] **Step 2:** Actualizar los dos párrafos de ayuda que dicen «El botón «Cerrar mes»…» (y la mención en la línea 39) para describir la apertura automática, y la nota correspondiente del README.
- [ ] **Step 3:** `npm run typecheck && npm run prueba` completos, sin fallas (incluye `pruebas/cambios.prueba.ts`).
- [ ] **Step 4: Commit** `"Cartel de cambios y ayuda: mes automático y deudores"`, push a la rama de la sesión y PR en borrador con base `beta`.
