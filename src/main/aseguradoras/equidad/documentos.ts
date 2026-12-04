// Documentos de póliza de La Equidad. Su API (APIGLM) sólo imprime UNO: la cuponera de una póliza
// (`ImprimirCuponeraPoliza`: GET con UsuCod, RamPol y PolNro, y `FechaVencimientoHasta` opcional; devuelve
// el PDF como `application/octet-stream`). La póliza emitida no se puede bajar: `ImprimirCotizacion` es sólo
// de cotizaciones.
//
// La cuponera pide la RAMA y el número de póliza como los tiene Equidad. La cartera de la agencia no
// guarda la rama, pero `VehiculoVigente` (el mismo servicio con el que Cartera → Asegurados confirma
// clientes) la devuelve junto con la póliza vigente de esa patente: de ahí se sacan las dos cosas.
import { fechaCompacta, ErrorDeEquidad, type ClienteEquidad } from './cliente'

export interface PolizaVigenteDeEquidad {
  rama: string
  poliza: string
}

function texto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : typeof valor === 'number' && Number.isFinite(valor) ? String(valor) : ''
}

/** La rama y la póliza que Equidad tiene vigentes para esa patente, o null si no la tiene vigente. */
export function polizaVigenteDeEquidad(respuesta: unknown): PolizaVigenteDeEquidad | null {
  const r = (Array.isArray(respuesta) ? respuesta[0] : respuesta) as Record<string, unknown> | undefined
  if (!r || typeof r !== 'object') return null
  if (!(r.Vigente === true || /^(true|s|si|1)$/i.test(texto(r.Vigente)))) return null
  const vehiculo = (r.Vehiculo && typeof r.Vehiculo === 'object' ? r.Vehiculo : {}) as Record<string, unknown>
  const rama = texto(vehiculo.Rama)
  const poliza = texto(vehiculo.Poliza)
  return rama && poliza ? { rama, poliza } : null
}

/** El PDF de la cuponera, o `ErrorDeEquidad` si lo que llegó no es un PDF (a veces es un JSON de error con 200). */
export function leerCuponeraDeEquidad(bytes: Buffer): Buffer {
  if (bytes.subarray(0, 4).toString('latin1') === '%PDF') return bytes
  let detalle = ''
  try {
    const json = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>
    detalle = texto(json.Mensaje) || texto(json.Description) || texto(json.message)
  } catch {
    // No era JSON: se queda con el mensaje genérico.
  }
  throw new ErrorDeEquidad(`Equidad no devolvió la cuponera${detalle ? `: ${detalle}` : ' (no mandó un PDF)'}.`, false)
}

export interface CuponeraDeEquidad {
  rama: string
  poliza: string
  pdf: Buffer
}

/** Busca la póliza vigente de la patente y baja su cuponera. `hasta` es aaaa-mm-dd; vacío = lo que decida Equidad. */
export async function bajarCuponeraDeEquidad(cliente: ClienteEquidad, patente: string, hasta: string | null): Promise<CuponeraDeEquidad> {
  let vigente: PolizaVigenteDeEquidad | null
  try {
    vigente = polizaVigenteDeEquidad(await cliente.post('vehiculoVigente', { Patente: patente }))
  } catch (error) {
    // 404: Equidad no conoce esa patente. Es una respuesta («no está»), no un fallo de la conexión.
    if (error instanceof ErrorDeEquidad && error.status === 404) vigente = null
    else throw error
  }
  if (!vigente) {
    throw new ErrorDeEquidad(`Equidad no tiene una póliza vigente para la patente ${patente}, así que no hay cuponera para bajar.`, false)
  }
  const sesion = await cliente.sesion()
  const bytes = await cliente.getArchivo('imprimirCuponeraPoliza', [
    ['UsuCod', sesion.usuarioCodigo],
    ['RamPol', vigente.rama],
    ['PolNro', vigente.poliza],
    ['FechaVencimientoHasta', hasta ? fechaCompacta(hasta) : ''],
  ])
  return { ...vigente, pdf: leerCuponeraDeEquidad(bytes) }
}
