// Ciberseguridad (Administración → Ciberseguridad): el registro de ingresos y acciones, la configuración de la
// agencia, las alertas y las sesiones abiertas. Lo guarda y lo calcula el SERVIDOR (`seguridad.service.ts` en el
// repositorio del VPS); acá están los tipos y las reglas de contraseña, que usan el proceso principal y las pantallas.

export interface EventoDeSeguridad {
  id: string
  creadoEn: string
  tipo: string
  usuario: string
  objetivo: string
  ip: string
  equipo: string
  detalle: string
}

/** Lo que el superadministrador configura de la seguridad de toda la agencia. */
export interface ConfigDeSeguridad {
  /** Minutos sin tocar el programa antes de pedir la contraseña de nuevo. 0 = apagado. */
  inactividadMin: number
  /** Largo mínimo de las contraseñas nuevas. */
  claveLargoMin: number
  /** Exportaciones por hora de la misma persona que disparan una alerta. 0 = sin alerta. */
  umbralExportaciones: number
  actualizadoPor: string | null
  actualizadoEn: string | null
}

export const CONFIG_DE_SEGURIDAD_POR_DEFECTO: ConfigDeSeguridad = {
  inactividadMin: 0,
  claveLargoMin: 8,
  umbralExportaciones: 10,
  actualizadoPor: null,
  actualizadoEn: null,
}

export interface AlertaDeSeguridad {
  id: string
  tipo: 'fallos-de-ingreso' | 'ip-nueva' | 'administrador-nuevo' | 'exportaciones'
  gravedad: 'alta' | 'media'
  titulo: string
  detalle: string
  desde: string
}

export interface SesionAbierta {
  id: string
  usuario: string
  equipo: string
  ip: string
  app: string
  creadaEn: string
  ultimoUsoEn: string
  esLaTuya: boolean
}

export interface FiltrosDeEventos {
  tipo?: string
  usuario?: string
  /** AAAA-MM-DD */
  desde?: string
  hasta?: string
}

/** Un usuario que hace mucho que no ingresa (o nunca lo hizo), para decidir si se archiva. */
export interface UsuarioSinIngresar {
  id: number
  nombre: string
  usuario: string
  sucursalNombre: string
  rol: string
  ultimoIngresoEn: string | null
  /** Días desde el último ingreso; null si nunca ingresó. */
  dias: number | null
}

export interface PanelDeSeguridad {
  config: ConfigDeSeguridad
  alertas: AlertaDeSeguridad[]
  /** Control de IP prendido o apagado; null si no se pudo leer. */
  controlDeIp: boolean | null
  /** Control de horarios: hay algún horario limitado configurado; null si no se pudo leer. */
  controlDeHorarios: boolean | null
  sesionesAbiertas: number
  /** Usuarios activos que hace más de `DIAS_SIN_INGRESAR` días que no ingresan, o que nunca ingresaron. */
  usuariosSinIngresar: number
  administradoresActivos: number
  /** Computadoras con una versión distinta de la de ésta (sólo las que reportaron). */
  sucursalesDesactualizadas: number
  /** Cuándo se hizo el último respaldo del servidor; null si no hay o no se pudo leer. */
  ultimoRespaldo: string | null
}

/** Pasados estos días sin ingresar, un usuario aparece en la revisión. */
export const DIAS_SIN_INGRESAR = 60

export const ETIQUETA_DE_EVENTO: Record<string, string> = {
  ingreso: 'Ingresó',
  'ingreso-fallido': 'Ingreso fallido',
  'ingreso-bloqueado': 'Ingreso bloqueado (demasiados intentos)',
  'ingreso-ip-nueva': 'Ingresó desde una IP nueva',
  'sesion-cerrada': 'Cerró una sesión ajena',
  'usuario-creado': 'Creó un usuario',
  'usuario-editado': 'Editó un usuario',
  'usuario-activado': 'Activó un usuario',
  'usuario-desactivado': 'Desactivó un usuario',
  'usuario-archivado': 'Archivó un usuario',
  'usuario-restaurado': 'Restauró un usuario',
  'clave-reseteada': 'Reseteó una contraseña',
  'permisos-modificados': 'Cambió los permisos',
  'respaldo-restaurado': 'Restauró un respaldo',
  exportacion: 'Exportó datos',
  eliminacion: 'Eliminó un registro',
  'cierre-por-inactividad': 'Sesión cerrada por inactividad',
  'config-seguridad': 'Cambió la configuración de seguridad',
}

// ---------------------------------------------------------------------------
// Reglas de contraseña
// ---------------------------------------------------------------------------

/** Las contraseñas que primero prueba cualquiera que quiera entrar. Sin tildes ni mayúsculas. */
const CLAVES_COMUNES = new Set([
  '12345678', '123456789', '1234567890', '12345678910', '87654321', '11111111', '00000000', '88888888',
  'password', 'password1', 'password123', 'contrasena', 'contrasena1', 'contrasena123', 'qwertyui', 'qwerty123',
  'qwertyuiop', 'abcd1234', 'abc12345', 'abcdefgh', 'iloveyou', 'admin123', 'administrador', 'cambiar123',
  'bienvenido', 'bienvenida', 'boca1234', 'bocajuniors', 'riverplate', 'argentina', 'argentina1', 'racing1234',
  'seguros123', 'dmgestion', 'dmgestion1', 'danielmartinez', 'temporal123', 'clave1234', 'clave12345',
])

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/**
 * Por qué una contraseña NUEVA es floja, o null si está bien. `largoMinimo` es el que configuró la agencia;
 * `usuario` es el login de la persona (no puede ser su propia contraseña ni contenerla entera).
 */
export function motivoDeClaveFloja(clave: string, largoMinimo: number, usuario?: string): string | null {
  if (clave.length < largoMinimo) return `La contraseña tiene que tener al menos ${largoMinimo} caracteres.`
  const simple = sinTildes(clave)
  if (CLAVES_COMUNES.has(simple)) return 'Esa contraseña es de las primeras que prueba cualquiera. Elegí otra.'
  if (new Set(simple).size <= 2) return 'La contraseña repite siempre los mismos caracteres. Elegí otra.'
  const login = usuario ? sinTildes(usuario).trim() : ''
  if (login.length >= 3 && simple.includes(login)) return 'La contraseña no puede contener el nombre de usuario.'
  return null
}
