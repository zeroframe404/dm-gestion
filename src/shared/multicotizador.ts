// El multicotizador: una sola carga de datos, cotizada en todas las compañías que tengan API.
//
// Todo lo de acá es independiente de la compañía. Cada aseguradora tiene su propio adaptador en
// `main/multicotizador/` que traduce la solicitud común a lo que pide su API (sus códigos de vehículo,
// de localidad, de forma de pago…) y devuelve las coberturas en la forma común de abajo. Sumar una
// compañía es escribir su adaptador: ni esta forma ni la pantalla cambian.
//
// Es puro y compartido (main, precarga y renderer), como semaforo.ts: las reglas de comparación —en
// qué categoría cae cada cobertura, cuál es la más barata— se deciden igual en los dos lados.
import type { CoberturaCotizadaGaleno, TipoDeVehiculo } from './tipos'

// ---------------------------------------------------------------------------
// La solicitud: lo que cualquier compañía necesita para cotizar un auto o una moto
// ---------------------------------------------------------------------------

/** El identificador de una compañía en el multicotizador ('GALENO' hoy; mañana las que se sumen). */
export type IdAseguradora = string

export const MEDIOS_DE_PAGO = ['EFECTIVO', 'TARJETA', 'DEBITO'] as const
export type MedioDePago = (typeof MEDIOS_DE_PAGO)[number]

export const NOMBRE_MEDIO_DE_PAGO: Record<MedioDePago, string> = {
  EFECTIVO: 'Efectivo',
  TARJETA: 'Tarjeta de crédito',
  DEBITO: 'CBU',
}

export const USOS_DEL_VEHICULO = [
  'PARTICULAR',
  'COMERCIAL',
  'TAXI',
  'REMIS',
  'TRANSPORTE_DE_PASAJEROS',
  'AUTOBOMBA',
  'POLICIA',
  'AMBULANCIA',
  'AUXILIO_MECANICO',
  'TRABAJO_RURAL',
  'CASA_RODANTE',
  'TANQUE_ATMOSFERICO',
  'CARGAS_PELIGROSAS',
  'ESCOLAR',
  'TRANSPORTE_DE_BIENES',
  'PLATAFORMA',
  'OTRO',
] as const
export type UsoDelVehiculo = (typeof USOS_DEL_VEHICULO)[number]

export const NOMBRE_USO_DEL_VEHICULO: Record<UsoDelVehiculo, string> = {
  PARTICULAR: 'Particular',
  COMERCIAL: 'Comercial',
  TAXI: 'Taxi',
  REMIS: 'Remís',
  TRANSPORTE_DE_PASAJEROS: 'Especial transporte de pasajeros',
  AUTOBOMBA: 'Autobomba',
  POLICIA: 'Policía',
  AMBULANCIA: 'Ambulancia',
  AUXILIO_MECANICO: 'Auxilio mecánico',
  TRABAJO_RURAL: 'Trabajo rural',
  CASA_RODANTE: 'Casa rodante con propulsión',
  TANQUE_ATMOSFERICO: 'Tanque atmosférico',
  CARGAS_PELIGROSAS: 'Cargas peligrosas',
  ESCOLAR: 'Escolar y servicio especial',
  TRANSPORTE_DE_BIENES: 'Transporte de bienes',
  PLATAFORMA: 'Plataforma tipo Uber',
  OTRO: 'Otros usos',
}

/**
 * Casi todas las APIs distinguen sólo dos usos, particular y comercial: todo lo que no es particular
 * (un taxi, una ambulancia, un auto de plataforma) se cotiza como comercial cuando la compañía no tiene
 * un uso con ese nombre.
 */
export function usoBasico(uso: UsoDelVehiculo): 'PARTICULAR' | 'COMERCIAL' {
  return uso === 'PARTICULAR' ? 'PARTICULAR' : 'COMERCIAL'
}

export const TIPOS_DE_PERSONA = ['FISICA', 'JURIDICA'] as const
export type TipoDePersona = (typeof TIPOS_DE_PERSONA)[number]

export const NOMBRE_TIPO_DE_PERSONA: Record<TipoDePersona, string> = {
  FISICA: 'Física',
  JURIDICA: 'Jurídica',
}

export const CONDICIONES_IVA = ['CONSUMIDOR_FINAL', 'MONOTRIBUTO', 'RESPONSABLE_INSCRIPTO', 'EXENTO'] as const
export type CondicionIva = (typeof CONDICIONES_IVA)[number]

export const NOMBRE_CONDICION_IVA: Record<CondicionIva, string> = {
  CONSUMIDOR_FINAL: 'Consumidor final',
  MONOTRIBUTO: 'Monotributista',
  RESPONSABLE_INSCRIPTO: 'Responsable inscripto',
  EXENTO: 'Exento',
}

export const CONDICIONES_IIBB = ['CONSUMIDOR_FINAL', 'CONVENIO_MULTILATERAL', 'EXENTO', 'LOCAL', 'REGIMEN_SIMPLIFICADO', 'RESPONSABLE_NO_INSCRIPTO'] as const
export type CondicionIibb = (typeof CONDICIONES_IIBB)[number]

export const NOMBRE_CONDICION_IIBB: Record<CondicionIibb, string> = {
  CONSUMIDOR_FINAL: 'Consumidor final',
  CONVENIO_MULTILATERAL: 'Convenio multilateral',
  EXENTO: 'Exento',
  LOCAL: 'Local',
  REGIMEN_SIMPLIFICADO: 'Régimen simplificado',
  RESPONSABLE_NO_INSCRIPTO: 'Responsable no inscripto',
}

export const SEXOS = ['MASCULINO', 'FEMENINO', 'OTRO'] as const
export type Sexo = (typeof SEXOS)[number]

export const NOMBRE_SEXO: Record<Sexo, string> = { MASCULINO: 'Masculino', FEMENINO: 'Femenino', OTRO: 'Otro (no binario / X)' }

/** El rastreador que lleva el vehículo. Todos menos «Sin rastreador» cotizan con rastreo. */
export const RASTREADORES = ['SIN_RASTREADOR', 'DE_LA_COMPANIA', 'OTRO', 'LO_JACK', 'TRACER', 'POINTER', 'ITURAN', 'UBICAR'] as const
export type Rastreador = (typeof RASTREADORES)[number]

export const NOMBRE_RASTREADOR: Record<Rastreador, string> = {
  SIN_RASTREADOR: 'Sin rastreador',
  DE_LA_COMPANIA: 'Rastreador a cargo de la compañía',
  OTRO: 'Otro rastreador',
  LO_JACK: 'Lo Jack',
  TRACER: 'Tracer',
  POINTER: 'Pointer',
  ITURAN: 'Ituran AVL',
  UBICAR: 'Ubicar',
}

export function tieneRastreador(vehiculo: { rastreador: Rastreador }): boolean {
  return vehiculo.rastreador !== 'SIN_RASTREADOR'
}

/** Lo que baja el riesgo del vehículo: se tilda lo que tiene. */
export interface ScoringDelVehiculo {
  grua: boolean
  alarma: boolean
  garaje: boolean
}

export const SCORING_VACIO: ScoringDelVehiculo = { grua: false, alarma: false, garaje: false }

/**
 * Los accesorios que se pueden declarar, con su valor. Es la lista que usan las compañías (cada una
 * con sus códigos); el equipo de GNC es además el que define si el vehículo «tiene GNC».
 */
export const ACCESORIOS = [
  'ABS',
  'Air bags',
  'Aire acondicionado',
  'Alarma',
  'Alerón',
  'Alfombras',
  'Amortiguadores',
  'Antena común',
  'Antena eléctrica',
  'Antena especial VHF',
  'Apoya cabezas',
  'Asiento o butaca',
  'Audio y video',
  'Barra antivuelcos',
  'Blindaje',
  'Bluetooth',
  'Cabina',
  'Caja acero',
  'Caja aluminio',
  'Caja automática',
  'Caja madera',
  'Caja metálica',
  'Caja mudancera',
  'Caja secuencial',
  'Caja térmica',
  'Caja volcadora',
  'Calefactor',
  'Caño de escape',
  'Carrocería',
  'Cerraduras',
  'Cierre centralizado',
  'Cinturones inerciales',
  'Climatizador',
  'Computadora a bordo',
  'Control crucero de velocidad',
  'Cristales blindados',
  'Cristales laterales',
  'Cubierta auxiliar',
  'Cubiertas especiales',
  'Cúpula',
  'Daños por granizo',
  'Defensa',
  'Dirección asistida',
  'Dirección eléctrica',
  'Dirección hidráulica',
  'Dispositivo de rastreo',
  'DVD',
  'Eje balancín',
  'Eje neumático',
  'Equipo de frío',
  'Equipo de GNC',
  'Espejos laterales',
  'Estribos',
  'Faros antiniebla',
  'Faros de iodo',
  'Faros xenón',
  'Furgón',
  'Furgón térmico',
  'Gancho de remolque',
  'Grúa hidráulica',
  'Hormigonera',
  'Levantavidrios eléctrico',
  'Llantas especiales',
  'Lonas',
  'Luneta térmica y parabrisas',
  'Malacate',
  'Motor diésel',
  'Parlantes',
  'Porta equipaje',
  'Portón hidráulico',
  'Radio',
  'Sensor de estacionamiento',
  'Silenciador',
  'Spoiler',
  'Stereo',
  'Tacógrafo',
  'Tapizado de cuero',
  'Tapizado deportivo',
  'Tapizado interior',
  'Techo corredizo',
  'Varios',
  'Vidrios polarizados',
  'Volante deportivo',
  'Batea',
  'Caja cerealera',
  'Caja paquetera',
  'Caja sider',
  'Cámara de estacionamiento',
  'Doble cabina',
  'Doble eje',
  'Equipamiento discapacitados Kivi',
  'Pala mecánica',
  'Plato de enganche',
  'Porta volquete',
  'Roll Off On',
  'Tanque cisterna',
  'Tanque fibra de vidrio',
  'Tolva',
  'Vidrios furgón',
  'Tasas',
  'Ecualizador',
  'Baliza',
  'Motohormiguera',
  'Rampa elevadora',
  'Equipo compactador',
  'Diferencial',
  'Pintura bicapa',
  'Equipo autobomba',
  'Deflector',
  'Turbo',
  'Grupo electrógeno',
  'Bumper',
  'Motor naftero',
  'Cubre cárter',
  'Reloj',
  'Marcadores',
  'Genérico',
] as const
export type Accesorio = (typeof ACCESORIOS)[number]

export const ACCESORIO_GNC: Accesorio = 'Equipo de GNC'

export function esAccesorio(valor: unknown): valor is Accesorio {
  return typeof valor === 'string' && (ACCESORIOS as readonly string[]).includes(valor)
}

export interface AccesorioACotizar {
  nombre: Accesorio
  /** En pesos. */
  valor: number
}

/** El equipo de GNC sale de los accesorios: si está declarado, el vehículo tiene GNC y vale eso. */
export function gncDe(accesorios: AccesorioACotizar[]): { gnc: boolean; valorGnc: number | null } {
  const equipo = accesorios.find((accesorio) => accesorio.nombre === ACCESORIO_GNC)
  return { gnc: Boolean(equipo), valorGnc: equipo && equipo.valor > 0 ? equipo.valor : null }
}

export interface VehiculoACotizar {
  tipo: TipoDeVehiculo
  marca: string
  modelo: string
  /** La versión (línea) tal como la nombra el catálogo de la agencia o como se escribió. */
  version: string
  anio: string
  /** El código del catálogo de la agencia (`AUTO:<id>`), vacío si se cargó a mano. */
  codigoCatalogo: string
  ceroKm: boolean
  uso: UsoDelVehiculo
  rastreador: Rastreador
  /** Con uso «Otros usos»: el uso, como se escribió. Vacío en cualquier otro caso. */
  usoOtro?: string
  /** Con «Otro rastreador»: la marca, como se escribió. Vacío si es desconocida o si el rastreador es otro. */
  marcaRastreador?: string
  scoring: ScoringDelVehiculo
  accesorios: AccesorioACotizar[]
  /** Si entre los accesorios está el equipo de GNC (ver `gncDe`). */
  gnc: boolean
  /** El valor del equipo de GNC, en pesos. Null si no se sabe. */
  valorGnc: number | null
  /** Null = la que diga cada compañía para ese vehículo (casi siempre la de InfoAuto). */
  sumaAsegurada: number | null
}

export interface TomadorACotizar {
  nombre: string
  /** O la razón social, si es una persona jurídica. */
  apellido: string
  dni: string
  cuit: string
  telefono: string
  tipoPersona: TipoDePersona
  condicionIva: CondicionIva
  ingresosBrutos: CondicionIibb
  sexo: Sexo | null
  /** aaaa-mm-dd, o vacío si no se cargó. */
  fechaNacimiento: string
}

/** Como lo piden las compañías: «PÉREZ JUAN». Vacío si no se cargó nada. */
export function nombreDelTomador(tomador: Pick<TomadorACotizar, 'nombre' | 'apellido'>): string {
  return [tomador.apellido, tomador.nombre]
    .map((parte) => parte.trim())
    .filter(Boolean)
    .join(' ')
}

/** El documento que se le muestra a la compañía: el CUIT si se cargó, si no el DNI. */
export function documentoDelTomador(tomador: Pick<TomadorACotizar, 'dni' | 'cuit'>): string {
  return tomador.cuit.trim() || tomador.dni.trim()
}

// ---------------------------------------------------------------------------
// Las condiciones comerciales: lo mismo que la web de cada compañía pide arriba de su grilla
// ---------------------------------------------------------------------------

export const PLANES_DE_COTIZACION = ['SIN_PLAN', 'COMISION_MAXIMA', 'DESCUENTO_MAXIMO'] as const
export type PlanDeCotizacion = (typeof PLANES_DE_COTIZACION)[number]

export const NOMBRE_PLAN_DE_COTIZACION: Record<PlanDeCotizacion, string> = {
  SIN_PLAN: 'Sin plan',
  COMISION_MAXIMA: 'Comisión máxima',
  DESCUENTO_MAXIMO: 'Descuento máximo',
}

export const TARIFAS = ['DESCUENTO_MAXIMO', 'DESCUENTO_MEDIO', 'SIN_DESCUENTO', 'EXTRA_PRIMA_MAXIMA'] as const
export type Tarifa = (typeof TARIFAS)[number]

export const NOMBRE_TARIFA: Record<Tarifa, string> = {
  DESCUENTO_MAXIMO: 'Descuento máximo',
  DESCUENTO_MEDIO: 'Descuento medio',
  SIN_DESCUENTO: 'Sin descuento',
  EXTRA_PRIMA_MAXIMA: 'Extra prima máxima',
}

export const COMISIONES = ['ESTANDAR', 'MAXIMA', 'MINIMA'] as const
export type Comision = (typeof COMISIONES)[number]

export const NOMBRE_COMISION: Record<Comision, string> = { ESTANDAR: 'Estándar', MAXIMA: 'Máxima', MINIMA: 'Mínima' }

/**
 * Un plan es un atajo: fija la tarifa y la comisión de una vez. Ganar la comisión máxima es no
 * resignar nada de ella en descuento; dar el descuento máximo es resignar toda la que se pueda.
 */
export const LO_QUE_FIJA_EL_PLAN: Record<Exclude<PlanDeCotizacion, 'SIN_PLAN'>, { tarifa: Tarifa; comision: Comision }> = {
  COMISION_MAXIMA: { tarifa: 'SIN_DESCUENTO', comision: 'MAXIMA' },
  DESCUENTO_MAXIMO: { tarifa: 'DESCUENTO_MAXIMO', comision: 'MINIMA' },
}

export const FACTURACIONES = ['MEJOR_COSTO', 'MENSUAL', 'BIMESTRAL', 'TRIMESTRAL', 'CUATRIMESTRAL', 'SEMESTRAL', 'ANUAL'] as const
export type Facturacion = (typeof FACTURACIONES)[number]

export const NOMBRE_FACTURACION: Record<Facturacion, string> = {
  MEJOR_COSTO: 'Mejor costo',
  MENSUAL: 'Mensual',
  BIMESTRAL: 'Bimestral',
  TRIMESTRAL: 'Trimestral',
  CUATRIMESTRAL: 'Cuatrimestral',
  SEMESTRAL: 'Semestral',
  ANUAL: 'Anual',
}

/** El porcentaje de la cláusula de ajuste; '0' es «No aplica». */
export const CLAUSULAS_DE_AJUSTE = ['0', '5', '10', '15', '20', '25', '30', '40', '50'] as const
export type ClausulaDeAjuste = (typeof CLAUSULAS_DE_AJUSTE)[number]

export function nombreDeClausula(clausula: ClausulaDeAjuste): string {
  return clausula === '0' ? 'No aplica' : `${clausula} %`
}

export const MAXIMO_DE_CUOTAS = 12

/**
 * En cuántas cuotas se quiere pagar: 'MAXIMA' es la cantidad máxima que dé cada compañía (lo único que
 * tiene sentido con «Mejor costo»), un número de 1 a 12 es esa cantidad, y null es que cada compañía
 * use la suya.
 */
export type CuotasDeseadas = 'MAXIMA' | number | null

export interface CondicionesDeCotizacion {
  plan: PlanDeCotizacion
  tarifa: Tarifa
  comision: Comision
  facturacion: Facturacion
  clausulaAjuste: ClausulaDeAjuste
  cuotas: CuotasDeseadas
}

/**
 * Las condiciones comerciales que esta computadora usó la última vez, más la forma de pago: con eso el
 * formulario arranca como lo deja la agencia y no hay que elegir seis desplegables en cada cotización.
 * Lo que no sea una opción válida (otro formato, un localStorage editado a mano) se descarta.
 */
export type CondicionesRecordadas = Partial<CondicionesDeCotizacion & { medioDePago: MedioDePago }>

function unaDe<T extends string>(valor: unknown, lista: readonly T[]): T | undefined {
  return typeof valor === 'string' && (lista as readonly string[]).includes(valor) ? (valor as T) : undefined
}

export function sanearCondiciones(valor: unknown): CondicionesRecordadas {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {}
  const v = valor as Record<string, unknown>
  const cuotas =
    v.cuotas === 'MAXIMA' || v.cuotas === null || (typeof v.cuotas === 'number' && Number.isInteger(v.cuotas) && v.cuotas >= 1 && v.cuotas <= MAXIMO_DE_CUOTAS)
      ? (v.cuotas as CuotasDeseadas)
      : undefined
  const saneadas: CondicionesRecordadas = {
    plan: unaDe(v.plan, PLANES_DE_COTIZACION),
    tarifa: unaDe(v.tarifa, TARIFAS),
    comision: unaDe(v.comision, COMISIONES),
    facturacion: unaDe(v.facturacion, FACTURACIONES),
    clausulaAjuste: unaDe(v.clausulaAjuste, CLAUSULAS_DE_AJUSTE),
    medioDePago: unaDe(v.medioDePago, MEDIOS_DE_PAGO),
    cuotas,
  }
  return Object.fromEntries(Object.entries(saneadas).filter(([, valor]) => valor !== undefined)) as CondicionesRecordadas
}

export interface SolicitudDeCotizacion {
  vehiculo: VehiculoACotizar
  tomador: TomadorACotizar
  provincia: string
  codigoPostal: string
  /** El nombre de la localidad: desempata los códigos postales que abarcan más de una. */
  localidad: string
  /** aaaa-mm-dd. */
  vigenciaDesde: string
  medioDePago: MedioDePago
  condiciones: CondicionesDeCotizacion
}

/**
 * Lo que la pantalla le manda al proceso principal para cotizar UNA compañía: la solicitud común más
 * lo que la persona haya elegido a mano en la tarjeta de esa compañía (el plan comercial, la versión en
 * su catálogo…). `elegidos` vacío = que la compañía decida sola con sus valores por defecto.
 */
export interface PedidoDeCotizacion {
  aseguradora: IdAseguradora
  solicitud: SolicitudDeCotizacion
  elegidos: Record<string, string>
}

// ---------------------------------------------------------------------------
// Las compañías
// ---------------------------------------------------------------------------

export interface AseguradoraDelMulticotizador {
  id: IdAseguradora
  nombre: string
  /** Qué tipos de vehículo cotiza su API. */
  tipos: TipoDeVehiculo[]
  /** true si una cobertura cotizada se puede emitir desde la aplicación. */
  emite: boolean
  /** Null = lista para cotizar. Si no, por qué no (sin credenciales, sin conexión con el servidor…). */
  noDisponible: string | null
}

/**
 * Una decisión propia de la compañía: cosas que sólo existen en SU API y que la solicitud común no
 * puede traer (el plan comercial de Galeno, su código de localidad, la versión del vehículo en su
 * catálogo…). La compañía elige sola un valor por defecto; la pantalla la muestra para poder cambiarla.
 * `valor` vacío con `obligatorio` = no pudo elegir sola y hay que elegirlo para poder cotizar.
 */
export interface AjusteDeAseguradora {
  campo: string
  titulo: string
  ayuda?: string
  opciones: Array<{ valor: string; texto: string }>
  valor: string
  obligatorio: boolean
  /**
   * El `campo` del ajuste del que depende: cambiar aquél invalida éste (el modelo depende de la marca;
   * las formas de pago, del modo de facturación). La pantalla lo usa para olvidar lo que se había
   * elegido a mano abajo cuando se cambia algo arriba.
   */
  dependeDe?: string
  /**
   * true si la elección sólo vale para ESTE vehículo o ESTE código postal (la versión en el catálogo de
   * la compañía, su código de localidad): la pantalla la olvida al cotizar otro vehículo u otra zona.
   * Lo demás —el plan comercial, la forma de pago— se conserva entre cotizaciones.
   */
  porSolicitud?: boolean
  /**
   * true si es una decisión comercial que define el precio y se mira siempre —el modo de facturación,
   * las cuotas, la bonificación, la cláusula de ajuste—: la tarjeta la muestra a la vista, sin abrir
   * los ajustes. Son los mismos datos que la web de la compañía pide arriba de su grilla de precios,
   * y lo primero que se compara cuando un precio no coincide. Sin el flag es un ajuste técnico (la
   * versión en el catálogo, el código de localidad…) y queda detrás de «Más ajustes».
   */
  destacado?: boolean
}

/**
 * Lo elegido a mano que vale para cualquier vehículo y cualquier zona: sin los ajustes `porSolicitud`
 * (la versión en el catálogo de la compañía, su código de localidad), que sólo valían para el anterior.
 * Es lo que se conserva al cotizar otro vehículo y lo que se guarda para la próxima vez.
 */
export function sinLosPorSolicitud(elegidos: Record<string, string>, ajustes: AjusteDeAseguradora[]): Record<string, string> {
  const porSolicitud = new Set(ajustes.filter((ajuste) => ajuste.porSolicitud).map((ajuste) => ajuste.campo))
  return Object.fromEntries(Object.entries(elegidos).filter(([campo]) => !porSolicitud.has(campo)))
}

/**
 * Lo elegido a mano que la compañía efectivamente aplicó, campo por campo según lo que devolvió como
 * valor de cada ajuste. Lo que descartó —un plan que ya no lista, una versión de otro vehículo— se
 * suelta, así no se guarda ni se cuenta como «a mano» algo que no se usó. Una opción compuesta
 * («legajo|plan») elegida antes sólo por su última parte se normaliza a la compuesta. Lo que no tiene
 * ajuste en esta respuesta (el equipo de rastreo cuando el vehículo ya no lo lleva) se conserva tal
 * cual: no hay con qué saber si se aplicó, y valía antes. Con una respuesta sin ajustes (la compañía
 * no llegó a armarlos: un error de red) no hay nada que comparar y se devuelve lo mismo que entró.
 */
export function elegidosAplicados(elegidos: Record<string, string>, ajustes: AjusteDeAseguradora[]): Record<string, string> {
  if (ajustes.length === 0) return { ...elegidos }
  const aplicados: Record<string, string> = {}
  for (const [campo, elegido] of Object.entries(elegidos)) {
    const ajuste = ajustes.find((a) => a.campo === campo)
    if (!ajuste) aplicados[campo] = elegido
    else if (ajuste.valor && (ajuste.valor === elegido || ajuste.valor.endsWith(`|${elegido}`))) aplicados[campo] = ajuste.valor
  }
  return aplicados
}

/**
 * Lo elegido a mano tal como se guardó en esta computadora, saneado: sólo pares texto → texto no
 * vacío, con los mismos largos que acepta el proceso principal (ver `validarElegidos` en
 * servicios/multicotizador.ts). Lo que no sea eso —otro formato, un localStorage editado a mano— se
 * ignora: la compañía vuelve a decidir sola y listo.
 */
export function sanearElegidos(valor: unknown): Record<string, string> {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return {}
  const elegidos: Record<string, string> = {}
  for (const [campo, elegido] of Object.entries(valor as Record<string, unknown>)) {
    if (typeof elegido === 'string' && elegido.trim() && campo.length > 0 && campo.length <= 40) elegidos[campo] = elegido.trim().slice(0, 80)
  }
  return elegidos
}

/**
 * Lo que queda elegido a mano después de cambiar `campo`: el nuevo valor, y sin nada de lo que dependía
 * de él (directa o indirectamente), que la compañía vuelve a decidir sola con el valor nuevo.
 */
export function elegirAjuste(
  elegidos: Record<string, string>,
  ajustes: AjusteDeAseguradora[],
  campo: string,
  valor: string,
): Record<string, string> {
  const siguientes = { ...elegidos, [campo]: valor }
  const aBorrar = new Set<string>([campo])
  let cambio = true
  while (cambio) {
    cambio = false
    for (const ajuste of ajustes) {
      if (ajuste.dependeDe && aBorrar.has(ajuste.dependeDe) && !aBorrar.has(ajuste.campo)) {
        aBorrar.add(ajuste.campo)
        delete siguientes[ajuste.campo]
        cambio = true
      }
    }
  }
  return siguientes
}

// ---------------------------------------------------------------------------
// El resultado
// ---------------------------------------------------------------------------

/**
 * Las categorías con las que se comparan coberturas de compañías distintas. Cada compañía llama a las
 * suyas como quiere («C1», «Terceros Completo Plus», «Todo Riesgo F.$150.000»): sin una categoría común
 * no hay forma de decir cuál es la más barata «del mismo tipo». Son los escalones de siempre del
 * mercado argentino, de menos a más cubierto.
 */
export const CATEGORIAS_DE_COBERTURA = ['RC', 'TERCEROS_BASICO', 'TERCEROS_COMPLETO', 'TERCEROS_PREMIUM', 'TODO_RIESGO', 'OTRA'] as const
export type CategoriaDeCobertura = (typeof CATEGORIAS_DE_COBERTURA)[number]

export const NOMBRE_CATEGORIA_DE_COBERTURA: Record<CategoriaDeCobertura, string> = {
  RC: 'Responsabilidad civil',
  TERCEROS_BASICO: 'Terceros (pérdida total)',
  TERCEROS_COMPLETO: 'Terceros completo',
  TERCEROS_PREMIUM: 'Terceros completo premium',
  TODO_RIESGO: 'Todo riesgo',
  OTRA: 'Otras',
}

export const DETALLE_CATEGORIA_DE_COBERTURA: Record<CategoriaDeCobertura, string> = {
  RC: 'Sólo los daños a terceros. Es el mínimo obligatorio.',
  TERCEROS_BASICO: 'Terceros más robo, incendio o destrucción TOTAL del vehículo.',
  TERCEROS_COMPLETO: 'Suma robo e incendio PARCIAL, cristales y cerraduras.',
  TERCEROS_PREMIUM: 'Terceros completo con granizo u otros adicionales de gama alta.',
  TODO_RIESGO: 'Cubre también los daños propios por choque, con o sin franquicia.',
  OTRA: 'Lo que la compañía no nombra de una forma reconocible.',
}

/** Lo que hace falta para emitir después, desde la aplicación, una cobertura de Galeno. */
export interface EmisionPosibleGaleno {
  tipo: 'GALENO'
  rama: number
  solicitud: number
  instalacion: number
  cobertura: CoberturaCotizadaGaleno
  codigoPostal: string
  subCodigoPostal: string
}

/**
 * Lo que hace falta para emitir después una cobertura de ATM: el número de operación de ESA
 * cotización (ATM la convierte en propuesta sin volver a cotizar) y lo que se cotizó.
 */
export interface EmisionPosibleAtm {
  tipo: 'ATM'
  operacion: string
  /** El código de la cobertura (A0, B1…). */
  cobertura: string
  descripcionCobertura: string
  premio: number
  /** La forma de pago con que se cotizó (TARJETA, CBU, EFVO): va en `cond_pago`. */
  condicionDePago: string
  /** 3 autos, 4 motos. */
  seccion: '3' | '4'
  tipoPersona: 'F' | 'J'
  /** El código de IVA de ATM con que se cotizó (CF, IN, MT, EX): fuera de CF pide CUIT. */
  iva: string
  codigoPostal: string
  subCodigoPostal: string
  ceroKm: boolean
}

/** Cada compañía que emite desde la app agrega su variante acá. */
export type EmisionPosible = EmisionPosibleGaleno | EmisionPosibleAtm

export interface CoberturaCotizada {
  aseguradora: IdAseguradora
  nombreAseguradora: string
  /** El código de la cobertura en la compañía. Junto con `aseguradora` la identifica. */
  codigo: string
  nombre: string
  categoria: CategoriaDeCobertura
  /** Lo que paga el cliente por toda la vigencia, impuestos incluidos. */
  premio: number
  prima: number
  primeraCuota: number | null
  /** El importe de cada una de las cuotas siguientes. */
  cuota: number | null
  franquicia: string
  adicionales: string[]
  /** Null para quien no ve los números de la agencia. */
  comision: number | null
  /**
   * Los porcentajes que la compañía aplicó de verdad en ESTA cobertura, leídos de sus importes: la
   * bonificación sobre la prima y el recargo administrativo sobre la prima bonificada. Son las dos
   * columnas que la web de Galeno muestra al lado de cada precio («% Bonificación Prima», «% RA»), y
   * pueden ser distintos por cobertura. Null si la compañía no da con qué calcularlos.
   */
  bonificacionPorcentaje?: number | null
  recargoAdministrativoPorcentaje?: number | null
  emision: EmisionPosible | null
}

export const ESTADOS_DE_COTIZACION = ['OK', 'FALTAN_DATOS', 'ERROR', 'NO_APLICA'] as const
export type EstadoDeCotizacion = (typeof ESTADOS_DE_COTIZACION)[number]

export interface ResultadoDeAseguradora {
  aseguradora: IdAseguradora
  nombre: string
  estado: EstadoDeCotizacion
  /** El error, lo que falta, o por qué no aplica. Null cuando cotizó bien. */
  mensaje: string | null
  /** Cómo entendió la compañía el vehículo (su propia descripción). */
  descripcionVehiculo: string
  coberturas: CoberturaCotizada[]
  /** Observaciones de la compañía que no impiden cotizar (inspección previa, suma fuera de rango…). */
  avisos: string[]
  /** Todas las decisiones propias de la compañía que se usaron, con sus opciones, para poder cambiarlas. */
  ajustes: AjusteDeAseguradora[]
  /**
   * El `campo` del ajuste que hay que mirar para que cotice (la versión que la compañía no tiene): la
   * tarjeta abre los ajustes para que se vea sin buscarlo.
   */
  revisar?: string
  /**
   * Lo que se le mandó a la API de la compañía y lo que contestó, sin tocar: es lo que hay que pasarle
   * cuando un precio no coincide con el de su web. Sólo cuando cotizó; sin comisiones para quien no
   * ve los números de la agencia.
   */
  detalleTecnico?: unknown
  duracionMs: number
}

// ---------------------------------------------------------------------------
// Las reglas de comparación
// ---------------------------------------------------------------------------

/** Mayúsculas, sin tildes ni signos: «Todo Riesgo c/Franq.» y «TODO RIESGO C FRANQ» son lo mismo. */
export function normalizarTexto(valor: string): string {
  return valor
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}

const ES_PREMIUM = /\b(GRANIZO|PREMIUM|PLUS|FULL|MAX|MAXI|ORO|GOLD|PLATINO|PLATINUM|SUPERIOR|ELITE|TOP|VIP)\b/

/**
 * En qué categoría cae una cobertura, leyendo cómo la nombra la compañía. Primero el nombre —es lo que
 * de verdad dice qué cubre— y recién si no dice nada reconocible, la letra del código, que en casi
 * todas las compañías argentinas sigue la escala de siempre (A responsabilidad civil, B pérdida total,
 * C terceros completo, D todo riesgo).
 */
export function categoriaDeCobertura(nombre: string, codigo = ''): CategoriaDeCobertura {
  const texto = normalizarTexto(nombre)

  if (/\bTODO RIESGO\b|\bTODO RIESGOS\b|\bT R\b|\bDANOS? PARCIAL(ES)? POR ACCIDENTE\b|\bFRANQUICIA\b|\bFRANQ\b/.test(texto)) return 'TODO_RIESGO'

  const completo = /\bTERCEROS? COMPLETOS?\b|\bTERC COMPL\b|\bTERCEROS? COMP\b|\bROBO (E|Y) INCENDIO PARCIAL\b|\bPARCIAL(ES)?\b|\bCRISTALES\b|\bCERRADURAS?\b/.test(texto)
  if (completo) return ES_PREMIUM.test(texto) ? 'TERCEROS_PREMIUM' : 'TERCEROS_COMPLETO'

  if (/\bPERDIDA TOTAL\b|\bDESTRUCCION TOTAL\b|\bINCENDIO TOTAL\b|\bROBO TOTAL\b|\bROBO (E|Y) INCENDIO\b/.test(texto)) return 'TERCEROS_BASICO'

  // Antes que «terceros» suelto: «Responsabilidad civil hacia terceros» es sólo RC.
  if (/\bRESPONSABILIDAD CIVIL\b|\bRESP CIV(IL)?\b|\bR C\b|\bRC\b/.test(texto)) return 'RC'

  if (/\bTERCEROS?\b/.test(texto)) return 'TERCEROS_BASICO'

  const letra = normalizarTexto(codigo).charAt(0)
  if (letra === 'A') return 'RC'
  if (letra === 'B') return 'TERCEROS_BASICO'
  if (letra === 'C') return ES_PREMIUM.test(texto) ? 'TERCEROS_PREMIUM' : 'TERCEROS_COMPLETO'
  if (letra === 'D') return 'TODO_RIESGO'
  return 'OTRA'
}

/** El orden de las categorías en pantalla: de menos a más cubierto, y «Otras» al final. */
export function ordenDeCategoria(categoria: CategoriaDeCobertura): number {
  return CATEGORIAS_DE_COBERTURA.indexOf(categoria)
}

/** La clave de una cobertura en toda la comparación: compañía + código. */
export function claveDeCobertura(cobertura: Pick<CoberturaCotizada, 'aseguradora' | 'codigo'>): string {
  return `${cobertura.aseguradora}:${cobertura.codigo}`
}

/**
 * Todas las coberturas de todas las compañías, ordenadas por categoría y, dentro de cada una, de la
 * más barata a la más cara. Las que vienen con premio 0 (la compañía no la cotizó para este vehículo)
 * van al final de su categoría: no son «la más barata».
 */
export function coberturasOrdenadas(resultados: ResultadoDeAseguradora[]): CoberturaCotizada[] {
  return resultados
    .flatMap((resultado) => resultado.coberturas)
    .sort((a, b) => {
      const porCategoria = ordenDeCategoria(a.categoria) - ordenDeCategoria(b.categoria)
      if (porCategoria !== 0) return porCategoria
      const aSinPrecio = a.premio <= 0
      const bSinPrecio = b.premio <= 0
      if (aSinPrecio !== bSinPrecio) return aSinPrecio ? 1 : -1
      return a.premio - b.premio
    })
}

/** La cobertura más barata de cada categoría, entre todas las compañías. Sólo las que tienen precio. */
export function mejoresPorCategoria(resultados: ResultadoDeAseguradora[]): Map<CategoriaDeCobertura, CoberturaCotizada> {
  const mejores = new Map<CategoriaDeCobertura, CoberturaCotizada>()
  for (const cobertura of resultados.flatMap((resultado) => resultado.coberturas)) {
    if (cobertura.premio <= 0) continue
    const actual = mejores.get(cobertura.categoria)
    if (!actual || cobertura.premio < actual.premio) mejores.set(cobertura.categoria, cobertura)
  }
  return mejores
}

/** «$ 123.456,78», como en el resto de la aplicación. */
export function enPesos(monto: number): string {
  return `$ ${monto.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Un porcentaje como lo muestra la web de Galeno: «40 %», «12,5 %». */
export function enPorcentaje(n: number): string {
  return `${n.toLocaleString('es-AR', { maximumFractionDigits: 2 })} %`
}

/**
 * Un porcentaje aplicado en varias coberturas, en una frase: «30 %» si es el mismo en todas, «26 % a
 * 32 % según la cobertura» si no. Null si ninguna lo trae.
 */
export function rangoDePorcentajes(valores: Array<number | null | undefined>): string | null {
  const presentes = valores.filter((valor): valor is number => typeof valor === 'number' && Number.isFinite(valor))
  if (presentes.length === 0) return null
  const minimo = Math.min(...presentes)
  const maximo = Math.max(...presentes)
  return minimo === maximo ? enPorcentaje(minimo) : `${enPorcentaje(minimo)} a ${enPorcentaje(maximo)} según la cobertura`
}

/** El máximo de opciones que acepta un presupuesto (ver `validarOpciones` en servicios/presupuestos.ts). */
export const MAXIMO_OPCIONES_POR_PRESUPUESTO = 12

// ---------------------------------------------------------------------------
// Los listados: cotizaciones, planes y emisiones
// ---------------------------------------------------------------------------
//
// Salen de la API de cada compañía, no de la base del VPS: es lo que la compañía tiene registrado, no
// lo que alguien cargó a mano. Cuando la compañía no tiene API, o la tiene pero no está configurada en
// este programa, o su API no da ese listado, lo que haya en la base del VPS se muestra igual, pero
// marcado: `origen: 'VPS'` y `motivoVps` con el porqué, para que la pantalla lo avise.

/** De dónde salió una fila: la API de la compañía, o la base del VPS de la agencia (el respaldo). */
export type OrigenDeListado = 'API' | 'VPS'

/** Las secciones del Multicotizador, una por renglón de su sublista en la barra lateral. */
export const SECCIONES_DEL_MULTICOTIZADOR = ['auto', 'moto', 'cotizaciones', 'planes', 'emisiones'] as const
export type SeccionDelMulticotizador = (typeof SECCIONES_DEL_MULTICOTIZADOR)[number]

export function esSeccionDelMulticotizador(valor: unknown): valor is SeccionDelMulticotizador {
  return typeof valor === 'string' && (SECCIONES_DEL_MULTICOTIZADOR as readonly string[]).includes(valor)
}

export interface FiltrosDeListado {
  /** aaaa-mm-dd. */
  desde: string
  /** aaaa-mm-dd. */
  hasta: string
  /** Null = autos y motos. */
  tipo: TipoDeVehiculo | null
}

/** Cómo le fue a cada compañía en un listado: de dónde salió lo suyo y, si algo falló, qué. */
export interface FuenteDeListado {
  aseguradora: string
  nombre: string
  origen: OrigenDeListado
  /** Por qué no salió de la API. Null cuando salió de la API. */
  motivoVps: string | null
  /** El error de la API, si la API falló (y se cayó a la base del VPS, o no hubo con qué). */
  error: string | null
  filas: number
}

interface FilaDeListado {
  origen: OrigenDeListado
  /** El id de la compañía en el multicotizador, o el nombre como está en la base si no tiene API. */
  aseguradora: string
  nombreAseguradora: string
  /** Ver `FuenteDeListado.motivoVps`. */
  motivoVps: string | null
  /** Null si no se sabe (la compañía no lo dice y la base tampoco). */
  tipo: TipoDeVehiculo | null
}

export interface CotizacionListada extends FilaDeListado {
  /** El número de solicitud de la compañía, o el del presupuesto (P-0007) si sale de la base. */
  numero: string
  /** aaaa-mm-dd; vacío si no se sabe. */
  fecha: string
  tomador: string
  vehiculo: string
  patente: string
  cobertura: string
  /** Null si la compañía no lo da en el listado. */
  premio: number | null
  sumaAsegurada: number | null
  vigenciaDesde: string
  vigenciaHasta: string
}

export interface PlanListado {
  aseguradora: IdAseguradora
  nombreAseguradora: string
  tipo: TipoDeVehiculo
  codigo: string
  descripcion: string
  /** Lo que la compañía agrega (la forma de pago del plan, el legajo…). */
  detalle: string
}

export interface EmisionListada extends FilaDeListado {
  poliza: string
  /** aaaa-mm-dd; vacío si no se sabe. */
  fechaEmision: string
  tomador: string
  patente: string
  cobertura: string
  /** aaaa-mm-dd; vacío si no se sabe. */
  vigenciaDesde: string
  vigenciaHasta: string
  estado: string
}

export interface ListadoDelMulticotizador<T> {
  filas: T[]
  fuentes: FuenteDeListado[]
}

/**
 * El texto del aviso de una fila que no salió de la API. Es lo que muestra el ícono de advertencia al
 * pasar el mouse: de dónde salió el dato, por qué, y qué quiere decir para quien lo mira.
 */
export function avisoDeOrigenVps(nombreAseguradora: string, motivo: string | null): string {
  return [
    `Este dato no viene de la API de ${nombreAseguradora}: sale de la base de datos del VPS de la agencia.`,
    motivo ?? '',
    'Es lo que se cargó en el programa (la planilla, el alta de la póliza, el presupuesto o lo cotizado en el Multicotizador), no lo que la compañía tiene registrado, así que puede estar incompleto o desactualizado.',
  ]
    .filter(Boolean)
    .join(' ')
}

/** «15/03/2022», «3/1/2018» o «2022-03-15» → «2022-03-15». Vacío si no se entiende. */
export function fechaIsoDe(valor: unknown): string {
  if (typeof valor !== 'string' && typeof valor !== 'number') return ''
  const texto = String(valor).trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const compacta = /^(\d{4})(\d{2})(\d{2})$/.exec(texto)
  if (compacta) return `${compacta[1]}-${compacta[2]}-${compacta[3]}`
  const dma = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(texto)
  if (dma) return `${dma[3]}-${dma[2]!.padStart(2, '0')}-${dma[1]!.padStart(2, '0')}`
  return ''
}
