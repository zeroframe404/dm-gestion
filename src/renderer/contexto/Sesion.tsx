// Estado de sesión del renderer. La verdad vive en el proceso principal; acá sólo se refleja.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { CredencialesIngreso, SesionUsuario } from '../../shared/tipos'

interface ContextoSesion {
  usuario: SesionUsuario | null
  /** true mientras se consulta al proceso principal si ya hay una sesión abierta. */
  cargando: boolean
  /** Devuelve el mensaje de error o null si el ingreso fue correcto. */
  ingresar: (datos: CredencialesIngreso) => Promise<string | null>
  salir: () => Promise<void>
  /** Reemplaza los datos de la sesión (por ejemplo, después de cambiar la contraseña). */
  actualizar: (sesion: SesionUsuario) => void
  /**
   * Por qué el proceso principal cerró la sesión por su cuenta (usuario desactivado o contraseña
   * cambiada desde otra computadora). El Login lo muestra y se limpia al volver a ingresar.
   */
  motivoCierre: string | null
  /**
   * El último intento de ingreso fue rechazado por estar fuera del horario de trabajo (Uso laboral): el
   * Login ofrece pedirle una excepción al superadministrador. Se apaga con el próximo intento.
   */
  fueraDeHorario: boolean
}

const Contexto = createContext<ContextoSesion | null>(null)

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<SesionUsuario | null>(null)
  const [cargando, setCargando] = useState(true)
  const [motivoCierre, setMotivoCierre] = useState<string | null>(null)
  const [fueraDeHorario, setFueraDeHorario] = useState(false)

  useEffect(() => {
    let vigente = true
    window.dm.auth
      .sesion()
      .then((resultado) => {
        if (vigente && resultado.ok) setUsuario(resultado.datos)
      })
      .finally(() => {
        if (vigente) setCargando(false)
      })
    const dejarDeEscucharCierre = window.dm.auth.alCerrarSesion(({ motivo }) => {
      if (!vigente) return
      setUsuario(null)
      setMotivoCierre(motivo)
    })
    // Al confirmar la sesión contra la base compartida el rol, el nombre o la sucursal pueden haber cambiado.
    const dejarDeEscucharCambios = window.dm.auth.alActualizarSesion((nueva) => {
      if (vigente) setUsuario((actual) => (actual ? nueva : actual))
    })
    return () => {
      vigente = false
      dejarDeEscucharCierre()
      dejarDeEscucharCambios()
    }
  }, [])

  // Cierre por inactividad (Administración → Ciberseguridad → Reglas de seguridad). Con la sesión abierta se lee cuántos
  // minutos configuró la agencia; si el mouse y el teclado quedan quietos ese tiempo, el proceso principal cierra la
  // sesión. Se vuelve a leer cada 5 minutos por si el superadministrador cambió la regla. Hablar por una llamada o
  // mirar la pantalla sin tocarla cuenta como quieto: la regla es justamente para la PC que quedó sola.
  const idUsuario = usuario?.id ?? null
  useEffect(() => {
    if (idUsuario === null) return
    let vigente = true
    let minutos = 0
    let ultimaActividad = Date.now()
    const alActuar = () => {
      ultimaActividad = Date.now()
    }
    const eventos = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'] as const
    for (const evento of eventos) window.addEventListener(evento, alActuar, { passive: true })
    const leer = async () => {
      const resultado = await window.dm.seguridad.config()
      if (vigente && resultado.ok) minutos = resultado.datos.inactividadMin
    }
    void leer()
    const relecturas = window.setInterval(() => void leer(), 5 * 60_000)
    const reloj = window.setInterval(() => {
      if (minutos > 0 && Date.now() - ultimaActividad >= minutos * 60_000) {
        ultimaActividad = Date.now()
        void window.dm.seguridad.cerrarPorInactividad()
      }
    }, 15_000)
    return () => {
      vigente = false
      for (const evento of eventos) window.removeEventListener(evento, alActuar)
      window.clearInterval(relecturas)
      window.clearInterval(reloj)
    }
  }, [idUsuario])

  const ingresar = useCallback(async (datos: CredencialesIngreso) => {
    const resultado = await window.dm.auth.ingresar(datos)
    setFueraDeHorario(!resultado.ok && resultado.codigo === 'fuera-de-horario')
    if (!resultado.ok) return resultado.error
    setMotivoCierre(null)
    setUsuario(resultado.datos)
    return null
  }, [])

  const salir = useCallback(async () => {
    await window.dm.auth.salir()
    setMotivoCierre(null)
    setUsuario(null)
  }, [])

  const actualizar = useCallback((sesion: SesionUsuario) => setUsuario(sesion), [])

  const valor = useMemo<ContextoSesion>(
    () => ({ usuario, cargando, ingresar, salir, actualizar, motivoCierre, fueraDeHorario }),
    [usuario, cargando, ingresar, salir, actualizar, motivoCierre, fueraDeHorario],
  )

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useSesion(): ContextoSesion {
  const contexto = useContext(Contexto)
  if (!contexto) throw new Error('useSesion tiene que usarse dentro de <ProveedorSesion>.')
  return contexto
}

/** Versión para pantallas que sólo se muestran con sesión abierta. */
export function useUsuarioActual(): SesionUsuario {
  const { usuario } = useSesion()
  if (!usuario) throw new Error('No hay sesión abierta.')
  return usuario
}
