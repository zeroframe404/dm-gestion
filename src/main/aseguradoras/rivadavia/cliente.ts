// El cliente base de la «API Broker» de Seguros Rivadavia: consigue el token del SSO y hace los GET/POST
// con él. Nada de lo de acá sale de esta carpeta: el resto de la app sólo ve `src/main/servicios/rivadavia.ts`
// y el adaptador del multicotizador.
//
// Cómo es su API (ver el Swagger del API Portal de Rivadavia, `apiportaltest.apps.segurosrivadavia.com`,
// specs «consulta» y «solicitud»):
// - Dos entornos con la misma forma: test (`apibrokerstest.apps.segurosrivadavia.com`) y producción
//   (`apibrokers.apps.segurosrivadavia.com`). El portal (`apiportal…`) es sólo la documentación.
// - El token sale del SSO de Rivadavia (Keycloak, realm `api-brokers`): `POST …/openid-connect/token` con
//   un formulario `grant_type=password`, `username`, `password`, `client_id` y `client_secret`. Viaja después
//   como `Authorization: Bearer …` y dura 12 horas (`expires_in: 43200`).
// - Dos servicios: `consulta/api/emision/v1/consulta/*` (tablas, suma asegurada, detalle de póliza, cuenta
//   corriente…) y `solicitud/api/emision/v1/solicitud/*` (cotización, alta de póliza, PDF).
// - Los errores vienen como `{ code, message, fieldErrors: [{ field, message }] }`: 400 con code 1001
//   «Validacion» y la lista de campos; 409 para los de negocio («No existe valor de tabla para el
//   Cod.Infoauto.»); 403 «Ud. no esta habilitado para trabajar con WS» cuando el productor o su clave no
//   sirven; 401 «AUTHENTICATION FAILED» cuando el token no sirve. El SSO contesta como OAuth:
//   `{ error: "invalid_grant" | "unauthorized_client", error_description }`.
import { createHash } from 'node:crypto'
import type { AmbienteRivadavia } from '../../../shared/tipos'
import { esDemo } from '../../canal'
import { esFallaDeRed } from '../../servicios/red'

export const URL_BASE_RIVADAVIA: Record<AmbienteRivadavia, string> = {
  produccion: 'https://apibrokers.apps.segurosrivadavia.com',
  test: 'https://apibrokerstest.apps.segurosrivadavia.com',
}

export const URL_TOKEN_RIVADAVIA: Record<AmbienteRivadavia, string> = {
  produccion: 'https://sso.apps.segurosrivadavia.com/auth/realms/api-brokers/protocol/openid-connect/token',
  test: 'https://ssotest.apps.segurosrivadavia.com/auth/realms/api-brokers/protocol/openid-connect/token',
}

/** Las rutas, relativas a la base del entorno. */
export const RUTA_CONSULTA = 'consulta/api/emision/v1/consulta'
export const RUTA_SOLICITUD = 'solicitud/api/emision/v1/solicitud'

/** Una cotización o un PDF pueden tardar; el resto es rápido. */
const ESPERA_MS = 90_000
/** Si el token no dice cuánto dura, se pide otro a los cinco minutos. */
const DURACION_POR_DEFECTO_S = 5 * 60
/** Se renueva un rato antes de que venza, así un pedido largo no lo encuentra vencido a mitad de camino. */
const MARGEN_S = 60

export class ErrorDeRivadavia extends Error {
  constructor(
    mensaje: string,
    /** true si fue «no hay internet» y no «Rivadavia dijo que no». */
    readonly esDeRed: boolean,
    /** El status HTTP con que contestó Rivadavia, si llegó a contestar. */
    readonly status?: number,
  ) {
    super(mensaje)
    this.name = 'ErrorDeRivadavia'
  }
}

export interface CuentaRivadavia {
  ambiente: AmbienteRivadavia
  usuario: string
  clave: string
  clientId: string
  clientSecret: string
}

export interface TokenDeRivadavia {
  token: string
  /** Hasta cuándo vale (epoch ms), ya con el margen descontado. */
  venceEn: number
  /** Hasta cuándo dijo Rivadavia que vale (epoch ms), o null si no lo dijo. */
  venceSegunRivadavia: number | null
}

/** Cuando Rivadavia no contesta lo esperado, un pedazo de lo que contestó, sin etiquetas, para el mensaje. */
export function resumenDelCuerpo(texto: string): string {
  const limpio = texto
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return limpio.length > 300 ? `${limpio.slice(0, 300)}…` : limpio
}

/** `JSON.parse` sin tirar: una página de error del gateway no es JSON. */
export function parseJsonSeguro(texto: string): unknown {
  if (!texto.trim()) return undefined
  try {
    return JSON.parse(texto) as unknown
  } catch {
    return undefined
  }
}

export function textoSuelto(valor: unknown): string {
  return typeof valor === 'string' ? valor.trim() : typeof valor === 'number' && Number.isFinite(valor) ? String(valor) : ''
}

/** Los nombres de campo de Rivadavia («datoVehiculo.codigoInfoAuto»), en algo que se lee. */
const NOMBRES_DE_CAMPO: Record<string, string> = {
  nroProductor: 'número de productor',
  claveProductor: 'clave del productor',
  codigoInfoAuto: 'código InfoAuto',
  codigoVehiculo: 'código de vehículo',
  modeloAnio: 'año',
  sumaAsegurada: 'suma asegurada',
  porcentajeAjuste: 'ajuste automático',
  fechaVigenciaDesde: 'vigencia desde',
  fechaVigenciaHasta: 'vigencia hasta',
  cantidadCuotas: 'cuotas',
  tipoFacturacion: 'facturación',
  codigoPostal: 'código postal',
  nroDocumento: 'número de documento',
  fechaNacimiento: 'fecha de nacimiento',
  condicionIVA: 'condición de IVA',
  condicionIB: 'condición de Ingresos Brutos',
}

function nombreDeCampo(campo: string): string {
  const ultimo = campo.split('.').pop() ?? campo
  return NOMBRES_DE_CAMPO[ultimo] ?? ultimo
}

/**
 * Los errores de Rivadavia en una lista de textos: el `message` y, si es de validación, cada campo con su
 * motivo (sin repetir: Rivadavia manda el mismo campo varias veces, «no debe ser null», «no debe ser blanco»).
 * El `fieldErrors` de ejemplo de su gateway (`{ field: "string", message: "string" }`) no cuenta.
 */
export function erroresDeRivadavia(datos: unknown): string[] {
  if (!datos || typeof datos !== 'object') return []
  const d = datos as Record<string, unknown>
  const textos: string[] = []
  const mensaje = textoSuelto(d.message)
  const campos = Array.isArray(d.fieldErrors) ? d.fieldErrors : []
  const porCampo = new Map<string, string>()
  for (const e of campos) {
    if (!e || typeof e !== 'object') continue
    const campo = textoSuelto((e as Record<string, unknown>).field)
    const motivo = textoSuelto((e as Record<string, unknown>).message)
    if (!motivo || campo === 'string' || motivo === 'string') continue
    const nombre = campo ? nombreDeCampo(campo) : ''
    if (!porCampo.has(nombre)) porCampo.set(nombre, motivo)
  }
  // «Validacion» sola no dice nada: con la lista de campos alcanza.
  if (mensaje && !(porCampo.size > 0 && /^validaci[oó]n$/i.test(mensaje))) textos.push(mensaje)
  for (const [nombre, motivo] of porCampo) textos.push(nombre ? `${nombre}: ${motivo}` : motivo)
  return textos
}

/** true si Rivadavia dijo que el productor o su clave no sirven («Ud. no esta habilitado para trabajar con WS»). */
export function esProductorNoHabilitado(status: number, texto: string): boolean {
  return status === 403 && /no est[aá] habilitado/i.test(texto)
}

/** Lo que decirle a la persona según cómo contestó Rivadavia. */
export function mensajeDeError(status: number, texto: string, que: string): string {
  if (esProductorNoHabilitado(status, texto)) {
    return `Rivadavia no habilitó al productor para ${que} (403 «Ud. no está habilitado para trabajar con WS»): revisá el número de productor y su clave personal, y que Rivadavia lo haya habilitado para la API.`
  }
  const datos = parseJsonSeguro(texto)
  const d = datos && typeof datos === 'object' ? (datos as Record<string, unknown>) : {}
  if (status === 401 || /AUTHENTICATION (FAILED|MISSING)/i.test(textoSuelto(d.message))) {
    return `Rivadavia no aceptó el token para ${que} (${status}): pedí uno nuevo con «Probar conexión»; si sigue, revisá que el ambiente sea el de las credenciales.`
  }
  const errores = erroresDeRivadavia(datos)
  if (errores.length > 0) return `Rivadavia respondió ${status} a ${que}: ${errores.join(' · ')}`
  if (status === 404) return `Rivadavia no tiene la ruta de ${que} (404): cambió su API o el ambiente no es el de las credenciales.`
  const descripcion = textoSuelto(d.error_description) || textoSuelto(d.error) || resumenDelCuerpo(texto)
  return `Rivadavia respondió ${status} a ${que}${descripcion ? `: ${descripcion}` : '.'}`
}

/** El token de la respuesta del SSO (la forma de siempre de OAuth: `access_token`, `expires_in`). */
export function leerToken(respuesta: unknown, ahora = Date.now()): TokenDeRivadavia {
  const r = respuesta && typeof respuesta === 'object' ? (respuesta as Record<string, unknown>) : {}
  const token = textoSuelto(r.access_token)
  if (!token) throw new ErrorDeRivadavia('El SSO de Rivadavia contestó sin un token adentro.', false)
  const segundos = Number(r.expires_in)
  const dura = Number.isFinite(segundos) && segundos > 0 ? segundos : null
  return {
    token,
    venceEn: ahora + Math.max(dura ?? DURACION_POR_DEFECTO_S, MARGEN_S * 2) * 1000 - MARGEN_S * 1000,
    venceSegunRivadavia: dura ? ahora + dura * 1000 : null,
  }
}

/** Lo que contestó Rivadavia a un pedido, entero: la cotización necesita leer también los 400/409 con sus motivos. */
export interface RespuestaDeRivadavia {
  status: number
  datos: unknown
  texto: string
}

export interface ClienteRivadavia {
  readonly cuenta: CuentaRivadavia
  /** La URL del entorno, sin la barra final. */
  readonly base: string
  /** El token vigente, pidiendo uno nuevo si no hay o venció. */
  token(): Promise<TokenDeRivadavia>
  /** GET a `/<ruta>` del entorno con esos parámetros; devuelve el JSON (o tira con el motivo). */
  get<T>(ruta: string, parametros?: Record<string, string>, que?: string): Promise<T>
  /** GET de un archivo (el PDF de la póliza): devuelve los bytes (o tira con el motivo). */
  getArchivo(ruta: string, parametros: Record<string, string>, que: string): Promise<Buffer>
  /** POST con JSON a `/<ruta>`; devuelve lo que contestó Rivadavia, aunque sea un 400. Tira sólo si no hay token, red o productor. */
  enviar(ruta: string, cuerpo: unknown, que: string): Promise<RespuestaDeRivadavia>
}

export interface OpcionesDeCliente {
  /** Para las pruebas: otro servidor en vez del de Rivadavia (la API). */
  urlBase?: string
  /** Para las pruebas: otro SSO en vez del de Rivadavia. */
  urlToken?: string
}

// Los tokens, en memoria, por cuenta: un token sirve para todos los pedidos de la misma cuenta hasta que
// vence. La clave del mapa es un hash: ni la contraseña ni el client_secret quedan en claro.
const tokens = new Map<string, Promise<TokenDeRivadavia>>()

function claveDeCuenta(cuenta: CuentaRivadavia, urlToken: string): string {
  return createHash('sha256').update([urlToken, cuenta.usuario, cuenta.clave, cuenta.clientId, cuenta.clientSecret].join('\n')).digest('hex')
}

/** Al cambiar la cuenta, y en las pruebas: que ningún token de la cuenta anterior siga valiendo. */
export function olvidarTokensDeRivadavia(): void {
  tokens.clear()
}

/** true si la respuesta dice que el token no sirve (venció o no lo aceptó): vale pedir otro y reintentar. */
function esTokenRechazado(status: number, texto: string): boolean {
  if (status === 401) return true
  return status === 403 && /AUTHENTICATION (FAILED|MISSING)/i.test(texto)
}

/**
 * El PDF, venga como venga: Rivadavia documenta la respuesta como `byte[]`, que según el servidor sale
 * como el archivo crudo, como un texto en base64 (JSON) o como una lista de números.
 */
export function leerArchivo(bytes: Buffer, tipo: string): Buffer | null {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return bytes
  if (/pdf|octet-stream/i.test(tipo) && bytes.length > 0 && !/json/i.test(tipo)) return bytes
  const datos = parseJsonSeguro(bytes.toString('utf8'))
  if (typeof datos === 'string' && datos.length > 0) {
    const decodificado = Buffer.from(datos, 'base64')
    return decodificado.length > 0 ? decodificado : null
  }
  if (Array.isArray(datos) && datos.length > 0) {
    if (datos.every((b) => typeof b === 'number')) return Buffer.from((datos as number[]).map((b) => b & 0xff))
    if (datos.every((b) => typeof b === 'string')) return Buffer.from((datos as string[]).join(''), 'base64')
  }
  return null
}

export function crearClienteRivadavia(cuenta: CuentaRivadavia, opciones: OpcionesDeCliente = {}): ClienteRivadavia {
  const base = (opciones.urlBase ?? URL_BASE_RIVADAVIA[cuenta.ambiente]).replace(/\/+$/, '')
  const urlToken = opciones.urlToken ?? URL_TOKEN_RIVADAVIA[cuenta.ambiente]
  const clave = claveDeCuenta(cuenta, urlToken)

  async function pedir(url: string, init: RequestInit, que: string): Promise<{ status: number; bytes: Buffer; tipo: string }> {
    // Demo: nunca sale a Rivadavia. La demo contesta antes (ver demo/); esto es por si algo se escapa.
    if (esDemo()) throw new ErrorDeRivadavia('La versión de demostración no se conecta con Seguros Rivadavia.', false)
    let respuesta: Response
    try {
      respuesta = await fetch(url, { ...init, signal: AbortSignal.timeout(ESPERA_MS) })
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new ErrorDeRivadavia(`Rivadavia no contestó ${que} en ${ESPERA_MS / 1000} segundos.`, true)
      }
      if (esFallaDeRed(error)) throw new ErrorDeRivadavia('No se pudo conectar con Seguros Rivadavia. Fijate si hay internet.', true)
      throw new ErrorDeRivadavia(error instanceof Error ? error.message : String(error), false)
    }
    return { status: respuesta.status, bytes: Buffer.from(await respuesta.arrayBuffer()), tipo: respuesta.headers.get('content-type') ?? '' }
  }

  async function pedirToken(): Promise<TokenDeRivadavia> {
    const formulario = new URLSearchParams({
      grant_type: 'password',
      username: cuenta.usuario,
      password: cuenta.clave,
      client_id: cuenta.clientId,
      client_secret: cuenta.clientSecret,
    })
    const { status, bytes } = await pedir(
      urlToken,
      { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: formulario.toString() },
      'el pedido del token',
    )
    const texto = bytes.toString('utf8')
    const datos = parseJsonSeguro(texto)
    if (status < 200 || status >= 300 || datos === undefined) {
      const d = datos && typeof datos === 'object' ? (datos as Record<string, unknown>) : {}
      const error = textoSuelto(d.error)
      const detalle = textoSuelto(d.error_description)
      if (error === 'invalid_grant') {
        throw new ErrorDeRivadavia(`Rivadavia no aceptó el usuario o la contraseña de la API${detalle ? ` (${detalle})` : ''}. Revisá los dos y que el ambiente sea el de esas credenciales.`, false, status)
      }
      if (error === 'unauthorized_client' || error === 'invalid_client') {
        throw new ErrorDeRivadavia(`Rivadavia no aceptó el client_id o el client_secret${detalle ? ` (${detalle})` : ''}. Revisá los dos: son distintos en test y en producción.`, false, status)
      }
      throw new ErrorDeRivadavia(mensajeDeError(status, texto, 'el pedido del token'), false, status)
    }
    return leerToken(datos)
  }

  async function token(): Promise<TokenDeRivadavia> {
    const guardado = tokens.get(clave)
    if (guardado) {
      const vigente = await guardado.catch(() => null)
      if (vigente && vigente.venceEn > Date.now()) return vigente
    }
    const nuevo = pedirToken()
    tokens.set(clave, nuevo)
    nuevo.catch(() => {
      if (tokens.get(clave) === nuevo) tokens.delete(clave)
    })
    return nuevo
  }

  /** Un pedido con token. Si Rivadavia dice que el token no sirve (venció antes de lo esperado), se pide otro y se reintenta una vez. */
  async function conToken(ruta: string, armar: (t: string) => RequestInit, que: string): Promise<{ status: number; bytes: Buffer; tipo: string }> {
    const primero = await token()
    const url = `${base}/${ruta.replace(/^\/+/, '')}`
    let respuesta = await pedir(url, armar(primero.token), que)
    if (esTokenRechazado(respuesta.status, respuesta.bytes.toString('utf8'))) {
      tokens.delete(clave)
      const segundo = await token()
      respuesta = await pedir(url, armar(segundo.token), que)
    }
    return respuesta
  }

  function conParametros(ruta: string, parametros: Record<string, string>): string {
    const consulta = new URLSearchParams(parametros).toString()
    return consulta ? `${ruta}?${consulta}` : ruta
  }

  return {
    cuenta,
    base,
    token,
    async get<T>(ruta: string, parametros: Record<string, string> = {}, que = ruta): Promise<T> {
      const { status, bytes } = await conToken(conParametros(ruta, parametros), (t) => ({ headers: { accept: 'application/json', authorization: `Bearer ${t}` } }), que)
      const texto = bytes.toString('utf8')
      const datos = parseJsonSeguro(texto)
      if (status < 200 || status >= 300 || datos === undefined) throw new ErrorDeRivadavia(mensajeDeError(status, texto, que), false, status)
      return datos as T
    },
    async getArchivo(ruta, parametros, que) {
      const { status, bytes, tipo } = await conToken(conParametros(ruta, parametros), (t) => ({ headers: { accept: '*/*', authorization: `Bearer ${t}` } }), que)
      if (status < 200 || status >= 300) throw new ErrorDeRivadavia(mensajeDeError(status, bytes.toString('utf8'), que), false, status)
      const archivo = leerArchivo(bytes, tipo)
      if (!archivo) throw new ErrorDeRivadavia(`Rivadavia contestó ${que} sin un archivo adentro.`, false, status)
      return archivo
    },
    async enviar(ruta, cuerpo, que) {
      const { status, bytes } = await conToken(
        ruta,
        (t) => ({ method: 'POST', headers: { accept: 'application/json', authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }),
        que,
      )
      const texto = bytes.toString('utf8')
      // Un rechazo de la cuenta (el token, el productor) no es un «no cotizó»: tira, y el servicio lo muestra.
      if (status === 401 || status === 403) throw new ErrorDeRivadavia(mensajeDeError(status, texto, que), false, status)
      return { status, datos: parseJsonSeguro(texto), texto }
    },
  }
}
