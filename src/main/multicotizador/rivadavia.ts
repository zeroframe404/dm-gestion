// Seguros Rivadavia en el multicotizador: traduce la solicitud común a su API Broker (`POST
// solicitud/cotizacion`, ver aseguradoras/rivadavia/cotizacion.ts) y devuelve sus coberturas en la forma
// común. Cotiza autos y motos; no emite (la API tiene `alta_poliza` y queda para una fase siguiente).
//
// Lo que Rivadavia pide y la solicitud común no trae —la facturación, el tipo de vehículo, el uso y la
// tarifa (su «código de vehículo») con sus códigos, la condición de Ingresos Brutos, la provincia por su
// nombre en mayúsculas— se elige solo con un criterio razonable y se devuelve como ajuste, para cambiarlo
// desde la tarjeta de Rivadavia, igual que en las otras compañías.
//
// EL VEHÍCULO: Rivadavia no tiene catálogo de marcas y modelos: lo identifica por el código de InfoAuto
// (`codigoInfoAuto`), y con él da la suma asegurada y el tipo de vehículo (`consulta/suma_asegurada`). El
// catálogo de la agencia ya no trae ese código (es el de la DNRPA), así que se busca así, en este orden:
//   1. lo elegido a mano en la tarjeta;
//   2. lo recordado para este vehículo (en Rivadavia, o el InfoAuto que se eligió para ATM o Mercantil,
//      que también cotizan por InfoAuto: es el mismo código);
//   3. por nombre, en la tabla de InfoAuto que baja ATM (`ws_au_infoauto`), si está en esta computadora.
// Lo elegido a mano (o sin dudas, si Rivadavia cotizó) queda en la tabla de equivalencias.
import {
  enPesos,
  normalizarTexto,
  tieneRastreador,
  type AjusteDeAseguradora,
  type CoberturaCotizada,
  type CondicionIibb,
  type CondicionIva,
  type MedioDePago,
  type UsoDelVehiculo,
} from '../../shared/multicotizador'
import type { TipoDeVehiculo } from '../../shared/tipos'
import { SECCION_ATM } from '../aseguradoras/atm/catalogos'
import { tablasEnDisco } from '../aseguradoras/atm/repositorio'
import type { TablasAtm, VehiculoAtm } from '../aseguradoras/atm/tablas'
import {
  planesRivadavia,
  sumaAseguradaRivadavia,
  tarifasRivadavia,
  TIPOS_DE_VEHICULO_RIVADAVIA,
  tiposDeVehiculoRivadavia,
  usosRivadavia,
  type OpcionRivadavia,
  type SumaAseguradaRivadavia,
  type TarifaRivadavia,
} from '../aseguradoras/rivadavia/catalogos'
import { crearClienteRivadavia, ErrorDeRivadavia, type ClienteRivadavia } from '../aseguradoras/rivadavia/cliente'
import {
  categoriaDelPlan,
  cotizarRivadavia,
  franquiciaDelPlan,
  MESES_DE_FACTURACION,
  RUTA_COTIZACION,
  sumarMeses,
  type AlarmaRivadavia,
  type CondicionIibbRivadavia,
  type CondicionIvaRivadavia,
  type DatosDeCotizacionRivadavia,
  type FacturacionRivadavia,
  type FormaDePagoRivadavia,
  type ProvinciaRivadavia,
} from '../aseguradoras/rivadavia/cotizacion'
import { credencialesAtm, credencialesRivadavia, type CredencialesRivadavia } from '../servicios/config'
import type { CotizacionDeAseguradora, CotizadorDeAseguradora, SolicitudResuelta } from './aseguradora'
import {
  bajoElFormulario,
  buscarMarca,
  claveDeCuotas,
  codigoPostalDeCuatro,
  elegidoBajo,
  palabras,
  porUso,
  rankear,
  sinDudas,
  textoDeVehiculo,
  type OpcionDeLista,
} from './equivalencias'
import { equivalenciaGuardada, guardarEquivalencia, olvidarEquivalencia } from './equivalenciasGuardadas'

export const ID_RIVADAVIA = 'RIVADAVIA'
const NOMBRE = 'Rivadavia'
/** Las otras compañías que cotizan por InfoAuto: lo que se eligió para ellas es el mismo código. */
const OTRAS_POR_INFOAUTO = [
  { id: 'ATM', nombre: 'ATM' },
  { id: 'MERCANTIL', nombre: 'Mercantil Andina' },
] as const

// --- Las listas, en memoria ----------------------------------------------------------------------------
//
// Los tipos, los usos, los planes y las tarifas cambian muy de vez en cuando: guardarlos media hora hace que
// la segunda cotización no los vuelva a pedir. Si un pedido falla no se guarda nada.

const DURACION_MS = 30 * 60_000
const listas = new Map<string, { vence: number; valor: Promise<unknown> }>()

function enMemoria<T>(clave: string, traer: () => Promise<T>): Promise<T> {
  const guardada = listas.get(clave)
  if (guardada && guardada.vence > Date.now()) return guardada.valor as Promise<T>
  const valor = traer()
  listas.set(clave, { vence: Date.now() + DURACION_MS, valor })
  valor.catch(() => listas.delete(clave))
  return valor
}

/** Para las pruebas, y al cambiar la cuenta: que nada quede de la anterior. */
export function olvidarListasDeRivadavia(): void {
  listas.clear()
}

let cuentaDePrueba: CredencialesRivadavia | null = null
let opcionesDePrueba: { urlBase?: string; urlToken?: string } = {}

/** Las pruebas (y el humo en vivo) corren sin Electron ni config.json: les pasan la cuenta (y el servidor) acá. */
export function usarCuentaDeRivadaviaDePrueba(cuenta: CredencialesRivadavia | null, opciones: { urlBase?: string; urlToken?: string } = {}): void {
  cuentaDePrueba = cuenta
  opcionesDePrueba = opciones
  listas.clear()
}

function cuentaActual(): CredencialesRivadavia | null {
  return cuentaDePrueba ?? credencialesRivadavia()
}

// La tabla de InfoAuto con que se busca el vehículo por nombre: la que bajó ATM en esta computadora.
let tablasDePrueba: TablasAtm | null | undefined

/** Las pruebas le pasan su propia tabla (o null para «no hay»); undefined vuelve a la de ATM en disco. */
export function usarTablaInfoAutoDePrueba(tablas: TablasAtm | null | undefined): void {
  tablasDePrueba = tablas
}

function tablaInfoAuto(): TablasAtm | null {
  if (tablasDePrueba !== undefined) return tablasDePrueba
  try {
    const delAmbiente = credencialesAtm()?.ambiente
    const ambientes: Array<'produccion' | 'desarrollo'> = delAmbiente === 'desarrollo' ? ['desarrollo', 'produccion'] : ['produccion', 'desarrollo']
    for (const ambiente of ambientes) {
      const tablas = tablasEnDisco(ambiente)
      if (tablas && tablas.vehiculos.some((v) => v.codigoInfoAuto)) return tablas
    }
  } catch (error) {
    console.error('[rivadavia] No se pudo leer la tabla de InfoAuto de ATM:', error instanceof Error ? error.message : error)
  }
  return null
}

// --- Las decisiones, puras (se prueban solas) ---------------------------------------------------------

export const FACTURACIONES: OpcionDeLista[] = [
  { codigo: 'MENSUAL', descripcion: 'Mensual (vigencia de 1 mes)' },
  { codigo: 'TRIMESTRAL', descripcion: 'Trimestral (vigencia de 3 meses)' },
  { codigo: 'CUATRIMESTRAL', descripcion: 'Cuatrimestral (vigencia de 4 meses)' },
  { codigo: 'SEMESTRAL', descripcion: 'Semestral (vigencia de 6 meses)' },
  { codigo: 'ANUAL', descripcion: 'Anual (vigencia de 12 meses)' },
]

/** La facturación del formulario, si Rivadavia la tiene; si no (mejor costo, bimestral), la semestral. */
export function facturacionPorDefecto(facturacion: SolicitudResuelta['condiciones']['facturacion']): FacturacionRivadavia {
  return FACTURACIONES.some((f) => f.codigo === facturacion) ? (facturacion as FacturacionRivadavia) : 'SEMESTRAL'
}

/** Las cuotas posibles: de 1 a una por mes de la facturación (como máximo 12). */
export function cuotasDeLaFacturacion(facturacion: FacturacionRivadavia): OpcionDeLista[] {
  const maximo = Math.min(MESES_DE_FACTURACION[facturacion], 12)
  return Array.from({ length: maximo }, (_, i) => ({ codigo: String(i + 1), descripcion: i === 0 ? '1 pago' : `${i + 1} cuotas` }))
}

/** Lo pedido en el formulario, en esa lista; la máxima si se pidió la máxima o nada. */
export function cuotasPorDefecto(opciones: OpcionDeLista[], pedidas: SolicitudResuelta['condiciones']['cuotas']): string {
  if (typeof pedidas === 'number') {
    const exacta = opciones.find((o) => Number(o.codigo) === pedidas)
    if (exacta) return exacta.codigo
  }
  return opciones[opciones.length - 1]?.codigo ?? '1'
}

/** El ajuste automático de la suma asegurada (la «cláusula de ajuste»), en %. */
export const AJUSTES_AUTOMATICOS: OpcionDeLista[] = ['0', '10', '20', '30', '40', '50'].map((codigo) => ({ codigo, descripcion: codigo === '0' ? 'Sin ajuste' : `${codigo} %` }))

export function ajusteAutomaticoPorDefecto(clausula: SolicitudResuelta['condiciones']['clausulaAjuste']): string {
  if (AJUSTES_AUTOMATICOS.some((a) => a.codigo === clausula)) return clausula
  // 5, 15, 25: el de Rivadavia más cercano para arriba.
  return AJUSTES_AUTOMATICOS.find((a) => Number(a.codigo) >= Number(clausula))?.codigo ?? '0'
}

export const FORMAS_DE_PAGO: OpcionDeLista[] = [
  { codigo: 'TARJETA_CREDITO', descripcion: 'Tarjeta de crédito' },
  { codigo: 'CBU', descripcion: 'Débito por CBU' },
  { codigo: 'PAGO_FACIL', descripcion: 'Pago Fácil' },
  { codigo: 'BAPRO_PAGO', descripcion: 'Bapro Pago' },
  { codigo: 'EN_ASEGURADORA', descripcion: 'En la aseguradora' },
  { codigo: 'COBRADOR', descripcion: 'Cobrador' },
]
export const FORMA_DE_PAGO: Record<MedioDePago, FormaDePagoRivadavia> = {
  TARJETA: 'TARJETA_CREDITO',
  DEBITO: 'CBU',
  EFECTIVO: 'PAGO_FACIL',
}

export const CONDICIONES_IVA: OpcionDeLista[] = [
  { codigo: 'CONSUMIDOR_FINAL', descripcion: 'Consumidor final' },
  { codigo: 'RESPONSABLE_INSCRIPTO', descripcion: 'Responsable inscripto' },
  { codigo: 'MONOTRIBUTISTA', descripcion: 'Monotributista' },
  { codigo: 'EXCENTO', descripcion: 'Exento' },
  { codigo: 'RESPONSABLE_INSCRIPTO_AGENTE_PERCEPCION', descripcion: 'Responsable inscripto agente de percepción' },
  { codigo: 'NO_CATEGORIZADO', descripcion: 'No categorizado' },
]
export const CONDICION_IVA: Record<CondicionIva, CondicionIvaRivadavia> = {
  CONSUMIDOR_FINAL: 'CONSUMIDOR_FINAL',
  RESPONSABLE_INSCRIPTO: 'RESPONSABLE_INSCRIPTO',
  MONOTRIBUTO: 'MONOTRIBUTISTA',
  EXENTO: 'EXCENTO',
}

export const CONDICIONES_IIBB: OpcionDeLista[] = [
  { codigo: 'CONSUMIDOR_FINAL', descripcion: 'Consumidor final' },
  { codigo: 'CONVENIO_LOCAL', descripcion: 'Convenio local' },
  { codigo: 'CONVENIO_MULTILATERAL', descripcion: 'Convenio multilateral' },
  { codigo: 'EXCENTO', descripcion: 'Exento' },
]
/** Rivadavia distingue sólo cuatro: el régimen simplificado y el no inscripto van como consumidor final. */
export const CONDICION_IIBB: Record<CondicionIibb, CondicionIibbRivadavia> = {
  CONSUMIDOR_FINAL: 'CONSUMIDOR_FINAL',
  CONVENIO_MULTILATERAL: 'CONVENIO_MULTILATERAL',
  EXENTO: 'EXCENTO',
  LOCAL: 'CONVENIO_LOCAL',
  REGIMEN_SIMPLIFICADO: 'CONSUMIDOR_FINAL',
  RESPONSABLE_NO_INSCRIPTO: 'CONSUMIDOR_FINAL',
}

export const PROVINCIAS: OpcionDeLista[] = [
  ['BUENOS_AIRES', 'Buenos Aires'],
  ['CAPITAL_FEDERAL', 'Ciudad Autónoma de Buenos Aires'],
  ['CATAMARCA', 'Catamarca'],
  ['CHACO', 'Chaco'],
  ['CHUBUT', 'Chubut'],
  ['CORDOBA', 'Córdoba'],
  ['CORRIENTES', 'Corrientes'],
  ['ENTRE_RIOS', 'Entre Ríos'],
  ['FORMOSA', 'Formosa'],
  ['JUJUY', 'Jujuy'],
  ['LA_PAMPA', 'La Pampa'],
  ['LA_RIOJA', 'La Rioja'],
  ['MENDOZA', 'Mendoza'],
  ['MISIONES', 'Misiones'],
  ['NEUQUEN', 'Neuquén'],
  ['RIO_NEGRO', 'Río Negro'],
  ['SALTA', 'Salta'],
  ['SAN_JUAN', 'San Juan'],
  ['SAN_LUIS', 'San Luis'],
  ['SANTA_CRUZ', 'Santa Cruz'],
  ['SANTA_FE', 'Santa Fe'],
  ['SANTIAGO_DEL_ESTERO', 'Santiago del Estero'],
  ['TIERRA_DEL_FUEGO', 'Tierra del Fuego'],
  ['TUCUMAN', 'Tucumán'],
].map(([codigo, descripcion]) => ({ codigo: codigo!, descripcion: descripcion! }))

/**
 * La provincia de Rivadavia para lo escrito en el formulario («Ciudad Autónoma de Buenos Aires», «CABA»,
 * «Capital»…). Sin provincia, la de los códigos postales de la Capital (1000 a 1499) o Buenos Aires.
 */
export function provinciaDe(provincia: string, codigoPostal: string): ProvinciaRivadavia {
  const texto = normalizarTexto(provincia)
  if (/\bCABA\b|\bC A B A\b|\bCAPITAL\b|\bCIUDAD AUTONOMA\b/.test(texto)) return 'CAPITAL_FEDERAL'
  if (texto) {
    const exacta = PROVINCIAS.find((p) => normalizarTexto(p.descripcion) === texto || p.codigo.replace(/_/g, ' ') === texto)
    if (exacta) return exacta.codigo as ProvinciaRivadavia
    const parecida = sinDudas(rankear(texto, PROVINCIAS, (p) => p.descripcion), 0.6, 0.1)
    if (parecida) return parecida.codigo as ProvinciaRivadavia
  }
  const cp = Number(codigoPostalDeCuatro(codigoPostal))
  return cp >= 1000 && cp < 1500 ? 'CAPITAL_FEDERAL' : 'BUENOS_AIRES'
}

export const ALARMAS: OpcionDeLista[] = [
  { codigo: 'SIN_ALARMA', descripcion: 'Sin alarma satelital' },
  { codigo: 'CON_ALARMA_SATELITAL', descripcion: 'Con alarma satelital (la tiene el vehículo)' },
  { codigo: 'SE_PROVEE_ALARMA_SATELITAL', descripcion: 'Rivadavia provee la alarma satelital' },
]

export function alarmaPorDefecto(rastreador: SolicitudResuelta['vehiculo']['rastreador']): AlarmaRivadavia {
  if (rastreador === 'DE_LA_COMPANIA') return 'SE_PROVEE_ALARMA_SATELITAL'
  return tieneRastreador({ rastreador }) ? 'CON_ALARMA_SATELITAL' : 'SIN_ALARMA'
}

/** Si Rivadavia no devuelve sus tipos de vehículo, los que sirven para el multicotizador (sus códigos). */
export const TIPOS_DE_VEHICULO_POR_DEFECTO: Record<TipoDeVehiculo, OpcionDeLista[]> = {
  AUTO: [
    { codigo: TIPOS_DE_VEHICULO_RIVADAVIA.AUTO, descripcion: 'Auto' },
    { codigo: TIPOS_DE_VEHICULO_RIVADAVIA.PICKUP_A, descripcion: 'Pick Up Clase "A"' },
    { codigo: TIPOS_DE_VEHICULO_RIVADAVIA.PICKUP_B, descripcion: 'Pick Up Clase "B"' },
    { codigo: TIPOS_DE_VEHICULO_RIVADAVIA.JEEP_HASTA_4_CILINDROS, descripcion: 'Jeeps hasta 4 Cilindros' },
    { codigo: TIPOS_DE_VEHICULO_RIVADAVIA.JEEP_MAS_DE_4_CILINDROS, descripcion: 'Jeeps de mas de 4 Cilindros' },
  ],
  MOTO: [
    { codigo: TIPOS_DE_VEHICULO_RIVADAVIA.MOTOCICLETA, descripcion: 'Motocicleta' },
    { codigo: TIPOS_DE_VEHICULO_RIVADAVIA.MOTONETA, descripcion: 'Motoneta' },
  ],
}

/** Si Rivadavia no devuelve sus usos, los de su tabla que sirven para autos particulares y comerciales. */
export const USOS_POR_DEFECTO: OpcionDeLista[] = [
  { codigo: '1', descripcion: 'Particular' },
  { codigo: '2', descripcion: 'Taxis' },
  { codigo: '3', descripcion: 'Remisses' },
  { codigo: '6', descripcion: 'Transporte de Bienes' },
  { codigo: '14', descripcion: 'Servicio Especial Plataforma Electrónica' },
]

/** El uso de Rivadavia para el del formulario. Los que su tabla nombra raro van directo por su código. */
export function usoPorDefecto(usos: OpcionDeLista[], uso: UsoDelVehiculo): string {
  const directo: Partial<Record<UsoDelVehiculo, string>> = { REMIS: '3', PLATAFORMA: '14', POLICIA: '11', COMERCIAL: '6' }
  const codigo = directo[uso]
  if (codigo && usos.some((u) => u.codigo === codigo)) return codigo
  return porUso(usos, uso)?.codigo ?? usos.find((u) => u.codigo === '1')?.codigo ?? usos[0]?.codigo ?? '1'
}

/** El tipo de vehículo con que se arranca: el que Rivadavia dio para ese InfoAuto, o auto / motocicleta. */
export function tipoPorDefecto(tipos: OpcionDeLista[], tipo: TipoDeVehiculo, segunRivadavia: string | null): string {
  if (segunRivadavia && tipos.some((t) => t.codigo === segunRivadavia)) return segunRivadavia
  const deSiempre = tipo === 'MOTO' ? TIPOS_DE_VEHICULO_RIVADAVIA.MOTOCICLETA : TIPOS_DE_VEHICULO_RIVADAVIA.AUTO
  return tipos.some((t) => t.codigo === deSiempre) ? deSiempre : (tipos[0]?.codigo ?? deSiempre)
}

/** true si Rivadavia rechazó EL VEHÍCULO (su código InfoAuto o el año), y no otro dato del pedido. */
export function rechazaElVehiculo(motivos: string[]): boolean {
  return motivos.some((motivo) => /\bINFO ?AUTO\b|\bCODIGO INFOAUTO\b|\bVEHICULO\b|\bMODELO\b/.test(normalizarTexto(motivo)) && !/\bCODIGO DE VEHICULO\b|\bTARIFA\b/.test(normalizarTexto(motivo)))
}

/** Lo que conviene revisar según lo que dijo Rivadavia al rechazar. */
export function consejoParaElRechazo(mensaje: string): string {
  const texto = normalizarTexto(mensaje)
  if (/PRODUCTOR|HABILITADO/.test(texto)) return 'Revisá el número de productor y su clave en API Aseguradoras → Rivadavia.'
  if (/VIGENCIA|FECHA/.test(texto)) return 'Probá con otra facturación en los ajustes de Rivadavia, o con otra fecha de inicio.'
  if (/POSTAL|PROVINCIA/.test(texto)) return 'Revisá el código postal y la provincia (en los ajustes de Rivadavia).'
  if (/CODIGO DE VEHICULO|TARIFA|CARROCERIA/.test(texto)) return 'Probá con otra tarifa o con otro tipo de vehículo en los ajustes de Rivadavia.'
  if (/INFO ?AUTO|VEHICULO|MODELO|ANIO/.test(texto)) return 'Elegí otra versión (otro código InfoAuto) en los ajustes de Rivadavia.'
  if (/CUOTA/.test(texto)) return 'Probá con otras cuotas en los ajustes de Rivadavia.'
  if (/DOCUMENTO|CUIT|CUIL|NACIMIENTO/.test(texto)) return 'Revisá el DNI, el CUIT y la fecha de nacimiento del tomador.'
  if (/AJUSTE/.test(texto)) return 'Probá con otro ajuste automático en los ajustes de Rivadavia.'
  return ''
}

function valido(valor: string | undefined, lista: OpcionDeLista[]): string | null {
  return valor && lista.some((opcion) => opcion.codigo === valor) ? valor : null
}

function opcionesDe(lista: OpcionDeLista[]): Array<{ valor: string; texto: string }> {
  return lista.map((opcion) => ({ valor: opcion.codigo, texto: opcion.descripcion }))
}

// --- El vehículo (el código InfoAuto) -------------------------------------------------------------------

/** Las versiones de InfoAuto de una marca, para ese tipo y ese año (todas, aunque ATM no las tenga dadas de alta). */
export function versionesDeInfoAuto(tablas: TablasAtm, tipo: TipoDeVehiculo, marca: string, anio: number | null): VehiculoAtm[] {
  const seccion = SECCION_ATM[tipo]
  const buscada = normalizarTexto(marca)
  const vistos = new Set<string>()
  return tablas.vehiculos
    .filter((v) => v.codigoInfoAuto && normalizarTexto(v.marca) === buscada && (!v.seccion || v.seccion === seccion))
    .filter((v) => anio === null || !v.sumas || v.sumas.size === 0 || v.sumas.has(anio))
    .filter((v) => (vistos.has(v.codigoInfoAuto) ? false : (vistos.add(v.codigoInfoAuto), true)))
    .sort((a, b) => a.modelo.localeCompare(b.modelo, 'es'))
}

export function marcasDeInfoAuto(tablas: TablasAtm, tipo: TipoDeVehiculo): OpcionDeLista[] {
  const seccion = SECCION_ATM[tipo]
  const vistas = new Map<string, string>()
  for (const v of tablas.vehiculos) {
    if (!v.codigoInfoAuto || (v.seccion && v.seccion !== seccion)) continue
    const clave = normalizarTexto(v.marca)
    if (!vistas.has(clave)) vistas.set(clave, v.marca)
  }
  return [...vistas.values()].sort((a, b) => a.localeCompare(b, 'es')).map((marca) => ({ codigo: marca, descripcion: marca }))
}

/** La versión escrita igual (mismas palabras) y única; ver la misma función en atm.ts. */
function versionExacta(version: string, versiones: VehiculoAtm[]): VehiculoAtm | null {
  const buscada = palabras(version).sort().join(' ')
  if (!buscada) return null
  const iguales = versiones.filter((candidata) => palabras(candidata.modelo).sort().join(' ') === buscada)
  return iguales.length === 1 ? iguales[0]! : null
}

interface VehiculoElegido {
  codigoInfoAuto: string | null
  /** Cómo se llama esa versión, si se sabe. */
  descripcion: string
  /** De dónde salió: para el aviso y para saber si guardar la equivalencia. */
  origen: 'A_MANO' | 'FORMULARIO' | 'RECORDADO' | 'OTRA_COMPANIA' | 'POR_NOMBRE' | null
  /** Con `OTRA_COMPANIA`, cuál. */
  deCompania: string | null
  /** true si hay versiones parecidas y ninguna sin dudas: se pregunta. */
  dudosa: boolean
}

function vehiculoEnInfoAuto(solicitud: SolicitudResuelta, elegidos: Record<string, string>, ajustes: AjusteDeAseguradora[]): VehiculoElegido {
  const v = solicitud.vehiculo
  const anio = Number(v.anio) || null
  const tablas = tablaInfoAuto()

  // Lo conocido sin buscar: lo recordado para Rivadavia y lo elegido para las otras que van por InfoAuto.
  const conocidos: Array<{ codigo: string; texto: string; origen: VehiculoElegido['origen']; deCompania: string | null }> = []
  const anotar = (codigo: string | null | undefined, texto: string, origen: VehiculoElegido['origen'], deCompania: string | null = null) => {
    const limpio = (codigo ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '')
    if (limpio && !conocidos.some((c) => c.codigo === limpio)) conocidos.push({ codigo: limpio, texto, origen, deCompania })
  }
  anotar(solicitud.codigoInfoAuto, 'el del formulario', 'FORMULARIO')
  anotar(equivalenciaGuardada(ID_RIVADAVIA, v.codigoCatalogo)?.codigo, 'el que se usó antes en Rivadavia', 'RECORDADO')
  for (const otra of OTRAS_POR_INFOAUTO) anotar(equivalenciaGuardada(otra.id, v.codigoCatalogo)?.codigo, `el elegido para ${otra.nombre}`, 'OTRA_COMPANIA', otra.nombre)

  // La búsqueda por nombre en la tabla de InfoAuto, si está.
  let versiones: VehiculoAtm[] = []
  let ranking: ReturnType<typeof rankear<VehiculoAtm>> = []
  if (tablas) {
    const marcas = marcasDeInfoAuto(tablas, v.tipo)
    const marca = valido(elegidos.marca, marcas) ?? buscarMarca(v.marca, marcas)?.codigo ?? ''
    ajustes.push({
      campo: 'marca',
      titulo: 'Marca (InfoAuto)',
      ayuda: 'La marca en la tabla de InfoAuto, para buscar la versión. Rivadavia cotiza por el código de InfoAuto.',
      opciones: opcionesDe(marcas),
      valor: marca,
      obligatorio: false,
      porSolicitud: true,
    })
    if (marca) {
      const delAnio = versionesDeInfoAuto(tablas, v.tipo, marca, anio)
      // Un 0 km puede no tener suma todavía en la tabla: se ofrecen todas las de la marca.
      versiones = delAnio.length === 0 && (v.ceroKm || (anio ?? 0) >= new Date().getFullYear()) ? versionesDeInfoAuto(tablas, v.tipo, marca, null) : delAnio
      ranking = rankear(textoDeVehiculo(v.modelo, v.version), versiones, (version) => version.modelo)
    }
  }

  const delaLista = (codigo: string) => versiones.find((version) => version.codigoInfoAuto.replace(/^0+(?=\d)/, '') === codigo)
  const aMano = elegidos.version ? elegidos.version.replace(/\D/g, '').replace(/^0+(?=\d)/, '') : ''
  let elegido: VehiculoElegido
  const conocido = conocidos[0]
  if (aMano && (delaLista(aMano) || conocidos.some((c) => c.codigo === aMano))) {
    elegido = { codigoInfoAuto: aMano, descripcion: delaLista(aMano)?.modelo ?? '', origen: 'A_MANO', deCompania: null, dudosa: false }
  } else if (conocido) {
    elegido = { codigoInfoAuto: conocido.codigo, descripcion: delaLista(conocido.codigo)?.modelo ?? '', origen: conocido.origen, deCompania: conocido.deCompania, dudosa: false }
  } else {
    const porNombre = sinDudas(ranking, 0.5, 0.1) ?? versionExacta(v.version, versiones) ?? (versiones.length === 1 ? versiones[0]! : null)
    elegido = porNombre
      ? { codigoInfoAuto: porNombre.codigoInfoAuto.replace(/^0+(?=\d)/, ''), descripcion: porNombre.modelo, origen: 'POR_NOMBRE', deCompania: null, dudosa: false }
      : { codigoInfoAuto: null, descripcion: '', origen: null, deCompania: null, dudosa: ranking.length > 0 }
  }

  // Las opciones: lo conocido arriba, después las más parecidas por nombre y el resto de la marca.
  const ordenadas = [...ranking.map((c) => c.opcion), ...versiones.filter((version) => !ranking.some((c) => c.opcion === version))]
  const opciones: Array<{ valor: string; texto: string }> = []
  for (const c of conocidos) opciones.push({ valor: c.codigo, texto: `InfoAuto ${c.codigo}${delaLista(c.codigo) ? ` — ${delaLista(c.codigo)!.modelo}` : ''} (${c.texto})` })
  for (const version of ordenadas) {
    const codigo = version.codigoInfoAuto.replace(/^0+(?=\d)/, '')
    if (!opciones.some((o) => o.valor === codigo)) opciones.push({ valor: codigo, texto: `${version.modelo} (InfoAuto ${codigo})` })
  }
  ajustes.push({
    campo: 'version',
    titulo: 'Versión (código InfoAuto)',
    ayuda:
      opciones.length === 0
        ? tablas
          ? `No hay versiones de esa marca para el año ${v.anio} en la tabla de InfoAuto. Cotizá en ATM o en Mercantil Andina: el código que se elija ahí sirve para Rivadavia.`
          : 'Rivadavia cotiza por el código de InfoAuto y esta computadora no tiene la tabla para buscarlo. Cotizá primero en ATM o en Mercantil Andina (el código que se elija ahí sirve para Rivadavia), o bajá las tablas de ATM en API Aseguradoras → ATM.'
        : 'El código de InfoAuto identifica al vehículo en Rivadavia: cotizar otra versión es cotizar otro vehículo.',
    opciones,
    valor: elegido.codigoInfoAuto ?? '',
    obligatorio: true,
    dependeDe: tablas ? 'marca' : undefined,
    porSolicitud: true,
  })
  return elegido
}

// --- Cotizar ----------------------------------------------------------------------------------------

function clienteDe(cuenta: CredencialesRivadavia): ClienteRivadavia {
  return crearClienteRivadavia(
    { ambiente: cuenta.ambiente, usuario: cuenta.usuario, clave: cuenta.clave, clientId: cuenta.clientId, clientSecret: cuenta.clientSecret },
    opcionesDePrueba,
  )
}

/** Una lista que no es imprescindible: si falla (salvo por la red) se sigue con la de siempre. */
async function opcional<T>(traer: Promise<T[]>): Promise<T[]> {
  return traer.catch((error: unknown) => {
    if (error instanceof ErrorDeRivadavia && error.esDeRed) throw error
    return [] as T[]
  })
}

async function cotizar(solicitud: SolicitudResuelta, elegidos: Record<string, string>): Promise<CotizacionDeAseguradora> {
  const cuenta = cuentaActual()
  if (!cuenta) throw new ErrorDeRivadavia('Falta cargar la cuenta de Rivadavia en API Aseguradoras → Rivadavia.', false)
  const cliente = clienteDe(cuenta)
  const v = solicitud.vehiculo
  const ajustes: AjusteDeAseguradora[] = []
  const avisos: string[] = []
  const { facturacion: facturacionPedida, cuotas: cuotasPedidas, clausulaAjuste } = solicitud.condiciones

  // El token primero: si la cuenta no sirve, eso sí corta la cotización entera.
  await cliente.token()

  // 1. Lo comercial, a la vista: facturación, cuotas, ajuste automático y forma de pago.
  const facturacion = (valido(elegidoBajo(elegidos.facturacion, facturacionPedida), FACTURACIONES) ?? facturacionPorDefecto(facturacionPedida)) as FacturacionRivadavia
  ajustes.push(bajoElFormulario(facturacionPedida, {
    campo: 'facturacion',
    titulo: 'Facturación',
    ayuda: 'Cada cuánto factura Rivadavia: la vigencia de la cotización va de la fecha de inicio a ese período. Cambia las cuotas posibles y el precio.',
    opciones: opcionesDe(FACTURACIONES),
    valor: facturacion,
    obligatorio: true,
    destacado: true,
  }))
  const opcionesDeCuotas = cuotasDeLaFacturacion(facturacion)
  const cuotas = valido(elegidoBajo(elegidos.cuotas, claveDeCuotas(cuotasPedidas)), opcionesDeCuotas) ?? cuotasPorDefecto(opcionesDeCuotas, cuotasPedidas)
  ajustes.push(bajoElFormulario(claveDeCuotas(cuotasPedidas), {
    campo: 'cuotas',
    titulo: 'Cuotas',
    ayuda: 'Las del formulario, si la facturación las permite; si no, la mayor cantidad (una por mes).',
    opciones: opcionesDe(opcionesDeCuotas),
    valor: cuotas,
    obligatorio: true,
    dependeDe: 'facturacion',
    destacado: true,
  }))
  const ajusteAutomatico = valido(elegidoBajo(elegidos.ajusteAutomatico, clausulaAjuste), AJUSTES_AUTOMATICOS) ?? ajusteAutomaticoPorDefecto(clausulaAjuste)
  ajustes.push(bajoElFormulario(clausulaAjuste, {
    campo: 'ajusteAutomatico',
    titulo: 'Ajuste automático',
    ayuda: 'El ajuste automático de la suma asegurada (la «cláusula de ajuste»).',
    opciones: opcionesDe(AJUSTES_AUTOMATICOS),
    valor: ajusteAutomatico,
    obligatorio: true,
    destacado: true,
  }))
  const formaDePago = (valido(elegidoBajo(elegidos.formaDePago, solicitud.medioDePago), FORMAS_DE_PAGO) ?? FORMA_DE_PAGO[solicitud.medioDePago]) as FormaDePagoRivadavia
  ajustes.push(bajoElFormulario(solicitud.medioDePago, {
    campo: 'formaDePago',
    titulo: 'Forma de pago',
    opciones: opcionesDe(FORMAS_DE_PAGO),
    valor: formaDePago,
    obligatorio: true,
    destacado: true,
  }))

  // 2. El vehículo: el código InfoAuto, y con él la suma asegurada y el tipo de vehículo según Rivadavia.
  const elegido = vehiculoEnInfoAuto(solicitud, elegidos, ajustes)
  let suma: SumaAseguradaRivadavia | null = null
  let motivoDeLaSuma: string | null = null
  if (elegido.codigoInfoAuto) {
    try {
      suma = await sumaAseguradaRivadavia(cliente, cuenta.productor, elegido.codigoInfoAuto, v.anio)
      if (!suma) motivoDeLaSuma = 'no devolvió suma asegurada para ese vehículo'
    } catch (error) {
      if (!(error instanceof ErrorDeRivadavia) || error.esDeRed || error.status === undefined || error.status >= 500 || error.status === 401 || error.status === 403) throw error
      motivoDeLaSuma = error.message.replace(/^Rivadavia respondió \d+ a la suma asegurada del vehículo: /, '')
    }
  }
  if (motivoDeLaSuma && elegido.codigoInfoAuto) {
    // No tiene ese InfoAuto (o ese año): la equivalencia no sirve más, y se vuelve a elegir.
    if (elegido.origen === 'RECORDADO' || elegido.origen === 'A_MANO') olvidarEquivalencia(ID_RIVADAVIA, v.codigoCatalogo, elegido.codigoInfoAuto)
    const deOtra = elegido.origen === 'OTRA_COMPANIA' ? ` (el que se eligió para ${elegido.deCompania})` : ''
    return {
      estado: 'ERROR',
      mensaje: `Rivadavia no tiene el InfoAuto ${elegido.codigoInfoAuto}${deOtra} para el año ${v.anio}: ${motivoDeLaSuma.replace(/\.$/, '')}. Elegí otra versión en los ajustes de Rivadavia.`,
      descripcionVehiculo: '',
      coberturas: [],
      avisos,
      ajustes,
      revisar: 'version',
    }
  }

  // 3. Tipo de vehículo, uso y tarifa (el «código de vehículo» de Rivadavia).
  const tiposDeLaApi = await enMemoria('tipos', () => tiposDeVehiculoRivadavia(cliente)).then(
    (lista) => lista,
    (error: unknown) => {
      if (error instanceof ErrorDeRivadavia && error.esDeRed) throw error
      return [] as OpcionRivadavia[]
    },
  )
  const codigosDelTipo = new Set(TIPOS_DE_VEHICULO_POR_DEFECTO[v.tipo].map((t) => t.codigo))
  // De la lista de Rivadavia, los que sirven para este tipo; y el que dijo para el InfoAuto, aunque no esté.
  const tipos = tiposDeLaApi.length > 0 ? tiposDeLaApi.filter((t) => codigosDelTipo.has(t.codigo) || t.codigo === suma?.tipoVehiculo) : TIPOS_DE_VEHICULO_POR_DEFECTO[v.tipo]
  const tipoVehiculo = valido(elegidos.tipoVehiculo, tipos) ?? tipoPorDefecto(tipos, v.tipo, suma?.tipoVehiculo || null)
  ajustes.push({
    campo: 'tipoVehiculo',
    titulo: 'Tipo de vehículo en Rivadavia',
    ayuda: 'Arranca en el que Rivadavia tiene para ese código InfoAuto. Las pick-ups y los jeeps tienen su propio tipo.',
    opciones: opcionesDe(tipos),
    valor: tipoVehiculo,
    obligatorio: true,
    porSolicitud: true,
  })

  const usosDeLaApi = await opcional(enMemoria('usos', () => usosRivadavia(cliente)))
  const usos = usosDeLaApi.length > 0 ? usosDeLaApi : USOS_POR_DEFECTO
  const uso = valido(elegidoBajo(elegidos.uso, v.uso), usos) ?? usoPorDefecto(usos, v.uso)
  ajustes.push(bajoElFormulario(v.uso, {
    campo: 'uso',
    titulo: 'Uso en Rivadavia',
    opciones: opcionesDe(usos),
    valor: uso,
    obligatorio: true,
  }))

  const tarifas = await opcional(enMemoria(`tarifas:${cuenta.productor}:${tipoVehiculo}:${uso}`, () => tarifasRivadavia(cliente, cuenta.productor, tipoVehiculo, uso)))
  const opcionesDeTarifa = tarifas.map((t: TarifaRivadavia) => ({ codigo: t.codigo, descripcion: `${t.descripcion} (código ${t.codigo})` }))
  const tarifa = valido(elegidos.tarifa, opcionesDeTarifa) ?? opcionesDeTarifa[0]?.codigo ?? ''
  ajustes.push({
    campo: 'tarifa',
    titulo: 'Tarifa en Rivadavia',
    ayuda:
      tarifas.length === 0
        ? 'Rivadavia no tiene una tarifa («código de vehículo») para ese tipo de vehículo y ese uso: probá con otro tipo o con otro uso.'
        : 'El «código de vehículo» de Rivadavia para ese tipo y ese uso. Casi siempre hay uno solo.',
    opciones: opcionesDe(opcionesDeTarifa),
    valor: tarifa,
    obligatorio: true,
    dependeDe: 'tipoVehiculo',
    porSolicitud: true,
  })

  // 4. Lo técnico: condición fiscal, provincia, alarma y la suma asegurada.
  const { condicionIva, ingresosBrutos } = solicitud.tomador
  const iva = (valido(elegidoBajo(elegidos.condicionIva, condicionIva), CONDICIONES_IVA) ?? CONDICION_IVA[condicionIva]) as CondicionIvaRivadavia
  ajustes.push(bajoElFormulario(condicionIva, { campo: 'condicionIva', titulo: 'Condición de IVA', opciones: opcionesDe(CONDICIONES_IVA), valor: iva, obligatorio: true }))
  const iibb = (valido(elegidoBajo(elegidos.condicionIibb, ingresosBrutos), CONDICIONES_IIBB) ?? CONDICION_IIBB[ingresosBrutos]) as CondicionIibbRivadavia
  ajustes.push(bajoElFormulario(ingresosBrutos, { campo: 'condicionIibb', titulo: 'Ingresos Brutos', opciones: opcionesDe(CONDICIONES_IIBB), valor: iibb, obligatorio: true }))
  const provincia = (valido(elegidos.provincia, PROVINCIAS) ?? provinciaDe(solicitud.provincia, solicitud.codigoPostal)) as ProvinciaRivadavia
  ajustes.push({ campo: 'provincia', titulo: 'Provincia', opciones: opcionesDe(PROVINCIAS), valor: provincia, obligatorio: true, porSolicitud: true })
  const alarma = (valido(elegidoBajo(elegidos.alarma, v.rastreador), ALARMAS) ?? alarmaPorDefecto(v.rastreador)) as AlarmaRivadavia
  ajustes.push(bajoElFormulario(v.rastreador, { campo: 'alarma', titulo: 'Alarma satelital', opciones: opcionesDe(ALARMAS), valor: alarma, obligatorio: true }))

  const opcionesDeSuma: OpcionDeLista[] = []
  if (suma) opcionesDeSuma.push({ codigo: 'RIVADAVIA', descripcion: `La de Rivadavia (${enPesos(suma.suma)})` })
  if (v.sumaAsegurada !== null && v.sumaAsegurada > 0) opcionesDeSuma.push({ codigo: 'FORMULARIO', descripcion: `La del formulario (${enPesos(v.sumaAsegurada)})` })
  const origenDeSuma = valido(elegidos.suma, opcionesDeSuma) ?? opcionesDeSuma[0]?.codigo ?? ''
  if (opcionesDeSuma.length > 1) {
    ajustes.push({
      campo: 'suma',
      titulo: 'Suma asegurada',
      ayuda: 'Rivadavia sugiere la de su tabla para ese InfoAuto y ese año; se puede cotizar con la del formulario.',
      opciones: opcionesDe(opcionesDeSuma),
      valor: origenDeSuma,
      obligatorio: true,
      porSolicitud: true,
    })
  }
  const sumaAsegurada = origenDeSuma === 'FORMULARIO' ? v.sumaAsegurada : (suma?.suma ?? null)

  const codigoPostal = codigoPostalDeCuatro(solicitud.codigoPostal)
  const faltan = ajustes.filter((ajuste) => ajuste.obligatorio && !ajuste.valor)
  if (faltan.length > 0 || !elegido.codigoInfoAuto || !codigoPostal || sumaAsegurada === null) {
    if (elegido.dudosa) avisos.push('Hay varias versiones parecidas en la tabla de InfoAuto y ninguna se parece lo suficiente: elegí la que corresponde.')
    const enMinuscula = (titulo: string) => titulo.charAt(0).toLowerCase() + titulo.slice(1)
    return {
      estado: 'FALTAN_DATOS',
      mensaje:
        faltan.length > 0
          ? `Para cotizar, elegí: ${faltan.map((a) => enMinuscula(a.titulo)).join(', ')}.`
          : !codigoPostal
            ? 'Para cotizar en Rivadavia falta el código postal.'
            : 'Para cotizar en Rivadavia falta la suma asegurada.',
      descripcionVehiculo: '',
      coberturas: [],
      avisos,
      ajustes,
      revisar: elegido.codigoInfoAuto ? faltan[0]?.campo : 'version',
    }
  }
  const codigoInfoAuto = elegido.codigoInfoAuto

  const t = solicitud.tomador
  const accesorios = v.accesorios.reduce((total, accesorio) => total + (accesorio.valor > 0 ? accesorio.valor : 0), 0)
  const datos: DatosDeCotizacionRivadavia = {
    productor: cuenta.productor,
    claveProductor: cuenta.claveProductor,
    personaJuridica: t.tipoPersona === 'JURIDICA',
    dni: t.dni,
    cuit: t.cuit,
    fechaNacimiento: /^\d{4}-\d{2}-\d{2}$/.test(t.fechaNacimiento) ? t.fechaNacimiento : '',
    formaDePago,
    condicionIva: iva,
    condicionIibb: iibb,
    codigoInfoAuto,
    codigoVehiculo: tarifa,
    anio: v.anio,
    sumaAsegurada,
    porcentajeAjuste: ajusteAutomatico,
    vigenciaDesde: solicitud.vigenciaDesde,
    vigenciaHasta: sumarMeses(solicitud.vigenciaDesde, MESES_DE_FACTURACION[facturacion]),
    cuotas: Number(cuotas),
    facturacion,
    provincia,
    codigoPostal,
    gnc: v.gnc,
    sumaAccesorios: accesorios,
    alarma,
  }
  const cotizacion = await cotizarRivadavia(cliente, datos)

  const nombreVersion = elegido.descripcion || `${v.marca} ${v.modelo} ${v.version}`
  const descripcionVehiculo = `${nombreVersion} ${v.anio} (InfoAuto ${codigoInfoAuto})`.replace(/\s+/g, ' ').trim()
  const detalleTecnico = {
    ambiente: cuenta.ambiente,
    productor: cuenta.productor,
    endpoint: `POST ${RUTA_COTIZACION}`,
    status: cotizacion.status,
    pedido: cotizacion.pedido,
    respuesta: cotizacion.cruda,
    vehiculoEnRivadavia: {
      codigoInfoAuto,
      deDonde: elegido.origen,
      tipoVehiculo,
      tarifa,
      sumaDeRivadavia: suma?.suma ?? null,
    },
  }

  if (!cotizacion.ok) {
    const motivos = cotizacion.mensajes.length > 0 ? cotizacion.mensajes : ['no devolvió coberturas']
    const consejo = motivos.map(consejoParaElRechazo).find(Boolean)
    const porElVehiculo = rechazaElVehiculo(cotizacion.mensajes)
    if (porElVehiculo) olvidarEquivalencia(ID_RIVADAVIA, v.codigoCatalogo, codigoInfoAuto)
    return {
      estado: 'ERROR',
      mensaje: `Rivadavia no cotizó: ${motivos.join(' · ')}.${consejo ? ` ${consejo}` : ''}`,
      descripcionVehiculo,
      coberturas: [],
      avisos,
      ajustes,
      ...(porElVehiculo ? { revisar: 'version' } : {}),
      detalleTecnico,
    }
  }

  // La tabla de equivalencias: lo elegido a mano, o lo elegido sin dudas, queda ahora que Rivadavia lo cotizó.
  if (elegido.origen === 'A_MANO') guardarEquivalencia(ID_RIVADAVIA, v.codigoCatalogo, codigoInfoAuto, 'MANUAL', nombreVersion)
  else if (elegido.origen !== 'RECORDADO' && elegido.origen !== 'FORMULARIO') guardarEquivalencia(ID_RIVADAVIA, v.codigoCatalogo, codigoInfoAuto, 'AUTOMATICA', nombreVersion)
  if (elegido.origen === 'OTRA_COMPANIA') avisos.push(`Rivadavia cotizó con el InfoAuto ${codigoInfoAuto}, el que se eligió para ${elegido.deCompania}. Si no es la versión, elegí otra en los ajustes de Rivadavia.`)
  if (elegido.origen === 'POR_NOMBRE') avisos.push(`Rivadavia cotizó con «${elegido.descripcion}» (InfoAuto ${codigoInfoAuto}), la versión que más se parece en la tabla de InfoAuto.`)

  const planes = await opcional(enMemoria(`planes:${solicitud.vigenciaDesde}`, () => planesRivadavia(cliente, solicitud.vigenciaDesde)))
  const nombreDelPlan = (codigo: string) => planes.find((p) => p.codigo === codigo)?.descripcion ?? ''
  const coberturas: CoberturaCotizada[] = cotizacion.coberturas.map((c) => {
    const descripcion = nombreDelPlan(c.plan)
    return {
      aseguradora: ID_RIVADAVIA,
      nombreAseguradora: NOMBRE,
      codigo: c.plan,
      nombre: descripcion ? `${c.plan} — ${descripcion}` : `Plan ${c.plan}`,
      categoria: categoriaDelPlan(c.plan),
      premio: c.premio,
      // Rivadavia sólo da el premio (con impuestos), el contado y la cuota mensual.
      prima: 0,
      primeraCuota: c.cuota,
      cuota: c.cuota,
      franquicia: franquiciaDelPlan(c.plan),
      adicionales: c.contado && Math.abs(c.contado - c.premio) >= 1 ? [`Contado: ${enPesos(c.contado)}`] : [],
      comision: null,
      bonificacionPorcentaje: null,
      recargoAdministrativoPorcentaje: null,
      // Rivadavia se emite desde su portal (la emisión por la API queda para más adelante).
      emision: null,
    }
  })

  const cantidadDeCuotas = Number(cuotas)
  const resumen = [
    `Cotizado con facturación ${facturacion.toLowerCase()} en ${cantidadDeCuotas === 1 ? '1 pago' : `${cantidadDeCuotas} cuotas`}`,
    `ajuste automático ${ajusteAutomatico} %`,
    `productor ${cuenta.productor}`,
    `suma asegurada ${enPesos(sumaAsegurada)}${origenDeSuma === 'FORMULARIO' ? ' (la del formulario)' : ' (la de Rivadavia)'}`,
    cotizacion.nroPresupuesto ? `presupuesto ${cotizacion.nroPresupuesto}` : '',
  ]
    .filter(Boolean)
    .join(', ')

  return {
    estado: 'OK',
    mensaje: `${resumen}.`,
    descripcionVehiculo,
    coberturas,
    avisos,
    ajustes,
    detalleTecnico,
  }
}

export const rivadavia: CotizadorDeAseguradora = {
  id: ID_RIVADAVIA,
  nombre: NOMBRE,
  // «RIVADAVIA» y «SEGUROS RIVADAVIA» ya se reconocen por la primera palabra del nombre: no hacen falta alias.
  // Las motos son automotores para Rivadavia (tipos 18 y 19): van por la misma cotización.
  tipos: ['AUTO', 'MOTO'],
  emite: false,
  noDisponible: () => (cuentaActual() ? null : 'Falta cargar la cuenta de Rivadavia en API Aseguradoras → Rivadavia.'),
  cotizar,
}
