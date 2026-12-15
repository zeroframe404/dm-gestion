// Deshacer «Cerrar mes»: lo que pasa en ESTA computadora (la parte con la base compartida está en
// `deshacerCierreConLaBase`, sincronizacion.ts).
//
// «Cerrar mes» copia las pólizas activas al mes que viene (`cerrarMes`, cartera.ts). Si fue un error, la
// única forma de volver atrás es sacar esas filas, y eso sólo es seguro mientras nadie haya trabajado
// sobre ellas: un pago, un aviso o una baja cargados en el mes nuevo se perderían junto con la fila. Por
// eso el deshacer se NIEGA —y dice por qué— si el mes nuevo tiene algo más que lo que el cierre dejó.
import type { EstadoDelCierreDeMes } from '../../shared/tipos'
import { db } from '../db/base'
import { ahoraIso } from '../importacion/normalizar'
import { encolar } from '../sincronizacion/cola'
import { periodosDisponibles } from './cartera'
import { ErrorDeNegocio } from './errores'
import { registrarCambio } from './historial'
import type { SesionUsuario } from '../../shared/tipos'

/** SQLite acepta muchos parámetros, pero no hace falta rozar el límite: se trabaja de a trozos. */
const TROZO = 400

function enTrozos<T>(lista: T[]): T[][] {
  const trozos: T[][] = []
  for (let i = 0; i < lista.length; i += TROZO) trozos.push(lista.slice(i, i + TROZO))
  return trozos
}

const marcas = (n: number) => Array.from({ length: n }, () => '?').join(',')

/** Cuántas filas de `tabla` cumplen `donde` entre las filas dadas (columna `columna`). */
function contarEntre(tabla: string, columna: string, filaIds: string[], donde = '1 = 1'): number {
  let total = 0
  for (const trozo of enTrozos(filaIds)) {
    const fila = db()
      .prepare(`SELECT COUNT(DISTINCT ${columna}) AS n FROM ${tabla} WHERE ${columna} IN (${marcas(trozo.length)}) AND ${donde}`)
      .get(...trozo) as { n: number }
    total += fila.n
  }
  return total
}

interface FilaDelMes {
  fila_id: string
  pestana: string
  creado_en: string
  pago: string | null
  aviso: string | null
  aviso_enviado: string | null
  fecha_envio: string | null
  dada_de_baja: number
}

function filasDelMes(periodo: string): FilaDelMes[] {
  return db()
    .prepare(
      `SELECT fila_id, pestana, creado_en, pago, aviso, aviso_enviado, fecha_envio, dada_de_baja
         FROM cuotas_mes WHERE periodo = ?`,
    )
    .all(periodo) as FilaDelMes[]
}

const hayTexto = (valor: string | null): boolean => valor !== null && valor.trim() !== ''

/** Cuántas veces se dice «una» o «N» con su plural, para los motivos. */
function cuantas(n: number, uno: string, varias: string): string {
  return `${n} ${n === 1 ? uno : varias}`
}

/**
 * Si el último cierre se puede deshacer, y si no, por qué no. La pantalla lo usa para decidir si ofrece el
 * botón y qué dice la confirmación; `deshacerCierreLocal` lo vuelve a comprobar antes de tocar nada.
 */
export function estadoDelCierre(): EstadoDelCierreDeMes {
  const periodos = periodosDisponibles()
  const periodo = periodos[0]?.periodo ?? null
  const anterior = periodos[1]?.periodo ?? null
  if (!periodo) return { periodo: null, anterior: null, filas: 0, puede: false, motivos: ['Todavía no hay ninguna planilla cargada.'] }
  if (!anterior) {
    return { periodo, anterior: null, filas: 0, puede: false, motivos: [`No hay un mes anterior a ${periodo}: no hay a qué volver.`] }
  }

  const filas = filasDelMes(periodo)
  const filaIds = filas.map((f) => f.fila_id)
  const motivos: string[] = []

  // Sólo se deshace lo que hizo «Cerrar mes» desde esta computadora: de ahí se sabe cuándo se hizo y
  // cuántas filas dejó, que es lo que permite distinguir lo que se agregó después.
  const cierre = db()
    .prepare(`SELECT fecha FROM historial WHERE accion = 'cierre_mes' AND valor_nuevo LIKE ? ORDER BY id DESC LIMIT 1`)
    .get(`${periodo} (%`) as { fecha: string } | undefined
  if (!cierre) {
    motivos.push(
      `El mes ${periodo} no lo cerró esta computadora (o viene de la hoja original): el cierre se deshace desde la computadora donde se hizo.`,
    )
  }

  // El cierre deja todas sus filas con la misma hora de creación: lo que tenga otra se agregó después.
  const horaDelCierre = filas.map((f) => f.creado_en).sort()[0] ?? null
  const agregadas = filas.filter((f) => horaDelCierre !== null && f.creado_en > horaDelCierre).length
  if (agregadas > 0) motivos.push(`Se agregaron ${cuantas(agregadas, 'fila', 'filas')} al mes después de cerrarlo.`)

  // Un pago adelantado que el cierre acreditó deja la fila paga, pero no cuenta como trabajo del mes: al
  // deshacer vuelve a quedar esperando.
  const acreditadas = new Set<string>()
  for (const trozo of enTrozos(filaIds)) {
    const filasAcreditadas = db()
      .prepare(`SELECT cuota_fila_id FROM pagos WHERE adelanto_modo IS NOT NULL AND cuota_fila_id IN (${marcas(trozo.length)})`)
      .all(...trozo) as Array<{ cuota_fila_id: string }>
    for (const f of filasAcreditadas) acreditadas.add(f.cuota_fila_id)
  }

  const conPago = filas.filter((f) => hayTexto(f.pago) && !acreditadas.has(f.fila_id)).length
  const pagos = contarEntre('pagos', 'cuota_fila_id', filaIds, 'adelanto_modo IS NULL')
  const pagados = Math.max(conPago, pagos)
  if (pagados > 0) motivos.push(`Ya hay ${cuantas(pagados, 'pago registrado', 'pagos registrados')}.`)

  const avisadas = filas.filter((f) => hayTexto(f.aviso) || hayTexto(f.aviso_enviado) || hayTexto(f.fecha_envio)).length
  if (avisadas > 0) motivos.push(`Ya se avisó a ${cuantas(avisadas, 'cliente', 'clientes')}.`)

  const bajas = Math.max(filas.filter((f) => f.dada_de_baja === 1).length, contarEntre('bajas', 'cuota_fila_id', filaIds))
  if (bajas > 0) motivos.push(`Ya hay ${cuantas(bajas, 'baja', 'bajas')} en el mes.`)

  const rechazos = contarEntre('rechazos_debito', 'cuota_fila_id', filaIds)
  if (rechazos > 0) motivos.push(`Ya hay ${cuantas(rechazos, 'aviso de rechazo', 'avisos de rechazo')} cargados.`)

  const editadas = contarEntre('historial', 'fila_id', filaIds, `accion <> 'cierre_mes'`)
  if (editadas > 0) motivos.push(`Ya se cambiaron datos en ${cuantas(editadas, 'fila', 'filas')}.`)

  return { periodo, anterior, filas: filas.length, puede: motivos.length === 0, motivos }
}

export interface ResultadoDeDeshacerCierre {
  periodo: string
  /** Título de la pestaña del mes, que en la base queda vacía. */
  pestana: string
  filas: number
}

/**
 * Saca de esta computadora el mes que abrió el último cierre y encola el borrado de sus filas en la base.
 * Los pagos adelantados que el cierre había acreditado vuelven a quedar esperando, como antes de cerrar.
 *
 * No habla con la base: quien la llama (`deshacerCierreConLaBase`) ya comprobó la conexión y avisó a las
 * otras computadoras. Se niega con el motivo si el mes tiene trabajo encima.
 */
export function deshacerCierreLocal(actor: SesionUsuario): ResultadoDeDeshacerCierre {
  const estado = estadoDelCierre()
  if (!estado.puede || !estado.periodo) {
    throw new ErrorDeNegocio(`No se puede deshacer el cierre: ${estado.motivos.join(' ')}`)
  }
  const { periodo, anterior } = estado
  const filas = filasDelMes(periodo)
  const filaIds = filas.map((f) => f.fila_id)
  const pestana = filas[0]?.pestana ?? ''
  const ahora = ahoraIso()

  db().transaction(() => {
    for (const trozo of enTrozos(filaIds)) {
      const lista = marcas(trozo.length)
      // Lo que todavía no viajó de esas filas no tiene que viajar (y se saca ANTES de encolar los
      // borrados: ver `cancelarPendientes` en eliminacion.ts).
      db().prepare(`DELETE FROM cola_sync WHERE estado IN ('pendiente', 'fallido') AND fila_id IN (${lista})`).run(...trozo)
      db().prepare(`UPDATE pagos SET cuota_fila_id = NULL, actualizado_en = ? WHERE cuota_fila_id IN (${lista})`).run(ahora, ...trozo)
      db().prepare(`DELETE FROM cuotas_mes WHERE fila_id IN (${lista})`).run(...trozo)
      db().prepare(`DELETE FROM filas_crudas WHERE fila_id IN (${lista})`).run(...trozo)
    }
    // Las que todavía no estaban en la base se saltean solas: el borrado de una fila que no existe se da
    // por hecho (ver `subirTanda`).
    for (const filaId of filaIds) encolar({ operacion: 'borrar', pestana, filaId, campos: {} }, actor)
    registrarCambio(actor, {
      accion: 'deshacer_cierre',
      tabla: 'cuotas_mes',
      campo: 'PERÍODO',
      valorAnterior: periodo,
      valorNuevo: `${anterior} (se sacaron ${filas.length} filas de ${periodo})`,
    })
  })()

  return { periodo, pestana, filas: filas.length }
}
