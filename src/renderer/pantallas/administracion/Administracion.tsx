// Módulo Administración: Usuarios y Permisos (sólo SUPER_ADMIN), la base y Google Drive (SUPER_ADMIN y
// ADMIN, y con permiso sobre el módulo), y Compañías, Impresora, Sincronizar, Control remoto y Acerca
// de, que las ve todo el mundo.
//
// Las cinco que ve todo el mundo son las que se necesitan con gente en el mostrador y sin tiempo de
// llamar a nadie: cuánto cubre una compañía después del vencimiento, la ticketeadora que tiene esta PC
// delante, forzar una sincronización cuando falta algo que cargó otra sucursal, la consola con la que
// se atiende una computadora que no anda, y la versión del programa. Ninguna configura nada que afecte
// a las demás computadoras.
import { useEffect, useMemo, useState } from 'react'
import { AvisoConexionGoogle } from '../../componentes/AvisoConexionGoogle'
import { BarraDePestanas, type ItemDePestana } from '../../componentes/BarraDePestanas'
import { useEsDemo } from '../../canal'
import { AlmacenamientoEnNube } from './AlmacenamientoEnNube'
import { usePermisos } from '../../contexto/Permisos'
import { useUsuarioActual } from '../../contexto/Sesion'
import { AcercaDe } from './AcercaDe'
import { BaseDeDatos } from './BaseDeDatos'
import { CatalogoVehiculos } from './CatalogoVehiculos'
import { Companias } from './Companias'
import { ConexionGoogle } from './ConexionGoogle'
import { ControlRemoto } from './ControlRemoto'
import { ImportarGoogle } from './ImportarGoogle'
import { AltaDesdeExcel } from './AltaDesdeExcel'
import { Impresora } from './Impresora'
import { Correo } from './Correo'
import { Permisos } from './Permisos'
import { RedesSociales } from './RedesSociales'
import { RegistroDeMensajes } from './RegistroDeMensajes'
import { RegistroDeLaIa } from './RegistroDeLaIa'
import { alPedirSeccion, tomarSeccionPedida } from './seccionPedida'
import { ServidorVps } from './ServidorVps'
import { Sincronizacion } from './Sincronizacion'
import { SincronizarTodo } from './SincronizarTodo'
import { Usuarios } from './Usuarios'
import { Ciberseguridad } from './Ciberseguridad'
import { Catalogos } from './Catalogos'
import { Marca } from './Marca'
import { Licencia } from './Licencia'

type IdSeccion =
  | 'servidor'
  | 'usuarios'
  | 'permisos'
  | 'ciberseguridad'
  | 'licencia'
  | 'registromensajes'
  | 'registroia'
  | 'marca'
  | 'catalogos'
  | 'companias'
  | 'impresora'
  | 'sincronizar'
  | 'almacenamiento'
  | 'basededatos'
  | 'google'
  | 'importar'
  | 'altaExcel'
  | 'sincronizacion'
  | 'redessociales'
  | 'vehiculos'
  | 'controlremoto'
  | 'acerca'
  | 'correo'

export function Administracion() {
  const usuario = useUsuarioActual()
  const { puedeVer } = usePermisos()
  const esDemo = useEsDemo()

  // Las secciones visibles dependen del rol y del permiso sobre Administración. El proceso principal
  // vuelve a controlarlo en cada llamado. «Acerca de» está siempre: es donde se ve la versión, la
  // carpeta de datos y el estado del acceso, y eso lo necesita cualquiera para pedir ayuda.
  const secciones = useMemo<ItemDePestana<IdSeccion>[]>(() => {
    const lista: ItemDePestana<IdSeccion>[] = []
    // En la demo, primero y para cualquier rol: cómo se conecta el programa al servidor de la agencia
    // que lo compre. Es la pregunta que hace todo el que la prueba.
    if (esDemo) lista.push({ id: 'servidor', nombre: 'Servidor (VPS)', icono: 'nube', ayuda: 'administracion.servidor' })
    if (usuario.rol === 'SUPER_ADMIN') {
      lista.push({ id: 'usuarios', nombre: 'Usuarios', icono: 'clientes', ayuda: 'administracion.usuarios' })
      lista.push({ id: 'permisos', nombre: 'Permisos', icono: 'candado', ayuda: 'administracion.permisos' })
      // Lo que cuida el acceso al programa (hoy, el control de horarios): sólo del superadministrador.
      lista.push({ id: 'marca', nombre: 'Marca', icono: 'escudo', ayuda: 'administracion.marca' })
      lista.push({ id: 'catalogos', nombre: 'Sucursales y ramas', icono: 'clientes', ayuda: 'administracion.catalogos' })
      lista.push({ id: 'ciberseguridad', nombre: 'Ciberseguridad', icono: 'escudo', ayuda: 'administracion.ciberseguridad' })
      // La licencia de la agencia: vencimiento, computadoras en uso y renovación (no existe en la demo).
      if (!esDemo) lista.push({ id: 'licencia', nombre: 'Licencia', icono: 'candado', ayuda: 'administracion.licencia' })
      // Una agencia nueva carga su propio Excel en la base vacía (una sola vez). En la demo la base ya viene cargada.
      if (!esDemo) lista.push({ id: 'altaExcel', nombre: 'Alta desde Excel', icono: 'subir', ayuda: 'administracion.altaExcel' })
      // El registro del chat interno: todo lo que se dijo, incluidas las conversaciones en las que el
      // superadministrador no está y los mensajes que alguien borró.
      lista.push({ id: 'registromensajes', nombre: 'Registro de mensajes', icono: 'mensaje', ayuda: 'administracion.registromensajes' })
      // Lo mismo, pero de lo que se habló con la IA del programa.
      lista.push({ id: 'registroia', nombre: 'Registro de la IA', icono: 'chispa', ayuda: 'administracion.registroia' })
    }
    // Compañías la ve todo el equipo: los días de cobertura financiera de cada compañía son los que
    // decidieron el color de la fila que el mostrador tiene delante, y saber si una renueva sola o a
    // mano es la mitad de una llamada. Tocarla sigue siendo de administradores, y el porcentaje de
    // comisión no le llega a un empleado.
    lista.push({ id: 'companias', nombre: 'Compañías', icono: 'escudo', ayuda: 'administracion.companias' })
    // La impresora la ve y la configura cualquiera, con el rol que sea: es la ticketeadora que tiene
    // la PC del mostrador delante, y quien cobra es quien necesita apagarla, cambiarla o dejar de
    // gastar papel sin esperar a un administrador.
    lista.push({ id: 'impresora', nombre: 'Impresora', icono: 'impresora', ayuda: 'administracion.impresora' })
    // La cuenta de correo de esta computadora para mandar pólizas por mail: lleva una contraseña, así
    // que sólo la configuran los administradores.
    if (usuario.rol !== 'EMPLEADO') lista.push({ id: 'correo', nombre: 'Correo', icono: 'enviar', ayuda: 'administracion.correo' })
    // Y forzar una sincronización, por si la automática falla: es el jueves a la mañana con gente en
    // el mostrador y una cuota que se cargó ayer en otra sucursal y no aparece.
    lista.push({ id: 'sincronizar', nombre: 'Sincronizar', icono: 'nube', ayuda: 'administracion.sincronizar' })
    if (usuario.rol !== 'EMPLEADO' && puedeVer('administracion')) {
      // Desde la v12 la base vive en el VPS: primero lo que se usa (base y sincronización), y Google
      // queda al final, reencuadrado como lo que es ahora: la cuenta para Drive (respaldos y adjuntos).
      lista.push({ id: 'basededatos', nombre: 'Base de datos', icono: 'nube', ayuda: 'administracion.basededatos' })
      lista.push({ id: 'sincronizacion', nombre: 'Sincronización', icono: 'nube', ayuda: 'administracion.sincronizacion' })
      lista.push({ id: 'importar', nombre: 'Reimportar la base', icono: 'nubeBajada', ayuda: 'administracion.importar' })
      lista.push({ id: 'almacenamiento', nombre: 'Almacenamiento en nube', icono: 'nube', ayuda: 'administracion.almacenamiento' })
      lista.push({ id: 'google', nombre: 'Google Drive', icono: 'nube', ayuda: 'administracion.google' })
      lista.push({ id: 'redessociales', nombre: 'Redes sociales', icono: 'instagram', ayuda: 'administracion.redessociales' })
      lista.push({ id: 'vehiculos', nombre: 'Catálogo de vehículos', icono: 'auto', ayuda: 'administracion.vehiculos' })
    }
    // El control remoto lo ve CUALQUIER rol. Es la pantalla que hace falta justo cuando en una
    // sucursal hay algo que no anda y hay gente esperando en el mostrador: pedirle a un administrador
    // que pase la dirección no protege nada —la consola pide su propia clave del otro lado— y lo único
    // que agrega es la espera.
    lista.push({ id: 'controlremoto', nombre: 'Control remoto', icono: 'cuadricula', ayuda: 'administracion.controlremoto' })
    lista.push({ id: 'acerca', nombre: 'Acerca de', icono: 'info', ayuda: 'administracion.acerca' })
    return lista
  }, [esDemo, puedeVer, usuario.rol])

  const [seccionActiva, setSeccionActiva] = useState<IdSeccion>(() => (tomarSeccionPedida() as IdSeccion | null) ?? secciones[0]?.id ?? 'acerca')
  useEffect(() => alPedirSeccion((pedida) => setSeccionActiva(pedida as IdSeccion)), [])
  const seccion = secciones.some((candidata) => candidata.id === seccionActiva) ? seccionActiva : 'acerca'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* El mismo cartel que Inicio, también acá: es la pantalla a la que alguien llega cuando le
          avisaron que falta cargar algo. La pestaña «Google Drive» sólo la ven SUPER_ADMIN y ADMIN,
          así que para un empleado éste es el único lugar de Administración donde puede enterarse. */}
      <AvisoConexionGoogle className="px-8 pt-6" />

      <BarraDePestanas
        etiqueta="Secciones de administración"
        prefijo="administracion"
        items={secciones}
        activa={seccion}
        alElegir={setSeccionActiva}
      />

      <div
        id={`panel-administracion-${seccion}`}
        role="tabpanel"
        aria-labelledby={`tab-administracion-${seccion}`}
        className="min-w-0 flex-1 overflow-y-auto p-8"
      >
        {seccion === 'servidor' && <ServidorVps />}
        {seccion === 'usuarios' && <Usuarios />}
        {seccion === 'permisos' && <Permisos />}
        {seccion === 'marca' && <Marca />}
        {seccion === 'catalogos' && <Catalogos />}
        {seccion === 'ciberseguridad' && <Ciberseguridad />}
        {seccion === 'licencia' && <Licencia />}
        {seccion === 'registromensajes' && <RegistroDeMensajes />}
        {seccion === 'registroia' && <RegistroDeLaIa />}
        {seccion === 'companias' && <Companias />}
        {seccion === 'impresora' && <Impresora />}
        {seccion === 'correo' && <Correo />}
        {seccion === 'sincronizar' && <SincronizarTodo />}
        {seccion === 'basededatos' && <BaseDeDatos />}
        {seccion === 'almacenamiento' && <AlmacenamientoEnNube />}
        {seccion === 'google' && <ConexionGoogle />}
        {seccion === 'importar' && <ImportarGoogle />}
        {seccion === 'altaExcel' && <AltaDesdeExcel />}
        {seccion === 'sincronizacion' && <Sincronizacion />}
        {seccion === 'redessociales' && <RedesSociales />}
        {seccion === 'vehiculos' && <CatalogoVehiculos />}
        {seccion === 'controlremoto' && <ControlRemoto />}
        {seccion === 'acerca' && <AcercaDe />}
      </div>
    </div>
  )
}
