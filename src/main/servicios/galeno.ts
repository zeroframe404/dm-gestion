// Servicio de Galeno Seguros: valida lo que llega por IPC, arma (o reusa) el cliente que habla con
// Galeno A TRAVÉS DEL VPS (ver `main/aseguradoras/galeno/cliente.ts`: Galeno sólo acepta pedidos desde
// la IP del VPS, no desde esta computadora), llama a `main/aseguradoras/galeno/*` y traduce cualquier
// `ErrorDeGaleno` a `ErrorDeNegocio`. Es el único punto por el que un error de Galeno le llega al
// renderer con su mensaje real: `ipc.ts` sólo intercepta `ErrorDeNegocio`, así que sin esta traducción
// cualquier falla de Galeno se vería en pantalla como el mensaje genérico de error inesperado.
//
// Los permisos (`exigirVista`/`exigirEdicion`) los controla `ipc.ts`, como en el resto de la app: acá
// no se repiten.
import {
  RAMA_GALENO_DE_TIPO,
  type CodigoPostalGaleno,
  type CotizacionGaleno,
  type DatosDeCotizacionGaleno,
  type DatosDeEmisionGaleno,
  type EmisionGaleno,
  type EstadoDeGaleno,
  type FiltrosDeReporteGaleno,
  type ImpresionGaleno,
  type OpcionGaleno,
  type PedidoDeImpresionGaleno,
  type PlanComercialDeGaleno,
  type PruebaDeGaleno,
  type ReporteDeGaleno,
  type ReporteGaleno,
  type SesionUsuario,
  type SubModeloGaleno,
  type TipoDeVehiculo,
} from '../../shared/tipos'
import * as art from '../aseguradoras/galeno/art'
import * as catalogos from '../aseguradoras/galeno/catalogos'
import { crearClienteGaleno, ErrorDeGaleno, type ClienteGaleno } from '../aseguradoras/galeno/cliente'
import * as consultas from '../aseguradoras/galeno/consultas'
import { cotizar as cotizarEnGaleno } from '../aseguradoras/galeno/cotizacion'
import * as cuentaCorriente from '../aseguradoras/galeno/cuentaCorriente'
import { emitir as emitirEnGaleno, emitirConInspeccion as emitirConInspeccionEnGaleno } from '../aseguradoras/galeno/emision'
import * as impresion from '../aseguradoras/galeno/impresion'
import { esDemo } from '../canal'
import { estadoDeGalenoDemo, pruebaDeGalenoDemo } from '../demo/apis'
import { clienteGalenoDeLaDemo } from '../demo/galeno'
import { credencialesVps, guardarLegajoGaleno, legajoGaleno } from './config'
import { ErrorDeNegocio } from './errores'
import { crearFuenteVps } from './sincronizacion'
import { objeto, texto } from './validacion'

// --- El cliente en memoria -----------------------------------------------

/**
 * El cliente en sí no tiene sesión que cachear (eso lo maneja el VPS del lado de Galeno): sólo envuelve
 * la URL y el token del puente, que no cambian mientras el programa está abierto. Por eso se arma una
 * sola vez y no hay que descartarlo nunca —a diferencia de antes, cuando acá vivían las credenciales de
 * Galeno y cambiarlas invalidaba el cliente.
 */
let clienteEnMemoria: ClienteGaleno | null = null

function cliente(): ClienteGaleno {
  // Demo: un cliente que contesta como Galeno sin salir a ningún lado (ver demo/galeno.ts).
  if (!clienteEnMemoria) clienteEnMemoria = esDemo() ? clienteGalenoDeLaDemo() : crearClienteGaleno(credencialesVps())
  return clienteEnMemoria
}

async function conCliente<T>(accion: (cli: ClienteGaleno) => Promise<T>): Promise<T> {
  try {
    return await accion(cliente())
  } catch (error) {
    if (error instanceof ErrorDeGaleno) throw new ErrorDeNegocio(error.message)
    throw error
  }
}

/**
 * El legajo del productor conectado. Casi todos los servicios de Consultas y de Cuenta Corriente lo
 * piden como parámetro obligatorio; se resuelve una sola vez —desde el web Service de Planes
 * Comerciales, que ya lo trae— y se guarda en config.json para no volver a pedirlo en cada consulta.
 * Es el mismo legajo para las cinco computadoras (la cuenta de Galeno es una sola, en el VPS), así que
 * esto es sólo una cache local: pedirlo dos veces no rompe nada, sólo cuesta un pedido de más.
 */
async function legajoDelProductor(cli: ClienteGaleno): Promise<string> {
  const guardado = legajoGaleno()
  if (guardado) return guardado
  const planes = await catalogos.planesComerciales(cli, 4)
  const productorCodigo = planes[0]?.productorCodigo
  if (!productorCodigo) {
    throw new ErrorDeGaleno('Galeno no devolvió ningún plan comercial para este usuario: no se pudo identificar el legajo del productor.', false)
  }
  guardarLegajoGaleno(productorCodigo)
  return productorCodigo
}

// --- Conexión y credenciales -----------------------------------------------
//
// La cuenta de Galeno (usuario, clave, ambiente, URL y Authorization de producción) ya no se guarda en
// esta computadora: es el ajuste compartido `galenoApi` del VPS, que es quien le habla a Galeno. Mismo
// circuito que la credencial del portal de novedades (`galenoNovedades.ts`): se edita desde la
// pantalla, viaja derecho al servidor y ninguna PC adopta una copia.

function fuenteVps() {
  const fuente = crearFuenteVps()
  if (!fuente) {
    throw new ErrorDeNegocio('Esta computadora no tiene configurada la base del VPS, que es donde vive la cuenta de Galeno.')
  }
  return fuente
}

export async function estadoGaleno(): Promise<EstadoDeGaleno> {
  // Demo: la cuenta de Galeno figura cargada en el servidor.
  if (esDemo()) return estadoDeGalenoDemo()
  const productorCodigo = legajoGaleno()
  try {
    const ficha = await fuenteVps().estadoAjuste('galenoApi')
    if (!ficha) return { enElServidor: false, actualizadoEn: null, actualizadoPor: null, alDia: false, error: null, productorCodigo }
    return { enElServidor: true, actualizadoEn: ficha.actualizadoEn, actualizadoPor: ficha.actualizadoPor, alDia: true, error: null, productorCodigo }
  } catch (error) {
    return {
      enElServidor: false,
      actualizadoEn: null,
      actualizadoPor: null,
      alDia: false,
      error: error instanceof Error ? error.message : String(error),
      productorCodigo,
    }
  }
}

export async function guardarGaleno(datos: unknown, actor: SesionUsuario): Promise<EstadoDeGaleno> {
  const d = objeto(datos, 'Los datos de Galeno')
  const usuario = texto(d.usuario, 'El usuario de Galeno', 1, 120)
  const clave = texto(d.clave, 'La clave de Galeno', 1, 200)
  const ambiente: 'desa' | 'produccion' = d.ambiente === 'produccion' ? 'produccion' : 'desa'
  const urlBase = typeof d.urlBase === 'string' ? d.urlBase.trim() : ''
  const authorizationBasic = typeof d.authorizationBasic === 'string' ? d.authorizationBasic.trim() : ''
  // El manual de Galeno sólo documenta el ambiente de pruebas: la URL y el Authorization de
  // producción hay que pedírselos a Galeno aparte, así que sin ellos no tiene sentido guardar
  // "producción" — se probaría contra pruebas creyendo que se está en producción.
  if (ambiente === 'produccion' && (!urlBase || !authorizationBasic)) {
    throw new ErrorDeNegocio(
      'Para el ambiente de producción hacen falta la URL base y el "Authorization" que da Galeno: no están en el manual de pruebas, hay que pedírselos aparte.',
    )
  }
  if (urlBase && !/^https:\/\//i.test(urlBase)) throw new ErrorDeNegocio('La URL base de Galeno tiene que empezar con https://.')
  // Demo: se valida igual, pero no hay cuenta que guardar.
  if (esDemo()) return estadoDeGalenoDemo()

  await fuenteVps().guardarAjuste(
    'galenoApi',
    { usuario, clave, ambiente, ...(urlBase ? { urlBase } : {}), ...(authorizationBasic ? { authorizationBasic } : {}) },
    actor.nombre ?? null,
  )
  return estadoGaleno()
}

export async function borrarGaleno(): Promise<EstadoDeGaleno> {
  if (esDemo()) return estadoDeGalenoDemo()
  await fuenteVps().borrarAjuste('galenoApi')
  return estadoGaleno()
}

export async function probarGaleno(): Promise<PruebaDeGaleno> {
  if (esDemo()) return pruebaDeGalenoDemo()
  try {
    const cli = cliente()
    const lista = await catalogos.ramas(cli)
    // Aprovecha la prueba para completar el legajo del productor, si todavía no está: así queda listo
    // para Consultas y Cuenta Corriente sin que la persona tenga que hacer nada más.
    try {
      await legajoDelProductor(cli)
    } catch {
      // No es bloqueante para la prueba de conexión: el legajo se puede resolver más adelante.
    }
    return { ok: true, detalle: 'Conectado con Galeno Seguros a través del servidor de la agencia.', ramasEncontradas: lista.length }
  } catch (error) {
    const esDeRed = error instanceof ErrorDeGaleno && error.esDeRed
    return {
      ok: false,
      detalle: esDeRed ? 'No hay conexión con el servidor de la agencia.' : error instanceof Error ? error.message : String(error),
      ramasEncontradas: 0,
    }
  }
}

// --- Listas de valores (cotización y emisión) --------------------------------

export async function planesComercialesGaleno(tipoVehiculo: TipoDeVehiculo): Promise<PlanComercialDeGaleno[]> {
  return conCliente(async (cli) => {
    const planes = await catalogos.planesComerciales(cli, RAMA_GALENO_DE_TIPO[tipoVehiculo])
    // Cada plan va con su legajo: es la combinación legajo + plan la que define la bonificación del
    // productor. Se descartan las repeticiones exactas, que Galeno a veces lista dos veces.
    const vistos = new Set<string>()
    const unicos: PlanComercialDeGaleno[] = []
    for (const p of planes) {
      const clave = `${p.productorCodigo}|${p.codPlanComercial}`
      if (vistos.has(clave)) continue
      vistos.add(clave)
      unicos.push({ codigo: p.codPlanComercial, descripcion: p.descripcionPlanComercial || p.codPlanComercial, productorCodigo: p.productorCodigo })
    }
    return unicos
  })
}

export async function marcasGaleno(tipoVehiculo: TipoDeVehiculo): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.marcas(cli, RAMA_GALENO_DE_TIPO[tipoVehiculo]))
}

export async function modelosGaleno(marcaCodigo: string): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.modelos(cli, texto(marcaCodigo, 'La marca', 1, 20)))
}

export async function aniosGaleno(marcaCodigo: string, modeloCodigo: string): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.anios(cli, texto(marcaCodigo, 'La marca', 1, 20), texto(modeloCodigo, 'El modelo', 1, 20)))
}

export async function subModelosGaleno(marcaCodigo: string, modeloCodigo: string, anio: string): Promise<SubModeloGaleno[]> {
  return conCliente((cli) =>
    catalogos.subModelos(cli, texto(marcaCodigo, 'La marca', 1, 20), texto(modeloCodigo, 'El modelo', 1, 20), texto(anio, 'El año', 4, 4)),
  )
}

export async function tiposDePersonaGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.tiposDePersona(cli))
}

export async function codigoPostalGaleno(tipoVehiculo: TipoDeVehiculo, codigoPostal: string): Promise<CodigoPostalGaleno[]> {
  return conCliente((cli) => catalogos.codigoPostal(cli, RAMA_GALENO_DE_TIPO[tipoVehiculo], texto(codigoPostal, 'El código postal', 1, 10)))
}

export async function modosDeFacturacionGaleno(tipoVehiculo: TipoDeVehiculo, planComercialCodigo: string): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.modosDeFacturacion(cli, RAMA_GALENO_DE_TIPO[tipoVehiculo], texto(planComercialCodigo, 'El plan comercial', 1, 20)))
}

export async function condicionesDePagoGaleno(tipoVehiculo: TipoDeVehiculo, modoFacturacionCodigo: string): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.condicionesDePago(cli, RAMA_GALENO_DE_TIPO[tipoVehiculo], texto(modoFacturacionCodigo, 'El modo de facturación', 1, 20)))
}

export async function formasDePagoGaleno(tipoVehiculo: TipoDeVehiculo, modoFacturacionCodigo: string, planComercialCodigo: string): Promise<OpcionGaleno[]> {
  return conCliente((cli) =>
    catalogos.formasDePago(
      cli,
      RAMA_GALENO_DE_TIPO[tipoVehiculo],
      texto(modoFacturacionCodigo, 'El modo de facturación', 1, 20),
      texto(planComercialCodigo, 'El plan comercial', 1, 20),
    ),
  )
}

export async function equipoGncGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.equipoGnc(cli))
}

export async function equiposDeRastreoGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.equiposDeRastreo(cli))
}

export async function clausulasDeAjusteGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.clausulasDeAjuste(cli))
}

export async function accesoriosGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.accesorios(cli))
}

export async function categoriasIvaGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.categoriasIva(cli))
}

export async function codigosIIBBGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.codigosIIBB(cli))
}

export async function tiposDeUsoGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.tiposDeUso(cli))
}

export async function tiposDeDocumentoGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.tiposDeDocumento(cli))
}

export async function nacionalidadesGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.nacionalidades(cli))
}

export async function sexosGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.sexos(cli))
}

export async function estadosCivilesGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.estadosCiviles(cli))
}

export async function bancosGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.bancos(cli))
}

export async function tarjetasDeCreditoGaleno(): Promise<OpcionGaleno[]> {
  return conCliente((cli) => catalogos.tarjetasDeCredito(cli))
}

// --- Cotización -----------------------------------------------------------

/** Galeno manda el legajo como número (lo convierte `cotizar`): sólo se aceptan dígitos. */
function legajoValido(valor: unknown): string {
  const legajo = texto(valor, 'El legajo del productor', 1, 12)
  if (!/^\d+$/.test(legajo)) throw new ErrorDeNegocio('El legajo del productor tiene que ser un número.')
  return legajo
}

function validarDatosDeCotizacion(datos: unknown): DatosDeCotizacionGaleno {
  const d = objeto(datos, 'Los datos de la cotización')
  const tipoVehiculo = d.tipoVehiculo === 'MOTO' ? 'MOTO' : 'AUTO'
  return {
    tipoVehiculo,
    planComercialCodigo: texto(d.planComercialCodigo, 'El plan comercial', 1, 20),
    productorCodigo: d.productorCodigo === undefined || d.productorCodigo === '' ? undefined : legajoValido(d.productorCodigo),
    ceroKm: d.ceroKm === true,
    idInfoAuto: typeof d.idInfoAuto === 'string' && d.idInfoAuto.trim() ? d.idInfoAuto.trim() : null,
    marcaCodigo: typeof d.marcaCodigo === 'string' ? d.marcaCodigo : undefined,
    modeloCodigo: typeof d.modeloCodigo === 'string' ? d.modeloCodigo : undefined,
    subModeloCodigo: typeof d.subModeloCodigo === 'string' ? d.subModeloCodigo : undefined,
    anioFabricacion: texto(d.anioFabricacion, 'El año de fabricación', 4, 4),
    tomadorTipoPersona: texto(d.tomadorTipoPersona, 'El tipo de persona del tomador', 1, 5),
    tomadorNombre: texto(d.tomadorNombre, 'El nombre del tomador', 1, 120),
    codigoPostal: texto(d.codigoPostal, 'El código postal', 1, 10),
    subCodigoPostal: texto(d.subCodigoPostal, 'La localidad (sub-código postal)', 1, 5),
    condicionPagoCodigo: texto(d.condicionPagoCodigo, 'La condición de pago', 1, 10),
    vigenciaDesde: texto(d.vigenciaDesde, 'La vigencia desde', 10, 10),
    modoFacturacionCodigo: texto(d.modoFacturacionCodigo, 'El modo de facturación', 1, 10),
    formaPagoCodigo: texto(d.formaPagoCodigo, 'La forma de pago', 1, 10),
    sumaAsegurada: typeof d.sumaAsegurada === 'number' ? d.sumaAsegurada : undefined,
    tipoUso: typeof d.tipoUso === 'string' ? d.tipoUso : undefined,
    poseeEquipoGnc: d.poseeEquipoGnc === true,
    equipoGncValor: typeof d.equipoGncValor === 'number' ? d.equipoGncValor : undefined,
    poseeEquipoRastreo: d.poseeEquipoRastreo === true,
    equipoRastreoCodigo: typeof d.equipoRastreoCodigo === 'string' ? d.equipoRastreoCodigo : undefined,
    clausulaAjusteCodigo: typeof d.clausulaAjusteCodigo === 'string' ? d.clausulaAjusteCodigo : undefined,
    tomadorCategoriaIVACodigo: typeof d.tomadorCategoriaIVACodigo === 'string' ? d.tomadorCategoriaIVACodigo : undefined,
    tomadorIIBBCodigo: typeof d.tomadorIIBBCodigo === 'string' ? d.tomadorIIBBCodigo : undefined,
    bonificacionPorcentaje: porcentajeOpcional(d.bonificacionPorcentaje, 'La bonificación'),
    recargoAdministrativoPorcentaje: porcentajeOpcional(d.recargoAdministrativoPorcentaje, 'El recargo administrativo'),
  }
}

/** Un porcentaje de 0 a 100, o nada: `undefined`, `null` y '' son «que decida Galeno». */
function porcentajeOpcional(valor: unknown, campo: string): number | undefined {
  if (valor === undefined || valor === null || valor === '') return undefined
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number(valor.replace(',', '.')) : NaN
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new ErrorDeNegocio(`${campo} tiene que ser un porcentaje entre 0 y 100.`)
  return n
}

/**
 * Lo mismo sin ningún campo de comisión, a cualquier profundidad: la comisión es un número de la
 * agencia (ver `veLosNumerosDeLaAgencia`) y la respuesta cruda de Galeno la trae en cada cobertura.
 */
export function sinComisiones(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(sinComisiones)
  if (!valor || typeof valor !== 'object') return valor
  return Object.fromEntries(Object.entries(valor).filter(([clave]) => !/comisi/i.test(clave)).map(([clave, dato]) => [clave, sinComisiones(dato)]))
}

/** La cotización para quien no ve los números de la agencia: sin la comisión, tampoco en la respuesta cruda. */
export function cotizacionGalenoSinComision(cotizacion: CotizacionGaleno): CotizacionGaleno {
  return {
    ...cotizacion,
    coberturas: cotizacion.coberturas.map((cobertura) => ({ ...cobertura, comision: 0 })),
    respuestaDeGaleno: sinComisiones(cotizacion.respuestaDeGaleno),
  }
}

export async function cotizarGaleno(datos: unknown): Promise<CotizacionGaleno> {
  const validados = validarDatosDeCotizacion(datos)
  return conCliente(async (cli) => {
    // El legajo del plan elegido; el cacheado (el del primer plan que listó Galeno) queda sólo como
    // respaldo, porque con otro legajo Galeno aplica otra bonificación y el precio no coincide con su web.
    const productorCodigo = validados.productorCodigo ?? (await legajoDelProductor(cli))
    return cotizarEnGaleno(cli, productorCodigo, validados)
  })
}

// --- Emisión -----------------------------------------------------------
//
// El body de Emisión tiene más de cien campos opcionales (ver shared/tipos.ts): validarlo campo por
// campo acá duplicaría ese tamaño sin agregar seguridad real, porque el que llama es el propio
// formulario de dm-gestion, ya tipado en TypeScript del lado del renderer. Se valida lo que el manual
// marca como CAMPO OBLIGATORIO —lo mínimo con lo que Galeno puede llegar a rechazar la emisión sin
// dar ninguna pista— y el resto se pasa tal cual llegó.

function exigirPersona(valor: unknown, quien: string): void {
  const p = objeto(valor, quien)
  texto(p.tipoDocumentoCodigo, `El tipo de documento de ${quien}`, 1, 5)
  texto(p.documentoNumero, `El número de documento de ${quien}`, 1, 20)
  texto(p.nombre, `El nombre de ${quien}`, 1, 120)
  texto(p.categoriaIVACodigo, `La categoría de IVA de ${quien}`, 1, 5)
  texto(p.calleNombre, `La calle de ${quien}`, 1, 120)
  texto(p.calleNumero, `El número de calle de ${quien}`, 1, 10)
  texto(p.codigoPostal, `El código postal de ${quien}`, 1, 10)
  texto(p.subCodigoPostal, `La localidad de ${quien}`, 1, 5)
}

function validarDatosDeEmision(datos: unknown): DatosDeEmisionGaleno {
  const d = objeto(datos, 'Los datos de la emisión')
  enteroPositivoOCero(d.rama, 'La rama')
  enteroPositivoOCero(d.solicitud, 'El número de solicitud (volvé a cotizar si se perdió)')
  texto(d.cobertura, 'La cobertura elegida', 1, 10)
  exigirPersona(d.tomador, 'el tomador')
  if (d.aseguradoEsTomador !== true) exigirPersona(d.asegurado, 'el asegurado')
  const vehiculo = objeto(d.vehiculo, 'Los datos del vehículo')
  texto(vehiculo.patente, 'La patente', 1, 10)
  texto(vehiculo.motor, 'El número de motor', 1, 30)
  texto(vehiculo.chasis, 'El número de chasis', 1, 30)
  objeto(d.formaPago, 'La forma de pago')
  // El resto de la forma (más de cien campos opcionales, casi todos de cumplimiento AFIP/PEP y datos
  // secundarios) ya vino armada y tipada por el formulario del renderer: se pasa tal cual.
  return d as unknown as DatosDeEmisionGaleno
}

function enteroPositivoOCero(valor: unknown, campo: string): number {
  const n = Number(valor)
  if (!Number.isInteger(n) || n < 0) throw new ErrorDeNegocio(`${campo} no es válido.`)
  return n
}

export async function emitirGaleno(datos: unknown): Promise<EmisionGaleno> {
  const validados = validarDatosDeEmision(datos)
  return conCliente((cli) => emitirEnGaleno(cli, validados))
}

export async function emitirConInspeccionGaleno(datos: unknown): Promise<EmisionGaleno> {
  const validados = validarDatosDeEmision(datos)
  if (!validados.codServicioInspeccion) throw new ErrorDeNegocio('Falta elegir el tipo de inspección vehicular.')
  return conCliente((cli) => emitirConInspeccionEnGaleno(cli, validados))
}

// --- Consultas, Cuenta Corriente y ART ---------------------------------------

export async function reporteGaleno(tipoDeReporte: ReporteDeGaleno, filtros: FiltrosDeReporteGaleno): Promise<ReporteGaleno> {
  return conCliente(async (cli) => {
    const nroLegajo = await legajoDelProductor(cli)
    switch (tipoDeReporte) {
      case 'POLIZAS_POR_LEGAJO':
        return consultas.polizasPorLegajo(cli, nroLegajo, filtros)
      case 'RIESGOS_DE_POLIZA':
        return consultas.riesgosDePoliza(cli, nroLegajo, filtros)
      case 'PRODUCCION_DE_AUTOMOTORES':
        return consultas.detalleDeProduccion(cli, nroLegajo, filtros)
      case 'CUOTAS_IMPAGAS':
        return consultas.cuotasImpagas(cli, nroLegajo, filtros)
      case 'CUOTAS_COBRADAS':
        return consultas.cuotasCobradas(cli, nroLegajo, filtros)
      case 'POLIZAS_VIGENTES':
        return consultas.polizasVigentes(cli, nroLegajo, filtros)
      case 'ENDOSOS':
        return consultas.endosos(cli, nroLegajo, filtros)
      case 'CUENTA_CORRIENTE':
        return cuentaCorriente.consultaCuentaCorriente(cli, nroLegajo, filtros)
      case 'CONTRATOS_ART':
        return art.contratosART(cli, nroLegajo, filtros)
      case 'DETALLE_DE_POLIZA':
        throw new ErrorDeGaleno('El detalle de póliza se pide con "detalleDePolizaGaleno": no es un listado.', false)
      default:
        throw new ErrorDeGaleno('Ese reporte de Galeno no existe.', false)
    }
  })
}

export async function detalleDePolizaGaleno(rama: number, poliza?: string, nroRiesgo?: string): Promise<unknown> {
  return conCliente(async (cli) => {
    const nroLegajo = await legajoDelProductor(cli)
    return consultas.detalleDePoliza(cli, nroLegajo, rama, poliza, nroRiesgo)
  })
}

export async function detalleDeLiquidacionesGaleno(filtros: FiltrosDeReporteGaleno): Promise<ReporteGaleno> {
  return conCliente(async (cli) => {
    const nroLegajo = await legajoDelProductor(cli)
    return cuentaCorriente.detalleDeLiquidaciones(cli, nroLegajo, filtros)
  })
}

// --- Impresión -----------------------------------------------------------

/** Galeno espera el número de riesgo; si llega texto (p. ej. «todo riesgo») su servidor falla con un error técnico. */
function idDeRiesgo(valor: unknown): string | undefined {
  if (typeof valor !== 'string' || !valor.trim()) return undefined
  const limpio = valor.trim()
  if (!/^\d{1,6}$/.test(limpio)) throw new ErrorDeNegocio('El riesgo tiene que ser un número (el del vehículo dentro de la póliza). Dejalo vacío para imprimir todos.')
  return limpio
}

/** La póliza de Galeno en PDF con el legajo del propio productor (el mismo para todas las computadoras). */
export async function imprimirPolizaGaleno(poliza: string, rama: number): Promise<ImpresionGaleno> {
  return conCliente(async (cli) => impresion.imprimir(cli, { tipoImpresion: 'P', poliza, rama, legajo: await legajoDelProductor(cli) }))
}

export async function imprimirGaleno(pedido: unknown): Promise<ImpresionGaleno> {
  const d = objeto(pedido, 'El pedido de impresión')
  const tipoImpresion = d.tipoImpresion === 'C' || d.tipoImpresion === 'M' ? d.tipoImpresion : 'P'
  const datos: PedidoDeImpresionGaleno = {
    tipoImpresion,
    poliza: texto(d.poliza, 'La póliza', 1, 20),
    rama: enteroPositivoOCero(d.rama, 'La rama'),
    legajo: texto(d.legajo, 'El legajo', 1, 20),
    idRiesgo: idDeRiesgo(d.idRiesgo),
    nroEndoso: typeof d.nroEndoso === 'number' ? d.nroEndoso : undefined,
  }
  return conCliente((cli) => impresion.imprimir(cli, datos))
}
