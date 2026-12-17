// Cartera: la planilla del mes, sus acciones (avisar, registrar pago, dar de baja) y el cierre de mes.
// Todo lo que se cambia acá queda anotado en el historial.
import { ramasParaElegir } from '../../shared/ramas'
import { cuotasDeDeudor, esDebitoAutomatico, fechaDeVencimiento, hoyLocal, nombreDePeriodo, periodoAnteriorA, periodoDeHoy, periodoSiguiente } from '../../shared/semaforo'
import {
  ALCANCES_DEL_PAGO,
  ESTADOS_DE_COBRO,
  MODOS_DE_ADELANTO,
  MOTIVOS_DE_BAJA,
  PLANTILLA_AVISO_POR_DEFECTO,
  type AlcanceDelPago,
  type AvisoPreparado,
  type CambiosDeReactivacion,
  type CampoEditable,
  type CategoriaDeVehiculo,
  type CuotasDelCliente,
  type CatalogosCartera,
  type DatosDeBaja,
  type DatosDePago,
  type EstadoDeCobro,
  type FilaBaja,
  type CuotaAdeudada,
  type DeudorDelMes,
  type ListaDeDeudoresDelMes,
  type FilaCartera,
  type ModoDeAdelanto,
  type MotivoDeBaja,
  type PeriodoCartera,
  type PlanillaDelMes,
  type ResultadoDeReactivacion,
  type ResumenCierreDeMes,
  type SesionUsuario,
} from '../../shared/tipos'
import { db } from '../db/base'
import {
  ahoraIso,
  generarId,
  interpretarDiaDeVencimiento,
  interpretarFecha,
  interpretarFechaDePeriodo,
  interpretarNumero,
  limpiar,
  normalizarDocumento,
  normalizarNumeroPoliza,
  normalizarPatente,
  normalizarTexto,
} from '../importacion/normalizar'
import { diasCoberturaPorCompania, diasPorDefectoDe, sincronizarCompanias } from './companias'
import { aplicarPlantilla, plantillaDeAviso, saludoDe } from './plantillas'
import { ErrorDeNegocio } from './errores'
import { registrarCambio } from './historial'
import { claveLibreParaLaPoliza } from './identidad'
import { encolar } from '../sincronizacion/cola'
import { PESTANA_APP, registrarFilaDeLaApp } from './filas'
import { guardarPago, normalizarModoDeAdelanto, normalizarResultado, PAGO_QUE_CUBRE_LA_CUOTA } from './pagos'
import { sucursalesParaElegir } from './sucursales'
import { texto } from './validacion'

/** Formas de pago que ya usa la agencia; el desplegable las ofrece pero deja escribir otra. */
const FORMAS_DE_PAGO = ['CUPONERA', 'LOCAL', 'TARJETA', 'CBU', 'EFECTIVO', 'TRANSFERENCIA', 'MERCADO PAGO', 'DEBITO']
const MEDIOS_DE_PAGO = ['EFECTIVO', 'TRANSFERENCIA', 'MERCADO PAGO', 'TARJETA', 'CBU', 'LOCAL', 'CUPONERA']

// ---------------------------------------------------------------------------
// Lectura de la planilla
// ---------------------------------------------------------------------------

/**
 * Las columnas que la planilla mensual tiene propias (nombre, documento, sucursal, patente, compañía y
 * póliza) mandan sobre el registro unificado: dos personas distintas que comparten DNI siguen mostrando
 * cada una lo suyo. El resto —teléfono, marca, cobertura, vigencias— sale del cliente, el vehículo y la
 * póliza, así corregir un dato una vez se ve en todos los meses.
 *
 * «Propia» quiere decir CARGADA, no en blanco: por eso el respaldo se elige con `NULLIF(TRIM(x), '')` y
 * no con un COALESCE pelado. Una celda vacía no es un dato que mande sobre el cliente, y COALESCE la
 * toma como si lo fuera —para SQL `''` no es NULL—, así que la columna salía en blanco aunque el cliente
 * supiera la sucursal. Reportes y Métricas ya lo hacían así (reportes.ts, `SUCURSAL_DE_LA_CUOTA` en
 * metricas.ts, que dice ser «el mismo COALESCE que usa SELECT_PLANILLA»): la planilla era la única que
 * no, y de ahí salía que la misma fila tuviera sucursal en Métricas y ninguna en la Planilla del mes.
 */
export const SELECT_PLANILLA = `
  SELECT
    c.id AS cuota_id, c.fila_id, c.periodo, c.pestana, c.poliza_id, c.cliente_id, p.vehiculo_id,
    COALESCE(NULLIF(TRIM(c.sucursal_texto), ''), cl.sucursal_texto) AS sucursal,
    COALESCE(c.cliente_nombre, cl.nombre) AS nombre,
    cl.telefono, COALESCE(c.documento, cl.documento) AS documento,
    cl.email, cl.direccion, cl.localidad,
    c.dia_vencimiento, c.dia_vencimiento_numero, c.cuota, c.cuota_monto,
    COALESCE(c.forma_pago, p.forma_pago) AS forma_pago,
    c.aviso, c.fecha_envio, c.avisar_vto, c.pago, c.pago_fecha, c.observaciones, c.obs_pago,
    v.tipo AS vehiculo, v.categoria AS categoria_vehiculo,
    v.marca, v.modelo, COALESCE(c.patente, v.patente) AS patente,
    v.anio, v.motor, v.chasis, v.uso, v.color,
    p.cobertura, COALESCE(c.compania, p.compania) AS compania,
    COALESCE(c.numero_poliza, p.numero) AS numero_poliza, p.propuesta,
    p.vigencia_desde, p.vigencia_hasta, p.prima, p.productor, p.alta,
    COALESCE(p.activa, 1) AS poliza_activa,
    -- Un pago cargado en la aplicación que deja la fila paga. No cuenta un cobro IMPUTADO (el cliente
    -- todavía debe) ni un pago adelantado PENDIENTE que nadie imputó todavía a esta fila.
    -- Dos EXISTS y no uno con OR: con el OR SQLite recorría «pagos» entera por cada fila de la
    -- planilla; así cada uno usa su índice (cuota_fila_id, o poliza_id + periodo).
    (
      EXISTS (
        SELECT 1 FROM pagos pg
        WHERE pg.cuota_fila_id = c.fila_id
          AND COALESCE(pg.estado_cobro, 'PAGO') <> 'IMPUTADO'
      )
      OR EXISTS (
        SELECT 1 FROM pagos pg
        WHERE pg.poliza_id = c.poliza_id AND pg.periodo = c.periodo
          AND COALESCE(pg.estado_cobro, 'PAGO') <> 'IMPUTADO'
          -- COALESCE a propósito: con adelanto_modo NULL, «NOT (NULL AND ...)» es NULL y el pago desaparecería.
          AND NOT (COALESCE(pg.adelanto_modo, '') = 'PENDIENTE' AND pg.cuota_fila_id IS NULL)
      )
    ) AS pago_registrado,
    (
      EXISTS (SELECT 1 FROM pagos pg WHERE pg.cuota_fila_id = c.fila_id AND pg.estado_cobro = 'IMPUTADO')
      OR EXISTS (SELECT 1 FROM pagos pg WHERE pg.poliza_id = c.poliza_id AND pg.periodo = c.periodo AND pg.estado_cobro = 'IMPUTADO')
    ) AS pago_imputado,
    pa.id AS pago_adelantado_id, pa.fecha AS pago_adelantado_fecha, pa.importe AS pago_adelantado_importe,
    pa.medio AS pago_adelantado_medio, pa.adelanto_modo AS pago_adelantado_modo,
    ps.periodo AS adelanto_siguiente_periodo, ps.fecha AS adelanto_siguiente_fecha,
    ps.importe AS adelanto_siguiente_importe, ps.adelanto_modo AS adelanto_siguiente_modo,
    (ps.cuota_fila_id IS NOT NULL) AS adelanto_siguiente_imputado
  FROM cuotas_mes c
  LEFT JOIN clientes cl ON cl.id = c.cliente_id
  LEFT JOIN polizas p ON p.id = c.poliza_id
  LEFT JOIN vehiculos v ON v.id = p.vehiculo_id
  -- El pago adelantado que espera a esta fila: se cobró antes de que existiera y todavía no se le imputó.
  LEFT JOIN (
    SELECT poliza_id, periodo, MAX(id) AS id FROM pagos
    WHERE adelanto_modo IS NOT NULL AND cuota_fila_id IS NULL AND poliza_id IS NOT NULL
    GROUP BY poliza_id, periodo
  ) ad ON ad.poliza_id = c.poliza_id AND ad.periodo = c.periodo
  LEFT JOIN pagos pa ON pa.id = ad.id
  -- Y el adelanto que se cobró DESDE esta fila para el mes que viene (su _ID es fijo, ver idDeLaFilaDelAdelanto).
  LEFT JOIN pagos ps ON ps.fila_id = 'PAGO:ADELANTO:' || c.fila_id
`

export interface FilaCruda {
  cuota_id: number
  fila_id: string
  periodo: string
  pestana: string
  poliza_id: number | null
  cliente_id: number | null
  vehiculo_id: number | null
  sucursal: string | null
  nombre: string | null
  telefono: string | null
  documento: string | null
  email: string | null
  direccion: string | null
  localidad: string | null
  dia_vencimiento: string | null
  dia_vencimiento_numero: number | null
  cuota: string | null
  cuota_monto: number | null
  forma_pago: string | null
  aviso: string | null
  fecha_envio: string | null
  avisar_vto: string | null
  pago: string | null
  pago_fecha: string | null
  observaciones: string | null
  obs_pago: string | null
  vehiculo: string | null
  categoria_vehiculo: string | null
  marca: string | null
  modelo: string | null
  patente: string | null
  anio: string | null
  motor: string | null
  chasis: string | null
  uso: string | null
  color: string | null
  cobertura: string | null
  compania: string | null
  numero_poliza: string | null
  propuesta: string | null
  vigencia_desde: string | null
  vigencia_hasta: string | null
  prima: string | null
  productor: string | null
  alta: string | null
  poliza_activa: number
  pago_registrado: number
  pago_imputado: number
  pago_adelantado_id: number | null
  pago_adelantado_fecha: string | null
  pago_adelantado_importe: string | null
  pago_adelantado_medio: string | null
  pago_adelantado_modo: string | null
  adelanto_siguiente_periodo: string | null
  adelanto_siguiente_fecha: string | null
  adelanto_siguiente_importe: string | null
  adelanto_siguiente_modo: string | null
  adelanto_siguiente_imputado: number | null
}

export function aFila(cruda: FilaCruda, dias: Record<string, number>): FilaCartera {
  const normalizada = normalizarTexto(cruda.compania)
  return {
    filaId: cruda.fila_id,
    cuotaId: cruda.cuota_id,
    periodo: cruda.periodo,
    polizaId: cruda.poliza_id,
    clienteId: cruda.cliente_id,
    vehiculoId: cruda.vehiculo_id,
    sucursal: cruda.sucursal,
    obsPago: cruda.obs_pago,
    nombre: cruda.nombre,
    telefono: cruda.telefono,
    documento: cruda.documento,
    diaVencimiento: cruda.dia_vencimiento,
    diaVencimientoNumero: cruda.dia_vencimiento_numero,
    cuota: cruda.cuota,
    cuotaMonto: cruda.cuota_monto,
    formaPago: cruda.forma_pago,
    aviso: cruda.aviso,
    fechaEnvio: cruda.fecha_envio,
    avisarVto: cruda.avisar_vto,
    vehiculo: cruda.vehiculo,
    categoriaVehiculo: (cruda.categoria_vehiculo as CategoriaDeVehiculo | null) ?? null,
    marca: cruda.marca,
    modelo: cruda.modelo,
    patente: cruda.patente,
    anio: cruda.anio,
    cobertura: cruda.cobertura,
    compania: cruda.compania,
    numeroPoliza: cruda.numero_poliza,
    propuesta: cruda.propuesta,
    vigenciaDesde: cruda.vigencia_desde,
    vigenciaHasta: cruda.vigencia_hasta,
    observaciones: cruda.observaciones,
    pago: cruda.pago,
    pagoFecha: cruda.pago_fecha,
    pagoRegistrado: cruda.pago_registrado === 1,
    pagoImputado: cruda.pago_imputado === 1,
    pagoAdelantado: pagoAdelantadoDe(cruda),
    adelantoSiguiente: adelantoSiguienteDe(cruda),
    deudaAnterior: [],
    email: cruda.email,
    direccion: cruda.direccion,
    localidad: cruda.localidad,
    motor: cruda.motor,
    chasis: cruda.chasis,
    uso: cruda.uso,
    color: cruda.color,
    prima: cruda.prima,
    productor: cruda.productor,
    alta: cruda.alta,
    polizaActiva: cruda.poliza_activa === 1,
    diasCobertura: dias[normalizada] ?? diasPorDefectoDe(cruda.compania ?? ''),
  }
}

function pagoAdelantadoDe(cruda: FilaCruda): FilaCartera['pagoAdelantado'] {
  const modo = normalizarModoDeAdelanto(cruda.pago_adelantado_modo)
  if (cruda.pago_adelantado_id === null || !modo) return null
  return {
    pagoId: cruda.pago_adelantado_id,
    fecha: cruda.pago_adelantado_fecha,
    importe: cruda.pago_adelantado_importe,
    medio: cruda.pago_adelantado_medio,
    modo,
  }
}

function adelantoSiguienteDe(cruda: FilaCruda): FilaCartera['adelantoSiguiente'] {
  const modo = normalizarModoDeAdelanto(cruda.adelanto_siguiente_modo)
  if (!cruda.adelanto_siguiente_periodo || !modo) return null
  return {
    periodo: cruda.adelanto_siguiente_periodo,
    fecha: cruda.adelanto_siguiente_fecha,
    importe: cruda.adelanto_siguiente_importe,
    modo,
    imputado: cruda.adelanto_siguiente_imputado === 1,
  }
}

export function periodosDisponibles(): PeriodoCartera[] {
  const filas = db()
    .prepare(`SELECT periodo, COUNT(*) AS filas FROM cuotas_mes WHERE dada_de_baja = 0 GROUP BY periodo ORDER BY periodo DESC`)
    .all() as Array<{ periodo: string; filas: number }>
  const masNuevo = filas[0]?.periodo ?? null
  return filas.map((f) => ({ periodo: f.periodo, filas: f.filas, esElActual: f.periodo === masNuevo }))
}

/**
 * Las pólizas del mes (por defecto el abierto) que dejaron impagos meses anteriores, para marcarlas y
 * poder darlas de baja. «Impago» es la regla de la Mora (`deudasAnteriores`), recortada a los meses desde
 * `PRIMER_MES_DE_DEUDORES` (`desde` sólo lo cambian las pruebas). Una fila por póliza, ordenada por nombre.
 */
export function deudoresDelMes(periodo: string | null, opciones: { hoy?: string; desde?: string } = {}): ListaDeDeudoresDelMes {
  const elegido = periodo ?? periodosDisponibles()[0]?.periodo ?? periodoDeHoy()
  const deudas = deudasAnteriores(elegido, null, opciones.hoy ?? hoyLocal())
  if (deudas.size === 0) return { periodo: elegido, deudores: [] }
  const dias = diasCoberturaPorCompania()
  const crudas = db()
    .prepare(`${SELECT_PLANILLA} WHERE c.periodo = ? AND c.dada_de_baja = 0`)
    .all(elegido) as FilaCruda[]
  const deudores: DeudorDelMes[] = []
  for (const cruda of crudas) {
    const fila = aFila(cruda, dias)
    if (fila.polizaId === null) continue
    const cuotas = cuotasDeDeudor(deudas.get(fila.polizaId) ?? [], opciones.desde)
    if (cuotas.length === 0) continue
    cuotas.sort((a, b) => a.periodo.localeCompare(b.periodo))
    const total = cuotas.some((c) => c.cuotaMonto === null) ? null : cuotas.reduce((suma, c) => suma + (c.cuotaMonto ?? 0), 0)
    deudores.push({
      filaId: fila.filaId,
      polizaId: fila.polizaId,
      nombre: fila.nombre,
      documento: fila.documento,
      compania: fila.compania,
      numeroPoliza: fila.numeroPoliza,
      patente: fila.patente,
      sucursal: fila.sucursal,
      cuotas,
      total,
    })
  }
  deudores.sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es'))
  return { periodo: elegido, deudores }
}

function valoresDistintos(consulta: string): string[] {
  const filas = db().prepare(consulta).all() as Array<{ valor: string | null }>
  const vistos = new Map<string, string>()
  for (const f of filas) {
    const valor = limpiar(f.valor)
    if (!valor) continue
    const clave = normalizarTexto(valor)
    if (!vistos.has(clave)) vistos.set(clave, valor)
  }
  return [...vistos.values()].sort((a, b) => a.localeCompare(b, 'es'))
}

export function catalogos(): CatalogosCartera {
  const combinar = (base: string[], deLaBase: string[]) => {
    const vistos = new Map(base.map((v) => [normalizarTexto(v), v]))
    for (const valor of deLaBase) if (!vistos.has(normalizarTexto(valor))) vistos.set(normalizarTexto(valor), valor)
    return [...vistos.values()]
  }
  return {
    formasDePago: combinar(FORMAS_DE_PAGO, valoresDistintos('SELECT DISTINCT forma_pago AS valor FROM cuotas_mes')),
    // Las sucursales las arma `sucursalesParaElegir` y no el `combinar` de acá: es la misma lista que
    // ofrecen las otras diez pantallas, con las cuatro de la agencia siempre presentes.
    sucursales: sucursalesParaElegir(valoresDistintos('SELECT DISTINCT sucursal_texto AS valor FROM cuotas_mes')),
    companias: valoresDistintos('SELECT nombre AS valor FROM companias WHERE activa = 1'),
    coberturas: valoresDistintos('SELECT DISTINCT cobertura AS valor FROM polizas WHERE activa = 1'),
    tiposDeVehiculo: valoresDistintos('SELECT DISTINCT tipo AS valor FROM vehiculos'),
    // La rama la arma `ramasParaElegir` y no el `combinar` de acá, por lo mismo que las sucursales:
    // las siete de la agencia tienen que estar siempre, aunque el mes que se está mirando no tenga
    // ninguna moto eléctrica, y las que la base trae fuera del catálogo se listan igual para que
    // ninguna fila quede sin manera de encontrarse.
    ramas: ramasParaElegir(valoresDistintos('SELECT DISTINCT tipo AS valor FROM vehiculos')),
    mediosDePago: combinar(MEDIOS_DE_PAGO, valoresDistintos('SELECT DISTINCT medio AS valor FROM pagos')),
  }
}

/**
 * `actor` decide si un mes cerrado se marca de sólo lectura: para un ADMIN o SUPER_ADMIN sigue siendo
 * de lectura y escritura (ver `exigirMesAbierto`), y sólo un EMPLEADO lo ve de sólo lectura. Sin
 * actor —las pruebas que no ejercitan permisos— se mantiene la regla anterior, que era la misma para
 * todos.
 */
export function planillaDelMes(periodoPedido?: string | null, actor?: SesionUsuario): PlanillaDelMes {
  sincronizarCompanias()
  const periodos = periodosDisponibles()
  const periodo = periodoPedido && periodos.some((p) => p.periodo === periodoPedido) ? periodoPedido : (periodos[0]?.periodo ?? periodoDeHoy())
  const dias = diasCoberturaPorCompania()
  const crudas = db()
    .prepare(`${SELECT_PLANILLA} WHERE c.periodo = ? AND c.dada_de_baja = 0 ORDER BY c.dia_vencimiento_numero, nombre`)
    .all(periodo) as FilaCruda[]
  const esMesCerrado = periodos.length > 0 && periodos[0]!.periodo !== periodo
  const hoy = hoyLocal()
  const deudas = deudasAnteriores(periodo, null, hoy)

  return {
    periodo,
    soloLectura: esMesCerrado && (actor?.rol ?? 'EMPLEADO') === 'EMPLEADO',
    esperandoApertura: actor?.rol === 'EMPLEADO' && mesPendienteDeApertura(),
    filas: crudas.map((c) => conDeudaAnterior(aFila(c, dias), deudas)),
    catalogos: catalogos(),
    diasCoberturaPorCompania: dias,
    periodos,
    hoy,
  }
}

interface CuotaImpagaCruda {
  fila_id: string
  periodo: string
  poliza_id: number
  dia_vencimiento_numero: number
  cuota: string | null
  cuota_monto: number | null
  forma_pago: string | null
  imputada: number
}

/**
 * Lo que cada póliza sigue debiendo de los meses ANTERIORES a `periodo`, de la cuota más vieja a la
 * más nueva. Es lo que encadena los meses: sin esto, noviembre figuraba impago en su pestaña y
 * diciembre sólo decía «Vence en 5 d», como si el cliente estuviera al día.
 *
 * «Impaga» es exactamente lo que dice la Mora (`filasEnMora` en cobranzas.ts): sin fecha en CUANDO
 * PAGO, sin un pago de la aplicación que la cubra, con día de vencimiento cargado y ya vencida, de
 * una póliza activa que no se dio de baja ese mes. Las de débito automático no cuentan: se cobran
 * solas y el semáforo no las persigue. Las IMPUTADAS sí: la compañía está paga, pero el cliente debe.
 *
 * Los meses se enganchan por la póliza (`poliza_id`), que es lo que el cierre de mes copia de una
 * fila a la del mes siguiente. `polizaId` acota la consulta a una sola (la fila que se acaba de editar).
 */
export function deudasAnteriores(periodo: string, polizaId: number | null, hoy = hoyLocal()): Map<number, CuotaAdeudada[]> {
  const crudas = db()
    .prepare(
      `SELECT c.fila_id, c.periodo, c.poliza_id, c.dia_vencimiento_numero, c.cuota, c.cuota_monto,
              COALESCE(c.forma_pago, p.forma_pago) AS forma_pago,
              (
                EXISTS (SELECT 1 FROM pagos pg WHERE pg.cuota_fila_id = c.fila_id AND pg.estado_cobro = 'IMPUTADO')
                OR EXISTS (SELECT 1 FROM pagos pg WHERE pg.poliza_id = c.poliza_id AND pg.periodo = c.periodo AND pg.estado_cobro = 'IMPUTADO')
              ) AS imputada
         FROM cuotas_mes c
         LEFT JOIN polizas p ON p.id = c.poliza_id
        WHERE c.periodo < ?
          AND c.poliza_id IS NOT NULL
          ${polizaId === null ? '' : 'AND c.poliza_id = ?'}
          AND c.dada_de_baja = 0
          AND (c.pago IS NULL OR TRIM(c.pago) = '')
          AND c.dia_vencimiento_numero IS NOT NULL
          AND COALESCE(p.activa, 1) = 1
          AND NOT ${PAGO_QUE_CUBRE_LA_CUOTA}
        ORDER BY c.poliza_id, c.periodo`,
    )
    .all(...(polizaId === null ? [periodo] : [periodo, polizaId])) as CuotaImpagaCruda[]

  const porPoliza = new Map<number, CuotaAdeudada[]>()
  for (const cruda of crudas) {
    if (esDebitoAutomatico(cruda.forma_pago)) continue
    const vencimiento = fechaDeVencimiento(cruda.periodo, cruda.dia_vencimiento_numero)
    // Todavía no venció (pasa al mirar el mes que viene antes de que termine éste): no es deuda.
    if (!vencimiento || vencimiento >= hoy) continue
    const lista = porPoliza.get(cruda.poliza_id) ?? []
    lista.push({
      filaId: cruda.fila_id,
      periodo: cruda.periodo,
      diaVencimiento: cruda.dia_vencimiento_numero,
      vencimiento,
      cuota: cruda.cuota,
      cuotaMonto: cruda.cuota_monto,
      imputada: cruda.imputada === 1,
    })
    porPoliza.set(cruda.poliza_id, lista)
  }
  return porPoliza
}

function conDeudaAnterior(fila: FilaCartera, deudas: Map<number, CuotaAdeudada[]>): FilaCartera {
  if (fila.polizaId === null) return fila
  const deuda = deudas.get(fila.polizaId)
  return deuda ? { ...fila, deudaAnterior: deuda } : fila
}

function buscarFila(filaId: string): FilaCruda {
  const fila = db().prepare(`${SELECT_PLANILLA} WHERE c.fila_id = ?`).get(filaId) as FilaCruda | undefined
  if (!fila) throw new ErrorDeNegocio('No se encontró esa fila de la planilla. Actualizá la pantalla y probá de nuevo.')
  return fila
}

/**
 * La fila recién editada, tal como la arma la planilla: con lo que la póliza debe de antes, así la
 * pantalla que la reemplaza en memoria no pierde el «Debe desde…» al tocar una celda o cobrar.
 */
function devolverFila(filaId: string): FilaCartera {
  const fila = aFila(buscarFila(filaId), diasCoberturaPorCompania())
  if (fila.polizaId === null) return fila
  return conDeudaAnterior(fila, deudasAnteriores(fila.periodo, fila.polizaId))
}

/**
 * El mes de hoy todavía no se abrió: el más nuevo que hay es anterior a `periodoDeHoy()`. Mientras
 * sea así, un EMPLEADO no trabaja en Cartera: espera a que un administrador lo abra al ingresar.
 */
export function mesPendienteDeApertura(): boolean {
  const masNuevo = periodosDisponibles()[0]?.periodo
  return masNuevo !== undefined && masNuevo < periodoDeHoy()
}

/** Para un EMPLEADO: si el mes de hoy no se abrió, no puede cargar nada (ni cobrar). */
export function exigirQueElMesEsteAbierto(): void {
  if (mesPendienteDeApertura()) throw new ErrorDeNegocio('El mes todavía no se abrió: esperá a que un administrador lo abra.')
}

/**
 * Los meses cerrados son de sólo lectura para un EMPLEADO: sólo se puede tocar el mes abierto. Un
 * ADMIN o SUPER_ADMIN sigue pudiendo corregir un mes ya cerrado (un pago mal cargado, una baja que
 * se escapó), que es exactamente lo que la agencia pidió: cerrar el mes no debe dejar a nadie con
 * las manos atadas si hace falta arreglar algo.
 */
function exigirMesAbierto(periodo: string, actor: SesionUsuario): void {
  if (actor.rol !== 'EMPLEADO') return
  exigirQueElMesEsteAbierto()
  const periodos = periodosDisponibles()
  if (periodos.length > 0 && periodos[0]!.periodo !== periodo) {
    throw new ErrorDeNegocio(`«${periodo}» es un mes anterior y se ve sólo para consultar. Pedile a un administrador que lo modifique.`)
  }
}

// ---------------------------------------------------------------------------
// Edición de celdas
// ---------------------------------------------------------------------------

interface DestinoDeCampo {
  tabla: 'cuotas_mes' | 'clientes' | 'vehiculos' | 'polizas'
  columna: string
  /** Columna de cuotas_mes que guarda la misma cosa y también hay que actualizar. */
  columnaEnLaCuota?: string
  /** Columnas derivadas que se recalculan al guardar (monto, fecha interpretada…). */
  derivadas?: (valor: string, fila: FilaCruda, confirmadoFlota: boolean) => Record<string, unknown>
  /** Si la fila no tiene el registro destino, se guarda en esta columna de cuotas_mes. */
  respaldoEnLaCuota?: string
  /**
   * El dato no existe como columna de la hoja: se guarda sólo en la base y no se encola. Es el caso de
   * la propuesta, que es un número interno de la agencia mientras la póliza todavía no está emitida.
   */
  soloLocal?: boolean
}

/**
 * La misma convención que clientes.ts (`claveDeCliente`) y el importador (`claveCliente`):
 * 'DOC:<dígitos normalizados>' si hay documento y 'NOM:<nombre normalizado>' si no. Importa que sea
 * idéntica: es el ancla con la que la próxima importación reconoce a esta persona en la hoja.
 */
function claveDeCliente(nombre: string, documentoNormalizado: string): string {
  const documentoValido = documentoNormalizado.length >= 6 && documentoNormalizado.length <= 11
  if (documentoValido) return `DOC:${documentoNormalizado}`
  const normalizado = normalizarTexto(nombre)
  return normalizado ? `NOM:${normalizado}` : ''
}

/**
 * Corregir el DOCUMENTO desde la planilla tiene que rehacer lo que se deriva de él, igual que
 * clientes.editarCliente: el `documento_normalizado` —con el que la ficha de clientes busca por DNI— y
 * la clave 'DOC:<normalizado>'. Sin esto los dos quedaban con el número viejo: el DNI corregido no se
 * encontraba buscando y la importación siguiente no reconocía a la persona y la duplicaba.
 *
 * La clave sólo se mueve si la actual sigue la convención, la nueva no está vacía y todavía está
 * libre (ver `claveDisponibleParaMover`). Y como acá se recalcula el normalizado, también viaja con
 * él la regla de la ficha: dos clientes no pueden compartir documento.
 */
function derivadasDelDocumento(valor: string, fila: FilaCruda): Record<string, unknown> {
  const normalizado = normalizarDocumento(valor)
  const derivadas: Record<string, unknown> = { documento_normalizado: normalizado || null }
  const clienteId = fila.cliente_id
  if (clienteId === null) return derivadas
  const actual = db()
    .prepare('SELECT clave, nombre, documento_normalizado FROM clientes WHERE id = ?')
    .get(clienteId) as { clave: string; nombre: string; documento_normalizado: string | null } | undefined
  if (!actual) return derivadas

  // LA regla del pliego, la misma que clientes.editarCliente: el mismo documento no puede estar en dos
  // fichas. Hace falta acá porque desde que la planilla rehace el `documento_normalizado` es una puerta
  // de atrás para dejar la base en un estado que la ficha no deja armar, y el estropicio es callado:
  // `crearCliente` deduplica con «documento_normalizado = ? ORDER BY id LIMIT 1» y devolvería la ficha
  // equivocada, y lo mismo hacen el alta de riesgos y la de siniestros al enganchar el cliente.
  // Tirar desde acá es seguro: las derivadas se calculan antes del UPDATE, así que no queda a medias.
  if (normalizado && normalizado !== (actual.documento_normalizado ?? '')) {
    const otro = db()
      .prepare('SELECT nombre FROM clientes WHERE documento_normalizado = ? AND id <> ? LIMIT 1')
      .get(normalizado, clienteId) as { nombre: string } | undefined
    if (otro) throw new ErrorDeNegocio(`No se puede guardar: ese documento ya es de ${otro.nombre}. Revisá el número.`)
  }

  const claveNueva = claveDeCliente(actual.nombre, normalizado)
  if (claveDisponibleParaMover(actual.clave, claveNueva)) derivadas.clave = claveNueva
  return derivadas
}

/**
 * Corregir el NOMBRE tiene el mismo problema que el documento para el cliente que se identifica por
 * nombre (clave 'NOM:<nombre>'): sin esto la clave se quedaba con el nombre viejo y dejaba de ser el
 * ancla de la importación. Al que tiene documento no lo toca: su clave es 'DOC:<número>' y el nombre
 * no entra en ella (`claveDeCliente`), así que la clave nueva es la misma y no se mueve nada.
 */
function derivadasDelNombre(valor: string, fila: FilaCruda): Record<string, unknown> {
  const clienteId = fila.cliente_id
  if (clienteId === null) return {}
  const actual = db()
    .prepare('SELECT clave, documento_normalizado FROM clientes WHERE id = ?')
    .get(clienteId) as { clave: string; documento_normalizado: string | null } | undefined
  if (!actual) return {}
  const claveNueva = claveDeCliente(valor, actual.documento_normalizado ?? '')
  return claveDisponibleParaMover(actual.clave, claveNueva) ? { clave: claveNueva } : {}
}

/**
 * Si la clave se puede mover a la nueva: sólo cuando la actual sigue la convención, la nueva no está
 * vacía, es otra y todavía está libre. La columna es única y no poder guardar la corrección sería
 * peor que perder el ancla, así que ante la duda la clave se queda como está.
 */
function claveDisponibleParaMover(claveActual: string, claveNueva: string): boolean {
  const sigueLaConvencion = claveActual.startsWith('DOC:') || claveActual.startsWith('NOM:')
  if (!sigueLaConvencion || claveNueva === '' || claveNueva === claveActual) return false
  return db().prepare('SELECT 1 FROM clientes WHERE clave = ?').get(claveNueva) === undefined
}

/**
 * Corregir el NÚMERO DE PÓLIZA desde la planilla tiene que rehacer lo que se deriva de él, igual que
 * hace `editarPoliza` (polizas.ts): el `numero_normalizado` —la columna con la que el importador
 * engancha las filas de las planillas históricas con su póliza, y con la que la ficha de clientes
 * busca por número— y la clave. Sin esto el número quedaba corregido a la vista y la póliza seguía
 * sin encontrarse por el número nuevo hasta la próxima importación completa.
 */
function derivadasDelNumeroDePoliza(valor: string, fila: FilaCruda, confirmadoFlota: boolean): Record<string, unknown> {
  return { numero_normalizado: normalizarNumeroPoliza(valor) || null, ...claveMovidaDeLaPoliza(fila, { numero: valor }, confirmadoFlota) }
}

/** La compañía también entra en la clave ('POL:<cía>|<número>'), así que cambiarla la mueve igual. */
function derivadasDeLaCompania(valor: string, fila: FilaCruda, confirmadoFlota: boolean): Record<string, unknown> {
  return claveMovidaDeLaPoliza(fila, { compania: valor }, confirmadoFlota)
}

interface PolizaParaLaClave {
  clave: string
  fila_id: string | null
  cliente_id: number
  compania: string | null
  numero: string | null
  documento: string | null
  nombre: string | null
  patente: string | null
}

/**
 * La clave nueva de la póliza cuando el cambio la mueve, o {} si se queda donde está. La clave es la
 * identidad que comparten las cinco computadoras ('POL:<cía>|<número>'): si el número cambia y ella
 * no, deja de ser el ancla con la que la importación siguiente reconoce a esta póliza en la hoja.
 *
 * Se calcula con lo que tiene la PÓLIZA —su compañía, su cliente, su vehículo— y no con lo que muestra
 * la fila del mes, que puede tener copias propias: tiene que salir idéntica a la que arma el importador.
 *
 * Si la clave que le tocaría ya es de otra póliza se corta acá con el mismo mensaje que la ficha: la
 * columna es única, y dos pólizas con el mismo número en la misma compañía es algo para mirar en la
 * hoja, no algo para guardar callado. Tirar desde acá es seguro, como en el documento: las derivadas
 * se calculan antes del UPDATE, así que no queda nada a medias.
 */
function claveMovidaDeLaPoliza(fila: FilaCruda, cambio: { compania?: string; numero?: string }, confirmadoFlota = false): Record<string, unknown> {
  const polizaId = fila.poliza_id
  if (polizaId === null) return {}
  const actual = db()
    .prepare(
      `SELECT p.clave, p.fila_id, p.cliente_id, p.compania, p.numero, cl.documento, cl.nombre, v.patente
         FROM polizas p
         LEFT JOIN clientes cl ON cl.id = p.cliente_id
         LEFT JOIN vehiculos v ON v.id = p.vehiculo_id
        WHERE p.id = ?`,
    )
    .get(polizaId) as PolizaParaLaClave | undefined
  if (!actual) return {}

  const compania = cambio.compania ?? limpiar(actual.compania)
  const numero = cambio.numero ?? limpiar(actual.numero)
  const claveNueva = claveLibreParaLaPoliza({
    claveActual: actual.clave,
    polizaId,
    clienteId: actual.cliente_id,
    compania,
    numero,
    documento: actual.documento,
    nombre: actual.nombre,
    patente: actual.patente,
    filaId: actual.fila_id ?? `POL${polizaId}`,
    confirmadoFlota,
  })
  if (claveNueva === actual.clave) return {}
  return { clave: claveNueva }
}

const DESTINOS: Record<CampoEditable, DestinoDeCampo> = {
  sucursal: { tabla: 'clientes', columna: 'sucursal_texto', respaldoEnLaCuota: 'sucursal_texto', columnaEnLaCuota: 'sucursal_texto' },
  nombre: {
    tabla: 'clientes',
    columna: 'nombre',
    derivadas: derivadasDelNombre,
    respaldoEnLaCuota: 'cliente_nombre',
    columnaEnLaCuota: 'cliente_nombre',
  },
  telefono: { tabla: 'clientes', columna: 'telefono' },
  documento: {
    tabla: 'clientes',
    columna: 'documento',
    derivadas: derivadasDelDocumento,
    respaldoEnLaCuota: 'documento',
    columnaEnLaCuota: 'documento',
  },
  email: { tabla: 'clientes', columna: 'email' },
  direccion: { tabla: 'clientes', columna: 'direccion' },
  localidad: { tabla: 'clientes', columna: 'localidad' },

  diaVencimiento: {
    tabla: 'cuotas_mes',
    columna: 'dia_vencimiento',
    derivadas: (valor) => ({ dia_vencimiento_numero: interpretarDiaDeVencimiento(valor) }),
  },
  cuota: { tabla: 'cuotas_mes', columna: 'cuota', derivadas: (valor) => ({ cuota_monto: interpretarNumero(valor) }) },
  formaPago: { tabla: 'cuotas_mes', columna: 'forma_pago' },
  aviso: { tabla: 'cuotas_mes', columna: 'aviso' },
  avisarVto: { tabla: 'cuotas_mes', columna: 'avisar_vto' },
  observaciones: { tabla: 'cuotas_mes', columna: 'observaciones' },
  obsPago: { tabla: 'cuotas_mes', columna: 'obs_pago' },
  pago: {
    tabla: 'cuotas_mes',
    columna: 'pago',
    derivadas: (valor, fila) => ({ pago_fecha: interpretarFechaDePeriodo(valor, fila.periodo).iso }),
  },

  vehiculo: { tabla: 'vehiculos', columna: 'tipo' },
  marca: { tabla: 'vehiculos', columna: 'marca' },
  modelo: { tabla: 'vehiculos', columna: 'modelo' },
  patente: {
    tabla: 'vehiculos',
    columna: 'patente',
    derivadas: (valor) => ({ patente_normalizada: normalizarPatente(valor) || null }),
    respaldoEnLaCuota: 'patente',
    columnaEnLaCuota: 'patente',
  },
  anio: { tabla: 'vehiculos', columna: 'anio' },
  motor: { tabla: 'vehiculos', columna: 'motor' },
  chasis: { tabla: 'vehiculos', columna: 'chasis' },
  uso: { tabla: 'vehiculos', columna: 'uso' },
  color: { tabla: 'vehiculos', columna: 'color' },

  cobertura: { tabla: 'polizas', columna: 'cobertura' },
  compania: {
    tabla: 'polizas',
    columna: 'compania',
    derivadas: derivadasDeLaCompania,
    respaldoEnLaCuota: 'compania',
    columnaEnLaCuota: 'compania',
  },
  numeroPoliza: {
    tabla: 'polizas',
    columna: 'numero',
    derivadas: derivadasDelNumeroDePoliza,
    respaldoEnLaCuota: 'numero_poliza',
    columnaEnLaCuota: 'numero_poliza',
  },
  propuesta: { tabla: 'polizas', columna: 'propuesta', soloLocal: true },
  vigenciaDesde: { tabla: 'polizas', columna: 'vigencia_desde' },
  vigenciaHasta: { tabla: 'polizas', columna: 'vigencia_hasta' },
  prima: { tabla: 'polizas', columna: 'prima', derivadas: (valor) => ({ prima_monto: interpretarNumero(valor) }) },
  productor: { tabla: 'polizas', columna: 'productor' },
}

const NOMBRE_DE_CAMPO: Partial<Record<CampoEditable, string>> = {
  diaVencimiento: 'FECHA DE VENC',
  formaPago: 'FORMA DE PAGO',
  aviso: 'OB. AVISOS',
  obsPago: 'OBS PAGO',
  avisarVto: 'AVISAR VTO',
  numeroPoliza: 'POLIZA',
  propuesta: 'PROPUESTA',
  vigenciaDesde: 'DESDE',
  vigenciaHasta: 'HASTA',
  pago: 'CUANDO PAGO',
  vehiculo: 'VEHICULO',
}

/**
 * La vuelta de `NOMBRE_DE_CAMPO`: del rótulo que quedó anotado en el historial («FECHA DE VENC») al
 * campo con el que se edita la celda (`diaVencimiento`). Los campos sin rótulo propio quedan igual
 * para los dos lados (`NOMBRE_DE_CAMPO[campo] ?? campo` es lo que anotó `editarCelda`), así que armar
 * el mapa al revés alcanza para reconocer cualquier entrada de tipo `edicion`. La usa `deshacer.ts`
 * para saber, dado un renglón del historial, qué campo hay que volver a escribir.
 */
const CAMPO_POR_ETIQUETA: Partial<Record<string, CampoEditable>> = Object.fromEntries(
  (Object.keys(DESTINOS) as CampoEditable[]).map((campo) => [NOMBRE_DE_CAMPO[campo] ?? campo, campo]),
)

export function campoEditableDesdeEtiqueta(etiqueta: string): CampoEditable | null {
  return CAMPO_POR_ETIQUETA[etiqueta] ?? null
}

function idDelDestino(destino: DestinoDeCampo, fila: FilaCruda): number | null {
  if (destino.tabla === 'cuotas_mes') return fila.cuota_id
  if (destino.tabla === 'clientes') return fila.cliente_id
  if (destino.tabla === 'vehiculos') return fila.vehiculo_id
  return fila.poliza_id
}

export function editarCelda(filaId: string, campo: CampoEditable, valor: string, actor: SesionUsuario, confirmadoFlota = false): FilaCartera {
  const destino = DESTINOS[campo]
  if (!destino) throw new ErrorDeNegocio('Ese campo no se puede editar desde la planilla.')
  const fila = buscarFila(texto(filaId, 'La fila', 1, 64))
  exigirMesAbierto(fila.periodo, actor)

  const nuevo = limpiar(valor)
  const anterior = limpiar((fila as unknown as Record<string, unknown>)[destino.columna === 'nombre' ? 'nombre' : campoALectura(campo)])
  if (nuevo === anterior) return devolverFila(fila.fila_id)

  let tabla = destino.tabla
  let id = idDelDestino(destino, fila)
  let columna = destino.columna
  if (id === null) {
    // La fila no tiene cliente, vehículo o póliza propios (mes viejo cuya póliza ya no está):
    // se guarda en la copia que la cuota conserva de ese dato, si la hay.
    if (!destino.respaldoEnLaCuota) {
      throw new ErrorDeNegocio('Esa columna pertenece a una póliza que ya no está en la cartera, así que no se puede editar desde acá.')
    }
    tabla = 'cuotas_mes'
    id = fila.cuota_id
    columna = destino.respaldoEnLaCuota
  }

  const derivadas = tabla === destino.tabla ? (destino.derivadas?.(nuevo, fila, confirmadoFlota) ?? {}) : {}
  const asignaciones = [`${columna} = @valor`, ...Object.keys(derivadas).map((c) => `${c} = @${c}`), 'actualizado_en = @ahora']
  db()
    .prepare(`UPDATE ${tabla} SET ${asignaciones.join(', ')} WHERE id = @id`)
    .run({ valor: nuevo === '' ? null : nuevo, ...derivadas, ahora: ahoraIso(), id })

  // La fila del mes guarda su propia copia de estas columnas: se actualizan las dos para que no discrepen.
  if (destino.columnaEnLaCuota && tabla !== 'cuotas_mes') {
    db()
      .prepare(`UPDATE cuotas_mes SET ${destino.columnaEnLaCuota} = ?, actualizado_en = ? WHERE id = ?`)
      .run(nuevo === '' ? null : nuevo, ahoraIso(), fila.cuota_id)
  }

  // La propuesta no tiene columna en la hoja: encolarla dejaría una entrada que la subida no sabe
  // dónde escribir y que quedaría para siempre en «no se pudo».
  if (!destino.soloLocal) {
    encolar({ operacion: 'actualizar', pestana: fila.pestana, filaId: fila.fila_id, campos: { [campoDeLaHoja(campo)]: nuevo } }, actor)
  }

  registrarCambio(actor, {
    accion: 'edicion',
    tabla,
    registroId: id,
    filaId: fila.fila_id,
    campo: NOMBRE_DE_CAMPO[campo] ?? campo,
    valorAnterior: anterior || null,
    valorNuevo: nuevo || null,
  })
  return devolverFila(fila.fila_id)
}

/** Nombre de la propiedad de FilaCruda que corresponde a cada campo editable. */
function campoALectura(campo: CampoEditable): string {
  const mapa: Partial<Record<CampoEditable, string>> = {
    diaVencimiento: 'dia_vencimiento',
    formaPago: 'forma_pago',
    numeroPoliza: 'numero_poliza',
    vigenciaDesde: 'vigencia_desde',
    vigenciaHasta: 'vigencia_hasta',
    avisarVto: 'avisar_vto',
    obsPago: 'obs_pago',
  }
  return mapa[campo] ?? campo
}

// ---------------------------------------------------------------------------
// Avisar por WhatsApp
// ---------------------------------------------------------------------------

/** Deja el teléfono en el formato que espera wa.me: sólo dígitos, con 54 9 adelante si es argentino. */
export function telefonoParaWhatsapp(telefono: string | null): string {
  const digitos = limpiar(telefono).replace(/\D+/g, '')
  if (!digitos) return ''
  if (digitos.startsWith('54')) return digitos.length >= 12 && !digitos.startsWith('549') ? `549${digitos.slice(2)}` : digitos
  if (digitos.startsWith('0')) return `549${digitos.slice(1)}`
  return `549${digitos}`
}

export function armarMensaje(plantilla: string, fila: FilaCartera): string {
  return aplicarPlantilla(plantilla, {
    nombre: saludoDe(fila.nombre),
    // Las plantillas ya traen el «$» delante de {cuota} y la planilla escribe la cuota con el suyo
    // («$ 18.500»): sin esto el mensaje decía «por $$ 18.500».
    cuota: fila.cuota?.replace(/^\s*\$\s*/, '') ?? null,
    vencimiento: fila.diaVencimiento,
    patente: fila.patente,
    compania: fila.compania,
  })
}

/** «ENVIADO 11»: lo que antes había que escribir a mano en OB. AVISOS, ahora lo deja puesto el aviso. */
function textoEnviado(hoy: string): string {
  return `ENVIADO ${Number(hoy.slice(8, 10))}`
}

export function prepararAviso(filaId: string, actor: SesionUsuario): AvisoPreparado {
  return prepararAvisoDeCuota(filaId, actor, true)
}

/**
 * Marca la fila como ENVIADO sin abrir WhatsApp. Es para cuando ya se avisó por otro lado —se lo dijeron
 * por teléfono, en el mostrador, o el WhatsApp se mandó desde el celular— y lo único que falta es que la
 * planilla lo diga. Deja exactamente lo mismo que el botón de WhatsApp: ENVIADO, la fecha de hoy, la
 * fila en «Avisados hoy» y el mismo renglón en el historial (con la aclaración de que fue a mano).
 */
export function marcarAvisado(filaId: string, actor: SesionUsuario): FilaCartera {
  const cruda = buscarFila(texto(filaId, 'La fila', 1, 64))
  exigirMesAbierto(cruda.periodo, actor)
  const hoy = hoyLocal()
  const aviso = textoEnviado(hoy)

  db()
    .prepare(`UPDATE cuotas_mes SET aviso = ?, aviso_enviado = 1, fecha_envio = ?, actualizado_en = ? WHERE id = ?`)
    .run(aviso, hoy, ahoraIso(), cruda.cuota_id)
  encolar({ operacion: 'actualizar', pestana: cruda.pestana, filaId: cruda.fila_id, campos: { aviso, fecha_envio: hoy } }, actor)

  registrarCambio(actor, {
    accion: 'aviso',
    tabla: 'cuotas_mes',
    registroId: cruda.cuota_id,
    filaId: cruda.fila_id,
    campo: 'OB. AVISOS',
    valorAnterior: cruda.aviso,
    valorNuevo: `${aviso} (marcado a mano)`,
  })
  return devolverFila(cruda.fila_id)
}

/**
 * Deshace un aviso marcado por error (el botón «Deshacer» del historial de la fila): vuelve `aviso` a
 * lo que decía antes y borra la fecha de envío y la marca de enviado. Que además de arreglar la
 * columna la fila salga de «Avisados hoy» es la razón de tocar las tres: ese contador se fija en
 * `fechaEnvio`, no en el texto de `aviso` (ver `entraEnElContador` en `PlanillaDelMes.tsx`), así que
 * limpiar sólo `aviso` la habría dejado contada igual.
 *
 * `valorAnterior` ya lo tiene el historial —es lo que anotó `marcarAvisado`/`prepararAvisoDeCuota`
 * antes de escribir ENVIADO— así que no hace falta reconstruirlo acá.
 */
export function deshacerAviso(filaId: string, valorAnterior: string | null, actor: SesionUsuario): FilaCartera {
  const cruda = buscarFila(texto(filaId, 'La fila', 1, 64))
  exigirMesAbierto(cruda.periodo, actor)

  db()
    .prepare(`UPDATE cuotas_mes SET aviso = ?, aviso_enviado = 0, fecha_envio = NULL, actualizado_en = ? WHERE id = ?`)
    .run(valorAnterior, ahoraIso(), cruda.cuota_id)
  encolar(
    { operacion: 'actualizar', pestana: cruda.pestana, filaId: cruda.fila_id, campos: { aviso: valorAnterior ?? '', fecha_envio: '' } },
    actor,
  )

  registrarCambio(actor, {
    accion: 'aviso',
    tabla: 'cuotas_mes',
    registroId: cruda.cuota_id,
    filaId: cruda.fila_id,
    campo: 'OB. AVISOS',
    valorAnterior: cruda.aviso,
    valorNuevo: valorAnterior,
  })
  return devolverFila(cruda.fila_id)
}

/**
 * Arma el mensaje de WhatsApp de una cuota y, si el mes está abierto, deja la fila como ENVIADO.
 *
 * `exigirAbierto = false` es lo que usa la mora, que persigue deudas de meses ya cerrados: al cliente
 * se le puede escribir igual, pero la planilla de un mes cerrado no se toca (ni acá ni en la hoja).
 * El aviso queda igual en el historial, así se sabe quién escribió y cuándo.
 *
 * `plantilla` la manda Marketing cuando se avisa desde un segmento con otro mensaje. Sin ella se usa
 * la de vencimiento, que es la del botón «Avisar» de siempre.
 */
export function prepararAvisoDeCuota(
  filaId: string,
  actor: SesionUsuario,
  exigirAbierto: boolean,
  plantilla?: string,
): AvisoPreparado & { marcada: boolean } {
  const cruda = buscarFila(texto(filaId, 'La fila', 1, 64))
  if (exigirAbierto) exigirMesAbierto(cruda.periodo, actor)
  // La mora avisa cuotas de meses cerrados (sin exigir el mes abierto), pero un EMPLEADO igual espera.
  if (!exigirAbierto && actor.rol === 'EMPLEADO') exigirQueElMesEsteAbierto()
  const fila = aFila(cruda, diasCoberturaPorCompania())

  const telefono = telefonoParaWhatsapp(fila.telefono)
  if (!telefono) throw new ErrorDeNegocio(`«${fila.nombre ?? 'La fila'}» no tiene teléfono cargado: completá la columna TELÉFONO y probá de nuevo.`)

  const mensaje = armarMensaje(plantilla?.trim() ? plantilla : plantillaDeAviso(), fila)
  const hoy = hoyLocal()
  const aviso = textoEnviado(hoy)
  const periodos = periodosDisponibles()
  const marcada = periodos.length === 0 || periodos[0]!.periodo === cruda.periodo

  if (marcada) {
    db()
      .prepare(`UPDATE cuotas_mes SET aviso = ?, aviso_enviado = 1, fecha_envio = ?, actualizado_en = ? WHERE id = ?`)
      .run(aviso, hoy, ahoraIso(), cruda.cuota_id)
    encolar({ operacion: 'actualizar', pestana: cruda.pestana, filaId: cruda.fila_id, campos: { aviso, fecha_envio: hoy } }, actor)
  }

  registrarCambio(actor, {
    accion: 'aviso',
    tabla: 'cuotas_mes',
    registroId: cruda.cuota_id,
    filaId: cruda.fila_id,
    campo: 'OB. AVISOS',
    valorAnterior: cruda.aviso,
    valorNuevo: marcada ? aviso : `AVISADO POR MORA (${hoy}, ${cruda.periodo} ya cerrado)`,
  })

  return {
    url: `https://wa.me/${telefono}?text=${encodeURIComponent(mensaje)}`,
    mensaje,
    telefono,
    fila: devolverFila(cruda.fila_id),
    marcada,
  }
}

// ---------------------------------------------------------------------------
// Registrar pago
// ---------------------------------------------------------------------------

/** El _ID que lleva el pago de una fila de la planilla. Es fijo: registrarlo dos veces lo corrige. */
export function idDeLaFilaDelPago(cuotaFilaId: string): string {
  return `PAGO:${cuotaFilaId}`
}

/**
 * El _ID del pago ADELANTADO que se cobra desde una fila: la cuota del mes que viene, pagada hoy. Es
 * fijo por la misma razón: adelantarla dos veces corrige el adelanto en vez de cobrar dos veces.
 */
export function idDeLaFilaDelAdelanto(cuotaFilaId: string): string {
  return `PAGO:ADELANTO:${cuotaFilaId}`
}

/** Id del pago ya registrado para esa cuota, o null. Lo usa el ticket, que se imprime después. */
export function idDelPagoDeLaCuota(cuotaFilaId: string): number | null {
  const fila = db().prepare('SELECT id FROM pagos WHERE fila_id = ?').get(idDeLaFilaDelPago(cuotaFilaId)) as
    | { id: number }
    | undefined
  return fila?.id ?? null
}

/** Id del pago adelantado cobrado desde esa cuota, o null. */
export function idDelAdelantoDeLaCuota(cuotaFilaId: string): number | null {
  const fila = db().prepare('SELECT id FROM pagos WHERE fila_id = ?').get(idDeLaFilaDelAdelanto(cuotaFilaId)) as
    | { id: number }
    | undefined
  return fila?.id ?? null
}

function exigirEstadoDeCobro(valor: unknown): EstadoDeCobro {
  const estado = limpiar(valor) || 'PAGO'
  if (!(ESTADOS_DE_COBRO as readonly string[]).includes(estado)) {
    throw new ErrorDeNegocio('El estado del cobro tiene que ser «Pagó» o «Imputado».')
  }
  return estado as EstadoDeCobro
}

function exigirAlcance(valor: unknown): AlcanceDelPago {
  const alcance = limpiar(valor) || 'MES'
  if (!(ALCANCES_DEL_PAGO as readonly string[]).includes(alcance)) {
    throw new ErrorDeNegocio('Elegí qué cuota se paga: la de este mes, la del mes anterior, la del mes que viene o las dos.')
  }
  return alcance as AlcanceDelPago
}

function exigirModoDeAdelanto(valor: unknown): ModoDeAdelanto {
  const modo = limpiar(valor)
  if (!(MODOS_DE_ADELANTO as readonly string[]).includes(modo)) {
    throw new ErrorDeNegocio('Elegí qué hacer con la cuota adelantada: acreditarla al mes siguiente o dejarla pendiente para imputar.')
  }
  return modo as ModoDeAdelanto
}

/** Lo que tiene en común el cobro de una fila (este mes) y el adelanto de la que viene. */
interface CobroDeFila {
  fila: FilaCruda
  fecha: string
  fechaIso: string
  medio: string
  sucursal: string
  estadoCobro: EstadoDeCobro
}

/**
 * Registra el pago de una fila de la planilla del mes. Según `alcance`, cobra esta cuota (lo normal),
 * la del mes que viene por adelantado, o las dos juntas: es el caso de quien viene a pagar dos cuotas
 * el mismo mes.
 *
 * Con `estadoCobro` IMPUTADO la fila NO queda paga: la agencia le imputó la cuota a la compañía y el
 * cliente todavía no transfirió (con AGS se hace así). El pago queda registrado con ese estado, a la
 * vista en la planilla y en la caja pero sin sumar plata; cuando el cliente paga, se vuelve a
 * registrar como «Pagó» y recién ahí la fila queda paga y la caja lo cuenta.
 */
export function registrarPago(filaId: string, datos: DatosDePago, actor: SesionUsuario): FilaCartera {
  const fila = buscarFila(texto(filaId, 'La fila', 1, 64))
  // A propósito NO se llama `exigirMesAbierto` acá: cobrar una cuota vencida de un mes ya cerrado es
  // el pan de cada día en el mostrador (el cliente que debe dos o tres meses y viene a pagarlos todos
  // juntos), y no tiene nada que ver con editar la planilla vieja. Esa edición sigue restringida para
  // un EMPLEADO; registrar un cobro, no. Eso sí: mientras el mes de hoy no se abrió, un EMPLEADO espera.
  if (actor.rol === 'EMPLEADO') exigirQueElMesEsteAbierto()
  const fecha = limpiar(datos.fecha) || hoyLocal()
  const fechaIso = interpretarFecha(fecha, Number(fila.periodo.slice(0, 4))).iso
  if (!fechaIso) throw new ErrorDeNegocio(`«${fecha}» no es una fecha válida. Usá el formato día/mes/año.`)
  const medio = limpiar(datos.medioDePago)
  const estadoCobro = exigirEstadoDeCobro(datos.estadoCobro)
  const alcance = exigirAlcance(datos.alcance)
  const cobro: CobroDeFila = { fila, fecha, fechaIso, medio, sucursal: limpiar(datos.sucursal) || actor.sucursal.nombre, estadoCobro }

  // Lo del adelanto se valida ANTES de tocar nada: si falta el modo, no queda cobrada media operación.
  const adelanto =
    alcance === 'MES' || alcance === 'ANTERIOR'
      ? null
      : { importe: limpiar(datos.adelanto?.importe) || limpiar(fila.cuota), modo: exigirModoDeAdelanto(datos.adelanto?.modo) }

  if (alcance === 'ANTERIOR') {
    // La cuota vencida del mes anterior de la misma póliza: se cobra ella, no la de esta fila.
    const anterior = db()
      .prepare(`SELECT fila_id FROM cuotas_mes WHERE poliza_id = ? AND periodo = ? AND dada_de_baja = 0 ORDER BY id LIMIT 1`)
      .get(fila.poliza_id, periodoAnteriorA(fila.periodo)) as { fila_id: string } | undefined
    if (!anterior) {
      throw new ErrorDeNegocio(`Esta póliza no tiene cuota de ${nombreDePeriodo(periodoAnteriorA(fila.periodo))} en la planilla.`)
    }
    const filaAnterior = buscarFila(anterior.fila_id)
    cobrarLaCuotaDelMes({ ...cobro, fila: filaAnterior }, limpiar(datos.importe) || limpiar(filaAnterior.cuota), actor)
    return devolverFila(fila.fila_id)
  }
  if (alcance !== 'ADELANTADO') cobrarLaCuotaDelMes(cobro, limpiar(datos.importe) || limpiar(fila.cuota), actor)
  if (adelanto) cobrarLaCuotaAdelantada(cobro, adelanto.importe, adelanto.modo, actor)
  return devolverFila(fila.fila_id)
}

function cobrarLaCuotaDelMes(cobro: CobroDeFila, importe: string, actor: SesionUsuario): void {
  const { fila, fecha, fechaIso, medio, estadoCobro } = cobro
  const ahora = ahoraIso()
  db().transaction(() => {
    // Un IMPUTADO no escribe CUANDO PAGO: para la planilla (y para la hoja) la cuota sigue sin pagar.
    if (estadoCobro === 'PAGO') {
      db()
        .prepare(`UPDATE cuotas_mes SET pago = ?, pago_fecha = ?, actualizado_en = ? WHERE id = ?`)
        .run(fecha, fechaIso, ahora, fila.cuota_id)
    }
    guardarPago(
      {
        filaId: idDeLaFilaDelPago(fila.fila_id),
        cuotaFilaId: fila.fila_id,
        clienteId: fila.cliente_id,
        polizaId: fila.poliza_id,
        clienteNombre: fila.nombre,
        documento: fila.documento,
        compania: fila.compania,
        numeroPoliza: fila.numero_poliza,
        patente: fila.patente,
        sucursalCliente: fila.sucursal,
        sucursalCobro: cobro.sucursal,
        fecha,
        fechaIso,
        importe: importe || null,
        medio: medio || null,
        periodo: fila.periodo,
        observaciones: null,
        resultado: normalizarResultado(null),
        estadoCobro,
        adelantoModo: null,
      },
      actor,
    )
  })()

  if (estadoCobro === 'PAGO') {
    encolar({ operacion: 'actualizar', pestana: fila.pestana, filaId: fila.fila_id, campos: { pago: fecha } }, actor)
  }

  registrarCambio(actor, {
    accion: 'pago',
    tabla: 'cuotas_mes',
    registroId: fila.cuota_id,
    filaId: fila.fila_id,
    campo: estadoCobro === 'IMPUTADO' ? 'IMPUTADO (falta cobrar)' : 'CUANDO PAGO',
    valorAnterior: fila.pago,
    valorNuevo: `${fecha}${importe ? ` · ${importe}` : ''}${medio ? ` · ${medio}` : ''}`,
  })
}

/**
 * La cuota del mes que viene, cobrada desde la fila de este mes. El pago se guarda con el período
 * siguiente, así la rendición lo rinde en el mes que paga, y con el modo elegido:
 *  - ACREDITAR: si la fila del mes que viene ya existe, queda paga ahora mismo; si no, nace paga
 *    cuando se cierre el mes (ver `cerrarMes`).
 *  - PENDIENTE: el pago queda a la vista en la fila del mes que viene, para imputarlo a mano cuando
 *    se controle el general (ver `imputarAdelanto`).
 */
function cobrarLaCuotaAdelantada(cobro: CobroDeFila, importe: string, modo: ModoDeAdelanto, actor: SesionUsuario): void {
  const { fila, fecha, fechaIso, medio, estadoCobro } = cobro
  const periodo = periodoSiguiente(fila.periodo)
  const filaDelMesQueViene = db()
    .prepare(`SELECT id, fila_id, pestana FROM cuotas_mes WHERE poliza_id = ? AND periodo = ? AND dada_de_baja = 0 ORDER BY id LIMIT 1`)
    .get(fila.poliza_id, periodo) as { id: number; fila_id: string; pestana: string } | undefined
  const seAcreditaYa = modo === 'ACREDITAR' && estadoCobro === 'PAGO' && filaDelMesQueViene !== undefined

  db().transaction(() => {
    guardarPago(
      {
        filaId: idDeLaFilaDelAdelanto(fila.fila_id),
        cuotaFilaId: seAcreditaYa ? filaDelMesQueViene!.fila_id : null,
        clienteId: fila.cliente_id,
        polizaId: fila.poliza_id,
        clienteNombre: fila.nombre,
        documento: fila.documento,
        compania: fila.compania,
        numeroPoliza: fila.numero_poliza,
        patente: fila.patente,
        sucursalCliente: fila.sucursal,
        sucursalCobro: cobro.sucursal,
        fecha,
        fechaIso,
        importe: importe || null,
        medio: medio || null,
        periodo,
        observaciones: `Pago adelantado, cobrado en ${nombreDePeriodo(fila.periodo)}`,
        resultado: normalizarResultado(null),
        estadoCobro,
        adelantoModo: modo,
      },
      actor,
    )
    if (seAcreditaYa) {
      db()
        .prepare(`UPDATE cuotas_mes SET pago = ?, pago_fecha = ?, actualizado_en = ? WHERE id = ?`)
        .run(fecha, fechaIso, ahoraIso(), filaDelMesQueViene!.id)
    }
  })()

  if (seAcreditaYa) {
    encolar({ operacion: 'actualizar', pestana: filaDelMesQueViene!.pestana, filaId: filaDelMesQueViene!.fila_id, campos: { pago: fecha } }, actor)
  }

  registrarCambio(actor, {
    accion: 'pago',
    tabla: 'cuotas_mes',
    registroId: fila.cuota_id,
    filaId: fila.fila_id,
    campo: 'PAGO ADELANTADO',
    valorAnterior: null,
    valorNuevo: `${nombreDePeriodo(periodo)} · ${fecha}${importe ? ` · ${importe}` : ''}${medio ? ` · ${medio}` : ''} · ${
      seAcreditaYa ? 'acreditado' : modo === 'ACREDITAR' ? 'se acredita al armar el mes' : 'pendiente de imputar'
    }${estadoCobro === 'IMPUTADO' ? ' · IMPUTADO (falta cobrar)' : ''}`,
  })
}

/**
 * Imputa a una fila el pago adelantado que la esperaba: la fila queda paga con la fecha en que se
 * cobró el adelanto, y el pago pasa a apuntarla. Es el paso a mano de un adelanto PENDIENTE (o de uno
 * ACREDITAR cuya fila apareció por otro camino que el cierre de mes, por ejemplo una reactivación).
 */
export function imputarAdelanto(filaId: string, actor: SesionUsuario): FilaCartera {
  const fila = buscarFila(texto(filaId, 'La fila', 1, 64))
  exigirMesAbierto(fila.periodo, actor)
  if (fila.pago_adelantado_id === null) {
    throw new ErrorDeNegocio('Esta fila no tiene ningún pago adelantado esperando. Actualizá la pantalla.')
  }
  const pago = db()
    .prepare('SELECT id, fecha, fecha_iso, importe, estado_cobro FROM pagos WHERE id = ?')
    .get(fila.pago_adelantado_id) as { id: number; fecha: string | null; fecha_iso: string | null; importe: string | null; estado_cobro: string | null }
  const fecha = limpiar(pago.fecha) || limpiar(pago.fecha_iso) || hoyLocal()
  const fechaIso = limpiar(pago.fecha_iso) || interpretarFecha(fecha, Number(fila.periodo.slice(0, 4))).iso || hoyLocal()
  const ahora = ahoraIso()

  db().transaction(() => {
    db().prepare('UPDATE pagos SET cuota_fila_id = ?, actualizado_en = ? WHERE id = ?').run(fila.fila_id, ahora, pago.id)
    // Un adelanto IMPUTADO (todavía sin cobrar al cliente) se ata a la fila pero no la deja paga.
    if (limpiar(pago.estado_cobro) !== 'IMPUTADO') {
      db()
        .prepare(`UPDATE cuotas_mes SET pago = ?, pago_fecha = ?, actualizado_en = ? WHERE id = ?`)
        .run(fecha, fechaIso, ahora, fila.cuota_id)
    }
  })()

  if (limpiar(pago.estado_cobro) !== 'IMPUTADO') {
    encolar({ operacion: 'actualizar', pestana: fila.pestana, filaId: fila.fila_id, campos: { pago: fecha } }, actor)
  }
  registrarCambio(actor, {
    accion: 'pago',
    tabla: 'cuotas_mes',
    registroId: fila.cuota_id,
    filaId: fila.fila_id,
    campo: 'CUANDO PAGO',
    valorAnterior: fila.pago,
    valorNuevo: `${fecha}${pago.importe ? ` · ${pago.importe}` : ''} (pago adelantado)`,
  })
  return devolverFila(fila.fila_id)
}

// ---------------------------------------------------------------------------
// Dar de baja
// ---------------------------------------------------------------------------

/**
 * El alta de una baja hecha en la aplicación, con la foto completa de la fila.
 *
 * Antes se guardaban nada más que nombre, documento, compañía, póliza, patente, sucursal y motivo, y
 * una póliza anulada perdía todo el resto de lo que decía la cartera. Ahora se guarda todo: la póliza
 * puede cambiar (o renovarse con otro vehículo) después de la baja, y lo que hay que poder mirar es
 * cómo estaba el día que se fue.
 *
 * Lo comparten `darDeBaja` (la baja desde la planilla del mes) y `darDeBajaPoliza` (la baja de una
 * póliza que no está en el mes abierto), para que las dos guarden exactamente lo mismo.
 */
export const INSERT_BAJA = `
  INSERT INTO bajas (fila_id, pestana, periodo, mes_texto, poliza_id, cliente_id, cliente_nombre, documento, compania,
                     numero_poliza, patente, sucursal_texto, motivo, fecha_baja, fecha_baja_iso, observaciones,
                     nota, hecha_en_la_app, cuota_fila_id,
                     telefono, email, direccion, localidad, cobertura, propuesta, cuota, dia_vencimiento, forma_pago,
                     prima, productor, vigencia_desde, vigencia_hasta, alta, vehiculo_id, tipo_vehiculo, marca, modelo,
                     anio, motor, chasis, uso, color,
                     creado_en, actualizado_en)
  VALUES (@fila_id, @pestana, @periodo, @mes_texto, @poliza_id, @cliente_id, @cliente_nombre, @documento, @compania,
          @numero_poliza, @patente, @sucursal_texto, @motivo, @fecha_baja, @fecha_baja_iso, @observaciones,
          @nota, 1, @cuota_fila_id,
          @telefono, @email, @direccion, @localidad, @cobertura, @propuesta, @cuota, @dia_vencimiento, @forma_pago,
          @prima, @productor, @vigencia_desde, @vigencia_hasta, @alta, @vehiculo_id, @tipo_vehiculo, @marca, @modelo,
          @anio, @motor, @chasis, @uso, @color,
          @ahora, @ahora)
  ON CONFLICT(fila_id) DO UPDATE SET
    motivo = excluded.motivo, nota = excluded.nota, fecha_baja = excluded.fecha_baja,
    fecha_baja_iso = excluded.fecha_baja_iso, actualizado_en = excluded.actualizado_en,
    -- Si el registro ya existía es porque la misma baja llegó antes por la hoja (la hizo otra
    -- computadora, o ésta y se reimportó): desde ahora es una baja de la aplicación, con su cuota,
    -- su mes y todo lo que hace falta para poder deshacerla.
    hecha_en_la_app = 1, cuota_fila_id = excluded.cuota_fila_id, periodo = excluded.periodo,
    mes_texto = excluded.mes_texto, poliza_id = COALESCE(excluded.poliza_id, bajas.poliza_id),
    cliente_id = COALESCE(excluded.cliente_id, bajas.cliente_id), cliente_nombre = excluded.cliente_nombre,
    documento = excluded.documento, compania = excluded.compania, numero_poliza = excluded.numero_poliza,
    patente = excluded.patente, sucursal_texto = excluded.sucursal_texto, observaciones = excluded.observaciones,
    telefono = excluded.telefono, email = excluded.email, direccion = excluded.direccion,
    localidad = excluded.localidad, cobertura = excluded.cobertura, propuesta = excluded.propuesta,
    cuota = excluded.cuota, dia_vencimiento = excluded.dia_vencimiento, forma_pago = excluded.forma_pago,
    prima = excluded.prima, productor = excluded.productor, vigencia_desde = excluded.vigencia_desde,
    vigencia_hasta = excluded.vigencia_hasta, alta = excluded.alta, vehiculo_id = excluded.vehiculo_id,
    tipo_vehiculo = excluded.tipo_vehiculo, marca = excluded.marca, modelo = excluded.modelo,
    anio = excluded.anio, motor = excluded.motor, chasis = excluded.chasis, uso = excluded.uso, color = excluded.color`

export function darDeBaja(filaId: string, datos: DatosDeBaja, actor: SesionUsuario): null {
  const fila = buscarFila(texto(filaId, 'La fila', 1, 64))
  // A propósito NO se llama `exigirMesAbierto`: igual que cobrar, dar de baja al deudor que pasó de mes
  // (la póliza ya vencida en una planilla anterior) tiene que poder hacerlo cualquier usuario con Cartera.
  // Mientras el mes de hoy no se abrió, un EMPLEADO espera igual que para cobrar.
  if (actor.rol === 'EMPLEADO') exigirQueElMesEsteAbierto()
  const motivo = datos.motivo
  if (!MOTIVOS_DE_BAJA.includes(motivo as MotivoDeBaja)) throw new ErrorDeNegocio('Elegí un motivo de baja de la lista.')
  const nota = limpiar(datos.nota)
  const hoy = hoyLocal()
  const ahora = ahoraIso()

  db().transaction(() => {
    db()
      .prepare(INSERT_BAJA)
      .run({
        fila_id: `BAJA:${fila.fila_id}`,
        pestana: PESTANA_APP,
        periodo: fila.periodo,
        mes_texto: fila.periodo,
        poliza_id: fila.poliza_id,
        cliente_id: fila.cliente_id,
        cliente_nombre: fila.nombre,
        documento: fila.documento,
        compania: fila.compania,
        numero_poliza: fila.numero_poliza,
        patente: fila.patente,
        sucursal_texto: fila.sucursal,
        motivo,
        fecha_baja: hoy,
        fecha_baja_iso: hoy,
        observaciones: fila.observaciones,
        nota: nota || null,
        cuota_fila_id: fila.fila_id,
        // La foto de la fila en el momento de la baja: todo lo demás que decía la cartera.
        telefono: fila.telefono,
        email: fila.email,
        direccion: fila.direccion,
        localidad: fila.localidad,
        cobertura: fila.cobertura,
        propuesta: fila.propuesta,
        cuota: fila.cuota,
        dia_vencimiento: fila.dia_vencimiento,
        forma_pago: fila.forma_pago,
        prima: fila.prima,
        productor: fila.productor,
        vigencia_desde: fila.vigencia_desde,
        vigencia_hasta: fila.vigencia_hasta,
        alta: fila.alta,
        vehiculo_id: fila.vehiculo_id,
        tipo_vehiculo: fila.vehiculo,
        marca: fila.marca,
        modelo: fila.modelo,
        anio: fila.anio,
        motor: fila.motor,
        chasis: fila.chasis,
        uso: fila.uso,
        color: fila.color,
        ahora,
      })
    db().prepare('UPDATE cuotas_mes SET dada_de_baja = 1, actualizado_en = ? WHERE id = ?').run(ahora, fila.cuota_id)
    if (fila.poliza_id !== null) {
      db().prepare('UPDATE polizas SET activa = 0, actualizado_en = ? WHERE id = ?').run(ahora, fila.poliza_id)
    }
  })()

  // En la hoja: primero se agrega a BAJAS y después se saca de la planilla del mes (ese orden importa:
  // si algo falla en el medio, la fila queda en los dos lados y no perdida).
  const pestanaBajas = pestanaDeBajas(fila.periodo)
  registrarFilaDeLaApp({ filaId: `BAJA:${fila.fila_id}`, pestana: pestanaBajas, tipoPestana: 'BAJAS', periodo: fila.periodo })
  encolar(
    {
      operacion: 'crear',
      pestana: pestanaBajas,
      filaId: `BAJA:${fila.fila_id}`,
      campos: { ...camposDeLaFila(fila), motivo, fecha_baja: hoy, mes: fila.periodo, observaciones: nota || fila.observaciones || '' },
    },
    actor,
  )
  encolar({ operacion: 'borrar', pestana: fila.pestana, filaId: fila.fila_id, campos: {} }, actor)

  registrarCambio(actor, {
    accion: 'baja',
    tabla: 'cuotas_mes',
    registroId: fila.cuota_id,
    filaId: fila.fila_id,
    campo: 'BAJA',
    valorAnterior: null,
    valorNuevo: `${motivo}${nota ? ` · ${nota}` : ''}`,
  })
  return null
}

/** Cambia el motivo y la nota de una baja ya hecha (ej.: se anotó «vendió» y en realidad fue falta de pago). */
export function editarBaja(bajaId: number, datos: DatosDeBaja, actor: SesionUsuario): null {
  // Mientras el mes de hoy no se abrió, un EMPLEADO espera.
  if (actor.rol === 'EMPLEADO') exigirQueElMesEsteAbierto()
  const baja = db().prepare('SELECT id, fila_id, periodo, motivo, nota, observaciones, cuota_fila_id FROM bajas WHERE id = ?').get(bajaId) as
    | { id: number; fila_id: string; periodo: string | null; motivo: string | null; nota: string | null; observaciones: string | null; cuota_fila_id: string | null }
    | undefined
  if (!baja) throw new ErrorDeNegocio('No se encontró esa baja.')
  if (!MOTIVOS_DE_BAJA.includes(datos.motivo as MotivoDeBaja)) throw new ErrorDeNegocio('Elegí un motivo de baja de la lista.')
  const nota = limpiar(datos.nota)
  db().prepare('UPDATE bajas SET motivo = ?, nota = ?, actualizado_en = ? WHERE id = ?').run(datos.motivo, nota || null, ahoraIso(), baja.id)

  encolar(
    {
      operacion: 'actualizar',
      pestana: bajaEnLaHoja(baja.id, baja.fila_id),
      filaId: baja.fila_id,
      campos: { motivo: datos.motivo, observaciones: nota || baja.observaciones || '' },
    },
    actor,
  )
  registrarCambio(actor, {
    accion: 'edicion',
    tabla: 'bajas',
    registroId: baja.id,
    filaId: baja.cuota_fila_id,
    campo: 'BAJA',
    valorAnterior: `${baja.motivo ?? ''}${baja.nota ? ` · ${baja.nota}` : ''}`,
    valorNuevo: `${datos.motivo}${nota ? ` · ${nota}` : ''}`,
  })
  return null
}

export function deshacerBaja(bajaId: number, actor: SesionUsuario): FilaBaja[] {
  // Mientras el mes de hoy no se abrió, un EMPLEADO espera.
  if (actor.rol === 'EMPLEADO') exigirQueElMesEsteAbierto()
  const baja = db().prepare('SELECT * FROM bajas WHERE id = ?').get(bajaId) as
    | { id: number; fila_id: string; pestana: string; cuota_fila_id: string | null; hecha_en_la_app: number; periodo: string | null; poliza_id: number | null; motivo: string | null }
    | undefined
  if (!baja) throw new ErrorDeNegocio('No se encontró esa baja.')
  if (baja.hecha_en_la_app !== 1 || !baja.cuota_fila_id) {
    throw new ErrorDeNegocio('Esa baja vino de la hoja de Google, no se puede deshacer desde acá.')
  }
  const ahora = ahoraIso()
  db().transaction(() => {
    db().prepare('UPDATE cuotas_mes SET dada_de_baja = 0, actualizado_en = ? WHERE fila_id = ?').run(ahora, baja.cuota_fila_id)
    if (baja.poliza_id !== null) db().prepare('UPDATE polizas SET activa = 1, actualizado_en = ? WHERE id = ?').run(ahora, baja.poliza_id)
    db().prepare('DELETE FROM bajas WHERE id = ?').run(baja.id)
  })()

  const filaDeVuelta = db().prepare(`${SELECT_PLANILLA} WHERE c.fila_id = ?`).get(baja.cuota_fila_id) as FilaCruda | undefined
  if (filaDeVuelta) {
    encolar({ operacion: 'borrar', pestana: bajaEnLaHoja(baja.id, baja.fila_id), filaId: baja.fila_id, campos: {} }, actor)
    encolar(
      { operacion: 'crear', pestana: filaDeVuelta.pestana, filaId: filaDeVuelta.fila_id, campos: camposDeLaFila(filaDeVuelta) },
      actor,
    )
  }

  registrarCambio(actor, {
    accion: 'reactivacion',
    tabla: 'bajas',
    registroId: baja.id,
    filaId: baja.cuota_fila_id,
    campo: 'BAJA',
    valorAnterior: baja.motivo,
    valorNuevo: null,
  })
  return bajasDelMes(baja.periodo)
}

/**
 * «Poner vigente»: la póliza vuelve a la cartera sin cargarla de nuevo.
 *
 * Es distinto de «Deshacer», que es el «me equivoqué» del mismo mes y sólo sirve para las bajas que hizo
 * la aplicación. Acá el caso es el otro: al cliente lo dieron de baja en julio y en septiembre vuelve.
 * La póliza, el cliente y el vehículo nunca se borraron, así que alcanza con volver a activarla y
 * ponerle una fila en el mes abierto; los datos que hayan cambiado se corrigen después en la planilla.
 *
 * Sirve también para las bajas importadas de la hoja —que son la mayoría de las viejas— y por eso lo
 * único que se exige es saber de qué póliza es la baja.
 *
 * `cambios` corrige de una vez lo que haya cambiado mientras el cliente no estaba —otra compañía, otra
 * póliza, la cuota que ya quedó distinta—, así no hace falta ir después a buscar la fila en la planilla.
 * Se aplica con `editarCelda`, la misma función que usa la planilla para editar una celda: así corre por
 * las mismas dos tablas (la póliza y la fila del mes), encola el cambio hacia la hoja y queda en el
 * historial como cualquier otra edición.
 */
export function reactivarBaja(bajaId: number, actor: SesionUsuario, cambios?: CambiosDeReactivacion): ResultadoDeReactivacion {
  // Mientras el mes de hoy no se abrió, un EMPLEADO espera.
  if (actor.rol === 'EMPLEADO') exigirQueElMesEsteAbierto()
  const baja = db().prepare(`${SELECT_BAJAS} WHERE b.id = ?`).get(bajaId) as BajaCruda | undefined
  if (!baja) throw new ErrorDeNegocio('No se encontró esa baja.')
  if (baja.poliza_id === null) {
    throw new ErrorDeNegocio(
      'Esa baja no está enlazada a ninguna póliza, así que no hay nada que reactivar. Cargá la póliza desde Pólizas → Nueva póliza.',
    )
  }
  const periodoAbierto = periodosDisponibles()[0]?.periodo
  if (!periodoAbierto) throw new ErrorDeNegocio('Todavía no hay ninguna planilla cargada: importá la hoja de Google primero.')

  // Tres caminos, en este orden:
  //  1. la póliza YA tiene una fila viva en el mes abierto (alguien la volvió a cargar a mano): no se
  //     toca ninguna cuota, sólo se reactiva la póliza y se saca la baja. Crear otra fila la duplicaría;
  //  2. la fila que quedó marcada al dar de baja es de este mes: se reusa, que es lo más común;
  //  3. la baja es de un mes anterior: se le arma la fila del mes abierto con lo último que tenía.
  const yaEstaEnElMes = db()
    .prepare(`SELECT fila_id FROM cuotas_mes WHERE poliza_id = ? AND periodo = ? AND dada_de_baja = 0 LIMIT 1`)
    .get(baja.poliza_id, periodoAbierto) as { fila_id: string } | undefined

  const cuotaDelMes =
    !yaEstaEnElMes && baja.cuota_fila_id
      ? (db().prepare(`SELECT fila_id, pestana FROM cuotas_mes WHERE fila_id = ? AND periodo = ?`).get(baja.cuota_fila_id, periodoAbierto) as
          | { fila_id: string; pestana: string }
          | undefined)
      : undefined

  const ahora = ahoraIso()
  const pestanaDelMes = cuotaDelMes?.pestana ?? pestanaDelMesAbierto(periodoAbierto)
  const filaNuevaId = yaEstaEnElMes || cuotaDelMes ? null : generarId()
  // Dónde vive el renglón de BAJAS en la hoja: hay que leerlo ANTES de borrar la fila de la tabla.
  const pestanaDeLaBaja = bajaEnLaHoja(bajaId, baja.fila_id)

  db().transaction(() => {
    db().prepare('UPDATE polizas SET activa = 1, actualizado_en = ? WHERE id = ?').run(ahora, baja.poliza_id)
    if (cuotaDelMes) {
      db().prepare('UPDATE cuotas_mes SET dada_de_baja = 0, actualizado_en = ? WHERE fila_id = ?').run(ahora, cuotaDelMes.fila_id)
    } else if (filaNuevaId) {
      db()
        .prepare(
          `INSERT INTO cuotas_mes (fila_id, periodo, pestana, poliza_id, cliente_id, cliente_nombre, documento, compania,
                                   numero_poliza, patente, sucursal_texto, cuota, cuota_monto, dia_vencimiento,
                                   dia_vencimiento_numero, forma_pago, observaciones, creada_en_la_app, dada_de_baja,
                                   creado_en, actualizado_en)
           VALUES (@fila_id, @periodo, @pestana, @poliza_id, @cliente_id, @cliente_nombre, @documento, @compania,
                   @numero_poliza, @patente, @sucursal_texto, @cuota, @cuota_monto, @dia_vencimiento,
                   @dia_vencimiento_numero, @forma_pago, @observaciones, 1, 0, @ahora, @ahora)`,
        )
        .run({
          fila_id: filaNuevaId,
          periodo: periodoAbierto,
          pestana: pestanaDelMes,
          poliza_id: baja.poliza_id,
          cliente_id: baja.cliente_id,
          cliente_nombre: baja.cliente_nombre,
          documento: baja.documento,
          compania: baja.compania,
          numero_poliza: baja.numero_poliza,
          patente: baja.patente,
          sucursal_texto: baja.sucursal_texto,
          cuota: baja.cuota,
          cuota_monto: interpretarNumero(baja.cuota),
          dia_vencimiento: baja.dia_vencimiento,
          dia_vencimiento_numero: interpretarDiaDeVencimiento(baja.dia_vencimiento),
          forma_pago: baja.forma_pago,
          observaciones: baja.observaciones,
          ahora,
        })
    }
    db().prepare('DELETE FROM bajas WHERE id = ?').run(bajaId)
  })()

  // En la hoja: primero entra la fila en la planilla del mes y después se saca el renglón de BAJAS. Ese
  // orden importa por lo mismo de siempre: si algo falla en el medio, la póliza queda en los dos lados
  // y no perdida.
  if (cuotaDelMes) {
    // La fila ya existía en `filas_crudas` (la baja la sacó de la hoja pero no la olvidó), así que va
    // directo a la cola: es exactamente lo que hace `deshacerBaja`.
    const deVuelta = db().prepare(`${SELECT_PLANILLA} WHERE c.fila_id = ?`).get(cuotaDelMes.fila_id) as FilaCruda | undefined
    if (deVuelta) {
      encolar({ operacion: 'crear', pestana: deVuelta.pestana, filaId: deVuelta.fila_id, campos: camposDeLaFila(deVuelta) }, actor)
    }
  } else if (filaNuevaId) {
    const nueva = db().prepare(`${SELECT_PLANILLA} WHERE c.fila_id = ?`).get(filaNuevaId) as FilaCruda | undefined
    registrarFilaDeLaApp({ filaId: filaNuevaId, pestana: pestanaDelMes, tipoPestana: 'MENSUAL', periodo: periodoAbierto })
    if (nueva) encolar({ operacion: 'crear', pestana: pestanaDelMes, filaId: filaNuevaId, campos: camposDeLaFila(nueva) }, actor)
  }
  encolar({ operacion: 'borrar', pestana: pestanaDeLaBaja, filaId: baja.fila_id, campos: {} }, actor)

  registrarCambio(actor, {
    accion: 'reactivacion',
    tabla: 'polizas',
    registroId: baja.poliza_id,
    filaId: baja.cuota_fila_id ?? baja.fila_id,
    campo: 'PUESTA VIGENTE',
    valorAnterior: baja.motivo,
    valorNuevo: `vuelve a ${periodoAbierto}`,
  })

  // Lo que haya cambiado mientras el cliente no estaba se corrige de una: misma función que la planilla,
  // fila por fila, así queda cada campo en su tabla, encolado hacia la hoja y en el historial.
  const filaReactivada = yaEstaEnElMes?.fila_id ?? cuotaDelMes?.fila_id ?? filaNuevaId
  if (cambios && filaReactivada) {
    const CAMPOS_DE_REACTIVACION: Array<[keyof CambiosDeReactivacion, CampoEditable]> = [
      ['compania', 'compania'],
      ['numeroPoliza', 'numeroPoliza'],
      ['propuesta', 'propuesta'],
      ['cuota', 'cuota'],
      ['diaVencimiento', 'diaVencimiento'],
      ['formaPago', 'formaPago'],
    ]
    for (const [clave, campo] of CAMPOS_DE_REACTIVACION) {
      const valor = cambios[clave]
      if (valor !== undefined) editarCelda(filaReactivada, campo, valor, actor)
    }
  }

  return {
    bajas: bajasDelMes(baja.periodo),
    clienteNombre: baja.cliente_nombre ?? 'La póliza',
    periodo: periodoAbierto,
    filaNueva: filaNuevaId !== null,
  }
}

/** La pestaña de la hoja donde vive el renglón de esta baja, para poder sacarlo al reactivarla. */
function bajaEnLaHoja(bajaId: number, filaId: string): string {
  // Manda `filas_crudas`: una baja hecha en la aplicación se guarda con la pestaña «(cargado en DM
  // Gestión)», que no existe en ninguna base, mientras que su renglón de verdad está en «BAJAS …» (lo
  // anotó `registrarFilaDeLaApp` y lo confirmó la subida). Encolar el borrado contra la de la tabla
  // lo dejaba como «no se pudo» para siempre y la fila seguía en BAJAS en todas las computadoras.
  const cruda = db().prepare('SELECT pestana FROM filas_crudas WHERE fila_id = ?').get(filaId) as { pestana: string } | undefined
  if (cruda?.pestana && cruda.pestana !== PESTANA_APP) return cruda.pestana
  const fila = db().prepare('SELECT pestana FROM bajas WHERE id = ?').get(bajaId) as { pestana: string } | undefined
  if (fila?.pestana && fila.pestana !== PESTANA_APP) return fila.pestana
  return cruda?.pestana ?? 'BAJAS'
}

/** Cómo se llama en la hoja la pestaña del mes abierto (la que ya existe, o la que le corresponde). */
function pestanaDelMesAbierto(periodo: string): string {
  const existente = db().prepare(`SELECT pestana FROM cuotas_mes WHERE periodo = ? LIMIT 1`).get(periodo) as { pestana: string } | undefined
  return existente?.pestana ?? nombreDePestanaMensual(periodo)
}

/**
 * Las bajas del mes con TODO lo que la fila tenía en la cartera.
 *
 * Cada campo se resuelve en tres pasos: primero la foto guardada en la baja (que es cómo estaba el día
 * que se fue y es lo que hay que mostrar), después la póliza / el cliente / el vehículo, que siguen
 * existiendo, y por último la fila de la planilla de ese mes. Los dos últimos son para las bajas que
 * vinieron de la hoja de Google y para las que se cargaron antes de que existiera la foto: sin ellos
 * esas filas seguirían mostrando siete columnas y el resto vacío.
 */
const SELECT_BAJAS = `
  SELECT b.id, b.fila_id, b.periodo, b.motivo, b.nota, b.hecha_en_la_app, b.cuota_fila_id,
         COALESCE(b.fecha_baja_iso, b.fecha_baja) AS fecha_baja,
         COALESCE(b.poliza_id, q.poliza_id) AS poliza_id,
         COALESCE(b.cliente_id, q.cliente_id, p.cliente_id) AS cliente_id,
         COALESCE(b.cliente_nombre, q.cliente_nombre, cl.nombre) AS cliente_nombre,
         COALESCE(b.documento, q.documento, cl.documento) AS documento,
         COALESCE(b.telefono, cl.telefono) AS telefono,
         COALESCE(b.email, cl.email) AS email,
         COALESCE(b.direccion, cl.direccion) AS direccion,
         COALESCE(b.localidad, cl.localidad) AS localidad,
         COALESCE(b.sucursal_texto, q.sucursal_texto, cl.sucursal_texto) AS sucursal_texto,
         COALESCE(b.compania, q.compania, p.compania) AS compania,
         COALESCE(b.numero_poliza, q.numero_poliza, p.numero) AS numero_poliza,
         COALESCE(b.propuesta, p.propuesta) AS propuesta,
         COALESCE(b.cobertura, p.cobertura) AS cobertura,
         COALESCE(b.patente, q.patente, v.patente) AS patente,
         COALESCE(b.tipo_vehiculo, v.tipo) AS tipo_vehiculo,
         v.categoria AS categoria_vehiculo,
         COALESCE(b.marca, v.marca) AS marca,
         COALESCE(b.modelo, v.modelo) AS modelo,
         COALESCE(b.anio, v.anio) AS anio,
         COALESCE(b.motor, v.motor) AS motor,
         COALESCE(b.chasis, v.chasis) AS chasis,
         COALESCE(b.uso, v.uso) AS uso,
         COALESCE(b.color, v.color) AS color,
         COALESCE(b.cuota, q.cuota) AS cuota,
         COALESCE(b.dia_vencimiento, q.dia_vencimiento) AS dia_vencimiento,
         COALESCE(b.forma_pago, q.forma_pago, p.forma_pago) AS forma_pago,
         COALESCE(b.prima, p.prima) AS prima,
         COALESCE(b.productor, p.productor) AS productor,
         COALESCE(b.vigencia_desde, p.vigencia_desde) AS vigencia_desde,
         COALESCE(b.vigencia_hasta, p.vigencia_hasta) AS vigencia_hasta,
         COALESCE(b.alta, p.alta) AS alta,
         COALESCE(b.observaciones, q.observaciones, p.observaciones) AS observaciones
  FROM bajas b
  LEFT JOIN cuotas_mes q ON q.fila_id = b.cuota_fila_id
  LEFT JOIN polizas p ON p.id = COALESCE(b.poliza_id, q.poliza_id)
  LEFT JOIN clientes cl ON cl.id = COALESCE(b.cliente_id, q.cliente_id, p.cliente_id)
  LEFT JOIN vehiculos v ON v.id = COALESCE(b.vehiculo_id, p.vehiculo_id)
`

interface BajaCruda {
  id: number
  fila_id: string
  periodo: string | null
  motivo: string | null
  nota: string | null
  hecha_en_la_app: number
  cuota_fila_id: string | null
  fecha_baja: string | null
  poliza_id: number | null
  cliente_id: number | null
  cliente_nombre: string | null
  documento: string | null
  telefono: string | null
  email: string | null
  direccion: string | null
  localidad: string | null
  sucursal_texto: string | null
  compania: string | null
  numero_poliza: string | null
  propuesta: string | null
  cobertura: string | null
  patente: string | null
  tipo_vehiculo: string | null
  categoria_vehiculo: string | null
  marca: string | null
  modelo: string | null
  anio: string | null
  motor: string | null
  chasis: string | null
  uso: string | null
  color: string | null
  cuota: string | null
  dia_vencimiento: string | null
  forma_pago: string | null
  prima: string | null
  productor: string | null
  vigencia_desde: string | null
  vigencia_hasta: string | null
  alta: string | null
  observaciones: string | null
}

function aBaja(f: BajaCruda): FilaBaja {
  return {
    id: f.id,
    filaId: f.fila_id,
    periodo: f.periodo,
    clienteId: f.cliente_id,
    clienteNombre: f.cliente_nombre,
    documento: f.documento,
    telefono: f.telefono,
    email: f.email,
    direccion: f.direccion,
    localidad: f.localidad,
    compania: f.compania,
    numeroPoliza: f.numero_poliza,
    propuesta: f.propuesta,
    cobertura: f.cobertura,
    patente: f.patente,
    vehiculo: f.tipo_vehiculo,
    categoriaVehiculo: (f.categoria_vehiculo as CategoriaDeVehiculo | null) ?? null,
    marca: f.marca,
    modelo: f.modelo,
    anio: f.anio,
    motor: f.motor,
    chasis: f.chasis,
    uso: f.uso,
    color: f.color,
    cuota: f.cuota,
    diaVencimiento: f.dia_vencimiento,
    formaPago: f.forma_pago,
    prima: f.prima,
    productor: f.productor,
    vigenciaDesde: f.vigencia_desde,
    vigenciaHasta: f.vigencia_hasta,
    alta: f.alta,
    observaciones: f.observaciones,
    sucursal: f.sucursal_texto,
    motivo: f.motivo,
    nota: f.nota,
    fechaBaja: f.fecha_baja,
    polizaId: f.poliza_id,
    hechaEnLaApp: f.hecha_en_la_app === 1,
    // Volver a ponerla vigente sólo necesita saber de qué póliza es: una baja importada de la hoja
    // también se puede reactivar, que es justamente el caso del cliente que vuelve en septiembre.
    puedeReactivarse: f.poliza_id !== null,
  }
}

/** `periodo` puntual, `null` las bajas sin mes (viejas, de antes de que se guardara) y `''` todas juntas. */
export function bajasDelMes(periodo: string | null): FilaBaja[] {
  const filas =
    periodo === ''
      ? (db()
          .prepare(`${SELECT_BAJAS} ORDER BY b.hecha_en_la_app DESC, cliente_nombre`)
          .all() as BajaCruda[])
      : (db()
          .prepare(
            `${SELECT_BAJAS}
             WHERE b.periodo IS ? OR (? IS NULL AND b.periodo IS NULL)
             ORDER BY b.hecha_en_la_app DESC, cliente_nombre`,
          )
          .all(periodo, periodo) as BajaCruda[])
  return filas.map(aBaja)
}

// ---------------------------------------------------------------------------
// Cerrar mes
// ---------------------------------------------------------------------------

/**
 * Crea las cuotas del mes siguiente copiando las pólizas activas, igual que cuando se duplica la hoja:
 * se conservan cuota, vencimiento, forma de pago y observaciones, y se vacían el pago y el aviso.
 */
/**
 * Qué mes se cierra y cuál se abre, con los tres frenos de siempre. Está aparte para que
 * `cerrarMesConLaBase` (sincronizacion.ts) pueda comprobarlos ANTES de crear la pestaña en la base:
 * si fallaran después, la base quedaría con una pestaña vacía del mes que viene.
 */
export function periodoACerrar(): { actual: string; nuevo: string } {
  const periodos = periodosDisponibles()
  const actual = periodos[0]?.periodo
  if (!actual) throw new ErrorDeNegocio('Todavía no hay ninguna planilla cargada: importá la hoja de Google primero.')
  const nuevo = periodoSiguiente(actual)
  if (periodos.some((p) => p.periodo === nuevo)) throw new ErrorDeNegocio(`El mes ${nuevo} ya existe: no hace falta cerrarlo de nuevo.`)
  if (nuevo > periodoSiguiente(periodoDeHoy())) {
    throw new ErrorDeNegocio(`Ya está abierto ${actual}, que es el mes que viene. Esperá a que llegue para abrir ${nuevo}.`)
  }
  return { actual, nuevo }
}

export interface OpcionesDeCierre {
  /**
   * El título de la pestaña del mes nuevo, cuando quien llama ya lo decidió mirando la base (ver
   * `cerrarMesConLaBase`). Sin esto se deduce de lo que esta computadora recuerda.
   */
  pestana?: string
}

export function cerrarMes(actor: SesionUsuario, opciones: OpcionesDeCierre = {}): ResumenCierreDeMes {
  const { actual, nuevo } = periodoACerrar()

  // La sucursal se arrastra RESUELTA (la de la fila si la tiene, si no la del cliente), igual que la
  // muestra la planilla. Si se copiara la columna cruda, un mes que quedó sin sucursal se la pasaría al
  // siguiente y al siguiente: el mes nuevo se publica en la hoja compartida, así que ese hueco no se
  // queda en una computadora, viaja a todas.
  //
  // 15.10.3: la fila nueva lleva también lo que describe a la póliza y al riesgo (cobertura, vigencias,
  // vehículo, teléfono). Hasta la 15.10.2 sólo viajaban los datos de la cuota, y como la importación
  // toma la planilla MÁS NUEVA como la que define cada póliza, al primer ciclo después del cierre
  // todas las coberturas y vigencias cargadas en la aplicación volvían a vacío en todas las
  // computadoras, y la bandeja de renovaciones se quedaba sin nada que mostrar.
  const origen = db()
    .prepare(
      `SELECT c.*, COALESCE(NULLIF(TRIM(c.sucursal_texto), ''), cl.sucursal_texto) AS sucursal_resuelta,
              p.id AS poliza_activa_id,
              p.cobertura AS poliza_cobertura, p.vigencia_desde AS poliza_vigencia_desde, p.vigencia_hasta AS poliza_vigencia_hasta,
              p.prima AS poliza_prima, p.productor AS poliza_productor,
              v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo, v.anio AS vehiculo_anio, v.tipo AS vehiculo_tipo,
              cl.telefono AS cliente_telefono
         FROM cuotas_mes c
         JOIN polizas p ON p.id = c.poliza_id AND p.activa = 1
         LEFT JOIN vehiculos v ON v.id = p.vehiculo_id
         LEFT JOIN clientes cl ON cl.id = c.cliente_id
        WHERE c.periodo = ? AND c.dada_de_baja = 0`,
    )
    .all(actual) as Array<Record<string, unknown>>
  if (origen.length === 0) throw new ErrorDeNegocio(`La planilla de ${actual} no tiene pólizas activas para copiar.`)

  const ahora = ahoraIso()
  const pestanaDelMesNuevo = opciones.pestana ?? nombreParaPestanaNueva(nombreDePestanaMensual(nuevo), nuevo)

  // Los pagos adelantados que esperaban este mes: se cobraron en el mes que se cierra para el que se
  // abre. Los ACREDITAR dejan la fila nueva paga; los PENDIENTE quedan a la vista para imputarlos a
  // mano. Un adelanto IMPUTADO (todavía sin cobrar al cliente) se trata como pendiente: no deja paga
  // ninguna fila.
  const adelantos = new Map<number, { id: number; fecha: string; fechaIso: string | null; modo: ModoDeAdelanto }>()
  const esperando = db()
    .prepare(
      `SELECT id, poliza_id, fecha, fecha_iso, adelanto_modo, estado_cobro FROM pagos
       WHERE periodo = ? AND adelanto_modo IS NOT NULL AND cuota_fila_id IS NULL AND poliza_id IS NOT NULL
       ORDER BY id`,
    )
    .all(nuevo) as Array<{ id: number; poliza_id: number; fecha: string | null; fecha_iso: string | null; adelanto_modo: string; estado_cobro: string | null }>
  for (const pago of esperando) {
    const modo = normalizarModoDeAdelanto(pago.adelanto_modo)
    if (!modo) continue
    adelantos.set(pago.poliza_id, {
      id: pago.id,
      fecha: limpiar(pago.fecha) || limpiar(pago.fecha_iso),
      fechaIso: pago.fecha_iso,
      modo: limpiar(pago.estado_cobro) === 'IMPUTADO' ? 'PENDIENTE' : modo,
    })
  }
  let adelantosAcreditados = 0
  let adelantosPendientes = 0
  const atarAdelanto = db().prepare('UPDATE pagos SET cuota_fila_id = ?, actualizado_en = ? WHERE id = ?')

  const insertar = db().prepare(`
    INSERT INTO cuotas_mes (fila_id, periodo, pestana, poliza_id, cliente_id, cliente_nombre, documento, compania,
                            numero_poliza, patente, sucursal_texto, cuota, cuota_monto, dia_vencimiento,
                            dia_vencimiento_numero, aviso, aviso_enviado, pago, pago_fecha, observaciones, obs_pago,
                            forma_pago, fecha_envio, avisar_vto, creada_en_la_app, dada_de_baja, creado_en, actualizado_en)
    VALUES (@fila_id, @periodo, @pestana, @poliza_id, @cliente_id, @cliente_nombre, @documento, @compania,
            @numero_poliza, @patente, @sucursal_texto, @cuota, @cuota_monto, @dia_vencimiento,
            @dia_vencimiento_numero, @aviso, NULL, @pago, @pago_fecha, @observaciones, @obs_pago,
            @forma_pago, NULL, @avisar_vto, 1, 0, @ahora, @ahora)`)

  db().transaction(() => {
    for (const fila of origen) {
      const filaId = generarId()
      const adelanto = adelantos.get(Number(fila.poliza_id))
      // El adelanto ACREDITAR se ata a la fila nueva, que nace paga. El PENDIENTE queda suelto a
      // propósito: es lo que hace que la fila lo muestre como «adelanto sin imputar» hasta que alguien
      // lo impute a mano.
      const acreditado = adelanto !== undefined && adelanto.modo === 'ACREDITAR' && adelanto.fecha !== '' ? adelanto : null
      if (adelanto) {
        if (acreditado) {
          atarAdelanto.run(filaId, ahora, acreditado.id)
          adelantosAcreditados++
        } else {
          adelantosPendientes++
        }
        adelantos.delete(Number(fila.poliza_id))
      }
      insertar.run({
        fila_id: filaId,
        periodo: nuevo,
        pestana: pestanaDelMesNuevo,
        poliza_id: fila.poliza_id,
        cliente_id: fila.cliente_id,
        cliente_nombre: fila.cliente_nombre,
        documento: fila.documento,
        compania: fila.compania,
        numero_poliza: fila.numero_poliza,
        patente: fila.patente,
        sucursal_texto: fila.sucursal_resuelta,
        cuota: fila.cuota,
        cuota_monto: fila.cuota_monto,
        dia_vencimiento: fila.dia_vencimiento,
        dia_vencimiento_numero: fila.dia_vencimiento_numero,
        // «OB. avisos» describe el aviso de ESE mes: arrastrarlo dejaba lo del mes pasado en el nuevo.
        aviso: null,
        observaciones: fila.observaciones,
        obs_pago: fila.obs_pago,
        forma_pago: fila.forma_pago,
        avisar_vto: fila.avisar_vto,
        pago: acreditado ? acreditado.fecha : null,
        pago_fecha: acreditado ? acreditado.fechaIso : null,
        ahora,
      })
      // La fila nueva se agrega al final de la pestaña del mes en la hoja. Se anota primero como fila
      // conocida: si no, la bajada la ve como venida de otra computadora y pide una importación completa.
      registrarFilaDeLaApp({ filaId, pestana: pestanaDelMesNuevo, tipoPestana: 'MENSUAL', periodo: nuevo })
      encolar(
        {
          operacion: 'crear',
          pestana: pestanaDelMesNuevo,
          filaId,
          campos: {
            nombre: String(fila.cliente_nombre ?? ''),
            documento: String(fila.documento ?? ''),
            sucursal: String(fila.sucursal_resuelta ?? ''),
            compania: String(fila.compania ?? ''),
            numero_poliza: String(fila.numero_poliza ?? ''),
            patente: String(fila.patente ?? ''),
            cuota: String(fila.cuota ?? ''),
            dia_vencimiento: String(fila.dia_vencimiento ?? ''),
            forma_pago: String(fila.forma_pago ?? ''),
            aviso: '',
            observaciones: String(fila.observaciones ?? ''),
            avisar_vto: String(fila.avisar_vto ?? ''),
            // Lo que define a la póliza y al riesgo. La subida escribe sólo lo que tiene valor y agrega
            // la columna si a la pestaña le falta, así que un campo vacío acá no cuesta nada.
            cobertura: String(fila.poliza_cobertura ?? ''),
            vigencia_desde: String(fila.poliza_vigencia_desde ?? ''),
            vigencia_hasta: String(fila.poliza_vigencia_hasta ?? ''),
            prima: String(fila.poliza_prima ?? ''),
            productor: String(fila.poliza_productor ?? ''),
            telefono: String(fila.cliente_telefono ?? ''),
            marca: String(fila.vehiculo_marca ?? ''),
            modelo: String(fila.vehiculo_modelo ?? ''),
            anio: String(fila.vehiculo_anio ?? ''),
            tipo_vehiculo: String(fila.vehiculo_tipo ?? ''),
            // La fila que nace paga por un adelanto lleva la fecha del cobro en CUANDO PAGO.
            ...(acreditado ? { pago: acreditado.fecha } : {}),
          },
        },
        actor,
      )
    }
  })()

  registrarCambio(actor, {
    accion: 'cierre_mes',
    tabla: 'cuotas_mes',
    campo: 'PERÍODO',
    valorAnterior: actual,
    valorNuevo: `${nuevo} (${origen.length} pólizas${adelantosAcreditados ? `, ${adelantosAcreditados} adelanto(s) acreditado(s)` : ''}${
      adelantosPendientes ? `, ${adelantosPendientes} adelanto(s) por imputar` : ''
    })`,
  })
  return { periodo: nuevo, filasCreadas: origen.length, adelantosAcreditados, adelantosPendientes }
}

export { PLANTILLA_AVISO_POR_DEFECTO }

// ---------------------------------------------------------------------------
// Riesgos varios
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Puente con la sincronización
// ---------------------------------------------------------------------------

/** El campo del modelo tal como lo entiende la sincronización (los nombres de `Campo`). */
function campoDeLaHoja(campo: CampoEditable): string {
  const mapa: Partial<Record<CampoEditable, string>> = {
    diaVencimiento: 'dia_vencimiento',
    formaPago: 'forma_pago',
    numeroPoliza: 'numero_poliza',
    vigenciaDesde: 'vigencia_desde',
    vigenciaHasta: 'vigencia_hasta',
    avisarVto: 'avisar_vto',
    vehiculo: 'tipo_vehiculo',
    anio: 'anio',
    obsPago: 'obs_pago',
  }
  return mapa[campo] ?? campo
}

const MESES_EN_MAYUSCULA = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']

/** Cómo se llama en la hoja la pestaña mensual de ese período. */
export function nombreDePestanaMensual(periodo: string): string {
  return MESES_EN_MAYUSCULA[Number(periodo.slice(5, 7)) - 1] ?? periodo
}

/**
 * Nombre para una pestaña NUEVA de ese período: el nombre pelado y, si ese título ya lo usa OTRO
 * período, el nombre con el año. Es el caso del cambio de año: al cerrar diciembre de 2026, «ENERO»
 * ya existe en la base (la de 2026) y las filas del mes nuevo irían a parar a la planilla vieja;
 * «ENERO 27» es explícito y el clasificador lo entiende sin depender del orden de las pestañas.
 */
export function nombreParaPestanaNueva(base: string, periodo: string): string {
  const chocada = db()
    .prepare(`SELECT 1 FROM filas_crudas WHERE pestana = ? AND periodo IS NOT NULL AND periodo <> ? LIMIT 1`)
    .get(base, periodo)
  return chocada ? `${base} ${periodo.slice(2, 4)}` : base
}

/** La pestaña de bajas de ese período: la que ya existe en la hoja, o el nombre que le corresponde. */
export function pestanaDeBajas(periodo: string | null): string {
  if (!periodo) return 'BAJAS'
  const existente = db()
    .prepare(`SELECT pestana FROM filas_crudas WHERE tipo_pestana = 'BAJAS' AND periodo = ? LIMIT 1`)
    .get(periodo) as { pestana: string } | undefined
  return existente?.pestana ?? nombreParaPestanaNueva(`BAJAS ${nombreDePestanaMensual(periodo)}`, periodo)
}

/** Los campos de una fila de la planilla, con los nombres que usa la sincronización. */
function camposDeLaFila(fila: FilaCruda): Record<string, string> {
  return {
    nombre: fila.nombre ?? '',
    documento: fila.documento ?? '',
    telefono: fila.telefono ?? '',
    sucursal: fila.sucursal ?? '',
    compania: fila.compania ?? '',
    numero_poliza: fila.numero_poliza ?? '',
    patente: fila.patente ?? '',
    marca: fila.marca ?? '',
    modelo: fila.modelo ?? '',
    anio: fila.anio ?? '',
    tipo_vehiculo: fila.vehiculo ?? '',
    cobertura: fila.cobertura ?? '',
    cuota: fila.cuota ?? '',
    dia_vencimiento: fila.dia_vencimiento ?? '',
    forma_pago: fila.forma_pago ?? '',
    aviso: fila.aviso ?? '',
    observaciones: fila.observaciones ?? '',
    obs_pago: fila.obs_pago ?? '',
    vigencia_desde: fila.vigencia_desde ?? '',
    vigencia_hasta: fila.vigencia_hasta ?? '',
  }
}

// ---------------------------------------------------------------------------
// Puente con la ficha del cliente
// ---------------------------------------------------------------------------

/**
 * Las cuotas que se le pueden cobrar hoy a un cliente: las del mes abierto, más cualquier cuota de un
 * mes anterior que le haya quedado sin pagar (el cliente que debe dos o tres meses y viene a
 * ponerse al día). Se devuelven las filas completas para poder reusar el mismo diálogo de «Registrar
 * pago» que usa la planilla, con los mismos medios de pago y la misma fecha de hoy. Van ordenadas de
 * la más vieja a la más nueva, así el mostrador cobra primero lo más atrasado.
 */
export function cuotasDelClienteEnElMes(clienteId: number): CuotasDelCliente {
  const periodo = periodosDisponibles()[0]?.periodo ?? periodoDeHoy()
  const dias = diasCoberturaPorCompania()
  const crudas = db()
    .prepare(
      `SELECT * FROM (${SELECT_PLANILLA} WHERE c.dada_de_baja = 0 AND c.cliente_id = ?) sub
       WHERE sub.periodo = ? OR (sub.periodo < ? AND sub.pago_fecha IS NULL AND sub.pago_registrado = 0)
       ORDER BY sub.periodo, nombre`,
    )
    .all(clienteId, periodo, periodo) as FilaCruda[]

  return {
    filas: crudas.map((c) => aFila(c, dias)),
    mediosDePago: catalogos().mediosDePago,
    hoy: hoyLocal(),
    periodo,
  }
}
