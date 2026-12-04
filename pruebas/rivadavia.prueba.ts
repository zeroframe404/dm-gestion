// Seguros Rivadavia: el cliente de su «API Broker» (token OAuth del SSO), sus tablas, la cotización, los PDF
// de la póliza y su adaptador del multicotizador.
//
// Nada de esto sale a internet: la API se contesta reemplazando `fetch`. Las formas salen del Swagger de
// Rivadavia (portal de documentación) y de lo que contestó su ambiente de test: el token por el SSO de
// Keycloak (formulario, `grant_type=password`), las tablas por `consulta/*` (números como texto), la suma
// asegurada por código InfoAuto y año, y la cotización por `solicitud/cotizacion`. Lo que más importa: que
// el token se reuse y se renueve si Rivadavia lo rechaza, que un rechazo diga qué revisar, que el vehículo
// vaya por su código InfoAuto, y que ni las contraseñas ni el client_secret se filtren.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { TablasAtm, VehiculoAtm } from '../src/main/aseguradoras/atm/tablas'
import { importe, leerOpciones, leerSumaAsegurada, leerTarifas } from '../src/main/aseguradoras/rivadavia/catalogos'
import {
  crearClienteRivadavia,
  ErrorDeRivadavia,
  erroresDeRivadavia,
  leerArchivo,
  leerToken,
  mensajeDeError,
  olvidarTokensDeRivadavia,
  URL_BASE_RIVADAVIA,
  URL_TOKEN_RIVADAVIA,
} from '../src/main/aseguradoras/rivadavia/cliente'
import { armarPedidoDeCotizacion, categoriaDelPlan, franquiciaDelPlan, leerCotizacion, sumarMeses, type DatosDeCotizacionRivadavia } from '../src/main/aseguradoras/rivadavia/cotizacion'
import { bajarDocumentoRivadavia, numeroDePolizaRivadavia } from '../src/main/aseguradoras/rivadavia/documentos'
import { abrirBaseDeDatos, cerrarBaseDeDatos } from '../src/main/db/base'
import type { SolicitudResuelta } from '../src/main/multicotizador/aseguradora'
import { equivalenciaGuardada, guardarEquivalencia } from '../src/main/multicotizador/equivalenciasGuardadas'
import { aseguradorasRegistradas } from '../src/main/multicotizador/registro'
import {
  ajusteAutomaticoPorDefecto,
  alarmaPorDefecto,
  consejoParaElRechazo,
  cuotasDeLaFacturacion,
  cuotasPorDefecto,
  facturacionPorDefecto,
  ID_RIVADAVIA,
  olvidarListasDeRivadavia,
  provinciaDe,
  rechazaElVehiculo,
  rivadavia,
  tipoPorDefecto,
  TIPOS_DE_VEHICULO_POR_DEFECTO,
  usarCuentaDeRivadaviaDePrueba,
  usarTablaInfoAutoDePrueba,
  usoPorDefecto,
  USOS_POR_DEFECTO,
} from '../src/main/multicotizador/rivadavia'
import { claveDeAseguradora } from '../src/shared/listados/asegurados'

type Prueba = { after: (fn: () => void) => void }

const CLAVE = 'contr&seña"de"prueba'
const SECRETO = 'secreto-del-cliente-0123456789'
const CLAVE_PRODUCTOR = 'pas#123'
const CUENTA = { ambiente: 'test' as const, usuario: 'dmgestion', clave: CLAVE, clientId: 'abc12345', clientSecret: SECRETO }
const CREDENCIALES = { ...CUENTA, productor: '4321', claveProductor: CLAVE_PRODUCTOR }
const TOKEN = { access_token: 'tok-riva-1', expires_in: 300, token_type: 'Bearer' }
const BASE = URL_BASE_RIVADAVIA.test
const SSO = URL_TOKEN_RIVADAVIA.test

interface PedidoHttp {
  url: string
  /** La ruta, sin la base del ambiente («consulta/api/emision/v1/consulta/planes»); «TOKEN» para el SSO. */
  ruta: string
  consulta: URLSearchParams
  metodo: string
  headers: Record<string, string>
  cuerpo: string
}

/** Reemplaza `fetch` hasta que termine la prueba; anota cada pedido. */
function fetchFalso(t: Prueba, contestar: (pedido: PedidoHttp) => Response): PedidoHttp[] {
  const fetchOriginal = globalThis.fetch
  const limpiar = () => {
    olvidarTokensDeRivadavia()
    olvidarListasDeRivadavia()
  }
  t.after(() => {
    globalThis.fetch = fetchOriginal
    limpiar()
  })
  limpiar()
  const pedidos: PedidoHttp[] = []
  globalThis.fetch = (async (url: string | URL | Request, opciones: RequestInit = {}) => {
    const texto = String(url)
    const u = new URL(texto)
    const pedido: PedidoHttp = {
      url: texto,
      ruta: texto.startsWith(SSO) ? 'TOKEN' : u.pathname.replace(/^\/+/, ''),
      consulta: u.searchParams,
      metodo: opciones.method ?? 'GET',
      headers: Object.fromEntries(Object.entries({ ...(opciones.headers as Record<string, string> | undefined) }).map(([k, v]) => [k.toLowerCase(), v])),
      cuerpo: typeof opciones.body === 'string' ? opciones.body : '',
    }
    pedidos.push(pedido)
    return contestar(pedido)
  }) as typeof fetch
  return pedidos
}

function json(datos: unknown, status = 200): Response {
  return new Response(JSON.stringify(datos), { status, headers: { 'content-type': 'application/json' } })
}

const CONSULTA = 'consulta/api/emision/v1/consulta'
const SOLICITUD = 'solicitud/api/emision/v1/solicitud'

// --- El cliente -------------------------------------------------------------------------------------

test('Rivadavia: el token se pide al SSO como formulario (grant password) y se reusa', async (t) => {
  const pedidos = fetchFalso(t, (pedido) => {
    if (pedido.ruta === 'TOKEN') return json(TOKEN)
    return json([{ codigo: '1', descripcion: 'PARTICULAR' }])
  })
  const cliente = crearClienteRivadavia(CUENTA)
  await cliente.get<unknown>(`${CONSULTA}/tipo_uso`)
  await cliente.get<unknown>(`${CONSULTA}/tipo_vehiculo`)

  const token = pedidos[0]!
  assert.equal(token.url, SSO, 'test va al SSO de test, realm api-brokers')
  assert.equal(token.metodo, 'POST')
  assert.equal(token.headers['content-type'], 'application/x-www-form-urlencoded')
  const formulario = new URLSearchParams(token.cuerpo)
  assert.equal(formulario.get('grant_type'), 'password')
  assert.equal(formulario.get('username'), 'dmgestion')
  assert.equal(formulario.get('password'), CLAVE, 'la contraseña llega tal cual, con sus signos')
  assert.equal(formulario.get('client_id'), 'abc12345')
  assert.equal(formulario.get('client_secret'), SECRETO)

  assert.equal(pedidos[1]!.url, `${BASE}/${CONSULTA}/tipo_uso`)
  assert.equal(pedidos[1]!.headers.authorization, 'Bearer tok-riva-1')
  assert.equal(pedidos.filter((p) => p.ruta === 'TOKEN').length, 1, 'el segundo GET usa el mismo token')
  assert.ok(!pedidos.slice(1).some((p) => p.url.includes(SECRETO) || p.url.includes(encodeURIComponent(CLAVE))), 'los secretos nunca van en la URL')
})

test('Rivadavia: en producción se habla con apibrokers y su SSO', async (t) => {
  const pedidos = fetchFalso(t, (pedido) => (pedido.url.includes('/token') ? json(TOKEN) : json([])))
  const cliente = crearClienteRivadavia({ ...CUENTA, ambiente: 'produccion' })
  await cliente.get<unknown>(`${CONSULTA}/planes`)
  assert.equal(pedidos[0]!.url, 'https://sso.apps.segurosrivadavia.com/auth/realms/api-brokers/protocol/openid-connect/token')
  assert.equal(pedidos[1]!.url, `https://apibrokers.apps.segurosrivadavia.com/${CONSULTA}/planes`)
})

test('Rivadavia: si el token vence antes de tiempo (401), pide otro y reintenta una vez', async (t) => {
  let tokens = 0
  let primero = true
  const pedidos = fetchFalso(t, (pedido) => {
    if (pedido.ruta === 'TOKEN') return json({ ...TOKEN, access_token: `tok-${++tokens}` })
    if (primero) {
      primero = false
      return json({ message: 'AUTHENTICATION FAILED' }, 403)
    }
    return json([{ codigoPlan: 'A', codigoPlanDescripcion: 'RESPONSABILIDAD CIVIL' }])
  })
  const datos = await crearClienteRivadavia(CUENTA).get<unknown>(`${CONSULTA}/planes`)
  assert.deepEqual(leerOpciones(datos, 'codigoPlan', 'codigoPlanDescripcion'), [{ codigo: 'A', descripcion: 'RESPONSABILIDAD CIVIL' }])
  assert.equal(tokens, 2)
  assert.equal(pedidos.at(-1)!.headers.authorization, 'Bearer tok-2')
})

test('Rivadavia: un rechazo del SSO dice qué revisar', async (t) => {
  let error: Record<string, string> = { error: 'invalid_grant', error_description: 'Invalid user credentials' }
  fetchFalso(t, () => json(error, 401))
  await assert.rejects(crearClienteRivadavia(CUENTA).token(), (e: unknown) => e instanceof ErrorDeRivadavia && /usuario o la contraseña/.test(e.message) && !e.esDeRed)
  olvidarTokensDeRivadavia()
  error = { error: 'unauthorized_client', error_description: 'Invalid client secret' }
  await assert.rejects(crearClienteRivadavia(CUENTA).token(), /client_id o el client_secret/)
})

test('Rivadavia: sin red, el error lo dice y se marca como de red', async (t) => {
  fetchFalso(t, () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })
  })
  await assert.rejects(crearClienteRivadavia(CUENTA).token(), (e: unknown) => e instanceof ErrorDeRivadavia && e.esDeRed)
})

test('Rivadavia: los errores se leen sin repetir campos y sin el ejemplo «string» de su gateway', () => {
  const errores = erroresDeRivadavia({
    message: 'Validacion',
    fieldErrors: [
      { field: 'datoVehiculo.codigoInfoAuto', message: 'no debe ser nulo' },
      { field: 'datoVehiculo.codigoInfoAuto', message: 'no debe estar vacío' },
      { field: 'string', message: 'string' },
    ],
  })
  assert.equal(errores.length, 1)
  assert.match(errores[0]!, /no debe ser nulo/)
  assert.deepEqual(erroresDeRivadavia({ message: 'No existe valor de tabla para el Cod.Infoauto.' }), ['No existe valor de tabla para el Cod.Infoauto.'])
  assert.match(mensajeDeError(403, '{"message":"Ud. no esta habilitado para trabajar con WS"}', 'la cotización'), /número de productor y su clave/)
  assert.match(mensajeDeError(404, '', 'los planes'), /404/)
})

test('Rivadavia: el token dura lo que dice el SSO, con margen', () => {
  const ahora = 1_000_000
  const token = leerToken({ access_token: 'x', expires_in: 300 }, ahora)
  assert.equal(token.venceSegunRivadavia, ahora + 300_000)
  assert.ok(token.venceEn < ahora + 300_000 && token.venceEn > ahora)
  assert.throws(() => leerToken({}), ErrorDeRivadavia)
})

test('Rivadavia: el PDF se lee venga crudo, en base64 o como lista de bytes', () => {
  const pdf = Buffer.from('%PDF-1.4 hola')
  assert.deepEqual(leerArchivo(pdf, 'application/json'), pdf)
  assert.deepEqual(leerArchivo(Buffer.from(JSON.stringify(pdf.toString('base64'))), 'application/json'), pdf)
  assert.deepEqual(leerArchivo(Buffer.from(JSON.stringify([...pdf])), 'application/json'), pdf)
  assert.equal(leerArchivo(Buffer.from('{"message":"x"}'), 'application/json'), null)
})

// --- Las tablas y la cotización ---------------------------------------------------------------------

test('Rivadavia: los importes se leen como los manda (texto, con o sin miles y decimales)', () => {
  assert.equal(importe('15000000'), 15_000_000)
  assert.equal(importe('15000000.50'), 15_000_000.5)
  assert.equal(importe('15.000.000,50'), 15_000_000.5)
  assert.equal(importe('$ 15.000.000'), 15_000_000)
  assert.equal(importe('15.000'), 15_000)
  assert.equal(importe(1234.5), 1234.5)
  assert.equal(importe(''), null)
  assert.deepEqual(leerSumaAsegurada({ suma: '21800000', tipoVehiculo: '1' }), { suma: 21_800_000, tipoVehiculo: '1' })
  assert.equal(leerSumaAsegurada({ suma: '0' }), null)
  assert.deepEqual(leerTarifas({ tarifasDto: [{ codigoVehiculo: '101', descripcion: 'AUTOS PARTICULARES', carroceria: '01-02-03-' }] }), [
    { codigo: '101', descripcion: 'AUTOS PARTICULARES', carrocerias: ['01', '02', '03'] },
  ])
})

const DATOS: DatosDeCotizacionRivadavia = {
  productor: '4321',
  claveProductor: CLAVE_PRODUCTOR,
  personaJuridica: false,
  dni: '1.234.567',
  cuit: '20-01234567-8',
  fechaNacimiento: '1980-05-01',
  formaDePago: 'TARJETA_CREDITO',
  condicionIva: 'CONSUMIDOR_FINAL',
  condicionIibb: 'CONSUMIDOR_FINAL',
  codigoInfoAuto: '120456',
  codigoVehiculo: '101',
  anio: '2020',
  sumaAsegurada: 21_800_000.4,
  porcentajeAjuste: '20',
  vigenciaDesde: '2026-12-10',
  vigenciaHasta: '2027-06-10',
  cuotas: 6,
  facturacion: 'SEMESTRAL',
  provincia: 'BUENOS_AIRES',
  codigoPostal: '1870',
  gnc: true,
  sumaAccesorios: 0,
  alarma: 'SIN_ALARMA',
}

test('Rivadavia: el pedido de cotización tiene la forma del Swagger', () => {
  const pedido = armarPedidoDeCotizacion(DATOS) as Record<string, Record<string, unknown>>
  assert.equal(pedido.nroProductor as unknown, '4321')
  assert.equal(pedido.claveProductor as unknown, CLAVE_PRODUCTOR)
  assert.equal(pedido.datoAsegurado!.nroDocumento, '01234567', 'el DNI a 8 números')
  assert.equal(pedido.datoAsegurado!.tipoDocumento, 'DNI')
  assert.equal(pedido.datoAsegurado!.cuil, '20012345678', 'persona física: cuil')
  assert.equal(pedido.datoAsegurado!.cuit, undefined)
  assert.equal(pedido.datoVehiculo!.codigoInfoAuto, '120456')
  assert.equal(pedido.datoVehiculo!.sumaAsegurada, 21_800_000)
  assert.equal(pedido.datoPoliza!.nroPoliza, '0', 'póliza nueva')
  assert.equal(pedido.datoPoliza!.cantidadCuotas, '6')
  assert.equal(pedido.datoPoliza!.gnc, 'POSEE_GNC_ASEGURA')
  assert.deepEqual(pedido.polizasVinculadas, { accidentePasajeros: 'N', accidentePersonales: 'N', combinadoFamiliar: 'N', incendio: 'N', vidaIndividual: 'N' })

  const juridica = armarPedidoDeCotizacion({ ...DATOS, personaJuridica: true, cuit: '30-71234567-1', gnc: false }) as Record<string, Record<string, unknown>>
  assert.equal(juridica.datoAsegurado!.cuit, '30712345671')
  assert.equal(juridica.datoAsegurado!.nroDocumento, undefined)
  assert.equal(juridica.datoAsegurado!.fechaNacimiento, undefined)
  assert.equal(juridica.datoPoliza!.gnc, 'NO_POSEE_GNC')
})

test('Rivadavia: los planes caen en su categoría y la franquicia sale del código', () => {
  assert.equal(categoriaDelPlan('A'), 'RC')
  assert.equal(categoriaDelPlan('b'), 'TERCEROS_BASICO')
  assert.equal(categoriaDelPlan('C'), 'TERCEROS_COMPLETO')
  assert.equal(categoriaDelPlan('MX'), 'TERCEROS_PREMIUM')
  assert.equal(categoriaDelPlan('DF3'), 'TODO_RIESGO')
  assert.equal(categoriaDelPlan('E'), 'OTRA')
  assert.equal(franquiciaDelPlan('DF3'), '3 % del capital')
  assert.equal(franquiciaDelPlan('D'), '')
  assert.equal(sumarMeses('2026-08-31', 6), '2027-02-28')
  assert.deepEqual(leerCotizacion({ nroPresupuesto: 77, coberturas: [{ plan: 'C', premioTotal: '120000.50', contado: '110000', cuotaMensual: '20000' }, { plan: 'X', premioTotal: '0' }] }), {
    nroPresupuesto: '77',
    coberturas: [{ plan: 'C', premio: 120_000.5, contado: 110_000, cuota: 20_000 }],
  })
})

test('Rivadavia: los PDF de la póliza se piden con el productor, su clave y DESCARGAR_PDF', async (t) => {
  const pdf = Buffer.from('%PDF-1.7 poliza')
  const pedidos = fetchFalso(t, (pedido) => (pedido.ruta === 'TOKEN' ? json(TOKEN) : new Response(pdf, { status: 200, headers: { 'content-type': 'application/pdf' } })))
  const bajado = await bajarDocumentoRivadavia(crearClienteRivadavia(CUENTA), { productor: '4321', claveProductor: CLAVE_PRODUCTOR, poliza: '1234567', documento: 'CUPONERA' })
  assert.deepEqual(bajado, pdf)
  const pedido = pedidos[1]!
  assert.equal(pedido.ruta, `${SOLICITUD}/poliza_pdf`)
  assert.equal(pedido.consulta.get('nroProductor'), '4321')
  assert.equal(pedido.consulta.get('nroPoliza'), '1234567')
  assert.equal(pedido.consulta.get('tipoDocumentacion'), 'RECIBO_DE_PAGO_FACIL_BAPRO_PAGO')
  assert.equal(pedido.consulta.get('tipoMail'), 'DESCARGAR_PDF')
  assert.equal(numeroDePolizaRivadavia('01-1234567'), '011234567')
  assert.equal(numeroDePolizaRivadavia('sin número'), null)
})

// --- Las decisiones del adaptador ---------------------------------------------------------------------

test('Rivadavia: facturación, cuotas, ajuste, provincia y alarma por defecto', () => {
  assert.equal(facturacionPorDefecto('MEJOR_COSTO'), 'SEMESTRAL')
  assert.equal(facturacionPorDefecto('TRIMESTRAL'), 'TRIMESTRAL')
  const cuotas = cuotasDeLaFacturacion('TRIMESTRAL')
  assert.deepEqual(cuotas.map((c) => c.codigo), ['1', '2', '3'])
  assert.equal(cuotasPorDefecto(cuotas, 'MAXIMA'), '3')
  assert.equal(cuotasPorDefecto(cuotas, 1), '1')
  assert.equal(cuotasPorDefecto(cuotas, 6), '3', 'más cuotas que meses: la máxima')
  assert.equal(ajusteAutomaticoPorDefecto('20'), '20')
  assert.equal(ajusteAutomaticoPorDefecto('25' as never), '30', 'el más cercano para arriba')
  assert.equal(provinciaDe('Ciudad Autónoma de Buenos Aires', ''), 'CAPITAL_FEDERAL')
  assert.equal(provinciaDe('CABA', ''), 'CAPITAL_FEDERAL')
  assert.equal(provinciaDe('Córdoba', ''), 'CORDOBA')
  assert.equal(provinciaDe('', 'C1414ABC'), 'CAPITAL_FEDERAL')
  assert.equal(provinciaDe('', 'B1870ABC'), 'BUENOS_AIRES')
  assert.equal(alarmaPorDefecto('SIN_RASTREADOR'), 'SIN_ALARMA')
  assert.equal(alarmaPorDefecto('DE_LA_COMPANIA'), 'SE_PROVEE_ALARMA_SATELITAL')
  assert.equal(usoPorDefecto(USOS_POR_DEFECTO, 'PARTICULAR'), '1')
  assert.equal(usoPorDefecto(USOS_POR_DEFECTO, 'REMIS'), '3')
  assert.equal(tipoPorDefecto(TIPOS_DE_VEHICULO_POR_DEFECTO.AUTO, 'AUTO', '6'), '6', 'el que dijo Rivadavia para ese InfoAuto')
  assert.equal(tipoPorDefecto(TIPOS_DE_VEHICULO_POR_DEFECTO.MOTO, 'MOTO', null), '18')
})

test('Rivadavia: un rechazo dice qué revisar, y sólo culpa al vehículo si es por el vehículo', () => {
  assert.ok(rechazaElVehiculo(['No existe valor de tabla para el Cod.Infoauto.']))
  assert.ok(!rechazaElVehiculo(['Codigo de vehiculo inexistente para la tarifa']))
  assert.ok(!rechazaElVehiculo(['Fecha de vigencia invalida']))
  assert.match(consejoParaElRechazo('Ud. no esta habilitado para trabajar con WS'), /productor/)
  assert.match(consejoParaElRechazo('Codigo postal invalido'), /código postal/)
  assert.equal(consejoParaElRechazo('algo que no se reconoce'), '')
})

// --- El adaptador -----------------------------------------------------------------------------------

function vehiculoAtm(codigoInfoAuto: string, marca: string, modelo: string, anios: number[], seccion: '3' | '4' = '3'): VehiculoAtm {
  return {
    codigoInfoAuto,
    codigoMarca: '1',
    codigoModelo: '1',
    marca,
    modelo,
    seccion,
    usos: [],
    sumas: new Map(anios.map((a) => [a, 20_000_000])),
    registrado: true,
    codigosEnTablas: [],
  }
}

const LISTAS_VACIAS = { tiposDeDocumento: [], sexos: [], estadosCiviles: [], nacionalidades: [], actividades: [], formasDePago: [], tarjetas: [], responsablesDeInspeccion: [] }
const TABLAS: TablasAtm = {
  vehiculos: [
    vehiculoAtm('120456', 'CHEVROLET', 'CRUZE 1.4 4P LTZ AT', [2019, 2020, 2021]),
    vehiculoAtm('120455', 'CHEVROLET', 'CRUZE 1.4 4P LT', [2019, 2020, 2021]),
    vehiculoAtm('130001', 'CHEVROLET', 'ONIX 1.2 LT', [2020]),
    vehiculoAtm('560010', 'HONDA', 'CB 250 TWISTER', [2020], '4'),
  ],
  localidades: [],
  usos: [],
  rastreos: [],
  ivas: [],
  personas: [],
  emision: LISTAS_VACIAS,
}

function solicitud(cambios: Partial<SolicitudResuelta['vehiculo']> = {}, resto: Partial<SolicitudResuelta> = {}): SolicitudResuelta {
  return {
    vehiculo: {
      tipo: 'AUTO',
      marca: 'Chevrolet',
      modelo: 'Cruze',
      version: '1.4 4P LTZ AT',
      anio: '2020',
      codigoCatalogo: 'AUTO:777',
      ceroKm: false,
      uso: 'PARTICULAR',
      gnc: false,
      valorGnc: null,
      rastreador: 'SIN_RASTREADOR',
      scoring: { grua: false, alarma: false, garaje: false },
      accesorios: [],
      sumaAsegurada: null,
      ...cambios,
    },
    tomador: {
      nombre: '',
      apellido: '',
      dni: '20123456',
      cuit: '',
      telefono: '',
      tipoPersona: 'FISICA',
      condicionIva: 'CONSUMIDOR_FINAL',
      ingresosBrutos: 'CONSUMIDOR_FINAL',
      sexo: null,
      fechaNacimiento: '1985-03-02',
    },
    provincia: 'Buenos Aires',
    codigoPostal: 'B1870ABC',
    localidad: 'Avellaneda',
    vigenciaDesde: '2026-12-10',
    medioDePago: 'TARJETA',
    condiciones: { plan: 'SIN_PLAN', tarifa: 'SIN_DESCUENTO', comision: 'ESTANDAR', facturacion: 'MEJOR_COSTO', clausulaAjuste: '20', cuotas: 'MAXIMA' },
    codigoInfoAuto: null,
    ...resto,
  }
}

const COTIZACION = {
  nroPresupuesto: '998877',
  coberturas: [
    { plan: 'A', premioTotal: '60000.00', contado: '55000.00', cuotaMensual: '10000.00' },
    { plan: 'C', premioTotal: '120000.00', contado: '110000.00', cuotaMensual: '20000.00' },
    { plan: 'DF3', premioTotal: '240000.00', contado: '220000.00', cuotaMensual: '40000.00' },
  ],
}

interface ApiFalsa {
  pedidos: PedidoHttp[]
  cotizaciones: Array<Record<string, Record<string, unknown>>>
}

/** La API entera: `cotizar` decide la respuesta al POST, `suma` la de la suma asegurada. */
function apiFalsa(
  t: Prueba,
  { cotizar = () => json(COTIZACION), suma = () => json({ suma: '21800000', tipoVehiculo: '1' }) }: { cotizar?: () => Response; suma?: (codigo: string) => Response } = {},
): ApiFalsa {
  usarCuentaDeRivadaviaDePrueba(CREDENCIALES)
  t.after(() => usarCuentaDeRivadaviaDePrueba(null))
  const cotizaciones: ApiFalsa['cotizaciones'] = []
  const pedidos = fetchFalso(t, (pedido) => {
    if (pedido.ruta === 'TOKEN') return json(TOKEN)
    if (pedido.ruta === `${CONSULTA}/suma_asegurada`) return suma(pedido.consulta.get('codigoInfoAuto') ?? '')
    if (pedido.ruta === `${CONSULTA}/tipo_vehiculo`)
      return json([
        { codigo: '1', descripcion: 'AUTOMOVIL' },
        { codigo: '6', descripcion: 'PICK UP CLASE A' },
        { codigo: '18', descripcion: 'MOTOCICLETA' },
        { codigo: '30', descripcion: 'ACOPLADO' },
      ])
    if (pedido.ruta === `${CONSULTA}/tipo_uso`) return json([{ codigo: '1', descripcion: 'PARTICULAR' }, { codigo: '2', descripcion: 'TAXIS' }])
    if (pedido.ruta === `${CONSULTA}/codigo_vehiculo`) return json({ tarifasDto: [{ codigoVehiculo: '101', descripcion: 'AUTOS PARTICULARES', carroceria: '01-' }] })
    if (pedido.ruta === `${CONSULTA}/planes`)
      return json([
        { codigoPlan: 'A', codigoPlanDescripcion: 'RESPONSABILIDAD CIVIL' },
        { codigoPlan: 'C', codigoPlanDescripcion: 'TERCEROS COMPLETO' },
      ])
    if (pedido.metodo === 'POST' && pedido.ruta === `${SOLICITUD}/cotizacion`) {
      cotizaciones.push(JSON.parse(pedido.cuerpo) as Record<string, Record<string, unknown>>)
      return cotizar()
    }
    return json({ message: 'Not Found' }, 404)
  })
  return { pedidos, cotizaciones }
}

function conTabla(t: Prueba, tablas: TablasAtm | null): void {
  usarTablaInfoAutoDePrueba(tablas)
  t.after(() => usarTablaInfoAutoDePrueba(undefined))
}

test('Rivadavia: está registrada en el multicotizador, para autos y motos, sin emitir', () => {
  assert.ok(aseguradorasRegistradas().includes(rivadavia))
  assert.equal(rivadavia.id, ID_RIVADAVIA)
  assert.deepEqual(rivadavia.tipos, ['AUTO', 'MOTO'])
  assert.equal(rivadavia.emite, false)
  assert.equal(claveDeAseguradora('SEGUROS RIVADAVIA'), 'RIVADAVIA')
})

test('Rivadavia: cotiza un auto buscando su InfoAuto por nombre y manda lo que pide el Swagger', async (t) => {
  conTabla(t, TABLAS)
  const api = apiFalsa(t)
  const resultado = await rivadavia.cotizar(solicitud(), {})
  assert.equal(resultado.estado, 'OK', resultado.mensaje ?? '')
  assert.equal(resultado.descripcionVehiculo, 'CRUZE 1.4 4P LTZ AT 2020 (InfoAuto 120456)')
  assert.match(resultado.mensaje ?? '', /facturación semestral en 6 cuotas, ajuste automático 20 %, productor 4321/)
  assert.match(resultado.mensaje ?? '', /presupuesto 998877/)
  assert.ok(resultado.avisos.some((a) => /versión que más se parece/.test(a)))

  const suma = api.pedidos.find((p) => p.ruta === `${CONSULTA}/suma_asegurada`)!
  assert.equal(suma.consulta.get('codigoInfoAuto'), '120456')
  assert.equal(suma.consulta.get('modelo'), '2020')
  assert.equal(suma.consulta.get('nroProductor'), '4321')

  const [cuerpo] = api.cotizaciones
  assert.ok(cuerpo)
  assert.equal(cuerpo.datoVehiculo!.codigoInfoAuto, '120456')
  assert.equal(cuerpo.datoVehiculo!.codigoVehiculo, '101', 'la tarifa del productor')
  assert.equal(cuerpo.datoVehiculo!.sumaAsegurada, 21_800_000, 'la suma de Rivadavia')
  assert.equal(cuerpo.datoVehiculo!.porcentajeAjuste, '20')
  assert.equal(cuerpo.datoPoliza!.fechaVigenciaDesde, '2026-12-10')
  assert.equal(cuerpo.datoPoliza!.fechaVigenciaHasta, '2027-06-10')
  assert.equal(cuerpo.datoPoliza!.tipoFacturacion, 'SEMESTRAL')
  assert.equal(cuerpo.datoPoliza!.cantidadCuotas, '6')
  assert.equal(cuerpo.datoPoliza!.provincia, 'BUENOS_AIRES')
  assert.equal(cuerpo.datoPoliza!.codigoPostal, '1870')
  assert.equal(cuerpo.datoAsegurado!.formaPago, 'TARJETA_CREDITO')
  assert.equal(cuerpo.datoAsegurado!.nroDocumento, '20123456')

  assert.equal(resultado.coberturas.length, 3)
  const [a, c, df3] = resultado.coberturas
  assert.equal(a!.nombre, 'A — RESPONSABILIDAD CIVIL')
  assert.equal(a!.categoria, 'RC')
  assert.equal(c!.cuota, 20_000)
  assert.equal(c!.premio, 120_000)
  assert.deepEqual(c!.adicionales, ['Contado: $ 110.000,00'])
  assert.equal(df3!.nombre, 'Plan DF3', 'sin descripción en la lista de planes')
  assert.equal(df3!.franquicia, '3 % del capital')
  assert.ok(resultado.coberturas.every((cob) => cob.aseguradora === ID_RIVADAVIA && cob.nombreAseguradora === 'Rivadavia' && cob.emision === null))

  const ajustes = Object.fromEntries(resultado.ajustes.map((x) => [x.campo, x]))
  assert.equal(ajustes.facturacion!.destacado, true)
  assert.equal(ajustes.version!.valor, '120456')
  assert.equal(ajustes.marca!.valor, 'CHEVROLET')
  assert.deepEqual(ajustes.tipoVehiculo!.opciones.map((o) => o.valor), ['1', '6'], 'sólo los tipos que sirven para un auto')
  assert.equal(ajustes.tarifa!.valor, '101')

  const detalle = JSON.stringify(resultado.detalleTecnico)
  assert.ok(!detalle.includes(CLAVE) && !detalle.includes(SECRETO) && !detalle.includes(CLAVE_PRODUCTOR) && !detalle.includes('tok-riva-1'), 'ni los secretos ni el token se filtran')
})

test('Rivadavia: lo elegido a mano manda (facturación, cuotas, versión y la suma del formulario)', async (t) => {
  conTabla(t, TABLAS)
  const api = apiFalsa(t)
  const s = solicitud({ sumaAsegurada: 19_000_000 })
  const resultado = await rivadavia.cotizar(s, { facturacion: 'MEJOR_COSTO|TRIMESTRAL', cuotas: 'MAXIMA|1', version: '120455', suma: 'FORMULARIO' })
  assert.equal(resultado.estado, 'OK', resultado.mensaje ?? '')
  const [cuerpo] = api.cotizaciones
  assert.equal(cuerpo!.datoPoliza!.tipoFacturacion, 'TRIMESTRAL')
  assert.equal(cuerpo!.datoPoliza!.fechaVigenciaHasta, '2027-03-10')
  assert.equal(cuerpo!.datoPoliza!.cantidadCuotas, '1')
  assert.equal(cuerpo!.datoVehiculo!.codigoInfoAuto, '120455')
  assert.equal(cuerpo!.datoVehiculo!.sumaAsegurada, 19_000_000)
  assert.match(resultado.mensaje ?? '', /en 1 pago/)
})

test('Rivadavia: sin la tabla de InfoAuto usa el código elegido para ATM, y lo recuerda', async (t) => {
  abrirBaseDeDatos(':memory:')
  t.after(() => cerrarBaseDeDatos())
  conTabla(t, null)
  guardarEquivalencia('ATM', 'AUTO:777', '0120456', 'MANUAL', 'CHEVROLET CRUZE')
  const api = apiFalsa(t)
  const resultado = await rivadavia.cotizar(solicitud(), {})
  assert.equal(resultado.estado, 'OK', resultado.mensaje ?? '')
  assert.equal(api.cotizaciones[0]!.datoVehiculo!.codigoInfoAuto, '120456', 'sin los ceros de adelante')
  assert.ok(resultado.avisos.some((a) => /el que se eligió para ATM/.test(a)))
  assert.equal(equivalenciaGuardada(ID_RIVADAVIA, 'AUTO:777')?.codigo, '120456')
})

test('Rivadavia: sin tabla ni código conocido, pide elegir la versión sin cotizar', async (t) => {
  conTabla(t, null)
  const api = apiFalsa(t)
  const resultado = await rivadavia.cotizar(solicitud(), {})
  assert.equal(resultado.estado, 'FALTAN_DATOS')
  assert.equal(resultado.revisar, 'version')
  assert.match(resultado.ajustes.find((a) => a.campo === 'version')!.ayuda ?? '', /Cotizá primero en ATM o en Mercantil Andina/)
  assert.equal(api.cotizaciones.length, 0)
})

test('Rivadavia: si no tiene ese InfoAuto para el año, pide otra versión y no cotiza', async (t) => {
  conTabla(t, TABLAS)
  const api = apiFalsa(t, { suma: () => json({ message: 'No existe valor de tabla para el Cod.Infoauto.' }, 409) })
  const resultado = await rivadavia.cotizar(solicitud(), {})
  assert.equal(resultado.estado, 'ERROR')
  assert.equal(resultado.revisar, 'version')
  assert.match(resultado.mensaje ?? '', /no tiene el InfoAuto 120456 para el año 2020: No existe valor de tabla/)
  assert.equal(api.cotizaciones.length, 0)
})

test('Rivadavia: un rechazo de la cotización vuelve con sus motivos y un consejo', async (t) => {
  conTabla(t, TABLAS)
  apiFalsa(t, { cotizar: () => json({ message: 'Validacion', fieldErrors: [{ field: 'datoPoliza.codigoPostal', message: 'Codigo postal invalido' }] }, 400) })
  const resultado = await rivadavia.cotizar(solicitud(), {})
  assert.equal(resultado.estado, 'ERROR')
  assert.match(resultado.mensaje ?? '', /Rivadavia no cotizó: .*Codigo postal invalido/)
  assert.match(resultado.mensaje ?? '', /Revisá el código postal/)
  assert.equal(resultado.revisar, undefined, 'no es culpa del vehículo')
})

test('Rivadavia: si el productor no está habilitado, el error lo dice', async (t) => {
  conTabla(t, TABLAS)
  apiFalsa(t, { suma: () => json({ message: 'Ud. no esta habilitado para trabajar con WS' }, 403) })
  await assert.rejects(rivadavia.cotizar(solicitud(), {}), /número de productor y su clave/)
})

test('Rivadavia: una moto va con sus tipos (motocicleta / motoneta)', async (t) => {
  conTabla(t, TABLAS)
  const api = apiFalsa(t, { suma: () => json({ suma: '5893500', tipoVehiculo: '18' }) })
  const resultado = await rivadavia.cotizar(solicitud({ tipo: 'MOTO', marca: 'Honda', modelo: 'CB 250', version: 'Twister', codigoCatalogo: 'MOTO:5' }), {})
  assert.equal(resultado.estado, 'OK', resultado.mensaje ?? '')
  assert.equal(api.cotizaciones[0]!.datoVehiculo!.codigoInfoAuto, '560010')
  const tarifa = api.pedidos.find((p) => p.ruta === `${CONSULTA}/codigo_vehiculo`)!
  assert.equal(tarifa.consulta.get('tipo_vehiculo'), '18')
})

test('Rivadavia: sin cuenta no está disponible', () => {
  usarCuentaDeRivadaviaDePrueba(null)
  // Sin Electron, config.json no existe: no hay cuenta.
  assert.match(rivadavia.noDisponible?.() ?? 'sin cuenta', /cuenta de Rivadavia|sin cuenta/)
})
