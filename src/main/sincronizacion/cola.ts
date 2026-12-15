// La cola de subida: todo lo que se toca en la aplicación se anota acá en la misma transacción, y el
// motor la va vaciando cuando hay internet. Si no hay, el trabajo sigue igual y la cola espera.
import type { Campo } from '../importacion/encabezados'
import { ahoraIso } from '../importacion/normalizar'
import { db } from '../db/base'
import type { SesionUsuario } from '../../shared/tipos'

export type OperacionSync = 'actualizar' | 'crear' | 'borrar'

export interface EntradaCola {
  id: number
  creadoEn: string
  operacion: OperacionSync
  pestana: string
  filaId: string
  campos: Partial<Record<Campo | '_id', string>>
  intentos: number
  proximoIntento: string | null
  ultimoError: string | null
  usuarioNombre: string | null
}

interface FilaCola {
  id: number
  creado_en: string
  operacion: OperacionSync
  pestana: string
  fila_id: string
  campos_json: string
  intentos: number
  proximo_intento: string | null
  ultimo_error: string | null
  usuario_nombre: string | null
}

function aEntrada(fila: FilaCola): EntradaCola {
  return {
    id: fila.id,
    creadoEn: fila.creado_en,
    operacion: fila.operacion,
    pestana: fila.pestana,
    filaId: fila.fila_id,
    campos: JSON.parse(fila.campos_json) as EntradaCola['campos'],
    intentos: fila.intentos,
    proximoIntento: fila.proximo_intento,
    ultimoError: fila.ultimo_error,
    usuarioNombre: fila.usuario_nombre,
  }
}

/**
 * A quién avisarle que hay algo nuevo esperando. Lo pone `servicios/sincronizacion.ts` apuntando a
 * `motor.apurarSubida()` (14.0).
 *
 * Va por una función registrada y no por un `import` del motor a propósito: el motor ya importa esta
 * cola, y un import de vuelta dejaría a los dos módulos en círculo. Es el mismo arreglo que usa el
 * canal en vivo para no importar el motor desde adentro de la cola.
 *
 * Por defecto no hace nada: en las pruebas y en los scripts que encolan sin motor encendido, encolar
 * tiene que seguir siendo lo que siempre fue —anotar la fila y volver—.
 */
let despertador: () => void = () => undefined

export function usarDespertadorDeLaCola(fn: () => void): void {
  despertador = fn
}

/**
 * Anota un cambio para subir. Si ya hay una entrada pendiente de «crear» o «actualizar» para la misma
 * fila, los campos se juntan en esa: subir dos veces la misma celda no sirve de nada y gasta cuota.
 *
 * Que también se junten contra un «crear» pendiente importa de verdad: si se registra un pago y se lo
 * corrige antes de que la cola se vacíe, el segundo cambio no puede ser un «actualizar» (la fila
 * todavía no existe en la hoja, así que se daría por perdido) ni otro «crear» (quedarían dos filas).
 */
export function encolar(
  entrada: { operacion: OperacionSync; pestana: string; filaId: string; campos: Partial<Record<Campo | '_id', string>> },
  actor?: SesionUsuario | null,
): void {
  const base = db()
  if (entrada.operacion === 'borrar') {
    // Un «borrar» de una fila cuyo «crear» todavía está esperando en la cola (12.7): ese «crear» no
    // tiene que salir —la fila se está borrando— así que se saca de la cola, y con él los «actualizar»
    // que se le habían juntado adentro (eran cambios de una fila que ya no existe, es lo correcto).
    // Sin esto, adjuntar un archivo y borrarlo sin internet dejaba una ficha fantasma: las dos entradas
    // caían en la misma tanda, el «borrar» no encontraba la fila (todavía no estaba) y se daba por
    // hecho, y recién después se ejecutaba el agregado, que la dejaba en la base para siempre.
    //
    // El «borrar» se encola IGUAL, y es a propósito: es el mismo criterio que eliminacion.ts documenta
    // para esta carrera. Sacar la entrada de la cola no le saca los datos a una subida que está en
    // vuelo con esa fila en la mano (el proceso es de un solo hilo y este borrado puede entrar justo
    // mientras `subirTanda` espera la respuesta del servidor), y tampoco deshace un «crear» que ya se
    // aplicó y cuya respuesta se perdió: en los dos casos el renglón queda en la base y, sin el
    // «borrar», no queda nadie que lo saque. Si el «crear» de verdad nunca salió, el «borrar» no cuesta
    // nada: no encuentra la fila y se da por hecho en el mismo ciclo (ver `subirTanda`).
    //
    // Lo que NO se usa es `intentos` para adivinar si el «crear» salió alguna vez: al juntarle campos,
    // más abajo, los intentos vuelven a cero, así que un cero no prueba nada.
    base
      .prepare(`DELETE FROM cola_sync WHERE estado = 'pendiente' AND operacion = 'crear' AND fila_id = ? AND pestana = ?`)
      .run(entrada.filaId, entrada.pestana)
  } else {
    // Se mira la ÚLTIMA entrada pendiente de esa fila, sea de la operación que sea: si en el medio
    // quedó un «borrar» (una baja sin subir todavía), juntarse con algo anterior lo saltearía.
    const ultima = base
      .prepare(
        `SELECT id, operacion, campos_json FROM cola_sync
         WHERE estado = 'pendiente' AND fila_id = ? AND pestana = ? ORDER BY id DESC LIMIT 1`,
      )
      .get(entrada.filaId, entrada.pestana) as { id: number; operacion: OperacionSync; campos_json: string } | undefined
    const seJuntan =
      ultima !== undefined &&
      (ultima.operacion === 'crear' || (ultima.operacion === 'actualizar' && entrada.operacion === 'actualizar'))
    if (ultima && seJuntan) {
      const juntos = { ...(JSON.parse(ultima.campos_json) as Record<string, string>), ...entrada.campos }
      base
        .prepare(`UPDATE cola_sync SET campos_json = ?, creado_en = ?, intentos = 0, proximo_intento = NULL, ultimo_error = NULL WHERE id = ?`)
        .run(JSON.stringify(juntos), ahoraIso(), ultima.id)
      despertador()
      return
    }
  }
  // 14.0: los borrados ya no esperan su ventana de agrupado (eran 60 segundos, `ESPERA_DE_AGRUPADO_MS`).
  // Esa espera existía para que las bajas de una seguidilla viajaran juntas y Google no recalculara la
  // planilla una vez por baja; la base de la agencia es SQL y no recalcula nada, y desde que la subida
  // sale por evento el minuto de espera era lo único que quedaba entre dar de baja una póliza y verla
  // en la otra computadora.
  base
    .prepare(
      `INSERT INTO cola_sync (creado_en, operacion, pestana, fila_id, campos_json, proximo_intento, usuario_nombre)
       VALUES (?, ?, ?, ?, ?, NULL, ?)`,
    )
    .run(ahoraIso(), entrada.operacion, entrada.pestana, entrada.filaId, JSON.stringify(entrada.campos), actor?.nombre ?? null)
  // Lo último de todo: el despertador dispara la subida, y la subida tiene que encontrarse la entrada
  // ya escrita. Los 57 lugares que encolan no cambian ni una línea; el aviso sale de acá.
  despertador()
}

/**
 * Tope provisorio de la tanda, cuando el servidor rechazó una tanda de varias entradas (12.7).
 *
 * Cuando el servidor rechaza el CONTENIDO (un 400: un valor que la base no acepta) el problema casi
 * siempre es de UNA celda, pero venía en una tanda de hasta 200 y hasta la 12.6 se les sumaba un
 * intento a todas: a la octava vuelta las 200 pasaban a «no se pudo», con la mala adentro y las buenas
 * también. Ahora esa tanda no cuenta como intento de nadie: se anota el error y la próxima sale con la
 * mitad de entradas. Si esa pasa, el tope vuelve a lo normal y la mitad siguiente se intenta sola; si
 * no pasa, se vuelve a partir. En pocos ciclos la entrada mala queda sola en su tanda, se le suma el
 * intento a ella nada más y las buenas siguen viajando.
 *
 * Ojo: esto vale SÓLO para el rechazo del contenido (ver `esRechazoDelContenido` en subida.ts). Un
 * corte de red, un 5xx, un token vencido o un 429 de cuota son del pedido entero y piden esperar: ahí
 * se marca fallida la tanda como siempre, para que la espera exponencial entre.
 */
let topeProvisorio: number | null = null

/**
 * Cuántas veces seguidas se puede partir la tanda sin que ninguna llegue a pasar. Si se llega a este
 * número, la bisección no está identificando nada (el rechazo no era de una celda sola) y hay que
 * contar el intento igual: si no, la cola reintentaría cada diez segundos para siempre, sin espera.
 */
const MAXIMO_DE_BISECCIONES = 6
let biseccionesSeguidas = 0

/** Después de que el servidor rechazó el contenido de una tanda de `cuantas`: la próxima sale con la mitad. */
export function achicarProximaTanda(cuantas: number): void {
  topeProvisorio = Math.max(1, Math.floor(cuantas / 2))
  biseccionesSeguidas++
}

/** Vuelve al tope normal y da por terminada la bisección: la llama toda tanda que salió bien. */
export function restablecerTanda(): void {
  topeProvisorio = null
  biseccionesSeguidas = 0
}

/** La bisección no progresa: hay que contar el intento y dejar que la espera exponencial haga lo suyo. */
export function biseccionAtascada(): boolean {
  return biseccionesSeguidas >= MAXIMO_DE_BISECCIONES
}

/** Entradas listas para intentar ahora (las que fallaron esperan su turno). */
export function pendientes(limite = 200): EntradaCola[] {
  if (topeProvisorio !== null) limite = Math.min(limite, topeProvisorio)
  const ahora = ahoraIso()
  // 14.0: acá había un segundo pedido que juntaba los borrados que esperaban su ventana de agrupado.
  // Ya no espera ninguno, así que lo único que puede tener `proximo_intento` es un reintento de algo
  // que falló, y ésos siguen esperando su turno como siempre.
  return (
    db()
      .prepare(
        `SELECT * FROM cola_sync
         WHERE estado = 'pendiente' AND (proximo_intento IS NULL OR proximo_intento <= ?)
         ORDER BY id LIMIT ?`,
      )
      .all(ahora, limite) as FilaCola[]
  ).map(aEntrada)
}

/**
 * Ya no hace nada, y es correcto que no haga nada (14.0).
 *
 * Sacaba la espera de agrupado de los borrados que estaban esperando nada más por eso: lo usaba
 * «Sincronizar ahora», donde alguien está mirando el botón y no tiene por qué esperar el minuto. Desde
 * que los borrados salen sin ventana no queda nadie esperando por agrupado: lo único que puede tener
 * `proximo_intento` es un reintento de algo que falló, y ésos no se apuran nunca —esperan justamente
 * para no martillar a un servidor que ya dijo que no—.
 *
 * Se conserva vacía en vez de borrarse porque la llaman las pruebas de punta a punta antes de cada
 * subida, y ahí sigue significando lo mismo: «no queda nada esperando».
 */
export function apurarAgrupadas(): number {
  return 0
}

/**
 * A qué pestañas hay que ESCRIBIR algo de lo que está esperando en la cola. Es lo único para lo que se
 * usa (ver `asegurarPestanasDeLaApp` y `asegurarPestanasDelMes` en el motor), y por eso deja afuera las
 * pestañas donde lo único pendiente es un borrado.
 *
 * La diferencia no es cosmética. Si la agencia archivó las planillas viejas —las sacó de la hoja— y
 * después se borra un cliente de esa época, sus filas siguen anotadas contra «MARZO 2021» y compañía.
 * Encolar esos borrados hacía que el motor viera pestañas pendientes que no existen y las CREARA
 * vacías, una por cada mes, nada más que para sacarles una fila que tampoco está. Un borrado no puede
 * agregarle pestañas a la base de la agencia: si la pestaña no existe, no hay nada que borrar ahí.
 */
export function pestanasPendientes(): string[] {
  return (
    db()
      .prepare(`SELECT DISTINCT pestana FROM cola_sync WHERE estado = 'pendiente' AND operacion <> 'borrar'`)
      .all() as Array<{ pestana: string }>
  ).map((fila) => fila.pestana)
}

export function cuantasPendientes(): number {
  return (db().prepare(`SELECT COUNT(*) AS n FROM cola_sync WHERE estado = 'pendiente'`).get() as { n: number }).n
}

/**
 * Cuántas se pueden intentar AHORA. No es lo mismo que `cuantasPendientes()`: una entrada que falló está
 * pendiente pero esperando su turno, y contarla como si se pudiera subir dejaba la bajada trabada (nadie
 * la subía y nadie bajaba nada hasta que se destrabara).
 */
export function cuantasListasParaSubir(): number {
  return (
    db()
      .prepare(`SELECT COUNT(*) AS n FROM cola_sync WHERE estado = 'pendiente' AND (proximo_intento IS NULL OR proximo_intento <= ?)`)
      .get(ahoraIso()) as { n: number }
  ).n
}

/**
 * Cuándo vence la espera del reintento más cercano, o null si no hay ninguna esperando (14.0).
 *
 * Lo usa el motor para armar un reloj puntual hasta esa hora: sin el `setInterval` de los diez
 * segundos, la espera exponencial de `marcarFallidas` no la despertaba nadie. Devuelve el texto ISO
 * tal como está guardado, que es con el que compara `pendientes`.
 */
export function proximoReintento(): string | null {
  const fila = db()
    .prepare(
      `SELECT MIN(proximo_intento) AS cuando FROM cola_sync WHERE estado = 'pendiente' AND proximo_intento IS NOT NULL`,
    )
    .get() as { cuando: string | null }
  return fila.cuando
}

/**
 * Filas con cambios locales sin subir: la bajada no las toca para no pisarlos. Cuentan también las
 * entradas dadas por perdidas (`fallido`, 12.7): hasta la 12.6 sólo contaban las pendientes, así que
 * la bajada pisaba la fila de una entrada fallida y, al apretar «Volver a intentar», el valor viejo
 * de esta computadora pisaba en silencio el más nuevo de la otra. Es el mismo criterio que usa la
 * importación (`filasConCambiosSinSubir`).
 */
export function filasConPendientes(): Set<string> {
  return new Set(
    (db().prepare(`SELECT DISTINCT fila_id FROM cola_sync WHERE estado IN ('pendiente', 'fallido')`).all() as Array<{ fila_id: string }>).map(
      (fila) => fila.fila_id,
    ),
  )
}

export function cuantasFallidas(): number {
  return (db().prepare(`SELECT COUNT(*) AS n FROM cola_sync WHERE estado = 'fallido'`).get() as { n: number }).n
}

/**
 * La base tenía otro valor y ganó ella (14.0): la entrada se da por terminada —no se reintenta, no se
 * vuelve a mandar— pero queda con el motivo a la vista en la pantalla de Sincronización.
 *
 * Es `listo` y no `fallido` a propósito: `fallido` significa «alguien tiene que mirar esto» y suma al
 * contador rojo de la barra, y acá no hay nada que mirar ni que reintentar. El cambio de esta
 * computadora se descartó porque otra persona había escrito antes; lo que corresponde es traer el
 * valor de la base y avisar, que es lo que hace `subirTanda`.
 */
export function marcarPisadas(ids: number[], motivo: string): void {
  if (ids.length === 0) return
  const marcar = db().prepare(`UPDATE cola_sync SET estado = 'listo', subido_en = ?, proximo_intento = NULL, ultimo_error = ? WHERE id = ?`)
  const ahora = ahoraIso()
  db().transaction(() => {
    for (const id of ids) marcar.run(ahora, motivo.slice(0, 500), id)
  })()
}

export function marcarListas(ids: number[]): void {
  if (ids.length === 0) return
  const marcar = db().prepare(`UPDATE cola_sync SET estado = 'listo', subido_en = ?, ultimo_error = NULL WHERE id = ?`)
  const ahora = ahoraIso()
  db().transaction(() => {
    for (const id of ids) marcar.run(ahora, id)
  })()
}

/** Después de 8 intentos fallidos la entrada queda para que alguien la mire, no reintentando para siempre. */
const MAXIMO_INTENTOS = 8

/** Espera exponencial: 10 s, 20 s, 40 s… hasta 10 minutos. */
export function esperaDeReintento(intentos: number): number {
  return Math.min(10 * 60_000, 10_000 * 2 ** Math.max(0, intentos - 1))
}

/** Errores que no se arreglan reintentando: la pestaña no existe, la columna no está. */
export function marcarSinArreglo(ids: number[], error: string): void {
  if (ids.length === 0) return
  const marcar = db().prepare(`UPDATE cola_sync SET estado = 'fallido', ultimo_error = ?, proximo_intento = NULL WHERE id = ?`)
  db().transaction(() => {
    for (const id of ids) marcar.run(error.slice(0, 500), id)
  })()
}

export function marcarFallidas(ids: number[], error: string): void {
  if (ids.length === 0) return
  const base = db()
  const leer = base.prepare('SELECT intentos FROM cola_sync WHERE id = ?')
  const actualizar = base.prepare(
    `UPDATE cola_sync SET intentos = ?, proximo_intento = ?, ultimo_error = ?, estado = ? WHERE id = ?`,
  )
  base.transaction(() => {
    for (const id of ids) {
      const intentos = ((leer.get(id) as { intentos: number } | undefined)?.intentos ?? 0) + 1
      const agotada = intentos >= MAXIMO_INTENTOS
      const proximo = new Date(Date.now() + esperaDeReintento(intentos)).toISOString()
      actualizar.run(intentos, agotada ? null : proximo, error.slice(0, 500), agotada ? 'fallido' : 'pendiente', id)
    }
  })()
}

/**
 * Deja anotado el error en las entradas SIN sumarles un intento ni hacerlas esperar: es para la tanda
 * de varias que el servidor rechazó, donde todavía no se sabe cuál fue la mala (ver `achicarProximaTanda`).
 */
export function anotarErrorSinContar(ids: number[], error: string): void {
  if (ids.length === 0) return
  const anotar = db().prepare(`UPDATE cola_sync SET ultimo_error = ? WHERE id = ?`)
  db().transaction(() => {
    for (const id of ids) anotar.run(error.slice(0, 500), id)
  })()
}

/** Vuelve a poner en la cola las entradas que se habían dado por perdidas. */
export function reintentarFallidas(): number {
  return db()
    .prepare(`UPDATE cola_sync SET estado = 'pendiente', intentos = 0, proximo_intento = NULL WHERE estado = 'fallido'`)
    .run().changes
}

// ---------------------------------------------------------------------------
// Descartar lo que no se pudo subir, y realinear esas filas con la base (18.1.14)
// ---------------------------------------------------------------------------
//
// Una entrada en «no se pudo» FRENA SU FILA: la bajada no la toca para no pisar el cambio que todavía
// no viajó (ver `filasConPendientes`). Eso está bien por un rato, pero en las sucursales aparecieron
// entradas de agosto, septiembre y noviembre que seguían ahí en diciembre: cada una de esas filas
// llevaba meses sin recibir nada de la base, así que esa computadora mostraba otra cosa que el VPS y
// que las demás, y el «10 cambios sin subir» de la barra no se iba nunca.
//
// Descartar no es sólo sacar la entrada. El cambio local ya está en las tablas de esta computadora y
// la copia cruda de la fila (`filas_crudas`) sigue diciendo lo mismo que la base —el cambio nunca
// subió—, así que la bajada vería la fila «sin cambios» y no la tocaría nunca: el valor que no está en
// el VPS se quedaría acá para siempre. Por eso la fila queda anotada para REALINEAR: la próxima bajada
// de su pestaña la vuelve a escribir entera con lo que dice la base (ver `aplicarPestana` en bajada.ts).

const CLAVE_A_REALINEAR = 'filas_a_realinear'

/**
 * Lo que la bajada tiene que volver a escribir entero con lo que dice la base, `fila_id → pestaña`.
 * Vive en `estado_sync` y no en memoria: si el programa se cierra antes de que baje, sigue pendiente.
 */
export function filasARealinear(): Map<string, string> {
  const crudo = leerMarca(CLAVE_A_REALINEAR)
  if (!crudo) return new Map()
  try {
    return new Map(Object.entries(JSON.parse(crudo) as Record<string, string>))
  } catch {
    return new Map()
  }
}

function guardarARealinear(mapa: Map<string, string>): void {
  guardarMarca(CLAVE_A_REALINEAR, JSON.stringify(Object.fromEntries(mapa)))
}

/** Las filas que ya se realinearon (o que la base ya no tiene) salen de la lista. */
export function realineadas(filaIds: Iterable<string>): void {
  const mapa = filasARealinear()
  let cambio = false
  for (const id of filaIds) cambio = mapa.delete(id) || cambio
  if (cambio) guardarARealinear(mapa)
}

/** Las pestañas que tienen alguna fila esperando realinearse: son las que hay que bajar. */
export function pestanasARealinear(): string[] {
  return [...new Set(filasARealinear().values())]
}

/** Desde cuántos días un cambio que no se pudo subir se reintenta una última vez y, si vuelve a fallar, se descarta. */
export const DIAS_PARA_ULTIMA_OPORTUNIDAD = 3
/** Desde cuántos días se descarta directamente: tuvo un mes de reintentos y el botón de la pantalla. */
export const DIAS_PARA_DESCARTAR_SOLO = 30
const CLAVE_ULTIMA_OPORTUNIDAD = 'fallidas_en_ultima_oportunidad'
const ERROR_DE_RED = /ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|network|socket hang up|No se pudo conectar|fetch failed|aborted|sin conexi/i

/**
 * Qué hacer con lo que quedó en «no se pudo». Lo llama el motor en la verificación contra la base
 * (`verificarContraLaBase`), que corre SÓLO con la base contestando: así lo que falló por falta de
 * internet se reintenta con internet, y nada se descarta por haber estado sin conexión.
 *
 * - Falló por la red: vuelve a la cola. Ahora hay conexión; no hay nada que decidir.
 * - Un «crear»: no se toca. Es una fila que no está en ningún otro lado (ver `descartarFallidas`).
 * - Más de `DIAS_PARA_DESCARTAR_SOLO` días: se descarta y la fila se realinea con la base.
 * - Más de `DIAS_PARA_ULTIMA_OPORTUNIDAD` días: la primera vez vuelve a la cola, anotada; si en la
 *   verificación siguiente sigue en «no se pudo», se descarta.
 * - Lo más nuevo queda como está, a la vista, con su botón.
 */
export function resolverFallidasViejas(ahora = new Date()): { reintentadas: number; descartadas: EntradaDescartada[] } {
  const base = db()
  const fallidas = base
    .prepare(`SELECT id, operacion, creado_en, ultimo_error FROM cola_sync WHERE estado = 'fallido'`)
    .all() as Array<{ id: number; operacion: OperacionSync; creado_en: string; ultimo_error: string | null }>
  let anotadas: number[] = []
  try {
    anotadas = JSON.parse(leerMarca(CLAVE_ULTIMA_OPORTUNIDAD) ?? '[]') as number[]
  } catch {
    anotadas = []
  }
  const yaTuvieronOtra = new Set(anotadas)
  const limiteUltima = new Date(ahora.getTime() - DIAS_PARA_ULTIMA_OPORTUNIDAD * 86_400_000).toISOString()
  const limiteDescarte = new Date(ahora.getTime() - DIAS_PARA_DESCARTAR_SOLO * 86_400_000).toISOString()
  const aReintentar: number[] = []
  const aDescartar: number[] = []
  const enUltimaOportunidad: number[] = []
  for (const fila of fallidas) {
    if (ERROR_DE_RED.test(fila.ultimo_error ?? '') && !yaTuvieronOtra.has(fila.id)) {
      aReintentar.push(fila.id)
      if (fila.operacion !== 'crear' && fila.creado_en < limiteUltima) enUltimaOportunidad.push(fila.id)
      continue
    }
    if (fila.operacion === 'crear' || fila.creado_en >= limiteUltima) continue
    if (fila.creado_en < limiteDescarte || yaTuvieronOtra.has(fila.id)) aDescartar.push(fila.id)
    else {
      aReintentar.push(fila.id)
      enUltimaOportunidad.push(fila.id)
    }
  }
  const descartadas = descartarFallidas({
    ids: aDescartar,
    motivo: 'Descartado solo: llevaba días sin poder subir. La fila quedó como está en la base del VPS.',
  })
  if (aReintentar.length > 0) {
    const reintentar = base.prepare(`UPDATE cola_sync SET estado = 'pendiente', intentos = 0, proximo_intento = NULL WHERE id = ? AND estado = 'fallido'`)
    base.transaction(() => {
      for (const id of aReintentar) reintentar.run(id)
    })()
  }
  // Las que ya tuvieron su última oportunidad y todavía la están usando (siguen reintentando) no salen
  // de la lista: si no, la verificación siguiente las encontraría en «no se pudo» sin anotar y les daría
  // otra, y otra.
  const siguenReintentando = base.prepare(`SELECT 1 FROM cola_sync WHERE id = ? AND estado = 'pendiente'`)
  const quedan = anotadas.filter((id) => !aDescartar.includes(id) && siguenReintentando.get(id) !== undefined)
  guardarMarca(CLAVE_ULTIMA_OPORTUNIDAD, JSON.stringify([...new Set([...quedan, ...enUltimaOportunidad])]))
  return { reintentadas: aReintentar.length, descartadas }
}

export interface EntradaDescartada {
  id: number
  operacion: OperacionSync
  pestana: string
  filaId: string
  campos: string[]
  creadoEn: string
  usuarioNombre: string | null
}

/**
 * Saca de la cola las entradas en «no se pudo» y deja sus filas para realinear con la base.
 *
 * No se borran: quedan `listo` con el motivo, igual que las pisadas, así la bitácora de la cola sigue
 * diciendo qué pasó con ese cambio durante la semana que se guardan (`limpiarViejas`).
 *
 * - Con `ids`, sólo ésas (el botón de cada renglón de la pantalla).
 * - Con `anterioresA`, sólo las creadas antes de esa fecha, y NUNCA un «crear»: una fila nueva que no
 *   llegó a la base no está en ningún otro lado, y eso lo decide una persona desde la pantalla, no el
 *   programa solo. Un «actualizar» o un «borrar» que lleva días sin poder subir, en cambio, ya perdió:
 *   la base y las otras computadoras siguieron sin él.
 */
export function descartarFallidas(opciones: { ids?: number[]; anterioresA?: string; motivo: string }): EntradaDescartada[] {
  const base = db()
  const filtros = [`estado = 'fallido'`]
  const parametros: Array<string | number> = []
  if (opciones.ids) {
    if (opciones.ids.length === 0) return []
    filtros.push(`id IN (${opciones.ids.map(() => '?').join(', ')})`)
    parametros.push(...opciones.ids)
  }
  if (opciones.anterioresA) {
    filtros.push(`creado_en < ?`, `operacion <> 'crear'`)
    parametros.push(opciones.anterioresA)
  }
  const filas = base
    .prepare(
      `SELECT id, operacion, pestana, fila_id, campos_json, creado_en, usuario_nombre FROM cola_sync WHERE ${filtros.join(' AND ')} ORDER BY id`,
    )
    .all(...parametros) as Array<{
    id: number
    operacion: OperacionSync
    pestana: string
    fila_id: string
    campos_json: string
    creado_en: string
    usuario_nombre: string | null
  }>
  if (filas.length === 0) return []
  const cerrar = base.prepare(`UPDATE cola_sync SET estado = 'listo', subido_en = ?, proximo_intento = NULL, ultimo_error = ? WHERE id = ?`)
  const ahora = ahoraIso()
  const mapa = filasARealinear()
  base.transaction(() => {
    for (const fila of filas) {
      cerrar.run(ahora, opciones.motivo.slice(0, 500), fila.id)
      mapa.set(fila.fila_id, fila.pestana)
    }
    guardarARealinear(mapa)
  })()
  return filas.map((fila) => ({
    id: fila.id,
    operacion: fila.operacion,
    pestana: fila.pestana,
    filaId: fila.fila_id,
    campos: Object.keys(JSON.parse(fila.campos_json) as Record<string, string>),
    creadoEn: fila.creado_en,
    usuarioNombre: fila.usuario_nombre,
  }))
}

/**
 * Cierra entradas que NUNCA van a poder subir —la fila o la pestaña ya no están en la base— y deja su
 * fila para realinear. Hasta la 18.1.13 quedaban en «no se pudo» para siempre: no había nada que
 * reintentar, pero frenaban la fila y encendían el aviso de la barra en esa computadora.
 */
export function cerrarSinArreglo(ids: number[], motivo: string): void {
  if (ids.length === 0) return
  const base = db()
  const leer = base.prepare('SELECT fila_id, pestana FROM cola_sync WHERE id = ?')
  const cerrar = base.prepare(`UPDATE cola_sync SET estado = 'listo', subido_en = ?, proximo_intento = NULL, ultimo_error = ? WHERE id = ?`)
  const mapa = filasARealinear()
  const ahora = ahoraIso()
  base.transaction(() => {
    for (const id of ids) {
      const fila = leer.get(id) as { fila_id: string; pestana: string } | undefined
      if (!fila) continue
      cerrar.run(ahora, motivo.slice(0, 500), id)
      mapa.set(fila.fila_id, fila.pestana)
    }
    guardarARealinear(mapa)
  })()
}

/**
 * Barre las entradas que nacieron rotas y no se pueden subir nunca.
 *
 * Hasta la 1.0.5, cuando la bajada encontraba una fila cargada a mano en la hoja (sin _ID) inventaba un
 * _ID y encolaba un «actualizar» para escribirlo. Ese identificador todavía no estaba en ninguna fila de
 * la hoja, así que la subida no encontraba dónde escribirlo y la entrada quedaba en «no se pudo» para
 * siempre; el _ID de verdad lo escribía la importación completa, que corre a continuación. Cada ciclo
 * dejaba una entrada muerta más, y el indicador de arriba nunca volvía a ponerse en verde.
 *
 * Se borran sólo las de esa forma exacta —un «actualizar» cuyo único campo es un _id igual al fila_id, y
 * cuya fila no existe en la base— así que ningún cambio real se pierde acá.
 */
export function limpiarImposibles(): number {
  return db()
    .prepare(
      `DELETE FROM cola_sync
       WHERE estado IN ('pendiente', 'fallido')
         AND operacion = 'actualizar'
         AND campos_json = '{"_id":"' || fila_id || '"}'
         AND fila_id NOT IN (SELECT fila_id FROM filas_crudas)`,
    )
    .run().changes
}

/**
 * Tira TODO lo que todavía no subió. Se usa en un solo lugar y es a propósito: al restaurar un
 * respaldo, lo que esperaba en la cola son justamente los cambios de después de esa foto —los que se
 * quieren descartar— y dejarlos ahí haría que el motor se los mandara al servidor recién restaurado y
 * deshiciera la restauración a los treinta segundos.
 *
 * Lo ya subido (`listo`) no se toca: eso es la bitácora de lo que sí viajó.
 */
export function vaciarCola(): number {
  return db().prepare(`DELETE FROM cola_sync WHERE estado IN ('pendiente', 'fallido')`).run().changes
}

/** Limpia las entradas ya subidas hace más de una semana: la cola no es un archivo histórico. */
export function limpiarViejas(): number {
  const limite = new Date(Date.now() - 7 * 86_400_000).toISOString()
  return db().prepare(`DELETE FROM cola_sync WHERE estado = 'listo' AND subido_en < ?`).run(limite).changes
}

// ---------------------------------------------------------------------------
// Bitácora y marcas de estado
// ---------------------------------------------------------------------------

export function anotarEvento(tipo: string, detalle: string, extra: { filas?: number; duracionMs?: number; conError?: boolean } = {}): void {
  db()
    .prepare(`INSERT INTO eventos_sync (fecha, tipo, detalle, filas, duracion_ms, con_error) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(ahoraIso(), tipo, detalle, extra.filas ?? null, extra.duracionMs ?? null, extra.conError ? 1 : 0)
  // Se conservan los últimos 500; la pantalla muestra 50.
  db().prepare(`DELETE FROM eventos_sync WHERE id <= (SELECT MAX(id) - 500 FROM eventos_sync)`).run()
}

export function leerMarca(clave: string): string | null {
  return (db().prepare('SELECT valor FROM estado_sync WHERE clave = ?').get(clave) as { valor: string } | undefined)?.valor ?? null
}

export function guardarMarca(clave: string, valor: string): void {
  db()
    .prepare(
      `INSERT INTO estado_sync (clave, valor, actualizado_en) VALUES (?, ?, ?)
       ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
    )
    .run(clave, valor, ahoraIso())
}
