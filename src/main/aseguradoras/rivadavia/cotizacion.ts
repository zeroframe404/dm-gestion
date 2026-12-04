// La cotización de autos de Rivadavia: `POST solicitud/api/emision/v1/solicitud/cotizacion`
// (`CotizacionPolizaDTORequest` en su Swagger). Arma el pedido con lo que ya decidió el adaptador y lee la
// respuesta (`CotizacionPresupuestoDTO`: `nroPresupuesto` y una fila por plan con `premioTotal`, `contado`
// y `cuotaMensual`, todo como texto).
import type { CategoriaDeCobertura } from '../../../shared/multicotizador'
import { importe } from './catalogos'
import { erroresDeRivadavia, RUTA_SOLICITUD, textoSuelto, type ClienteRivadavia } from './cliente'

export const RUTA_COTIZACION = `${RUTA_SOLICITUD}/cotizacion`

export const FACTURACIONES_RIVADAVIA = ['MENSUAL', 'TRIMESTRAL', 'CUATRIMESTRAL', 'SEMESTRAL', 'ANUAL'] as const
export type FacturacionRivadavia = (typeof FACTURACIONES_RIVADAVIA)[number]

/** Cuántos meses cubre cada facturación: la vigencia del pedido va de la fecha de inicio a esos meses después. */
export const MESES_DE_FACTURACION: Record<FacturacionRivadavia, number> = {
  MENSUAL: 1,
  TRIMESTRAL: 3,
  CUATRIMESTRAL: 4,
  SEMESTRAL: 6,
  ANUAL: 12,
}

export const FORMAS_DE_PAGO_RIVADAVIA = ['TARJETA_CREDITO', 'CBU', 'PAGO_FACIL', 'BAPRO_PAGO', 'EN_ASEGURADORA', 'COBRADOR'] as const
export type FormaDePagoRivadavia = (typeof FORMAS_DE_PAGO_RIVADAVIA)[number]

export const CONDICIONES_IVA_RIVADAVIA = [
  'CONSUMIDOR_FINAL',
  'RESPONSABLE_INSCRIPTO',
  'MONOTRIBUTISTA',
  // Así, con «c», lo escribe Rivadavia.
  'EXCENTO',
  'RESPONSABLE_INSCRIPTO_AGENTE_PERCEPCION',
  'NO_CATEGORIZADO',
] as const
export type CondicionIvaRivadavia = (typeof CONDICIONES_IVA_RIVADAVIA)[number]

export const CONDICIONES_IIBB_RIVADAVIA = ['CONSUMIDOR_FINAL', 'CONVENIO_LOCAL', 'CONVENIO_MULTILATERAL', 'EXCENTO'] as const
export type CondicionIibbRivadavia = (typeof CONDICIONES_IIBB_RIVADAVIA)[number]

export const PROVINCIAS_RIVADAVIA = [
  'BUENOS_AIRES',
  'CAPITAL_FEDERAL',
  'CATAMARCA',
  'CORDOBA',
  'CORRIENTES',
  'CHACO',
  'CHUBUT',
  'ENTRE_RIOS',
  'FORMOSA',
  'TIERRA_DEL_FUEGO',
  'JUJUY',
  'LA_PAMPA',
  'LA_RIOJA',
  'MENDOZA',
  'MISIONES',
  'NEUQUEN',
  'RIO_NEGRO',
  'SALTA',
  'SAN_JUAN',
  'SAN_LUIS',
  'SANTA_CRUZ',
  'SANTA_FE',
  'SANTIAGO_DEL_ESTERO',
  'TUCUMAN',
] as const
export type ProvinciaRivadavia = (typeof PROVINCIAS_RIVADAVIA)[number]

export const ALARMAS_RIVADAVIA = ['SIN_ALARMA', 'CON_ALARMA_SATELITAL', 'SE_PROVEE_ALARMA_SATELITAL'] as const
export type AlarmaRivadavia = (typeof ALARMAS_RIVADAVIA)[number]

/** Lo que el adaptador ya decidió: con esto se arma el pedido sin más preguntas. */
export interface DatosDeCotizacionRivadavia {
  productor: string
  claveProductor: string
  // El asegurado
  personaJuridica: boolean
  /** Sólo números; se completa a 8 con ceros a la izquierda. Vacío si no se sabe. */
  dni: string
  /** Sólo números (11). Vacío si no se sabe. */
  cuit: string
  /** aaaa-mm-dd o vacío. */
  fechaNacimiento: string
  formaDePago: FormaDePagoRivadavia
  condicionIva: CondicionIvaRivadavia
  condicionIibb: CondicionIibbRivadavia
  // El vehículo
  codigoInfoAuto: string
  /** La tarifa: el «código de vehículo» de `consulta/codigo_vehiculo`. */
  codigoVehiculo: string
  anio: string
  sumaAsegurada: number
  /** El ajuste automático de la suma, en %. */
  porcentajeAjuste: string
  // La póliza
  vigenciaDesde: string
  vigenciaHasta: string
  cuotas: number
  facturacion: FacturacionRivadavia
  provincia: ProvinciaRivadavia
  codigoPostal: string
  gnc: boolean
  sumaAccesorios: number
  alarma: AlarmaRivadavia
}

/** aaaa-mm-dd más esos meses (el 31 de un mes de 30 días queda en el último día del mes). */
export function sumarMeses(fecha: string, meses: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  if (!a || !m || !d) return fecha
  const destino = new Date(Date.UTC(a, m - 1 + meses, 1))
  const ultimoDia = new Date(Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0)).getUTCDate()
  destino.setUTCDate(Math.min(d, ultimoDia))
  return destino.toISOString().slice(0, 10)
}

/** Los ramos vinculados que Rivadavia pide siempre: «N» = no se suma ninguno (sólo acepta letras). */
const SIN_VINCULADAS = { accidentePasajeros: 'N', accidentePersonales: 'N', combinadoFamiliar: 'N', incendio: 'N', vidaIndividual: 'N' }

export function armarPedidoDeCotizacion(datos: DatosDeCotizacionRivadavia): Record<string, unknown> {
  const dni = datos.dni.replace(/\D/g, '')
  const cuit = datos.cuit.replace(/\D/g, '')
  const asegurado: Record<string, unknown> = {
    personaJuridica: datos.personaJuridica,
    formaPago: datos.formaDePago,
    condicionIVA: datos.condicionIva,
    condicionIB: datos.condicionIibb,
  }
  if (!datos.personaJuridica && dni && dni.length <= 8) {
    asegurado.tipoDocumento = 'DNI'
    asegurado.nroDocumento = dni.padStart(8, '0')
  }
  if (cuit.length === 11) asegurado[datos.personaJuridica ? 'cuit' : 'cuil'] = cuit
  if (datos.fechaNacimiento && !datos.personaJuridica) asegurado.fechaNacimiento = datos.fechaNacimiento

  return {
    nroProductor: datos.productor,
    claveProductor: datos.claveProductor,
    datoAsegurado: asegurado,
    datoVehiculo: {
      codigoInfoAuto: datos.codigoInfoAuto,
      codigoVehiculo: datos.codigoVehiculo,
      modeloAnio: datos.anio,
      sumaAsegurada: Math.round(datos.sumaAsegurada),
      porcentajeAjuste: datos.porcentajeAjuste,
    },
    datoPoliza: {
      // Una póliza nueva: no renueva ninguna.
      nroPoliza: '0',
      fechaVigenciaDesde: datos.vigenciaDesde,
      fechaVigenciaHasta: datos.vigenciaHasta,
      cantidadCuotas: String(datos.cuotas),
      tipoFacturacion: datos.facturacion,
      provincia: datos.provincia,
      codigoPostal: datos.codigoPostal,
      gnc: datos.gnc ? 'POSEE_GNC_ASEGURA' : 'NO_POSEE_GNC',
      sumaAseguradaAccesorios: Math.round(datos.sumaAccesorios),
      sumaAseguradaEquipaje: 0,
      alarmaSatelital: datos.alarma,
      subrogado: false,
    },
    polizasVinculadas: SIN_VINCULADAS,
  }
}

/**
 * En qué categoría cae cada plan de Rivadavia, por su código (ver `consulta/planes`): A y AC sólo RC; F y B
 * pérdidas totales; G y C terceros completo (con parciales); M, P y MX terceros completo «más beneficios»;
 * D sin franquicia y DF1…DF5 con franquicia, todo riesgo; E póliza de garage.
 */
export function categoriaDelPlan(codigo: string): CategoriaDeCobertura {
  const c = codigo.trim().toUpperCase()
  if (c === 'A' || c === 'AC') return 'RC'
  if (c === 'F' || c === 'B') return 'TERCEROS_BASICO'
  if (c === 'G' || c === 'C') return 'TERCEROS_COMPLETO'
  if (c === 'M' || c === 'P' || c === 'MX') return 'TERCEROS_PREMIUM'
  if (c === 'D' || /^DF\d$/.test(c)) return 'TODO_RIESGO'
  return 'OTRA'
}

/** «DF3» → «Franquicia 3 % del capital». Vacío si el plan no tiene franquicia. */
export function franquiciaDelPlan(codigo: string): string {
  const conFranquicia = /^DF(\d)$/i.exec(codigo.trim())
  return conFranquicia ? `${conFranquicia[1]} % del capital` : ''
}

export interface CoberturaRivadavia {
  plan: string
  premio: number
  /** Lo que se paga de contado (en un pago), si lo dijo. */
  contado: number | null
  cuota: number | null
}

export interface CotizacionRivadavia {
  ok: boolean
  status: number
  nroPresupuesto: string
  coberturas: CoberturaRivadavia[]
  /** Los motivos del rechazo, si no cotizó. */
  mensajes: string[]
  pedido: Record<string, unknown>
  cruda: unknown
}

/** La respuesta de `solicitud/cotizacion`, ya en números. Las filas sin premio no cuentan. */
export function leerCotizacion(datos: unknown): { nroPresupuesto: string; coberturas: CoberturaRivadavia[] } {
  const d = datos && typeof datos === 'object' ? (datos as Record<string, unknown>) : {}
  const filas = Array.isArray(d.coberturas) ? d.coberturas : []
  const coberturas = filas.flatMap((fila): CoberturaRivadavia[] => {
    if (!fila || typeof fila !== 'object') return []
    const f = fila as Record<string, unknown>
    const plan = textoSuelto(f.plan)
    const premio = importe(f.premioTotal)
    if (!plan || premio === null || premio <= 0) return []
    const contado = importe(f.contado)
    const cuota = importe(f.cuotaMensual)
    return [{ plan, premio, contado: contado && contado > 0 ? contado : null, cuota: cuota && cuota > 0 ? cuota : null }]
  })
  return { nroPresupuesto: textoSuelto(d.nroPresupuesto), coberturas }
}

export async function cotizarRivadavia(cliente: ClienteRivadavia, datos: DatosDeCotizacionRivadavia): Promise<CotizacionRivadavia> {
  const pedido = armarPedidoDeCotizacion(datos)
  const respuesta = await cliente.enviar(RUTA_COTIZACION, pedido, 'la cotización')
  const base = { status: respuesta.status, pedido: { ...pedido, claveProductor: '••••' }, cruda: respuesta.datos ?? respuesta.texto }
  if (respuesta.status < 200 || respuesta.status >= 300) {
    const mensajes = erroresDeRivadavia(respuesta.datos)
    return { ...base, ok: false, nroPresupuesto: '', coberturas: [], mensajes: mensajes.length > 0 ? mensajes : [`contestó ${respuesta.status}`] }
  }
  const leida = leerCotizacion(respuesta.datos)
  return { ...base, ok: leida.coberturas.length > 0, ...leida, mensajes: leida.coberturas.length > 0 ? [] : ['no devolvió coberturas para ese vehículo'] }
}
