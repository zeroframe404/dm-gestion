// El registro de lo que se cotiza en el Multicotizador.
//
// El listado «Cotizaciones» sale de la API de cada compañía, pero casi ninguna da ese listado (hoy sólo
// Equidad). Para las demás lo único que había en la base eran los presupuestos guardados: de veinte
// cotizaciones hechas en Galeno aparecía la única que alguien guardó como presupuesto. Por eso cada
// cotización que sale bien se anota acá: primero en esta computadora (no se pierde si no hay conexión)
// y enseguida en el VPS, que es de donde la leen todas las sucursales.
//
// Nada de esto puede romper una cotización: anotar y subir fallan en silencio, y lo que no subió se
// vuelve a intentar con la próxima cotización o al abrir el listado.
import { randomUUID } from 'node:crypto'
import type { CotizacionListada, FiltrosDeListado, ResultadoDeAseguradora, SolicitudDeCotizacion } from '../../shared/multicotizador'
import type { TipoDeVehiculo } from '../../shared/tipos'
import { db } from '../db/base'
import type { CotizacionRegistradaVps } from '../vps/fuenteVps'
import { crearFuenteVps } from './sincronizacion'

/** Quién cotizó: para que el registro diga de qué sucursal salió. */
export interface AutorDeCotizacion {
  nombre: string
  sucursal: string
}

type FilaLocal = Omit<CotizacionRegistradaVps, 'hechaEn' | 'sumaAsegurada' | 'hechaPor'> & { hecha_en: string; suma_asegurada: number | null; hecha_por: string }

const COLUMNAS = 'id, aseguradora, compania, tipo, hecha_en, tomador, vehiculo, patente, suma_asegurada, coberturas, cobertura, premio, hecha_por, sucursal'

function deFilaLocal(fila: FilaLocal): CotizacionRegistradaVps {
  const { hecha_en, suma_asegurada, hecha_por, ...resto } = fila
  return { ...resto, hechaEn: hecha_en, sumaAsegurada: suma_asegurada, hechaPor: hecha_por }
}

/** Anota una cotización que salió bien. Nunca tira. */
export function anotarCotizacion(resultado: ResultadoDeAseguradora, solicitud: SolicitudDeCotizacion, autor: AutorDeCotizacion | null): void {
  if (resultado.estado !== 'OK' || !resultado.coberturas.length) return
  try {
    const { vehiculo, tomador } = solicitud
    const masBarata = resultado.coberturas.reduce((a, b) => (b.premio < a.premio ? b : a))
    db()
      .prepare(`INSERT INTO cotizaciones_hechas (${COLUMNAS}, subida) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`)
      .run(
        randomUUID(),
        resultado.aseguradora,
        resultado.nombre,
        vehiculo.tipo,
        new Date().toISOString(),
        [tomador.apellido, tomador.nombre].map((parte) => parte.trim()).filter(Boolean).join(' '),
        resultado.descripcionVehiculo.trim() || [vehiculo.marca, vehiculo.modelo, vehiculo.version, vehiculo.anio].filter(Boolean).join(' '),
        '',
        vehiculo.sumaAsegurada,
        resultado.coberturas.length,
        masBarata.nombre,
        masBarata.premio,
        autor?.nombre ?? '',
        autor?.sucursal ?? '',
      )
  } catch (error) {
    console.warn('[multicotizador] No se pudo anotar la cotización:', error instanceof Error ? error.message : error)
    return
  }
  void subirCotizacionesPendientes()
}

let subiendo: Promise<void> | null = null

/** Sube al VPS lo que todavía no subió. Nunca tira; si ya hay una subida en curso, es esa misma. */
export function subirCotizacionesPendientes(): Promise<void> {
  subiendo ??= (async () => {
    try {
      const vps = crearFuenteVps()
      if (!vps) return
      for (;;) {
        const pendientes = db().prepare(`SELECT ${COLUMNAS} FROM cotizaciones_hechas WHERE subida = 0 ORDER BY hecha_en LIMIT 200`).all() as FilaLocal[]
        if (!pendientes.length) return
        await vps.registrarCotizaciones(pendientes.map(deFilaLocal))
        const marcar = db().prepare('UPDATE cotizaciones_hechas SET subida = 1 WHERE id = ?')
        db().transaction(() => pendientes.forEach((fila) => marcar.run(fila.id)))()
      }
    } catch (error) {
      // Sin conexión, o un servidor que todavía no tiene el registro: queda para la próxima.
      console.warn('[multicotizador] No se pudieron subir las cotizaciones al VPS:', error instanceof Error ? error.message : error)
    } finally {
      subiendo = null
    }
  })()
  return subiendo
}

function fechaLocal(iso: string): string {
  const fecha = new Date(iso)
  if (Number.isNaN(fecha.getTime())) return ''
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`
}

/**
 * Las cotizaciones anotadas en el rango: las del VPS (las de todas las computadoras) más las de esta
 * que todavía no hayan subido. Si el VPS no contesta, quedan las de esta computadora.
 */
export async function cotizacionesRegistradas(
  filtros: FiltrosDeListado,
): Promise<Array<Omit<CotizacionListada, 'origen' | 'aseguradora' | 'nombreAseguradora' | 'motivoVps'> & { compania: string; idAseguradora: string }>> {
  const desde = new Date(`${filtros.desde}T00:00:00`).toISOString()
  const hasta = new Date(`${filtros.hasta}T23:59:59.999`).toISOString()
  const porId = new Map<string, CotizacionRegistradaVps>()
  try {
    const locales = db().prepare(`SELECT ${COLUMNAS} FROM cotizaciones_hechas WHERE hecha_en >= ? AND hecha_en <= ?`).all(desde, hasta) as FilaLocal[]
    for (const fila of locales) porId.set(fila.id, deFilaLocal(fila))
  } catch (error) {
    console.warn('[multicotizador] No se pudieron leer las cotizaciones de esta computadora:', error instanceof Error ? error.message : error)
  }
  try {
    await subirCotizacionesPendientes()
    const vps = crearFuenteVps()
    if (vps) for (const cotizacion of await vps.listarCotizaciones(desde, hasta)) porId.set(cotizacion.id.toLowerCase(), cotizacion)
  } catch (error) {
    console.warn('[multicotizador] El VPS no dio las cotizaciones registradas:', error instanceof Error ? error.message : error)
  }
  return [...porId.values()].map((c) => ({
    compania: c.compania,
    idAseguradora: c.aseguradora,
    tipo: (c.tipo === 'MOTO' ? 'MOTO' : 'AUTO') as TipoDeVehiculo,
    numero: '',
    fecha: fechaLocal(c.hechaEn),
    tomador: c.tomador,
    vehiculo: c.vehiculo,
    patente: c.patente,
    cobertura: c.coberturas > 1 ? `${c.cobertura} (la más barata de ${c.coberturas})` : c.cobertura,
    premio: c.premio,
    sumaAsegurada: c.sumaAsegurada,
    vigenciaDesde: '',
    vigenciaHasta: '',
  }))
}
