// Raíz de la interfaz: decide entre carga, login, cambio de contraseña obligatorio y el escritorio.
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { AvisoActualizacion } from './componentes/AvisoActualizacion'
import { AvisoDePisado } from './componentes/AvisoDePisado'
import { BannerDemo } from './componentes/BannerDemo'
import { BannerSinConexion } from './componentes/BannerSinConexion'
import { AvisoDeLicencia } from './componentes/AvisoDeLicencia'
import { CartelActualizacionDisponible } from './componentes/CartelActualizacionDisponible'
import { AperturaAutomaticaDeMes } from './componentes/AperturaAutomaticaDeMes'
import { CartelCambiosRecientes } from './componentes/CartelCambiosRecientes'
import { AvisoDeTareaHecha } from './componentes/AvisoDeTareaHecha'
import { AvisoDeZumbido } from './componentes/AvisoDeZumbido'
import { AsistenteIA } from './componentes/AsistenteIA'
import { AvisoDeFinDeTurno } from './componentes/AvisoDeFinDeTurno'
import { AvisoDePedidosDeHorario } from './componentes/AvisoDePedidosDeHorario'
import { AvisoDeLlamadaEntrante } from './componentes/AvisoDeLlamadaEntrante'
import { BarraDeLlamada } from './componentes/BarraDeLlamada'
import { BarraLateral } from './componentes/BarraLateral'
import { BarraSuperior } from './componentes/BarraSuperior'
import { Icono } from './componentes/Icono'
import { PreguntaDeTicket } from './componentes/PreguntaDeTicket'
import { Proximamente } from './componentes/Proximamente'
import { Alerta } from './componentes/ui'
import { ProveedorNavegacion, useNavegacion } from './contexto/Navegacion'
import { ProveedorPermisos, usePermisos } from './contexto/Permisos'
import { useSesion, useUsuarioActual } from './contexto/Sesion'
import { ProveedorConexion, useConexion } from './contexto/Conexion'
import { ProveedorLlamada } from './contexto/Llamada'
import { ProveedorDatosEnVivo } from './contexto/DatosEnVivo'
import { ProveedorPerfiles } from './contexto/Perfiles'
import { ProveedorPresencia, useFocoDeModulo } from './contexto/Presencia'
import { ProveedorTareas } from './contexto/Tareas'
import {
  buscarModulo,
  primeraSeccionVisible,
  puedeAbrirDestino,
  seccionDeCartera,
  seccionDeCobranzas,
  seccionDePolizas,
  SECCIONES_CARTERA,
  SECCIONES_COBRANZAS,
  type IdModulo,
  type IdSeccionDeCartera,
  type Modulo,
} from './modulos'
import { CambiarClave } from './pantallas/CambiarClave'
import { Inicio } from './pantallas/Inicio'
import { Login } from './pantallas/Login'
import { pedirSeccionDeAdministracion } from './pantallas/administracion/seccionPedida'

// Cada módulo se carga la primera vez que se abre (12.6). Antes los dieciséis venían en el mismo
// paquete que el ingreso: la ventana no dibujaba nada hasta que el navegador terminaba de leer
// Marketing y Reportes para mostrar el Login. Inicio y Login siguen viniendo de entrada, que es lo
// que se ve primero.
const Administracion = lazy(() => import('./pantallas/administracion/Administracion').then((m) => ({ default: m.Administracion })))
const ApiAseguradoras = lazy(() => import('./pantallas/apiAseguradoras/ApiAseguradoras').then((m) => ({ default: m.ApiAseguradoras })))
const Cartera = lazy(() => import('./pantallas/cartera/Cartera').then((m) => ({ default: m.Cartera })))
const Companias = lazy(() => import('./pantallas/companias/Companias').then((m) => ({ default: m.Companias })))
const Clientes = lazy(() => import('./pantallas/clientes/Clientes').then((m) => ({ default: m.Clientes })))
const Cobranzas = lazy(() => import('./pantallas/cobranzas/Cobranzas').then((m) => ({ default: m.Cobranzas })))
const GeneralExcel = lazy(() => import('./pantallas/excel/GeneralExcel').then((m) => ({ default: m.GeneralExcel })))
const Leads = lazy(() => import('./pantallas/leads/Leads').then((m) => ({ default: m.Leads })))
const Marketing = lazy(() => import('./pantallas/marketing/Marketing').then((m) => ({ default: m.Marketing })))
const MiLink = lazy(() => import('./pantallas/miLink/MiLink').then((m) => ({ default: m.MiLink })))
const Multicotizador = lazy(() => import('./pantallas/multicotizador/Multicotizador').then((m) => ({ default: m.Multicotizador })))
const Metricas = lazy(() => import('./pantallas/metricas/Metricas').then((m) => ({ default: m.Metricas })))
const Presupuestos = lazy(() => import('./pantallas/presupuestos/Presupuestos').then((m) => ({ default: m.Presupuestos })))
const Reportes = lazy(() => import('./pantallas/reportes/Reportes').then((m) => ({ default: m.Reportes })))
const Mensajes = lazy(() => import('./pantallas/mensajes/Mensajes').then((m) => ({ default: m.Mensajes })))
const Tareas = lazy(() => import('./pantallas/tareas/Tareas').then((m) => ({ default: m.Tareas })))
const Polizas = lazy(() => import('./pantallas/polizas/Polizas').then((m) => ({ default: m.Polizas })))
const ObtenerPolizas = lazy(() => import('./pantallas/polizas/ObtenerPolizas').then((m) => ({ default: m.ObtenerPolizas })))
const Renovaciones = lazy(() => import('./pantallas/renovaciones/Renovaciones').then((m) => ({ default: m.Renovaciones })))
const Siniestros = lazy(() => import('./pantallas/siniestros/Siniestros').then((m) => ({ default: m.Siniestros })))
// Los listados de Cartera (Asegurados, Pólizas, Siniestros, Vencimientos): cada uno exporta su componente por defecto.
const AseguradosListado = lazy(() => import('./pantallas/cartera/listados/AseguradosListado'))
const PolizasListado = lazy(() => import('./pantallas/cartera/listados/PolizasListado'))
const SiniestrosListado = lazy(() => import('./pantallas/cartera/listados/SiniestrosListado'))
const VencimientosListado = lazy(() => import('./pantallas/cartera/listados/VencimientosListado'))
// Los listados de Cobranzas (Vencimientos Cuotas, Rechazos, Comisiones): ídem, con el componente por defecto.
const FlotasListado = lazy(() => import('./pantallas/cartera/listados/FlotasListado'))
const VencimientosCuotasListado = lazy(() => import('./pantallas/cobranzas/listados/VencimientosCuotasListado'))
const RechazosListado = lazy(() => import('./pantallas/cobranzas/listados/RechazosListado'))
const ComisionesListado = lazy(() => import('./pantallas/cobranzas/listados/ComisionesListado'))

/**
 * Las sub-entradas de Cartera que todavía no tienen pantalla: abren «Próximamente» con su propia
 * descripción. Faltan datos o especificación, no ganas: no se simula nada.
 */
const PROXIMAMENTE_DE_CARTERA: Partial<Record<IdSeccionDeCartera, Modulo>> = {
  indiceAumentos: {
    id: 'cartera',
    nombre: 'Índice de Aumentos',
    icono: 'porcentaje',
    descripcion:
      'Cuánto aumentó cada póliza en cada renovación. Para calcularlo hace falta el historial de endosos, que el programa todavía no guarda.',
    disponible: false,
  },
  rubrica: {
    id: 'cartera',
    nombre: 'Rúbrica Digital',
    icono: 'lapiz',
    descripcion:
      'El libro de rúbrica digital para presentar ante la Superintendencia de Seguros. Falta la especificación oficial del archivo (XML), así que todavía no se puede generar.',
    disponible: false,
  },
}

/** Qué pantalla de Cartera corresponde a cada renglón de su sublista. La planilla es la de siempre. */
function contenidoDeCartera(seccion: string | null) {
  const id = seccionDeCartera(seccion)
  if (id === 'asegurados') return <AseguradosListado />
  if (id === 'grupos') return <FlotasListado />
  if (id === 'polizas') return <PolizasListado />
  if (id === 'siniestros') return <SiniestrosListado />
  if (id === 'vencimientos') return <VencimientosListado />
  const proximamente = PROXIMAMENTE_DE_CARTERA[id]
  if (proximamente) return <Proximamente modulo={proximamente} />
  // Planilla del mes, y también las pestañas internas que se piden por seccion ('reglas', 'rechazos'…).
  return <Cartera />
}

/**
 * Qué pantalla de Cobranzas corresponde a cada renglón de su sublista. El panel es el módulo de siempre,
 * sin cambios: sus pestañas internas se piden por `seccion` ('caja', 'mora', 'imputados', 'comisiones')
 * y cualquier cosa que no sea un renglón del menú —incluido nulo— cae ahí.
 */
function contenidoDeCobranzas(seccion: string | null) {
  const id = seccionDeCobranzas(seccion)
  if (id === 'vencimientosCuotas') return <VencimientosCuotasListado />
  if (id === 'rechazos') return <RechazosListado />
  if (id === 'comisionesListado') return <ComisionesListado />
  return <Cobranzas />
}

export function App() {
  const { usuario, cargando } = useSesion()

  if (cargando) return <PantallaDeCarga />
  if (!usuario) return <Login />
  if (usuario.debeCambiarClave) return <CambiarClave />
  return (
    <ProveedorPermisos>
      <ProveedorNavegacion>
        {/* Si hay canal en vivo (14.0). Envuelve a todo el escritorio porque lo miran el banner de
            arriba de todo, el indicador de la barra y cada botón que guarda. */}
        <ProveedorConexion>
          {/* Adentro de los permisos: lo que se pregunta depende de a qué módulos entra esta persona. */}
          <ProveedorTareas>
            {/* El aviso de que bajaron datos de otra computadora, para que la pantalla abierta se
                recargue sola. Un solo suscriptor para toda la aplicación. */}
            <ProveedorDatosEnVivo>
              {/* La foto y el color de cada uno (14.0). Va afuera de la presencia porque el avatar de
                  la barra superior los necesita aunque el canal esté caído: los perfiles ya están en
                  el espejo local y la presencia, en cambio, no existe sin canal. */}
              <ProveedorPerfiles>
                {/* Quién está trabajando en qué (14.0): el glow de colores. Adentro de la sesión
                    porque tiene que saber cuál es la clave propia para no dibujarse a uno mismo. */}
                <ProveedorPresencia>
                  {/* Las llamadas de voz (14.0). Va lo más adentro que se puede y envolviendo a todo el
                      escritorio: la `RTCPeerConnection` y el micrófono tienen que sobrevivir a que se
                      cambie de módulo en el medio de la charla, y la cara de quien llama la dibuja el
                      `Avatar`, que necesita los perfiles de acá arriba. */}
                  <ProveedorLlamada>
                    <ConPermisosCargados />
                  </ProveedorLlamada>
                </ProveedorPresencia>
              </ProveedorPerfiles>
            </ProveedorDatosEnVivo>
          </ProveedorTareas>
        </ProveedorConexion>
      </ProveedorNavegacion>
    </ProveedorPermisos>
  )
}

/**
 * La barra lateral depende de los permisos: se esperan antes de dibujar el escritorio para no mostrar
 * módulos que enseguida van a desaparecer.
 */
function ConPermisosCargados() {
  const { cargando } = usePermisos()
  const { situacion, listo } = useConexion()
  // La conexión con el VPS se hace DURANTE la carga del ingreso: el escritorio se muestra cuando se
  // sabe de verdad si hay o no conexión, y no con un «Sin conexión» que se iba a los dos segundos.
  // Con un tope, para que un servidor que no contesta no deje a nadie mirando la rueda.
  const [esperaVencida, setEsperaVencida] = useState(false)
  useEffect(() => {
    const reloj = setTimeout(() => setEsperaVencida(true), ESPERA_MAXIMA_DE_CONEXION_MS)
    return () => clearTimeout(reloj)
  }, [])
  const conectando = !listo || situacion === 'conectando'
  if (cargando) return <PantallaDeCarga />
  if (conectando && !esperaVencida) return <PantallaDeCarga texto="Conectando con el servidor de la agencia…" />
  return <Escritorio />
}

/** Lo más que se espera al servidor en la carga del ingreso antes de mostrar el escritorio igual. */
const ESPERA_MAXIMA_DE_CONEXION_MS = 15_000

function PantallaDeCarga({ texto }: { texto?: string }) {
  return (
    <div
      className="flex h-full flex-col items-center justify-center gap-3 bg-marino-950 text-cielo-200"
      role="status"
      aria-label={texto ?? 'Cargando'}
    >
      <Icono nombre="cargando" tamano={28} className="animate-spin" />
      {texto && <p className="text-sm">{texto}</p>}
    </div>
  )
}

/** Ventana principal: barra lateral, barra superior y el módulo activo. */
function Escritorio() {
  const { modulo: moduloActivo, seccion, ir } = useNavegacion()
  const { puedeVer } = usePermisos()
  const usuario = useUsuarioActual()
  const modulo = buscarModulo(moduloActivo)

  // El piso de la presencia (14.0): mientras no haya una celda ni una ficha abierta, lo que las otras
  // computadoras ven de esta es «está en Cartera». Alcanza para saber a quién preguntarle algo y para
  // que la burbuja de una persona no desaparezca del todo entre una ficha y la siguiente.
  useFocoDeModulo(modulo.nombre)

  // Sin permiso no se abre el módulo, aunque se haya llegado por un atajo (Inicio, la campana de
  // tareas o el módulo que quedó abierto cuando le sacaron el permiso mientras trabajaba).
  //
  // Administración es la excepción: se abre siempre porque «Acerca de» la ve todo el mundo (ahí está
  // la versión y el estado del acceso, que es lo primero que se pregunta cuando algo falla). Adentro,
  // la pantalla muestra sólo las secciones que correspondan. API Aseguradoras tampoco es un área de
  // permisos —no está en `AREAS`—, así que también pasa de largo acá; el gate lo hace la pantalla
  // misma, por rol (ver `ApiAseguradoras`), y `BarraLateral` la esconde del todo a quien no le toca.
  //
  // Cartera es la excepción al revés: cada sub-entrada se abre con el permiso de su propia área
  // (Asegurados con Clientes, Vencimientos con Renovaciones…), así que el gate mira la sección.
  //
  // Cobranzas hace lo mismo con su sublista (todas piden el área Cobranzas, y Comisiones además es
  // sólo para administradores, como la pestaña de siempre).
  if (!puedeAbrirDestino(modulo.id, seccion, puedeVer, usuario.rol)) {
    const nombre =
      modulo.id === 'cartera'
        ? (SECCIONES_CARTERA.find((item) => item.id === seccionDeCartera(seccion))?.nombre ?? modulo.nombre)
        : modulo.id === 'cobranzas'
          ? (SECCIONES_COBRANZAS.find((item) => item.id === seccionDeCobranzas(seccion))?.nombre ?? modulo.nombre)
          : modulo.nombre
    return (
      <Marco moduloActivo={moduloActivo} titulo={modulo.nombre} alElegir={ir}>
        <SinPermiso nombre={nombre} />
      </Marco>
    )
  }

  let contenido
  if (modulo.id === 'inicio') {
    // Un módulo con sublista de permisos propios (Cartera, Cobranzas) abre en la primera sección que se puede ver.
    contenido = (
      <Inicio
        alNavegar={(destino) => ir(destino, { seccion: primeraSeccionVisible(buscarModulo(destino), puedeVer, usuario.rol) })}
      />
    )
  } else if (modulo.id === 'cartera') {
    contenido = contenidoDeCartera(seccion)
  } else if (modulo.id === 'clientes') {
    contenido = <Clientes />
  } else if (modulo.id === 'leads') {
    contenido = <Leads />
  } else if (modulo.id === 'presupuestos') {
    contenido = <Presupuestos />
  } else if (modulo.id === 'multicotizador') {
    contenido = <Multicotizador />
  } else if (modulo.id === 'miLink') {
    contenido = <MiLink />
  } else if (modulo.id === 'tareas') {
    contenido = <Tareas />
  } else if (modulo.id === 'mensajes') {
    contenido = <Mensajes />
  } else if (modulo.id === 'polizas') {
    contenido = seccionDePolizas(seccion) === 'obtener' ? <ObtenerPolizas /> : <Polizas />
  } else if (modulo.id === 'renovaciones') {
    contenido = <Renovaciones />
  } else if (modulo.id === 'siniestros') {
    contenido = <Siniestros />
  } else if (modulo.id === 'cobranzas') {
    contenido = contenidoDeCobranzas(seccion)
  } else if (modulo.id === 'metricas') {
    contenido = <Metricas />
  } else if (modulo.id === 'reportes') {
    contenido = <Reportes />
  } else if (modulo.id === 'marketing') {
    contenido = <Marketing />
  } else if (modulo.id === 'companias') {
    contenido = <Companias />
  } else if (modulo.id === 'excel') {
    contenido = <GeneralExcel />
  } else if (modulo.id === 'administracion') {
    contenido = <Administracion />
  } else if (modulo.id === 'apiAseguradoras') {
    contenido = <ApiAseguradoras />
  } else {
    contenido = <Proximamente modulo={modulo} />
  }

  return (
    <Marco moduloActivo={moduloActivo} titulo={modulo.nombre} alElegir={ir}>
      <Suspense fallback={<CargandoModulo />}>{contenido}</Suspense>
    </Marco>
  )
}

/** Lo que se ve el instante en que un módulo se abre por primera vez y su código todavía está llegando. */
function CargandoModulo() {
  return (
    <div className="flex h-full items-center justify-center p-8 text-slate-400" role="status" aria-label="Cargando">
      <Icono nombre="cargando" tamano={24} className="animate-spin" />
    </div>
  )
}

/** El marco de siempre: barra lateral, barra superior y el contenido en el medio. */
function Marco({
  moduloActivo,
  titulo,
  alElegir,
  children,
}: {
  moduloActivo: IdModulo
  titulo: string
  alElegir: (destino: IdModulo) => void
  children: ReactNode
}) {
  return (
    <div className="flex h-full">
      <BarraLateral moduloActivo={moduloActivo} alElegir={alElegir} />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Arriba del aviso de actualización: que no se pueda guardar nada no puede quedar segundo. */}
        <BannerSinConexion />
        <AvisoDeLicencia />
        {/* La franja de la demo (sólo en la versión de demostración), con el atajo a «Servidor (VPS)». */}
        <BannerDemo
          alConectar={() => {
            pedirSeccionDeAdministracion('servidor')
            alElegir('administracion')
          }}
        />
        {/* Y la llamada en curso (14.0) arriba del aviso de actualización por lo mismo: mientras se
            está hablando hay que poder cortar desde cualquier pantalla. Debajo del banner de conexión,
            que es el que explica por qué no se puede guardar. */}
        <BarraDeLlamada />
        <AvisoActualizacion />
        <BarraSuperior titulo={titulo} />
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</main>
      </div>
      {/* Fuera del módulo activo: se cobra desde Cartera, desde la ficha del cliente y desde la caja. */}
      <PreguntaDeTicket />
      {/* Ídem: una tarea se cierra desde tres pantallas distintas y hasta desde otra computadora. */}
      <AvisoDeTareaHecha />
      {/* Un zumbido llega estando en cualquier pantalla: por eso el sonido y el cartel viven acá. */}
      <AvisoDeZumbido />
      {/* Uso laboral: a los 30 minutos del cierre del turno (con zumbido), y para el superadministrador, los
          pedidos de excepción que llegan. Ambos saltan en cualquier pantalla. */}
      <AvisoDeFinDeTurno />
      <AvisoDePedidosDeHorario />
      {/* Ídem la llamada que entra (14.0): el tono y la cara de quien llama, con atender y rechazar. */}
      <AvisoDeLlamadaEntrante />
      {/* Ídem: el rechazo por «ya lo cambió otro» (14.0) lo trae el ciclo de subida, esté abierta la
          pantalla que esté. */}
      <AvisoDePisado />
      {/* Igual que el resto de estos avisos: vive acá para saltar sin importar en qué pantalla se esté. */}
      <CartelActualizacionDisponible />
      {/* El asistente con IA (sólo consulta): el círculo de abajo a la derecha, en cualquier pantalla. */}
      <AsistenteIA />
      {/* Después de actualizar: qué cambió desde la última versión que vio esta persona. */}
      <CartelCambiosRecientes />
      {/* El mes nuevo lo abre solo el administrador al ingresar (y cada 30 minutos); no tiene pantalla. */}
      <AperturaAutomaticaDeMes />
    </div>
  )
}

function SinPermiso({ nombre }: { nombre: string }) {
  return (
    <div className="p-8">
      <Alerta tono="aviso">
        No tenés permiso para entrar a <strong className="font-semibold">{nombre}</strong>. Si lo necesitás para trabajar,
        pedíselo a un administrador: se configura en Administración → Permisos.
      </Alerta>
    </div>
  )
}
