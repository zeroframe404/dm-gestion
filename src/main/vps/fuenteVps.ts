// La base del GENERAL DE CLIENTES en el VPS de la agencia (v12). Implementa la misma interfaz
// `FuenteHoja` que usaba Google Sheets, contra los endpoints /api/dmg del servidor de
// dmartinezseguros.com: el importador y el motor de sincronización no cambian nada.
// Sólo corre en el proceso principal, igual que la fuente de Google.
import type { EntradaDelRegistroDeIa } from '../../shared/asistente'
import type { AlertaDeSeguridad, ConfigDeSeguridad, EventoDeSeguridad, FiltrosDeEventos, SesionAbierta } from '../../shared/seguridad'
import type {
  EstadoBaseVps,
  EstadoDeGalenoNovedades as EstadoDeGalenoVps,
  NovedadDeGaleno as NovedadDeGalenoVps,
  PruebaDeGalenoNovedades as PruebaDeGalenoVps,
  ResumenDePasadaDeGaleno as ResumenDePasadaVps,
} from '../../shared/tipos'
import {
  numerosDeFilas,
  type CeldaAEscribir,
  type EstructuraHoja,
  type FilaABorrar,
  type FuenteHoja,
  type LecturaDePestana,
  type PestanaDeHoja,
  type ResultadoDeAgregado,
  type ResultadoDeBorrado,
  type ResultadoDeCeldas,
  type ResultadoDeTramos,
  type TramoDeColumna,
} from '../importacion/fuente'
import type {
  ConfiguracionDeHorario,
  EstadoDelHorarioEnElVps,
  EstadoDelPedido,
  MomentoDelPedido,
  SolicitudDeHorario,
} from '../../shared/horario'
import type {
  CambiosDeMiLink,
  DenunciaDeMiLink,
  EstadoDeDenuncia,
  EstadoDeSolicitud,
  FiltrosDeMiLink,
  MetricasDeMiLink,
  MiLink,
  RangoDeMetricas,
  SolicitudDeMiLink,
} from '../../shared/miLink'
import type { AlmacenDeAdjuntos, ArchivoBajado, FichaEnElAlmacen, FichaParaElAlmacen } from '../servicios/adjuntos'
import { ErrorDeNegocio } from '../servicios/errores'
import { adoptarVersionPropia } from '../sincronizacion/versiones'
import { encabezadosDelEquipo } from './equipo'
import { esRechazoDeEquipo, type EstadoDeAutorizacionesIp } from '../../shared/autorizacionIp'
import { avisarQueLaSesionSeRechazo, tokenParaElServidor } from './sesionDelServidor'
import { normalizarEstadoDeLicencia, type EstadoDeLicencia, type PuestoOcupado } from '../../shared/licencia'

/** Tiempo máximo por pedido; sin esto una conexión colgada bloquea la importación. */
const TIEMPO_MAXIMO_MS = 90_000
/**
 * Tiempo máximo para un archivo crudo, en los dos sentidos (12.7). Diez minutos y no noventa segundos:
 * un PDF escaneado de 40 MB por la conexión del celular tarda eso, y cortarlo antes sólo hace que se
 * vuelva a empezar. Quien sube lo cuenta como un intento más (ver `subirAdjuntosPendientes`), así un
 * archivo que SIEMPRE tarda más que esto no pasa primero para siempre.
 */
const TIEMPO_MAXIMO_DE_ARCHIVO_MS = 10 * 60_000
const MAXIMO_INTENTOS = 5

/**
 * Lo que el servidor contestó con un código HTTP (12.7). Es un `ErrorDeNegocio` (el mensaje se muestra
 * tal cual) que además conserva el `status`, porque no es lo mismo un 413 («el archivo es demasiado
 * grande»: no va a cambiar por reintentarlo) que un 401 o un 503 (el token o el servidor: se arreglan
 * sin tocar el archivo). Hasta la 12.6 los dos llegaban iguales y la subida se rendía con cualquiera.
 */
export class ErrorDelServidorVps extends ErrorDeNegocio {
  readonly status: number
  /**
   * Lo que dijo el servidor, sin el envoltorio que arma `traducirError` (12.7). El mensaje que se
   * muestra lleva adentro el nombre del archivo («…rechazó la operación (subir el adjunto «hash.pdf»):
   * …»), así que quien decide por palabras —`esRechazoDelArchivo`, en adjuntos.ts— tiene que mirar
   * esto y no el mensaje: si no, un archivo llamado «hash.pdf» o «dañado.pdf» se daba por rechazado.
   */
  readonly detalle: string

  constructor(mensaje: string, status: number, detalle: string = mensaje) {
    super(mensaje)
    this.name = 'ErrorDelServidorVps'
    this.status = status
    this.detalle = detalle
  }
}

export interface OpcionesFuenteVps {
  urlBase: string
  token: string
  /**
   * A quién avisarle (una sola vez) que el servidor es anterior a la 12.6 y todavía escribe por
   * posición: la app sigue funcionando como hasta ahora, pero conviene actualizar el VPS.
   */
  avisar?: (mensaje: string) => void
}

export type { EstadoBaseVps }

/** La ficha de un ajuste compartido, sin el secreto: cuándo se cargó, quién y con qué huella. */
export interface FichaDeAjusteVps {
  clave: string
  /** Hash del valor en claro: dos computadoras con la misma huella tienen lo mismo. */
  huella: string
  actualizadoEn: string
  actualizadoPor: string | null
}

export interface AjusteVps extends FichaDeAjusteVps {
  valor: unknown
}

/**
 * Quién pide la acción de Redes sociales. A diferencia de los ajustes (que cualquiera con acceso al
 * puente puede leer/guardar), acá el servidor decide con esto si se puede vincular una cuenta (sólo
 * SUPER_ADMIN) o en qué sucursal se puede publicar — por eso viaja en cada pedido.
 */
/** La ficha de un respaldo del servidor, sin el volcado adentro: es lo que se dibuja en la pantalla. */
export interface RespaldoVps {
  id: number
  /** AAAA-MM-DD en la zona de la agencia. */
  dia: string
  motivo: 'DIARIO' | 'A_MANO' | 'ANTES_DE_RESTAURAR'
  fecha: string
  tamano: number
  pestanas: number
  filas: number
  /** Quién lo pidió, o null cuando lo hizo el reloj del servidor. */
  hechoPor: string | null
}

export interface ResumenDeRestauracionVps {
  pestanas: number
  filas: number
  /**
   * La foto que el servidor sacó del estado anterior antes de pisarlo, para poder deshacer. Viene en
   * null en el único caso en que no había nada que fotografiar: la base del servidor estaba vacía.
   */
  respaldoPrevio: RespaldoVps | null
}

export interface ActorDeRedesVps {
  nombre: string
  rol: 'SUPER_ADMIN' | 'ADMIN' | 'EMPLEADO'
  sucursal: string | null
}

export interface CuentaDeRedesVps {
  sucursal: string
  facebookPaginaId: string
  facebookPaginaNombre: string
  instagramId: string | null
  instagramUsuario: string | null
  estado: 'ACTIVA' | 'DESVINCULADA' | 'TOKEN_RECHAZADO'
  puedePublicarEnInstagram: boolean
  vinculadoPor: string
  vinculadoEn: string
}

export interface DatosDeVinculoParaVps {
  sucursal: string
  facebookPaginaId: string
  facebookPaginaNombre: string
  instagramId: string | null
  instagramUsuario: string | null
  paginaToken: string
}

export interface ArchivoParaVps {
  nombre: string
  tipo: string
  contenidoBase64: string
}

export interface PedidoDePublicacionParaVps {
  sucursal?: string
  destino: 'FACEBOOK' | 'INSTAGRAM'
  tipoDeContenido?: 'FEED' | 'REEL' | 'STORIA'
  texto: string
  archivo?: ArchivoParaVps | null
  /** Fecha/hora ISO a la que tiene que salir sola. Vacío/null = publicar ya. */
  programarPara?: string | null
}

export interface PublicacionDeRedVps {
  id: string
  sucursal: string
  destino: 'FACEBOOK' | 'INSTAGRAM'
  tipoDeContenido: 'FEED' | 'REEL' | 'STORIA'
  estado: 'BORRADOR' | 'PROGRAMADA' | 'PUBLICADA' | 'FALLIDA'
  texto: string
  idEnLaRed: string | null
  url: string | null
  error: string | null
  creadoPor: string
  programadoPara: string | null
  publicadoEn: string | null
  creadoEn: string
}

export interface ComentarioRespuestaDeRedVps {
  id: string
  mensaje: string
  respondidoPor: string
  respondidoEn: string
}

export interface ComentarioDeRedVps {
  id: string
  sucursal: string
  plataforma: 'FACEBOOK' | 'INSTAGRAM'
  autorNombre: string
  mensaje: string
  creadoEnMeta: string
  estado: 'VISIBLE' | 'OCULTO' | 'ELIMINADO'
  respondido: boolean
  puedeResponder: boolean
  puedeOcultar: boolean
  puedeEliminar: boolean
  motivoSiNoPuede: string | null
  respuestas: ComentarioRespuestaDeRedVps[]
}

export interface ConversacionDeRedVps {
  id: string
  sucursal: string
  plataforma: 'FACEBOOK' | 'INSTAGRAM'
  participanteNombre: string
  ultimoMensajeEn: string
  puedeResponder: boolean
  motivoSiNoPuedeResponder: string | null
}

export interface MensajeDeRedVps {
  id: string
  direccion: 'ENTRANTE' | 'SALIENTE'
  mensaje: string
  creadoEnMeta: string
  enviadoPor: string | null
}

export type PrivacidadDeTikTokVps = 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'FOLLOWER_OF_CREATOR' | 'SELF_ONLY'

/** La app y la cuenta de TikTok de una sucursal, sin secretos (viven cifrados en el servidor). */
export interface CuentaDeTikTokVps {
  sucursal: string
  appCargada: boolean
  /** Sólo viene para SUPER_ADMIN, que es quien vincula. */
  clientKey: string | null
  urlDeRedireccion: string | null
  appCargadaPor: string | null
  appCargadaEn: string | null
  estado: 'SIN_VINCULAR' | 'ACTIVA' | 'TOKEN_RECHAZADO'
  nombre: string | null
  usuario: string | null
  avatarUrl: string | null
  vinculadoPor: string | null
  vinculadoEn: string | null
}

export interface AppDeTikTokParaVps {
  sucursal: string
  clientKey: string
  /** Vacío conserva el que ya estaba. */
  clientSecret: string
  urlDeRedireccion: string | null
}

export interface CreadorDeTikTokVps {
  nombre: string
  usuario: string
  avatarUrl: string | null
  opcionesDePrivacidad: PrivacidadDeTikTokVps[]
  comentariosApagados: boolean
  duoApagado: boolean
  stitchApagado: boolean
  duracionMaximaSegundos: number | null
}

export interface PedidoDeTikTokParaVps {
  sucursal?: string
  texto: string
  archivo: ArchivoParaVps
  privacidad: PrivacidadDeTikTokVps
  permitirComentarios: boolean
  permitirDuo: boolean
  permitirStitch: boolean
  contenidoPropio: boolean
  contenidoDeMarca: boolean
  programarPara?: string | null
}

export interface PublicacionDeTikTokVps {
  id: string
  sucursal: string
  estado: 'PROGRAMADA' | 'ENVIANDO' | 'PROCESANDO' | 'PUBLICADA' | 'FALLIDA'
  texto: string
  privacidad: PrivacidadDeTikTokVps
  archivoNombre: string
  url: string | null
  error: string | null
  creadoPor: string
  programadoPara: string | null
  publicadoEn: string | null
  creadoEn: string
}

function consultaDeActor(actor: ActorDeRedesVps): string {
  const parametros = new URLSearchParams({ actorNombre: actor.nombre, actorRol: actor.rol })
  if (actor.sucursal) parametros.set('actorSucursal', actor.sucursal)
  return parametros.toString()
}

/**
 * Quién pide algo de Mi link. Como en la mensajería, el token sólo dice «es una PC de la agencia»: la
 * persona viaja declarada en cada pedido, y con su rol el servidor decide si puede ver lo de otros.
 * La clave es `claveDeUsuario(usuario)`, la misma de los perfiles: es la dueña de la página.
 */
export interface ActorDeMiLinkVps {
  clave: string
  nombre: string
  rol: 'SUPER_ADMIN' | 'ADMIN' | 'EMPLEADO'
}

function consultaDeMiLink(actor: ActorDeMiLinkVps, extra: Record<string, string> = {}): string {
  return new URLSearchParams({ actorClave: actor.clave, actorNombre: actor.nombre, actorRol: actor.rol, ...extra }).toString()
}

function consultaDeFiltrosDeMiLink(actor: ActorDeMiLinkVps, filtros: FiltrosDeMiLink): string {
  return consultaDeMiLink(actor, {
    desde: filtros.desde,
    hasta: filtros.hasta,
    estado: filtros.estado,
    texto: filtros.texto,
    usuario: filtros.usuario,
  })
}

export interface PestanaParaMigrar {
  titulo: string
  oculta: boolean
  columnasOcultas?: number[]
  valores: string[][]
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms))
}

interface RespuestaHttp {
  status: number
  json: unknown
}

function mensajeDelServidor(json: unknown, porDefecto: string): string {
  if (json && typeof json === 'object' && typeof (json as { error?: unknown }).error === 'string') {
    return (json as { error: string }).error
  }
  return porDefecto
}

/**
 * Adopta las versiones que dejó una escritura NUESTRA, para que el aviso en vivo no nos despierte por
 * nuestro propio cambio y nos haga bajar la pestaña entera para no encontrar nada.
 *
 * Un servidor anterior al aviso en vivo no manda el campo: ahí no se adopta nada y vuelve el eco, que
 * es exactamente la degradación correcta —una lectura de más, no un dato perdido—.
 *
 * A propósito NO se adopta en `borrarFilas` (renumera los renglones de abajo y conviene releerlos, y
 * además pasa una vez por hora y no cada diez segundos), ni al crear pestañas o columnas.
 */
function adoptarVersionesPropias(versiones: Record<string, unknown> | undefined): void {
  if (!versiones) return
  for (const [titulo, version] of Object.entries(versiones)) {
    if (typeof version === 'number') adoptarVersionPropia(titulo, version)
  }
}

/** Un vehículo del catálogo maestro, tal como lo manda el VPS. */
export interface VehiculoDelMaestroVps {
  mtm: string
  tipo: string
  origen: string
  marca: string
  modelo: string
  version: string
  carroceria: string | null
  anios: number[]
  activo: boolean
}

export interface BajadaDelMaestroVps {
  revision: number
  edicion: string | null
  /** true = es el catálogo entero y reemplaza lo que haya; false = sólo lo que cambió. */
  completo: boolean
  vehiculos: VehiculoDelMaestroVps[]
}

/** Una cotización hecha en el Multicotizador, como la guarda el VPS. */
export interface CotizacionRegistradaVps {
  id: string
  aseguradora: string
  compania: string
  tipo: string
  /** ISO 8601. */
  hechaEn: string
  tomador: string
  vehiculo: string
  patente: string
  sumaAsegurada: number | null
  /** Cuántas coberturas devolvió la compañía, y la más barata de ellas. */
  coberturas: number
  cobertura: string
  premio: number | null
  hechaPor: string
  sucursal: string
}

export class FuenteVps implements FuenteHoja, AlmacenDeAdjuntos {
  private readonly urlBase: string
  private readonly token: string
  private readonly avisar: ((mensaje: string) => void) | null
  private servidorViejoAvisado = false

  constructor(opciones: OpcionesFuenteVps) {
    this.urlBase = opciones.urlBase.replace(/\/+$/, '')
    this.token = opciones.token
    this.avisar = opciones.avisar ?? null
    // El token viaja como Bearer: por http plano sólo contra esta misma máquina (el simulador).
    if (!/^https:/i.test(this.urlBase) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(this.urlBase)) {
      throw new ErrorDeNegocio(
        `La URL de la base del VPS tiene que ser https (o http://127.0.0.1 para pruebas locales): ${this.urlBase}`,
      )
    }
  }

  /** Para mostrar en Administración (nunca el token). */
  urlDelServidor(): string {
    return this.urlBase
  }

  /**
   * Un pedido con reintentos: 429 y 5xx y fallas de red se reintentan con espera exponencial; los 4xx
   * se traducen a mensajes de negocio. Las operaciones NO idempotentes (agregar filas, borrar filas,
   * crear pestañas, migración) sólo se reintentan ante 429: ante un corte sin respuesta pueden haberse
   * aplicado igual y repetirlas duplicaría filas o correría las que no eran.
   */
  private async pedir(
    descripcion: string,
    metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    ruta: string,
    cuerpo?: unknown,
    opciones: { reintentarSinRespuesta?: boolean } = {},
  ): Promise<unknown> {
    const reintentarSinRespuesta = opciones.reintentarSinRespuesta ?? true
    let intento = 0
    for (;;) {
      let respuesta: RespuestaHttp
      try {
        const bruta = await fetch(this.urlBase + ruta, {
          method: metodo,
          headers: {
            authorization: `Bearer ${tokenParaElServidor(this.urlBase, this.token)}`,
            ...encabezadosDelEquipo(),
            ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
          signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
        })
        let json: unknown = null
        try {
          json = await bruta.json()
        } catch (errorDeCuerpo) {
          // En una respuesta buena, un cuerpo ilegible es una conexión que se cortó a la mitad:
          // se trata como falla de red (con su régimen de reintentos), nunca como éxito con null.
          if (bruta.ok) {
            const corte = new Error(
              `La respuesta del VPS se cortó a la mitad (${descripcion}): ${errorDeCuerpo instanceof Error ? errorDeCuerpo.message : errorDeCuerpo}`,
            )
            ;(corte as Error & { code?: string }).code = 'ECONNRESET'
            throw corte
          }
          json = null
        }
        respuesta = { status: bruta.status, json }
      } catch (error) {
        // Falla de red o timeout: se propaga tal cual (con su `code`/`cause`) para que el motor
        // la reconozca como «sin conexión» y la cola espere sin quemar reintentos.
        intento++
        if (reintentarSinRespuesta && intento < MAXIMO_INTENTOS) {
          await esperar(600 * 2 ** intento)
          continue
        }
        throw error
      }

      if (respuesta.status >= 200 && respuesta.status < 300) return respuesta.json

      // El 503 del puente es un error de configuración del servidor (falta DMG_SYNC_TOKEN):
      // reintentarlo no lo arregla y demora el mensaje que sí explica qué hacer.
      if (respuesta.status === 503) throw this.traducirError(respuesta, descripcion)

      intento++
      const transitorio = respuesta.status === 429 || (reintentarSinRespuesta && respuesta.status >= 500)
      if (transitorio && intento < MAXIMO_INTENTOS) {
        await esperar(respuesta.status === 429 ? Math.min(60_000, 5_000 * 2 ** (intento - 1)) : 600 * 2 ** intento)
        continue
      }
      throw this.traducirError(respuesta, descripcion)
    }
  }

  private traducirError(respuesta: RespuestaHttp, descripcion: string): Error {
    const detalle = mensajeDelServidor(respuesta.json, `error ${respuesta.status}`)
    // La cuenta por persona (18.2): no es el token del programa lo que está mal, es la sesión de quien
    // ingresó (venció, lo desactivaron, le cambiaron la contraseña) o que el servidor ya pide una. El
    // servidor lo dice con su texto; y si la que se cayó es la sesión, se avisa para que se cierre acá.
    const codigo = respuesta.json && typeof respuesta.json === 'object' ? (respuesta.json as { codigo?: unknown }).codigo : null
    if (respuesta.status === 401 && (codigo === 'sesion_vencida' || codigo === 'sesion_requerida')) {
      if (codigo === 'sesion_vencida') avisarQueLaSesionSeRechazo()
      return new ErrorDelServidorVps(detalle, 401, detalle)
    }
    if (respuesta.status === 401) {
      return new ErrorDelServidorVps(
        'El servidor del VPS rechazó el token de DM Gestión. El token del programa y el DMG_SYNC_TOKEN del servidor tienen que ser el mismo: actualizá la aplicación o corregí el .env del VPS.',
        401,
        detalle,
      )
    }
    if (respuesta.status === 503) return new ErrorDelServidorVps(detalle, 503, detalle)
    // Autorizaciones de IP: el servidor no atiende a esta computadora. El mensaje del servidor ya dice qué
    // hacer (y con qué IP la vio), así que va tal cual, sin el «rechazó la operación (…)».
    if (respuesta.status === 403 && esRechazoDeEquipo(respuesta.json)) return new ErrorDelServidorVps(detalle, 403, detalle)
    // La licencia de la agencia venció (o no hay): el texto del servidor dice cuál es el problema.
    if (respuesta.status === 403 && codigo === 'licencia_vencida') return new ErrorDelServidorVps(detalle, 403, detalle)
    if (respuesta.status === 400 && codigo === 'licencia_rechazada') return new ErrorDelServidorVps(detalle, 400, detalle)
    if (respuesta.status === 409) return new ErrorDelServidorVps(detalle, 409, detalle)
    if (respuesta.status >= 400 && respuesta.status < 500) {
      return new ErrorDelServidorVps(`El servidor del VPS rechazó la operación (${descripcion}): ${detalle}`, respuesta.status, detalle)
    }
    // Un 5xx no es de negocio (el servidor se cayó, no dijo que no), pero el código viaja igual.
    const error = new Error(`Error ${respuesta.status} del VPS al ${descripcion}: ${detalle}`)
    ;(error as Error & { status?: number }).status = respuesta.status
    return error
  }

  /**
   * Un pedido con cuerpo o respuesta CRUDOS (los archivos adjuntos): sin JSON, sin reintentos
   * automáticos (quien llama decide, porque un PUT de 40 MB que se cortó a la mitad no se repite
   * cada 600 ms). Los 4xx se traducen a mensajes de negocio, como en `pedir`.
   */
  private async pedirCrudo(
    descripcion: string,
    metodo: 'GET' | 'PUT' | 'DELETE',
    ruta: string,
    opciones: { cuerpo?: Buffer; encabezados?: Record<string, string> } = {},
  ): Promise<{ status: number; encabezados: Headers; cuerpo: Buffer }> {
    const bruta = await fetch(this.urlBase + ruta, {
      method: metodo,
      headers: {
        authorization: `Bearer ${tokenParaElServidor(this.urlBase, this.token)}`,
        ...encabezadosDelEquipo(),
        ...(opciones.cuerpo ? { 'content-type': 'application/octet-stream' } : {}),
        ...(opciones.encabezados ?? {}),
      },
      body: opciones.cuerpo ? new Uint8Array(opciones.cuerpo) : undefined,
      // Un archivo grande por una conexión lenta: diez minutos, no noventa segundos. También para el
      // GET (12.7): hasta la 12.6 la bajada de un PDF grande se cortaba a los 90 s con un TimeoutError
      // que llegaba a la pantalla como «error inesperado». El DELETE va con el tope común.
      signal: AbortSignal.timeout(metodo === 'DELETE' ? TIEMPO_MAXIMO_MS : TIEMPO_MAXIMO_DE_ARCHIVO_MS),
    })
    // El cuerpo entero (los bytes del archivo) también corre contra el mismo reloj: un timeout a la
    // mitad de la descarga sale por acá con el mismo nombre (`TimeoutError`).
    const cuerpo = Buffer.from(await bruta.arrayBuffer())
    if (bruta.status >= 200 && bruta.status < 300) return { status: bruta.status, encabezados: bruta.headers, cuerpo }
    let json: unknown = null
    try {
      json = JSON.parse(cuerpo.toString('utf8'))
    } catch {
      json = null
    }
    throw this.traducirError({ status: bruta.status, json }, descripcion)
  }

  // --- AlmacenDeAdjuntos (12.6) ---------------------------------------------

  async subirAdjunto(ficha: FichaParaElAlmacen, contenido: Buffer): Promise<{ yaEstaba: boolean }> {
    const respuesta = await this.pedirCrudo(`subir el adjunto «${ficha.nombre}»`, 'PUT', `/api/dmg/adjuntos/${encodeURIComponent(ficha.id)}`, {
      cuerpo: contenido,
      encabezados: {
        'x-dmg-nombre': encodeURIComponent(ficha.nombre),
        'x-dmg-tipo': ficha.tipo,
        'x-dmg-grupo': ficha.grupo,
        'x-dmg-sha256': ficha.sha256,
        ...(ficha.subidoPor ? { 'x-dmg-subido-por': encodeURIComponent(ficha.subidoPor) } : {}),
      },
    })
    let json: { yaEstaba?: boolean } = {}
    try {
      json = JSON.parse(respuesta.cuerpo.toString('utf8')) as { yaEstaba?: boolean }
    } catch {
      json = {}
    }
    return { yaEstaba: json.yaEstaba === true }
  }

  async bajarAdjunto(id: string): Promise<ArchivoBajado> {
    const respuesta = await this.pedirCrudo('bajar el adjunto', 'GET', `/api/dmg/adjuntos/${encodeURIComponent(id)}`)
    const nombreCrudo = respuesta.encabezados.get('x-dmg-nombre') ?? ''
    let nombre = 'adjunto'
    try {
      nombre = decodeURIComponent(nombreCrudo) || 'adjunto'
    } catch {
      nombre = nombreCrudo || 'adjunto'
    }
    return {
      contenido: respuesta.cuerpo,
      nombre,
      tipo: respuesta.encabezados.get('content-type') ?? 'application/octet-stream',
      sha256: respuesta.encabezados.get('x-dmg-sha256'),
    }
  }

  async borrarAdjunto(id: string): Promise<void> {
    await this.pedirCrudo('borrar el adjunto', 'DELETE', `/api/dmg/adjuntos/${encodeURIComponent(id)}`)
  }

  /** Todo lo que el servidor tiene guardado (de a 5.000 como mucho, que es lo que devuelve). */
  async listarAdjuntos(): Promise<{ fichas: FichaEnElAlmacen[]; completa: boolean }> {
    const datos = (await this.pedir('listar los adjuntos del servidor', 'GET', '/api/dmg/adjuntos', undefined, {
      reintentarSinRespuesta: false,
    })) as { adjuntos?: Array<{ id?: unknown; tamano?: unknown; sha256?: unknown }> } | null
    const lista = Array.isArray(datos?.adjuntos) ? datos!.adjuntos! : []
    const fichas: FichaEnElAlmacen[] = lista
      .filter((ficha) => typeof ficha?.id === 'string')
      .map((ficha) => ({
        id: String(ficha.id),
        tamano: Number(ficha.tamano) || 0,
        sha256: typeof ficha.sha256 === 'string' ? ficha.sha256.toLowerCase() : null,
      }))
    return { fichas, completa: fichas.length < 5000 }
  }

  // --- FuenteHoja -----------------------------------------------------------

  async estructura(): Promise<EstructuraHoja> {
    const datos = (await this.pedir('leer la estructura de la base', 'GET', '/api/dmg/estructura')) as {
      titulo: string
      pestanas: Array<PestanaDeHoja & { columnasOcultas?: number[] }>
    }
    return {
      hojaId: 'vps',
      titulo: datos.titulo,
      pestanas: datos.pestanas.map((pestana) => ({
        sheetId: pestana.sheetId,
        titulo: pestana.titulo,
        indice: pestana.indice,
        filas: pestana.filas,
        columnas: pestana.columnas,
        oculta: pestana.oculta,
      })),
    }
  }

  async leerValores(titulo: string): Promise<string[][]> {
    const lecturas = await this.leerVarias([titulo])
    return lecturas[0]?.valores ?? []
  }

  async leerPrimerasFilas(titulo: string, cantidad: number): Promise<string[][]> {
    const lecturas = await this.leerVarias([titulo], cantidad)
    return lecturas[0]?.valores ?? []
  }

  async leerVarias(titulos: string[], hastaFila?: number): Promise<LecturaDePestana[]> {
    if (titulos.length === 0) return []
    const datos = (await this.pedir('leer la base', 'POST', '/api/dmg/leer', {
      titulos,
      ...(hastaFila ? { hastaFila } : {}),
    })) as { pestanas: LecturaDePestana[] }
    const porTitulo = new Map(datos.pestanas.map((lectura) => [lectura.titulo, lectura.valores]))
    // Coerción defensiva a texto, igual que la fuente de Google: todo el pipeline asume strings.
    return titulos.map((titulo) => ({
      titulo,
      valores: (porTitulo.get(titulo) ?? []).map((fila) =>
        Array.isArray(fila) ? fila.map((celda) => (celda === null || celda === undefined ? '' : String(celda))) : [],
      ),
    }))
  }

  /**
   * Un servidor anterior a la 12.6 no contesta `noEncontradas`/`saltadas`: escribe por posición, como
   * siempre. La app sigue andando (los campos viejos van en cada pedido), pero se avisa una vez.
   */
  private comprobarServidorAlDia(contesta: boolean, hacianFaltaIds: boolean): void {
    if (contesta || !hacianFaltaIds || this.servidorViejoAvisado) return
    this.servidorViejoAvisado = true
    this.avisar?.(
      'El servidor del VPS es anterior a la 12.6 y todavía escribe por número de renglón. Funciona, pero dos computadoras ' +
        'sincronizando a la vez pueden pisarse: conviene actualizar el servidor.',
    )
  }

  async escribirCeldas(celdas: CeldaAEscribir[], columnaIdPorTitulo: Record<string, number> = {}): Promise<ResultadoDeCeldas> {
    if (celdas.length === 0) return { noEncontradas: [] }
    const datos = (await this.pedir('escribir celdas', 'POST', '/api/dmg/celdas', { celdas, columnaId: columnaIdPorTitulo })) as {
      escritas?: number
      noEncontradas?: Array<{ titulo?: unknown; id?: unknown }>
      rechazadas?: Array<{ titulo?: unknown; id?: unknown; columna?: unknown; actual?: unknown }>
      versiones?: Record<string, unknown>
    } | null
    adoptarVersionesPropias(datos?.versiones)
    const contesta = Array.isArray(datos?.noEncontradas)
    this.comprobarServidorAlDia(contesta, celdas.some((celda) => Boolean(celda.id)))
    return {
      noEncontradas: contesta
        ? datos!.noEncontradas!.map((fila) => ({ titulo: String(fila.titulo ?? ''), id: String(fila.id ?? '') }))
        : [],
      // 14.0: las celdas que el servidor no escribió porque la base tenía otro valor que el `previo`
      // que viajó con ellas. Un servidor anterior no manda la clave y quedan en `undefined`, que es
      // «este servidor no rechaza nada»: ahí la escritura se comporta como hasta la 13.x.
      rechazadas: Array.isArray(datos?.rechazadas)
        ? datos!.rechazadas!.map((fila) => ({
            titulo: String(fila.titulo ?? ''),
            id: String(fila.id ?? ''),
            columna: Number(fila.columna ?? -1),
            actual: String(fila.actual ?? ''),
          }))
        : undefined,
    }
  }

  async agregarFilas(titulo: string, filas: string[][]): Promise<ResultadoDeAgregado> {
    if (filas.length === 0) return { primeraFila: 0, numeros: [] }
    const datos = (await this.pedir('agregar filas', 'POST', '/api/dmg/filas/agregar', { titulo, filas }, {
      reintentarSinRespuesta: false,
    })) as { primeraFila: number; numeros?: Array<number | null>; version?: unknown }
    adoptarVersionPropia(titulo, typeof datos.version === 'number' ? datos.version : null)
    const primeraFila = Number(datos.primeraFila) || 0
    // Un servidor viejo no dice en qué renglón quedó cada una: se supone «primeraFila + i», como antes.
    const numeros = Array.isArray(datos.numeros)
      ? filas.map((_, indice) => (Number.isInteger(datos.numeros![indice]) ? Number(datos.numeros![indice]) : null))
      : filas.map((_, indice) => (primeraFila > 0 ? primeraFila + indice : null))
    return { primeraFila, numeros }
  }

  async borrarFilas(sheetId: number, filas: Array<number | FilaABorrar>, columnaId: number | null = null): Promise<ResultadoDeBorrado> {
    if (filas.length === 0) return { noEncontradas: [] }
    // Los dos campos viajan juntos: `filas` (números) para un servidor viejo, `objetivos` (número + _ID)
    // para el de la 12.6, que los resuelve contra la pestaña tal como está en ese momento y con eso
    // ignora `filas`. Un renglón sin _ID va con id '' y el servidor lo borra por posición.
    const objetivos = filas.map((fila) => (typeof fila === 'number' ? { numero: fila, id: '' } : { numero: fila.numero, id: fila.id ?? '' }))
    const datos = (await this.pedir(
      'borrar filas',
      'POST',
      '/api/dmg/filas/borrar',
      { sheetId, filas: numerosDeFilas(filas), objetivos, columnaId },
      { reintentarSinRespuesta: false },
    )) as { borradas?: number; noEncontradas?: unknown[] } | null
    const contesta = Array.isArray(datos?.noEncontradas)
    this.comprobarServidorAlDia(contesta, objetivos.some((objetivo) => objetivo.id !== ''))
    return { noEncontradas: contesta ? datos!.noEncontradas!.map(String) : [] }
  }

  async crearPestana(titulo: string, encabezados: string[]): Promise<PestanaDeHoja> {
    return (await this.pedir('crear la pestaña', 'POST', '/api/dmg/pestanas', { titulo, encabezados }, {
      reintentarSinRespuesta: false,
    })) as PestanaDeHoja
  }

  async asegurarColumnas(sheetId: number, cantidad: number): Promise<void> {
    await this.pedir('agrandar la grilla', 'POST', '/api/dmg/columnas/asegurar', { sheetId, cantidad })
  }

  async escribirTramos(titulo: string, indiceColumna: number, tramos: TramoDeColumna[]): Promise<ResultadoDeTramos> {
    if (tramos.length === 0) return { saltadas: [] }
    const datos = (await this.pedir('escribir la columna _ID', 'POST', '/api/dmg/tramos', { titulo, indiceColumna, tramos })) as {
      escritas?: number
      saltadas?: unknown[]
      version?: unknown
    } | null
    adoptarVersionPropia(titulo, typeof datos?.version === 'number' ? datos.version : null)
    const contesta = Array.isArray(datos?.saltadas)
    this.comprobarServidorAlDia(contesta, tramos.some((tramo) => Array.isArray(tramo.previos)))
    return { saltadas: contesta ? datos!.saltadas!.map(Number).filter(Number.isInteger) : [] }
  }

  async ocultarColumna(sheetId: number, indiceColumna: number): Promise<void> {
    await this.pedir('ocultar la columna _ID', 'POST', '/api/dmg/columnas/ocultar', { sheetId, indiceColumna })
  }

  // --- Estado y migración inicial (fuera de FuenteHoja) ---------------------

  async estadoBase(): Promise<EstadoBaseVps> {
    return (await this.pedir('consultar el estado de la base', 'GET', '/api/dmg/estado')) as EstadoBaseVps
  }

  async migracionComenzar(): Promise<void> {
    await this.pedir('comenzar la migración', 'POST', '/api/dmg/inicializar/comenzar', {}, { reintentarSinRespuesta: false })
  }

  async migracionCargarPestana(pestana: PestanaParaMigrar): Promise<void> {
    await this.pedir(`migrar la pestaña «${pestana.titulo}»`, 'POST', '/api/dmg/inicializar/pestana', { pestana }, {
      reintentarSinRespuesta: false,
    })
  }

  async migracionConfirmar(): Promise<{ pestanas: number; filas: number }> {
    const datos = (await this.pedir('confirmar la migración', 'POST', '/api/dmg/inicializar/confirmar', {}, {
      reintentarSinRespuesta: false,
    })) as { pestanas: number; filas: number }
    return datos
  }

  // --- Ajustes compartidos --------------------------------------------------
  //
  // Credenciales que el superadministrador carga UNA vez y todas las computadoras adoptan. El
  // servidor las guarda cifradas; acá viajan en claro por el mismo canal https y con el mismo token
  // que ya lleva el GENERAL DE CLIENTES entero.

  //
  // Las dos lecturas van SIN reintentos: son consultas de estado que dibujan una pantalla o corren al
  // arrancar, y esperar cuatro reintentos con espera exponencial contra un servidor caído sería dejar
  // colgada la pantalla medio minuto para terminar diciendo lo mismo.

  async leerAjuste(clave: string): Promise<AjusteVps | null> {
    const datos = (await this.pedir(
      `leer el ajuste «${clave}»`,
      'GET',
      `/api/dmg/ajustes/${encodeURIComponent(clave)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { ajuste: AjusteVps | null }
    return datos?.ajuste ?? null
  }

  /** La ficha sin el secreto: alcanza para saber si esta computadora está al día. */
  async estadoAjuste(clave: string): Promise<FichaDeAjusteVps | null> {
    const datos = (await this.pedir(
      `consultar el ajuste «${clave}»`,
      'GET',
      `/api/dmg/ajustes/${encodeURIComponent(clave)}/estado`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { ajuste: FichaDeAjusteVps | null }
    return datos?.ajuste ?? null
  }

  async guardarAjuste(clave: string, valor: unknown, actualizadoPor: string | null): Promise<FichaDeAjusteVps> {
    const datos = (await this.pedir(
      `guardar el ajuste «${clave}»`,
      'POST',
      `/api/dmg/ajustes/${encodeURIComponent(clave)}`,
      { valor, actualizadoPor },
      // Guardar es idempotente: es un upsert por clave, así que repetirlo tras un corte sin
      // respuesta deja exactamente lo mismo y conviene reintentarlo.
      { reintentarSinRespuesta: true },
    )) as { ajuste: FichaDeAjusteVps }
    return datos.ajuste
  }

  async borrarAjuste(clave: string): Promise<void> {
    await this.pedir(`borrar el ajuste «${clave}»`, 'POST', `/api/dmg/ajustes/${encodeURIComponent(clave)}/borrar`, {})
  }

  // --- Registro de cotizaciones del Multicotizador ---------------------------
  //
  // Cada computadora anota lo que cotiza y todas leen lo mismo (ver registroDeCotizaciones.ts).

  /** Idempotente: el id lo pone esta computadora, repetirlo no duplica. */
  async registrarCotizaciones(cotizaciones: CotizacionRegistradaVps[]): Promise<void> {
    await this.pedir('registrar las cotizaciones', 'POST', '/api/dmg/cotizaciones', { cotizaciones }, { reintentarSinRespuesta: false })
  }

  /** Las cotizaciones hechas entre dos instantes ISO, de todas las computadoras. */
  async listarCotizaciones(desde: string, hasta: string): Promise<CotizacionRegistradaVps[]> {
    const datos = (await this.pedir(
      'leer las cotizaciones registradas',
      'GET',
      `/api/dmg/cotizaciones?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { cotizaciones?: CotizacionRegistradaVps[] }
    return Array.isArray(datos?.cotizaciones) ? datos.cotizaciones : []
  }

  // --- Registro de lo que se habla con la IA ----------------------------------
  //
  // Cada computadora anota lo suyo y sube lo pendiente; el superadministrador lo lee de todas (ver registroDeIa.ts).

  /** Idempotente: el id lo pone esta computadora, repetirlo no duplica. */
  async registrarEntradasDeIa(entradas: EntradaDelRegistroDeIa[]): Promise<void> {
    await this.pedir('registrar lo que se habló con la IA', 'POST', '/api/dmg/ia/registro', { entradas }, { reintentarSinRespuesta: false })
  }

  async leerRegistroDeIa(
    actorRol: string,
    filtros: { usuario?: string; texto?: string; desde?: string; hasta?: string; tipo?: string; pagina: number; porPagina: number },
  ): Promise<{ renglones: EntradaDelRegistroDeIa[]; total: number; pagina: number; porPagina: number; personas: Array<{ clave: string; nombre: string }> }> {
    const parametros = new URLSearchParams({ actorRol, pagina: String(filtros.pagina), porPagina: String(filtros.porPagina) })
    for (const campo of ['usuario', 'texto', 'desde', 'hasta', 'tipo'] as const) {
      const valor = filtros[campo]
      if (valor) parametros.set(campo, valor)
    }
    const datos = (await this.pedir('leer el registro de la IA', 'GET', `/api/dmg/ia/log?${parametros.toString()}`, undefined, {
      reintentarSinRespuesta: false,
    })) as { renglones?: EntradaDelRegistroDeIa[]; total?: number; pagina?: number; porPagina?: number; personas?: Array<{ clave: string; nombre: string }> } | null
    return {
      renglones: Array.isArray(datos?.renglones) ? datos.renglones : [],
      total: datos?.total ?? 0,
      pagina: datos?.pagina ?? filtros.pagina,
      porPagina: datos?.porPagina ?? filtros.porPagina,
      personas: Array.isArray(datos?.personas) ? datos.personas : [],
    }
  }

  // --- Catálogo maestro de vehículos -----------------------------------------
  //
  // El VPS arma el catálogo con las APIs de todas las aseguradoras cargadas (hoy Galeno); acá sólo se
  // baja. `desde` es la revisión que ya tiene esta computadora: el servidor devuelve lo que cambió
  // después (o todo, con 0).

  async leerMaestroDeVehiculos(desde: number): Promise<BajadaDelMaestroVps> {
    const datos = (await this.pedir(
      'bajar el catálogo de vehículos',
      'GET',
      `/api/dmg/vehiculos/maestro?desde=${Math.max(0, Math.trunc(desde))}`,
    )) as BajadaDelMaestroVps | null
    if (!datos || typeof datos.revision !== 'number' || !Array.isArray(datos.vehiculos)) {
      throw new ErrorDeNegocio('El VPS devolvió el catálogo de vehículos con una forma inesperada. ¿Está actualizado el servidor?')
    }
    return datos
  }

  async importacionesDeVehiculos(): Promise<{ enCurso: boolean; progreso: unknown; importaciones: unknown[] }> {
    const datos = (await this.pedir('leer el log del catálogo de vehículos', 'GET', '/api/dmg/vehiculos/importaciones', undefined, {
      reintentarSinRespuesta: false,
    })) as { enCurso?: unknown; progreso?: unknown; importaciones?: unknown } | null
    return {
      enCurso: datos?.enCurso === true,
      progreso: datos?.progreso ?? null,
      importaciones: Array.isArray(datos?.importaciones) ? datos.importaciones : [],
    }
  }

  /**
   * Le pide al VPS que lea ya las APIs de las aseguradoras. No espera a que termine (son miles de
   * pedidos): el servidor contesta en el acto y el avance se sigue con `importacionesDeVehiculos`.
   * `iniciada: false` = ya había una lectura en curso, y es ésa la que hay que esperar.
   */
  async importarVehiculos(forzar: boolean): Promise<{ iniciada: boolean }> {
    const datos = (await this.pedir('pedir la lectura de las APIs de las aseguradoras', 'POST', '/api/dmg/vehiculos/importar', { forzar }, {
      reintentarSinRespuesta: false,
    })) as { iniciada?: unknown } | null
    return { iniciada: datos?.iniciada === true }
  }

  // --- Galeno Seguros --------------------------------------------------------
  //
  // La sincronización con el portal de Galeno corre en el SERVIDOR (está siempre encendido y tiene una
  // sola credencial); esta computadora sólo baja lo que cambió y lo aplica a la cartera por el camino
  // de siempre (`crearPoliza`), que es donde viven las reglas de la agencia.
  //
  // `resolverNovedadDeGaleno` es lo que impide el alta doble: el servidor es el único que ve las cinco
  // computadoras a la vez, así que es él quien decide quién se quedó con cada novedad.

  async estadoDeGaleno(): Promise<EstadoDeGalenoVps> {
    return (await this.pedir('consultar el estado de Galeno', 'GET', '/api/dmg/galeno/estado', undefined, {
      // Dibuja una pantalla: esperar cuatro reintentos con espera exponencial contra un servidor caído
      // sería dejarla colgada medio minuto para terminar diciendo lo mismo.
      reintentarSinRespuesta: false,
    })) as EstadoDeGalenoVps
  }

  async pendientesDeGaleno(limite = 500): Promise<NovedadDeGalenoVps[]> {
    const datos = (await this.pedir(
      'bajar las novedades de Galeno',
      'GET',
      `/api/dmg/galeno/pendientes?limite=${encodeURIComponent(String(limite))}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { novedades: NovedadDeGalenoVps[] }
    return datos?.novedades ?? []
  }

  /**
   * «Esta novedad ya está resuelta.» NO se reintenta sin respuesta a propósito: si el servidor la
   * marcó y la respuesta se perdió en el camino, el reintento vuelve con 409 —correcto pero
   * confuso—, y la próxima bajada ya no la va a traer. Un reintento no arregla nada acá.
   */
  async resolverNovedadDeGaleno(datos: {
    id: number
    resultado: 'APLICADA' | 'DESCARTADA' | 'ERROR'
    por: string | null
    motivo?: string | null
    polizaDmgId?: string | null
  }): Promise<void> {
    await this.pedir('marcar la novedad de Galeno', 'POST', '/api/dmg/galeno/aplicar', datos, {
      reintentarSinRespuesta: false,
    })
  }

  async forzarPasadaDeGaleno(): Promise<ResumenDePasadaVps> {
    return (await this.pedir('sincronizar con Galeno', 'POST', '/api/dmg/galeno/pasada', {}, {
      reintentarSinRespuesta: false,
    })) as ResumenDePasadaVps
  }

  async probarGaleno(): Promise<PruebaDeGalenoVps> {
    return (await this.pedir('probar la conexión con Galeno', 'POST', '/api/dmg/galeno/probar', {}, {
      reintentarSinRespuesta: false,
    })) as PruebaDeGalenoVps
  }

  // --- Respaldos del estado de la base ---------------------------------------
  //
  // Los hace y los guarda el SERVIDOR, no esta computadora: la copia .xlsx de %APPDATA% depende de que
  // alguien abra el programa después de las 20:00, y encima queda en la máquina de la que justamente
  // hay que tener copia. Acá sólo se los mira y, si hace falta, se pide rebobinar.

  async respaldos(cuantos = 3): Promise<RespaldoVps[]> {
    const datos = (await this.pedir(
      'listar los respaldos del servidor',
      'GET',
      `/api/dmg/respaldos?cuantos=${encodeURIComponent(String(cuantos))}`,
      undefined,
      // Dibuja una pantalla: si el servidor no está, se dice y listo, no se la deja cargando medio
      // minuto mientras reintenta.
      { reintentarSinRespuesta: false },
    )) as { respaldos: RespaldoVps[] }
    return datos?.respaldos ?? []
  }

  async crearRespaldo(hechoPor: string | null): Promise<{ respaldo: RespaldoVps; yaEstaba: boolean }> {
    return (await this.pedir(
      'guardar el respaldo en el servidor',
      'POST',
      '/api/dmg/respaldos',
      { hechoPor },
      // Es idempotente por día: repetirlo tras un corte sin respuesta deja exactamente lo mismo.
      { reintentarSinRespuesta: true },
    )) as { respaldo: RespaldoVps; yaEstaba: boolean }
  }

  /**
   * Rebobina la base del servidor a ese respaldo. NUNCA se reintenta solo: pisa el GENERAL DE CLIENTES
   * de la agencia entera, y repetirlo por las dudas después de un corte es exactamente lo que no hay
   * que hacer. Si no vuelve respuesta, lo correcto es mirar cómo quedó y decidir a mano.
   */
  async restaurarRespaldo(id: number, hechoPor: string | null): Promise<ResumenDeRestauracionVps> {
    return (await this.pedir(
      'restaurar el respaldo',
      'POST',
      `/api/dmg/respaldos/${encodeURIComponent(String(id))}/restaurar`,
      { hechoPor },
      { reintentarSinRespuesta: false },
    )) as ResumenDeRestauracionVps
  }

  // --- Redes sociales por sucursal -------------------------------------------
  //
  // El token de la Página vive cifrado en el servidor: esta computadora nunca lo ve ni lo vuelve a
  // mandar. Lo único que sale de acá, una sola vez, es el token recién elegido en el login de
  // Facebook (ver `redesVincular`); de ahí en más el servidor es quien habla con Meta.

  async redesCuentas(actor: ActorDeRedesVps): Promise<CuentaDeRedesVps[]> {
    const datos = (await this.pedir(
      'listar las cuentas de redes sociales',
      'GET',
      `/api/dmg/redes/cuentas?${consultaDeActor(actor)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { cuentas: CuentaDeRedesVps[] }
    return datos?.cuentas ?? []
  }

  async redesVincular(actor: ActorDeRedesVps, datos: DatosDeVinculoParaVps): Promise<CuentaDeRedesVps> {
    const respuesta = (await this.pedir(
      'vincular la cuenta de redes sociales',
      'POST',
      '/api/dmg/redes/cuentas',
      { actor, ...datos },
      { reintentarSinRespuesta: false },
    )) as { cuenta: CuentaDeRedesVps }
    return respuesta.cuenta
  }

  async redesDesvincular(actor: ActorDeRedesVps, sucursal: string): Promise<void> {
    await this.pedir(
      'desvincular la cuenta de redes sociales',
      'POST',
      `/api/dmg/redes/cuentas/${encodeURIComponent(sucursal)}/desvincular`,
      { actor },
      { reintentarSinRespuesta: false },
    )
  }

  /**
   * Publicar sube una foto: puede tardar. Va SIN reintentos automáticos a propósito — repetir un
   * pedido que sí llegó a publicarse pero se cortó en la respuesta duplicaría la publicación, y eso
   * es peor que pedirle a la persona que apriete «Publicar» de nuevo si hace falta.
   */
  async redesPublicar(actor: ActorDeRedesVps, pedido: PedidoDePublicacionParaVps): Promise<PublicacionDeRedVps> {
    const respuesta = (await this.pedir(
      'publicar en redes sociales',
      'POST',
      '/api/dmg/redes/publicaciones',
      { actor, ...pedido },
      { reintentarSinRespuesta: false },
    )) as { publicacion: PublicacionDeRedVps }
    return respuesta.publicacion
  }

  async redesPublicaciones(actor: ActorDeRedesVps, sucursal?: string): Promise<PublicacionDeRedVps[]> {
    const parametros = new URLSearchParams(consultaDeActor(actor))
    if (sucursal) parametros.set('sucursal', sucursal)
    const datos = (await this.pedir(
      'listar publicaciones de redes sociales',
      'GET',
      `/api/dmg/redes/publicaciones?${parametros}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { publicaciones: PublicacionDeRedVps[] }
    return datos?.publicaciones ?? []
  }

  /** Cuántas publicaciones más admite Instagram hoy en la cuenta de esa sucursal; null si no se pudo averiguar. */
  async redesCuotaInstagram(actor: ActorDeRedesVps, sucursal?: string): Promise<number | null> {
    const parametros = new URLSearchParams(consultaDeActor(actor))
    const objetivo = sucursal ?? actor.sucursal ?? ''
    const datos = (await this.pedir(
      'consultar la cuota de Instagram',
      'GET',
      `/api/dmg/redes/cuentas/${encodeURIComponent(objetivo)}/cuota-instagram?${parametros}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { cuota: number | null }
    return datos?.cuota ?? null
  }

  // --- Comentarios -----------------------------------------------------------
  //
  // La bandeja se lee de lo que ya juntó el webhook del servidor, no de una llamada a Meta en cada
  // pedido: por eso `redesComentarios` es liviano y se puede llamar seguido.

  async redesComentarios(actor: ActorDeRedesVps, sucursal?: string, soloSinResponder?: boolean): Promise<ComentarioDeRedVps[]> {
    const parametros = new URLSearchParams(consultaDeActor(actor))
    if (sucursal) parametros.set('sucursal', sucursal)
    if (soloSinResponder) parametros.set('soloSinResponder', '1')
    const datos = (await this.pedir(
      'listar los comentarios',
      'GET',
      `/api/dmg/redes/comentarios?${parametros}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { comentarios: ComentarioDeRedVps[] }
    return datos?.comentarios ?? []
  }

  async redesComentarioResponder(actor: ActorDeRedesVps, comentarioId: string, mensaje: string): Promise<ComentarioDeRedVps> {
    const respuesta = (await this.pedir(
      'responder el comentario',
      'POST',
      `/api/dmg/redes/comentarios/${encodeURIComponent(comentarioId)}/responder`,
      { actor, mensaje },
      { reintentarSinRespuesta: false },
    )) as { comentario: ComentarioDeRedVps }
    return respuesta.comentario
  }

  async redesComentarioOcultar(actor: ActorDeRedesVps, comentarioId: string, ocultar: boolean): Promise<ComentarioDeRedVps> {
    const accion = ocultar ? 'ocultar' : 'mostrar'
    const respuesta = (await this.pedir(
      `${accion} el comentario`,
      'POST',
      `/api/dmg/redes/comentarios/${encodeURIComponent(comentarioId)}/${accion}`,
      { actor },
      { reintentarSinRespuesta: false },
    )) as { comentario: ComentarioDeRedVps }
    return respuesta.comentario
  }

  async redesComentarioEliminar(actor: ActorDeRedesVps, comentarioId: string): Promise<void> {
    await this.pedir(
      'eliminar el comentario',
      'POST',
      `/api/dmg/redes/comentarios/${encodeURIComponent(comentarioId)}/eliminar`,
      { actor },
      { reintentarSinRespuesta: false },
    )
  }

  // --- Mensajes privados -------------------------------------------------------

  async redesConversaciones(actor: ActorDeRedesVps, sucursal?: string): Promise<ConversacionDeRedVps[]> {
    const parametros = new URLSearchParams(consultaDeActor(actor))
    if (sucursal) parametros.set('sucursal', sucursal)
    const datos = (await this.pedir(
      'listar las conversaciones',
      'GET',
      `/api/dmg/redes/conversaciones?${parametros}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { conversaciones: ConversacionDeRedVps[] }
    return datos?.conversaciones ?? []
  }

  async redesConversacionMensajes(actor: ActorDeRedesVps, conversacionId: string): Promise<MensajeDeRedVps[]> {
    const datos = (await this.pedir(
      'leer los mensajes de la conversación',
      'GET',
      `/api/dmg/redes/conversaciones/${encodeURIComponent(conversacionId)}/mensajes?${consultaDeActor(actor)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { mensajes: MensajeDeRedVps[] }
    return datos?.mensajes ?? []
  }

  async redesConversacionResponder(actor: ActorDeRedesVps, conversacionId: string, mensaje: string): Promise<MensajeDeRedVps> {
    const respuesta = (await this.pedir(
      'responder el mensaje',
      'POST',
      `/api/dmg/redes/conversaciones/${encodeURIComponent(conversacionId)}/responder`,
      { actor, mensaje },
      { reintentarSinRespuesta: false },
    )) as { mensaje: MensajeDeRedVps }
    return respuesta.mensaje
  }

  // --- TikTok por sucursal -----------------------------------------------------
  //
  // Igual que Facebook e Instagram: la app (Client Key y Client Secret) y los tokens de cada sucursal
  // viven cifrados en el servidor, que es quien le habla a TikTok. De acá sale el secreto una sola
  // vez, al cargar la app, y el código del ingreso de TikTok, al vincular.

  async tiktokCuentas(actor: ActorDeRedesVps): Promise<CuentaDeTikTokVps[]> {
    const datos = (await this.pedir(
      'listar las cuentas de TikTok',
      'GET',
      `/api/dmg/redes/tiktok/cuentas?${consultaDeActor(actor)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { cuentas: CuentaDeTikTokVps[] }
    return datos?.cuentas ?? []
  }

  async tiktokGuardarApp(actor: ActorDeRedesVps, app: AppDeTikTokParaVps): Promise<CuentaDeTikTokVps> {
    const respuesta = (await this.pedir(
      'guardar la app de TikTok',
      'POST',
      '/api/dmg/redes/tiktok/apps',
      { actor, ...app },
      { reintentarSinRespuesta: false },
    )) as { cuenta: CuentaDeTikTokVps }
    return respuesta.cuenta
  }

  async tiktokBorrarApp(actor: ActorDeRedesVps, sucursal: string): Promise<void> {
    await this.pedir(
      'sacar la app de TikTok',
      'POST',
      `/api/dmg/redes/tiktok/apps/${encodeURIComponent(sucursal)}/borrar`,
      { actor },
      { reintentarSinRespuesta: false },
    )
  }

  async tiktokVincular(actor: ActorDeRedesVps, datos: { sucursal: string; codigo: string; urlDeRedireccion: string }): Promise<CuentaDeTikTokVps> {
    const respuesta = (await this.pedir(
      'vincular la cuenta de TikTok',
      'POST',
      '/api/dmg/redes/tiktok/cuentas',
      { actor, ...datos },
      { reintentarSinRespuesta: false },
    )) as { cuenta: CuentaDeTikTokVps }
    return respuesta.cuenta
  }

  async tiktokDesvincular(actor: ActorDeRedesVps, sucursal: string): Promise<void> {
    await this.pedir(
      'desvincular la cuenta de TikTok',
      'POST',
      `/api/dmg/redes/tiktok/cuentas/${encodeURIComponent(sucursal)}/desvincular`,
      { actor },
      { reintentarSinRespuesta: false },
    )
  }

  async tiktokCreador(actor: ActorDeRedesVps, sucursal: string): Promise<CreadorDeTikTokVps> {
    const datos = (await this.pedir(
      'consultar la cuenta de TikTok',
      'GET',
      `/api/dmg/redes/tiktok/cuentas/${encodeURIComponent(sucursal)}/creador?${consultaDeActor(actor)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { creador: CreadorDeTikTokVps }
    return datos.creador
  }

  /** Sin reintentos, por lo mismo que `redesPublicar`: repetir un pedido que sí llegó duplicaría el video. */
  async tiktokPublicar(actor: ActorDeRedesVps, pedido: PedidoDeTikTokParaVps): Promise<PublicacionDeTikTokVps> {
    const respuesta = (await this.pedir(
      'publicar en TikTok',
      'POST',
      '/api/dmg/redes/tiktok/publicaciones',
      { actor, ...pedido },
      { reintentarSinRespuesta: false },
    )) as { publicacion: PublicacionDeTikTokVps }
    return respuesta.publicacion
  }

  async tiktokPublicaciones(actor: ActorDeRedesVps, sucursal?: string): Promise<PublicacionDeTikTokVps[]> {
    const parametros = new URLSearchParams(consultaDeActor(actor))
    if (sucursal) parametros.set('sucursal', sucursal)
    const datos = (await this.pedir(
      'listar las publicaciones de TikTok',
      'GET',
      `/api/dmg/redes/tiktok/publicaciones?${parametros}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { publicaciones: PublicacionDeTikTokVps[] }
    return datos?.publicaciones ?? []
  }

  // --- Mi link -----------------------------------------------------------------
  //
  // La página pública de cada uno, lo que llega desde ella y sus métricas (`/api/dmg/mi-link`). Las
  // lecturas son de pantalla: alguien está mirando la ruedita, y cinco reintentos con espera le
  // dejarían la pantalla colgada un minuto para contarle al final que no hay conexión. Guardar la
  // página tampoco se reintenta solo: si el PUT llegó y se cortó la respuesta, repetirlo chocaría
  // contra su propio candado (`version`) y contestaría «otra computadora guardó tu página», que es
  // mentira. El seguimiento (estado y nota) sí: es un PATCH que deja lo mismo por más que se repita.

  async miLinkMia(actor: ActorDeMiLinkVps): Promise<MiLink | null> {
    const datos = (await this.pedir('leer tu página de Mi link', 'GET', `/api/dmg/mi-link/mia?${consultaDeMiLink(actor)}`, undefined, {
      reintentarSinRespuesta: false,
    })) as { link: MiLink | null }
    return datos?.link ?? null
  }

  async miLinkDireccionLibre(actor: ActorDeMiLinkVps, direccion: string): Promise<{ libre: boolean; motivo: string | null }> {
    const datos = (await this.pedir(
      'consultar la dirección de Mi link',
      'GET',
      `/api/dmg/mi-link/direccion-libre?${consultaDeMiLink(actor, { direccion })}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { libre?: boolean; motivo?: string | null }
    return { libre: datos?.libre === true, motivo: datos?.motivo ?? null }
  }

  async miLinkGuardar(actor: ActorDeMiLinkVps, cambios: CambiosDeMiLink): Promise<MiLink> {
    const datos = (await this.pedir('guardar tu página de Mi link', 'PUT', `/api/dmg/mi-link/mia?${consultaDeMiLink(actor)}`, cambios, {
      reintentarSinRespuesta: false,
    })) as { link: MiLink }
    return datos.link
  }

  async miLinkSolicitudes(actor: ActorDeMiLinkVps, filtros: FiltrosDeMiLink): Promise<SolicitudDeMiLink[]> {
    const datos = (await this.pedir(
      'listar las solicitudes de Mi link',
      'GET',
      `/api/dmg/mi-link/solicitudes?${consultaDeFiltrosDeMiLink(actor, filtros)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { solicitudes: SolicitudDeMiLink[] }
    return datos?.solicitudes ?? []
  }

  async miLinkActualizarSolicitud(
    actor: ActorDeMiLinkVps,
    id: string,
    cambios: { estado?: EstadoDeSolicitud; nota?: string },
  ): Promise<SolicitudDeMiLink> {
    const datos = (await this.pedir(
      'actualizar la solicitud de Mi link',
      'PATCH',
      `/api/dmg/mi-link/solicitudes/${encodeURIComponent(id)}?${consultaDeMiLink(actor)}`,
      cambios,
    )) as { solicitud: SolicitudDeMiLink }
    return datos.solicitud
  }

  async miLinkDenuncias(actor: ActorDeMiLinkVps, filtros: FiltrosDeMiLink): Promise<DenunciaDeMiLink[]> {
    const datos = (await this.pedir(
      'listar las denuncias de Mi link',
      'GET',
      `/api/dmg/mi-link/denuncias?${consultaDeFiltrosDeMiLink(actor, filtros)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { denuncias: DenunciaDeMiLink[] }
    return datos?.denuncias ?? []
  }

  async miLinkEliminarDenuncia(actor: ActorDeMiLinkVps, id: string): Promise<void> {
    await this.pedir(
      'eliminar la denuncia de Mi link',
      'DELETE',
      `/api/dmg/mi-link/denuncias/${encodeURIComponent(id)}?${consultaDeMiLink(actor)}`,
    )
  }

  async miLinkActualizarDenuncia(
    actor: ActorDeMiLinkVps,
    id: string,
    cambios: { estado?: EstadoDeDenuncia; nota?: string },
  ): Promise<DenunciaDeMiLink> {
    const datos = (await this.pedir(
      'actualizar la denuncia de Mi link',
      'PATCH',
      `/api/dmg/mi-link/denuncias/${encodeURIComponent(id)}?${consultaDeMiLink(actor)}`,
      cambios,
    )) as { denuncia: DenunciaDeMiLink }
    return datos.denuncia
  }

  /** Los bytes de un adjunto de denuncia (lo subió el cliente desde la página pública). */
  /**
   * Los bytes del adjunto y el tipo con que lo guardó el servidor (el `content-type` de la respuesta).
   * El tipo viaja aparte porque es lo que decide con qué extensión se abre en la PC: el nombre lo eligió
   * quien subió el archivo y no sirve para eso.
   */
  async miLinkBajarArchivo(actor: ActorDeMiLinkVps, id: string): Promise<{ contenido: Buffer; tipo: string }> {
    const respuesta = await this.pedirCrudo(
      'bajar el archivo de la denuncia',
      'GET',
      `/api/dmg/mi-link/archivos/${encodeURIComponent(id)}?${consultaDeMiLink(actor)}`,
    )
    const tipo = (respuesta.encabezados.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    return { contenido: respuesta.cuerpo, tipo }
  }

  async miLinkMetricas(actor: ActorDeMiLinkVps, dias: RangoDeMetricas, usuario: string): Promise<MetricasDeMiLink> {
    const datos = (await this.pedir(
      'leer las métricas de Mi link',
      'GET',
      `/api/dmg/mi-link/metricas?${consultaDeMiLink(actor, { dias: String(dias), usuario })}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { metricas: MetricasDeMiLink }
    return datos.metricas
  }

  // --- Uso laboral -------------------------------------------------------------
  //
  // El horario de cada rol y los pedidos de excepción (`/api/dmg/horario`). Ninguno se reintenta solo:
  // el que mira es el ingreso (alguien esperando) o un reloj que vuelve a preguntar en un rato. Crear un
  // pedido tampoco: si el POST llegó y se cortó la respuesta, repetirlo devolvería el mismo pedido
  // pendiente (el servidor no duplica), pero no vale la espera.

  async horarioEstado(actor: ActorDeMiLinkVps): Promise<EstadoDelHorarioEnElVps> {
    return (await this.pedir('leer el horario laboral', 'GET', `/api/dmg/horario?${consultaDeMiLink(actor)}`, undefined, {
      reintentarSinRespuesta: false,
    })) as EstadoDelHorarioEnElVps
  }

  async horarioGuardar(actor: ActorDeMiLinkVps, config: ConfiguracionDeHorario): Promise<EstadoDelHorarioEnElVps> {
    return (await this.pedir('guardar el horario laboral', 'PUT', `/api/dmg/horario?${consultaDeMiLink(actor)}`, { config }, {
      reintentarSinRespuesta: false,
    })) as EstadoDelHorarioEnElVps
  }

  async horarioSolicitudes(actor: ActorDeMiLinkVps, estado?: EstadoDelPedido): Promise<SolicitudDeHorario[]> {
    const datos = (await this.pedir(
      'leer los pedidos de excepción',
      'GET',
      `/api/dmg/horario/solicitudes?${consultaDeMiLink(actor, estado ? { estado } : {})}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { solicitudes: SolicitudDeHorario[] }
    return datos?.solicitudes ?? []
  }

  async horarioPedirExcepcion(
    actor: ActorDeMiLinkVps,
    pedido: { momento: MomentoDelPedido; sucursal: string; motivo: string },
  ): Promise<SolicitudDeHorario> {
    const datos = (await this.pedir('pedir una excepción de horario', 'POST', `/api/dmg/horario/solicitudes?${consultaDeMiLink(actor)}`, pedido, {
      reintentarSinRespuesta: false,
    })) as { solicitud: SolicitudDeHorario }
    return datos.solicitud
  }

  async horarioSolicitud(actor: ActorDeMiLinkVps, id: string): Promise<SolicitudDeHorario> {
    const datos = (await this.pedir(
      'consultar un pedido de excepción',
      'GET',
      `/api/dmg/horario/solicitudes/${encodeURIComponent(id)}?${consultaDeMiLink(actor)}`,
      undefined,
      { reintentarSinRespuesta: false },
    )) as { solicitud: SolicitudDeHorario }
    return datos.solicitud
  }

  async horarioResolver(actor: ActorDeMiLinkVps, id: string, aprobada: boolean, minutos: number | null): Promise<SolicitudDeHorario> {
    const datos = (await this.pedir(
      'resolver un pedido de excepción',
      'POST',
      `/api/dmg/horario/solicitudes/${encodeURIComponent(id)}/resolver?${consultaDeMiLink(actor)}`,
      { aprobada, minutos },
      { reintentarSinRespuesta: false },
    )) as { solicitud: SolicitudDeHorario }
    return datos.solicitud
  }

  // --- Licencia de la agencia -------------------------------------------------
  //
  // `GET /api/dmg/licencia` y `PUT` pasan aun con la licencia vencida (es lo que muestra la pantalla de
  // bloqueo). Un servidor anterior a las licencias no conoce la ruta: ahí no se controla nada (null).

  async licenciaEstado(): Promise<EstadoDeLicencia | null> {
    let datos: unknown
    try {
      datos = await this.pedir('leer la licencia', 'GET', '/api/dmg/licencia', undefined, { reintentarSinRespuesta: false })
    } catch (error) {
      if (error instanceof ErrorDelServidorVps && error.status === 404) return null
      throw error
    }
    return normalizarEstadoDeLicencia(datos)
  }

  async licenciaInstalar(licencia: string): Promise<EstadoDeLicencia | null> {
    const datos = await this.pedir('instalar la licencia', 'PUT', '/api/dmg/licencia', { licencia }, { reintentarSinRespuesta: false })
    return normalizarEstadoDeLicencia(datos)
  }

  async licenciaPuestos(): Promise<PuestoOcupado[]> {
    const datos = (await this.pedir('leer los puestos de la licencia', 'GET', '/api/dmg/licencia/puestos', undefined, {
      reintentarSinRespuesta: false,
    })) as { puestos?: PuestoOcupado[] } | null
    return Array.isArray(datos?.puestos) ? datos.puestos : []
  }

  async licenciaLiberar(clave: string): Promise<void> {
    await this.pedir('liberar un puesto', 'DELETE', `/api/dmg/licencia/puestos/${encodeURIComponent(clave)}`, undefined, {
      reintentarSinRespuesta: false,
    })
  }

  // --- Autorizaciones de IP ----------------------------------------------------
  //
  // La lista de computadoras que pueden usar el puente y el interruptor (`/api/dmg/ips`). Sólo el
  // superadministrador (lo controla el servidor). Ninguno se reintenta solo: alguien está mirando la pantalla.

  // ---- Ciberseguridad (registro, configuración, alertas, sesiones). Las rutas ven quién pide por la SESIÓN. ----

  async seguridadConfig(): Promise<ConfigDeSeguridad> {
    return (await this.pedir('leer la configuración de seguridad', 'GET', '/api/dmg/seguridad/config', undefined, {
      reintentarSinRespuesta: false,
    })) as ConfigDeSeguridad
  }

  async seguridadGuardarConfig(config: Pick<ConfigDeSeguridad, 'inactividadMin' | 'claveLargoMin' | 'umbralExportaciones'>): Promise<ConfigDeSeguridad> {
    return (await this.pedir('guardar la configuración de seguridad', 'PUT', '/api/dmg/seguridad/config', config, {
      reintentarSinRespuesta: false,
    })) as ConfigDeSeguridad
  }

  async seguridadAnotar(tipo: string, objetivo: string, detalle: string): Promise<void> {
    await this.pedir('anotar en el registro de seguridad', 'POST', '/api/dmg/seguridad/evento', { tipo, objetivo, detalle }, {
      reintentarSinRespuesta: false,
    })
  }

  async seguridadEventos(filtros: FiltrosDeEventos): Promise<EventoDeSeguridad[]> {
    const consulta = new URLSearchParams()
    for (const [clave, valor] of Object.entries(filtros)) if (valor) consulta.set(clave, valor)
    consulta.set('limite', '500')
    return (await this.pedir('leer el registro de seguridad', 'GET', `/api/dmg/seguridad/eventos?${consulta.toString()}`, undefined, {
      reintentarSinRespuesta: false,
    })) as EventoDeSeguridad[]
  }

  async seguridadAlertas(): Promise<AlertaDeSeguridad[]> {
    return (await this.pedir('leer las alertas de seguridad', 'GET', '/api/dmg/seguridad/alertas', undefined, {
      reintentarSinRespuesta: false,
    })) as AlertaDeSeguridad[]
  }

  async seguridadSesiones(): Promise<SesionAbierta[]> {
    return (await this.pedir('leer las sesiones abiertas', 'GET', '/api/dmg/seguridad/sesiones', undefined, {
      reintentarSinRespuesta: false,
    })) as SesionAbierta[]
  }

  async seguridadCerrarSesion(id: string): Promise<void> {
    await this.pedir('cerrar una sesión', 'DELETE', `/api/dmg/seguridad/sesiones/${encodeURIComponent(id)}`, undefined, {
      reintentarSinRespuesta: false,
    })
  }

  async seguridadUltimosIngresos(): Promise<Array<{ usuario: string; ultimoIngresoEn: string }>> {
    return (await this.pedir('leer los últimos ingresos', 'GET', '/api/dmg/seguridad/ultimos-ingresos', undefined, {
      reintentarSinRespuesta: false,
    })) as Array<{ usuario: string; ultimoIngresoEn: string }>
  }

  async ipsEstado(actor: ActorDeMiLinkVps): Promise<EstadoDeAutorizacionesIp> {
    return (await this.pedir('leer las autorizaciones de IP', 'GET', `/api/dmg/ips?${consultaDeMiLink(actor)}`, undefined, {
      reintentarSinRespuesta: false,
    })) as EstadoDeAutorizacionesIp
  }

  async ipsCambiarControl(actor: ActorDeMiLinkVps, activa: boolean): Promise<EstadoDeAutorizacionesIp> {
    return (await this.pedir('cambiar el control de IP', 'PUT', `/api/dmg/ips?${consultaDeMiLink(actor)}`, { activa }, {
      reintentarSinRespuesta: false,
    })) as EstadoDeAutorizacionesIp
  }

  async ipsAutorizar(actor: ActorDeMiLinkVps, ip: string, nombre: string): Promise<EstadoDeAutorizacionesIp> {
    return (await this.pedir('autorizar una IP', 'POST', `/api/dmg/ips?${consultaDeMiLink(actor)}`, { ip, nombre }, {
      reintentarSinRespuesta: false,
    })) as EstadoDeAutorizacionesIp
  }

  async ipsDesautorizar(actor: ActorDeMiLinkVps, id: string): Promise<EstadoDeAutorizacionesIp> {
    return (await this.pedir('desautorizar una IP', 'DELETE', `/api/dmg/ips/${encodeURIComponent(id)}?${consultaDeMiLink(actor)}`, undefined, {
      reintentarSinRespuesta: false,
    })) as EstadoDeAutorizacionesIp
  }
}
