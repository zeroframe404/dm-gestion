// Ciberseguridad (Administración → Ciberseguridad): registro de ingresos y acciones, configuración de la
// agencia, alertas, sesiones abiertas y revisión de usuarios. Lo guarda y lo calcula el SERVIDOR (`seguridad.service.ts`
// del repositorio del VPS); este archivo lo pide y arma el panel.
//
// DOS COSAS QUE HAY QUE SABER
//  - La configuración (inactividad, largo mínimo de contraseña) la lee cualquier sesión y se recuerda un minuto: las
//    contraseñas nuevas se validan contra ella (`largoMinimoDeClave`, sin esperar a la red).
//  - Anotar una acción sensible (`anotarAccion`) NUNCA falla ni demora la acción: si el servidor no contesta, se
//    pierde el renglón y se deja constancia en el log de la computadora. Un registro que frena el trabajo se apaga.
import {
  CONFIG_DE_SEGURIDAD_POR_DEFECTO,
  DIAS_SIN_INGRESAR,
  type AlertaDeSeguridad,
  type ConfigDeSeguridad,
  type EventoDeSeguridad,
  type FiltrosDeEventos,
  type PanelDeSeguridad,
  type SesionAbierta,
  type UsuarioSinIngresar,
} from '../../shared/seguridad'
import type { SesionUsuario } from '../../shared/tipos'
import { ErrorDelServidorVps, type ActorDeMiLinkVps, type FuenteVps } from '../vps/fuenteVps'
import { ErrorDeNegocio } from './errores'
import { estadoDeActualizacionesPorSucursal, compararVersiones } from './estadoDeActualizaciones'
import { listarRespaldosDelVps } from './respaldosVps'
import { fijarLargoMinimo } from './politicaDeClaves'
import { crearFuenteVps } from './sincronizacion'
import { listarUsuarios } from './usuarios'
import { app } from 'electron'

let hacerFuente: () => FuenteVps | null = crearFuenteVps

/** Sólo para las pruebas. */
export function usarFuenteDeSeguridad(fuente: (() => FuenteVps | null) | null): void {
  hacerFuente = fuente ?? crearFuenteVps
  configEnMemoria = null
}

function exigirSuper(actual: SesionUsuario): void {
  if (actual.rol !== 'SUPER_ADMIN') throw new ErrorDeNegocio('Esto lo hace únicamente el superadministrador.')
}

function actorDe(actual: SesionUsuario): ActorDeMiLinkVps {
  return { clave: actual.usuario.toLowerCase(), nombre: actual.nombre, rol: actual.rol }
}

async function conElServidor<T>(hacer: (vps: FuenteVps) => Promise<T>): Promise<T> {
  const vps = hacerFuente()
  if (!vps) throw new ErrorDeNegocio('Ciberseguridad necesita conexión con el servidor de la agencia.')
  try {
    return await hacer(vps)
  } catch (error) {
    if (error instanceof ErrorDelServidorVps && [400, 403, 404, 409].includes(error.status)) throw new ErrorDeNegocio(error.detalle)
    if (error instanceof ErrorDelServidorVps && error.status === 401) throw new ErrorDeNegocio(error.detalle)
    if (error instanceof ErrorDeNegocio) throw error
    throw new ErrorDeNegocio('No hay conexión con el servidor de la agencia. Probá de nuevo en un momento.')
  }
}

// ---------------------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------------------

const VIGENCIA_DE_LA_CONFIG_MS = 60_000
let configEnMemoria: { hasta: number; config: ConfigDeSeguridad } | null = null

/**
 * La configuración vigente. Cualquier sesión la puede pedir (la necesita para aplicar el cierre por inactividad
 * y el largo de contraseña). Sin servidor o con un servidor que todavía no la conoce, vale la de siempre: nada
 * se corta ni se exige de más.
 */
export async function configDeSeguridad(): Promise<ConfigDeSeguridad> {
  const ahora = Date.now()
  if (configEnMemoria && configEnMemoria.hasta > ahora) return configEnMemoria.config
  let config = configEnMemoria?.config ?? CONFIG_DE_SEGURIDAD_POR_DEFECTO
  try {
    const vps = hacerFuente()
    if (vps) config = { ...CONFIG_DE_SEGURIDAD_POR_DEFECTO, ...(await vps.seguridadConfig()) }
  } catch (error) {
    console.warn('[seguridad] No se pudo leer la configuración del servidor:', error instanceof Error ? error.message : error)
  }
  configEnMemoria = { hasta: ahora + VIGENCIA_DE_LA_CONFIG_MS, config }
  fijarLargoMinimo(config.claveLargoMin)
  return config
}

export async function guardarConfigDeSeguridad(actual: SesionUsuario, datos: unknown): Promise<ConfigDeSeguridad> {
  exigirSuper(actual)
  if (typeof datos !== 'object' || datos === null) throw new ErrorDeNegocio('Faltan los datos de la configuración.')
  const d = datos as Record<string, unknown>
  const config = await conElServidor((vps) =>
    vps.seguridadGuardarConfig({
      inactividadMin: Number(d.inactividadMin),
      claveLargoMin: Number(d.claveLargoMin),
      umbralExportaciones: Number(d.umbralExportaciones),
    }),
  )
  configEnMemoria = { hasta: Date.now() + VIGENCIA_DE_LA_CONFIG_MS, config }
  fijarLargoMinimo(config.claveLargoMin)
  return config
}

// ---------------------------------------------------------------------------
// Anotar
// ---------------------------------------------------------------------------

/**
 * Anota una acción sensible en el registro del servidor. No espera la respuesta y no tira nunca: la acción
 * que se está registrando ya pasó (o está pasando) y no puede fallar por esto.
 */
export function anotarAccion(tipo: string, objetivo = '', detalle = ''): void {
  try {
    const vps = hacerFuente()
    if (!vps) return
    void vps.seguridadAnotar(tipo, objetivo, detalle).catch((error: unknown) => {
      console.warn(`[seguridad] No se pudo anotar «${tipo}»:`, error instanceof Error ? error.message : error)
    })
  } catch (error) {
    console.warn(`[seguridad] No se pudo anotar «${tipo}»:`, error instanceof Error ? error.message : error)
  }
}

// ---------------------------------------------------------------------------
// Leer
// ---------------------------------------------------------------------------

export async function eventosDeSeguridad(actual: SesionUsuario, filtros: unknown): Promise<EventoDeSeguridad[]> {
  exigirSuper(actual)
  const f = (typeof filtros === 'object' && filtros !== null ? filtros : {}) as Record<string, unknown>
  const texto = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const dia = (v: unknown, fin: boolean): string | undefined => {
    const t = texto(v)
    if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return undefined
    return `${t}T${fin ? '23:59:59' : '00:00:00'}-03:00`
  }
  const limpios: FiltrosDeEventos = {
    tipo: texto(f.tipo),
    usuario: texto(f.usuario),
    desde: dia(f.desde, false),
    hasta: dia(f.hasta, true),
  }
  return conElServidor((vps) => vps.seguridadEventos(limpios))
}

export async function alertasDeSeguridad(actual: SesionUsuario): Promise<AlertaDeSeguridad[]> {
  exigirSuper(actual)
  return conElServidor((vps) => vps.seguridadAlertas())
}

export async function sesionesAbiertas(actual: SesionUsuario): Promise<SesionAbierta[]> {
  exigirSuper(actual)
  return conElServidor((vps) => vps.seguridadSesiones())
}

export async function cerrarSesionAjena(actual: SesionUsuario, id: unknown): Promise<SesionAbierta[]> {
  exigirSuper(actual)
  if (typeof id !== 'string' || !id.trim()) throw new ErrorDeNegocio('Falta cuál sesión cerrar.')
  await conElServidor((vps) => vps.seguridadCerrarSesion(id.trim()))
  return conElServidor((vps) => vps.seguridadSesiones())
}

const DIA_MS = 24 * 60 * 60 * 1000

/** Los usuarios activos que hace más de `DIAS_SIN_INGRESAR` días que no ingresan, o que nunca lo hicieron. */
export async function usuariosSinIngresar(actual: SesionUsuario, ahora = Date.now()): Promise<UsuarioSinIngresar[]> {
  exigirSuper(actual)
  const ingresos = await conElServidor((vps) => vps.seguridadUltimosIngresos())
  const ultimo = new Map(ingresos.map((i) => [i.usuario.toLowerCase(), i.ultimoIngresoEn]))
  const resultado: UsuarioSinIngresar[] = []
  for (const u of listarUsuarios()) {
    if (!u.activo || u.archivado) continue
    const visto = ultimo.get(u.usuario.toLowerCase()) ?? null
    const dias = visto ? Math.floor((ahora - new Date(visto).getTime()) / DIA_MS) : null
    // Un usuario creado hace poco que todavía no ingresó no es «inactivo»: se cuenta desde que se creó.
    const creado = new Date(u.creadoEn).getTime()
    if (dias === null && Number.isFinite(creado) && ahora - creado < DIAS_SIN_INGRESAR * DIA_MS) continue
    if (dias !== null && dias < DIAS_SIN_INGRESAR) continue
    resultado.push({
      id: u.id,
      nombre: u.nombre,
      usuario: u.usuario,
      sucursalNombre: u.sucursalNombre,
      rol: u.rol,
      ultimoIngresoEn: visto,
      dias,
    })
  }
  return resultado.sort((a, b) => (b.dias ?? Infinity) - (a.dias ?? Infinity))
}

async function intentar<T>(hacer: () => Promise<T>): Promise<T | null> {
  try {
    return await hacer()
  } catch (error) {
    console.warn('[seguridad] No se pudo armar una parte del panel:', error instanceof Error ? error.message : error)
    return null
  }
}

/** El resumen de Ciberseguridad: cada dato por separado, así uno que falla no tira el panel entero. */
export async function panelDeSeguridad(actual: SesionUsuario): Promise<PanelDeSeguridad> {
  exigirSuper(actual)
  const actor = actorDe(actual)
  const [config, alertas, ips, horario, sesiones, sinIngresar, respaldos, versiones] = await Promise.all([
    configDeSeguridad(),
    intentar(() => alertasDeSeguridad(actual)),
    intentar(() => conElServidor((vps) => vps.ipsEstado(actor))),
    intentar(() => conElServidor((vps) => vps.horarioEstado(actor))),
    intentar(() => sesionesAbiertas(actual)),
    intentar(() => usuariosSinIngresar(actual)),
    intentar(() => listarRespaldosDelVps()),
    intentar(() => estadoDeActualizacionesPorSucursal()),
  ])
  const propia = app.getVersion()
  return {
    config,
    alertas: alertas ?? [],
    controlDeIp: ips ? ips.activa && !ips.apagadaPorElServidor : null,
    controlDeHorarios: horario ? horario.config.habilitado : null,
    sesionesAbiertas: sesiones?.length ?? 0,
    usuariosSinIngresar: sinIngresar?.length ?? 0,
    administradoresActivos: listarUsuarios().filter((u) => u.activo && !u.archivado && u.rol !== 'EMPLEADO').length,
    sucursalesDesactualizadas: versiones?.filter((v) => compararVersiones(v.version, propia) < 0).length ?? 0,
    ultimoRespaldo: respaldos && respaldos.length > 0 ? (respaldos[0]!.fecha ?? null) : null,
  }
}
