// Las tablas de la API Broker de Rivadavia (`consulta/*`): tipos de vehículo, usos, planes, la tarifa
// (su «código de vehículo») y la suma asegurada de un código InfoAuto. Todo se lee de forma tolerante:
// Rivadavia manda los números como texto («"codigo":"1"»).
import { RUTA_CONSULTA, textoSuelto, type ClienteRivadavia } from './cliente'

export interface OpcionRivadavia {
  codigo: string
  descripcion: string
}

/** Los tipos de vehículo de Rivadavia que usa el multicotizador (`consulta/tipo_vehiculo`). */
export const TIPOS_DE_VEHICULO_RIVADAVIA = {
  AUTO: '1',
  JEEP_HASTA_4_CILINDROS: '4',
  PICKUP_A: '6',
  JEEP_MAS_DE_4_CILINDROS: '7',
  PICKUP_B: '8',
  MOTOCICLETA: '18',
  MOTONETA: '19',
} as const

/** Una lista `[{ codigo, descripcion }]` (o con otros nombres de campo), sin las filas vacías. */
export function leerOpciones(datos: unknown, campoCodigo = 'codigo', campoDescripcion = 'descripcion'): OpcionRivadavia[] {
  if (!Array.isArray(datos)) return []
  return datos.flatMap((fila) => {
    if (!fila || typeof fila !== 'object') return []
    const f = fila as Record<string, unknown>
    const codigo = textoSuelto(f[campoCodigo])
    if (!codigo) return []
    return [{ codigo, descripcion: textoSuelto(f[campoDescripcion]) || codigo }]
  })
}

export async function tiposDeVehiculoRivadavia(cliente: ClienteRivadavia): Promise<OpcionRivadavia[]> {
  return leerOpciones(await cliente.get<unknown>(`${RUTA_CONSULTA}/tipo_vehiculo`, {}, 'los tipos de vehículo'))
}

export async function usosRivadavia(cliente: ClienteRivadavia): Promise<OpcionRivadavia[]> {
  return leerOpciones(await cliente.get<unknown>(`${RUTA_CONSULTA}/tipo_uso`, {}, 'los usos de vehículo'))
}

/** Los planes (coberturas) vigentes a una fecha (aaaa-mm-dd; sin fecha, los de hoy). */
export async function planesRivadavia(cliente: ClienteRivadavia, fechaVigencia?: string): Promise<OpcionRivadavia[]> {
  const parametros: Record<string, string> = fechaVigencia ? { fechaVigencia } : {}
  return leerOpciones(await cliente.get<unknown>(`${RUTA_CONSULTA}/planes`, parametros, 'los planes vigentes'), 'codigoPlan', 'codigoPlanDescripcion')
}

export interface TarifaRivadavia {
  /** El «código de vehículo» que pide la cotización (`datoVehiculo.codigoVehiculo`). */
  codigo: string
  descripcion: string
  /** Las carrocerías que admite («01-02-03-06-07-»). */
  carrocerias: string[]
}

/** `{ tarifasDto: [{ codigoVehiculo, descripcion, carroceria }] }` → la lista de tarifas. */
export function leerTarifas(datos: unknown): TarifaRivadavia[] {
  const d = datos && typeof datos === 'object' ? (datos as Record<string, unknown>) : {}
  const lista = Array.isArray(d.tarifasDto) ? d.tarifasDto : Array.isArray(datos) ? datos : []
  return lista.flatMap((fila) => {
    if (!fila || typeof fila !== 'object') return []
    const f = fila as Record<string, unknown>
    const codigo = textoSuelto(f.codigoVehiculo)
    if (!codigo) return []
    return [
      {
        codigo,
        descripcion: textoSuelto(f.descripcion) || codigo,
        carrocerias: textoSuelto(f.carroceria)
          .split('-')
          .map((c) => c.trim())
          .filter(Boolean),
      },
    ]
  })
}

/** Las tarifas («códigos de vehículo») que el productor puede usar para ese tipo de vehículo y ese uso. */
export async function tarifasRivadavia(cliente: ClienteRivadavia, productor: string, tipoVehiculo: string, tipoUso: string): Promise<TarifaRivadavia[]> {
  const datos = await cliente.get<unknown>(
    `${RUTA_CONSULTA}/codigo_vehiculo`,
    { nro_productor: productor, tipo_vehiculo: tipoVehiculo, tipo_uso: tipoUso },
    'el código de vehículo (tarifa)',
  )
  return leerTarifas(datos)
}

/** Un importe que Rivadavia manda como texto: «15000000», «15000000.00», «15.000.000,00» o «$ 15.000.000». */
export function importe(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null
  let texto = textoSuelto(valor).replace(/[^\d.,-]/g, '')
  if (!texto) return null
  const coma = texto.lastIndexOf(',')
  const punto = texto.lastIndexOf('.')
  if (coma >= 0 && punto >= 0) {
    // El que va último es el decimal.
    texto = coma > punto ? texto.replace(/\./g, '').replace(',', '.') : texto.replace(/,/g, '')
  } else if (coma >= 0) {
    // «15000000,50» decimal; «15,000,000» miles.
    texto = /,\d{3}(,|$)/.test(texto) && texto.split(',').length > 2 ? texto.replace(/,/g, '') : texto.replace(',', '.')
  } else if (punto >= 0 && texto.split('.').length > 2) {
    texto = texto.replace(/\./g, '')
  } else if (punto >= 0 && /\.\d{3}$/.test(texto) && !/^0\./.test(texto)) {
    // «15.000» con un solo punto y tres cifras: miles, no decimales (un importe con centavos trae dos).
    texto = texto.replace('.', '')
  }
  const numero = Number(texto)
  return Number.isFinite(numero) ? numero : null
}

export interface SumaAseguradaRivadavia {
  suma: number
  /** El tipo de vehículo de Rivadavia para ese código InfoAuto («1» auto, «6» pick-up A…), o vacío. */
  tipoVehiculo: string
}

export function leerSumaAsegurada(datos: unknown): SumaAseguradaRivadavia | null {
  const d = datos && typeof datos === 'object' ? (datos as Record<string, unknown>) : {}
  const suma = importe(d.suma)
  if (suma === null || suma <= 0) return null
  return { suma, tipoVehiculo: textoSuelto(d.tipoVehiculo) }
}

/**
 * La suma asegurada de Rivadavia para un código InfoAuto y un año. Tira `ErrorDeRivadavia` (409 «No existe
 * valor de tabla para el Cod.Infoauto.») si no tiene ese vehículo o ese año.
 */
export async function sumaAseguradaRivadavia(
  cliente: ClienteRivadavia,
  productor: string,
  codigoInfoAuto: string,
  anio: string,
): Promise<SumaAseguradaRivadavia | null> {
  const datos = await cliente.get<unknown>(
    `${RUTA_CONSULTA}/suma_asegurada`,
    { nroProductor: productor, codigoInfoAuto, modelo: anio },
    'la suma asegurada del vehículo',
  )
  return leerSumaAsegurada(datos)
}
