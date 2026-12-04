// API Aseguradoras → Rivadavia: la cuenta de la «API Broker» de Seguros Rivadavia, con la que el
// multicotizador cotiza autos y motos en Rivadavia y la póliza baja su PDF («De la compañía»).
//
// Igual que las pestañas de RUS, Mercantil y Equidad, LA CUENTA VIVE EN CADA COMPUTADORA: Rivadavia no
// exige que los pedidos salgan de una IP dada de alta, así que cada PC le habla directo, sin pasar por el
// VPS. Se carga una vez acá, viaja al servidor como el ajuste compartido `rivadaviaApi` y el resto la
// adopta al abrir el programa: por eso están el renglón de si esta computadora está al día y «Traer del
// servidor».
//
// Son dos cosas que da Rivadavia por separado: las credenciales de la API (usuario, contraseña, client_id
// y client_secret, las mismas para toda la agencia) y el número de productor con su clave personal, que
// Rivadavia pide en cada cotización y consulta. Las contraseñas y el client_secret no vuelven a esta
// pantalla —el proceso principal no los manda— y los campos aparecen siempre vacíos: escribir uno nuevo
// lo reemplaza, dejarlo vacío conserva el que había. Del client_secret se muestra el final.
import { useCallback, useEffect, useState } from 'react'
import { AMBIENTES_RIVADAVIA, NOMBRE_AMBIENTE_RIVADAVIA, type AmbienteRivadavia, type EstadoDeRivadavia, type PruebaDeRivadavia } from '../../../shared/tipos'
import { EstadoCompartido } from '../../componentes/EstadoCompartido'
import { Alerta, Boton, Campo, CampoClave, Cargando, Selector, Tarjeta } from '../../componentes/ui'
import { usePuedeEditar } from '../../contexto/Permisos'
import { useUsuarioActual } from '../../contexto/Sesion'

/** El ambiente dentro de una frase: «la cuenta de producción». */
const AMBIENTE_EN_FRASE: Record<AmbienteRivadavia, string> = { produccion: 'producción', test: 'test' }

const PORTAL_DE_RIVADAVIA = 'apiportaltest.apps.segurosrivadavia.com'

function cuando(iso: string | null): string {
  if (!iso) return 'nunca'
  const fecha = new Date(iso)
  return Number.isNaN(fecha.getTime()) ? iso : fecha.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Un código sin espacios, como lo guarda el proceso principal. */
function sinEspacios(valor: string): string {
  return valor.replace(/\s/g, '')
}

export function Rivadavia() {
  const usuario = useUsuarioActual()
  const puedeEditar = usePuedeEditar('administracion') && (usuario.rol === 'SUPER_ADMIN' || usuario.rol === 'ADMIN')

  const [estado, setEstado] = useState<EstadoDeRivadavia | null>(null)
  const [ambiente, setAmbiente] = useState<AmbienteRivadavia>('produccion')
  const [usuarioApi, setUsuarioApi] = useState('')
  const [clave, setClave] = useState('')
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [productor, setProductor] = useState('')
  const [claveProductor, setClaveProductor] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [probando, setProbando] = useState(false)
  const [prueba, setPrueba] = useState<PruebaDeRivadavia | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  // Lo que devuelve el proceso principal pasa a los campos: es lo que quedó guardado de verdad.
  const mostrar = useCallback((datos: EstadoDeRivadavia) => {
    setEstado(datos)
    setAmbiente(datos.ambiente)
    setUsuarioApi(datos.usuario)
    setClientId(datos.clientId)
    setProductor(datos.productor)
  }, [])

  const cargar = useCallback(async () => {
    const resultado = await window.dm.rivadavia.estado()
    if (resultado.ok) {
      mostrar(resultado.datos)
    } else {
      setError(resultado.error)
    }
  }, [mostrar])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const limpiarSecretos = () => {
    // Ni las contraseñas ni el client_secret se dejan en memoria más de lo necesario.
    setClave('')
    setClientSecret('')
    setClaveProductor('')
  }

  const guardar = async () => {
    setGuardando(true)
    setError(null)
    setAviso(null)
    setPrueba(null)
    const resultado = await window.dm.rivadavia.guardarCredenciales({ ambiente, usuario: usuarioApi, clave, clientId, clientSecret, productor, claveProductor })
    setGuardando(false)
    if (resultado.ok) {
      mostrar(resultado.datos)
      limpiarSecretos()
      setAviso(
        resultado.datos.compartido?.error
          ? 'La cuenta se guardó en esta computadora. Al resto no se pudo mandar: mirá el aviso de acá abajo. Probá la conexión antes de cotizar.'
          : 'La cuenta de Rivadavia quedó guardada y salió para el resto de las computadoras. Probá la conexión antes de cotizar.',
      )
    } else {
      setError(resultado.error)
    }
  }

  const borrar = async () => {
    const seguro = window.confirm(
      'Se saca la cuenta de Rivadavia de esta computadora y del servidor: el multicotizador deja de cotizar en Rivadavia y no se pueden bajar sus pólizas hasta que se cargue otra. ¿Seguir?',
    )
    if (!seguro) return
    setGuardando(true)
    setError(null)
    setAviso(null)
    setPrueba(null)
    const resultado = await window.dm.rivadavia.borrarCredenciales()
    setGuardando(false)
    if (resultado.ok) {
      mostrar(resultado.datos)
      limpiarSecretos()
      if (resultado.datos.compartido?.enElServidor || resultado.datos.compartido?.error) {
        setError(
          `Se sacó la cuenta de Rivadavia de esta computadora, pero el servidor todavía la tiene${resultado.datos.compartido.error ? ` (${resultado.datos.compartido.error})` : ''}. ` +
            'Volvé a tocar «Sacarla»: si no, al abrir el programa esta computadora la vuelve a tomar del servidor.',
        )
      } else {
        setAviso('Se sacó la cuenta de Rivadavia de esta computadora y del servidor.')
      }
    } else {
      setError(resultado.error)
    }
  }

  const traer = async () => {
    if (estado?.configurada && !window.confirm('Se reemplaza la cuenta de Rivadavia de esta computadora por la que tiene el servidor. ¿Seguir?')) return
    setGuardando(true)
    setError(null)
    setAviso(null)
    setPrueba(null)
    const resultado = await window.dm.rivadavia.traerDelServidor()
    setGuardando(false)
    if (resultado.ok) {
      mostrar(resultado.datos)
      limpiarSecretos()
      setAviso('Esta computadora tomó la cuenta de Rivadavia que tiene el servidor.')
    } else {
      setError(resultado.error)
    }
  }

  const probar = async () => {
    setProbando(true)
    setPrueba(null)
    setError(null)
    const resultado = await window.dm.rivadavia.probar()
    setProbando(false)
    if (resultado.ok) {
      setPrueba(resultado.datos)
    } else {
      setError(resultado.error)
    }
  }

  if (!estado) return error ? <Alerta tono="error">{error}</Alerta> : <Cargando />

  const compartido = estado.compartido
  const productorInvalido = sinEspacios(productor) !== '' && !/^\d{1,5}$/.test(sinEspacios(productor))
  const claveProductorLarga = claveProductor.trim().length > 10
  // Sin cuenta guardada hay que escribir todo; con cuenta, lo vacío conserva lo que había.
  const faltaUnSecreto = !estado.configurada && (!clave.trim() || !clientSecret.trim() || !claveProductor.trim())
  const puedeTraer = puedeEditar && compartido !== null && compartido.enElServidor && !compartido.alDia && !compartido.error

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      {error && <Alerta tono="error">{error}</Alerta>}
      {aviso && <Alerta tono="exito">{aviso}</Alerta>}

      <Tarjeta
        titulo="Conexión con Seguros Rivadavia"
        descripcion="Con esto, el multicotizador cotiza autos y motos en Rivadavia junto con las demás compañías (la póliza se emite desde el portal de Rivadavia) y, desde la póliza, se baja su PDF y los recibos de pago («De la compañía»). Rivadavia no pide una IP dada de alta: cada computadora le habla directo con esta cuenta, que se carga una vez acá y el resto adopta al abrir el programa."
        acciones={
          puedeEditar && (
            <>
              {(estado.configurada || estado.compartido?.enElServidor) && (
                <Boton icono="basura" onClick={() => void borrar()} disabled={guardando}>
                  Sacarla
                </Boton>
              )}
              <Boton
                variante="primario"
                icono="ok"
                onClick={() => void guardar()}
                cargando={guardando}
                disabled={!usuarioApi.trim() || !clientId.trim() || faltaUnSecreto || !sinEspacios(productor) || productorInvalido || claveProductorLarga}
              >
                Guardar
              </Boton>
            </>
          )
        }
      >
        <div className="flex flex-col gap-4">
          {estado.configurada ? (
            <Alerta tono="exito">
              Cuenta cargada en esta computadora{estado.actualizadoEn ? ` el ${cuando(estado.actualizadoEn)}` : ''}: usuario {estado.usuario}, ambiente de{' '}
              {AMBIENTE_EN_FRASE[estado.ambiente]}, client_id {estado.clientId} (client_secret terminado en {estado.finDeClientSecret}), productor {estado.productor}
              {estado.tieneClaveProductor ? ' con su clave' : ''}.
            </Alerta>
          ) : (
            <Alerta tono="aviso">
              Todavía no hay una cuenta de Rivadavia en esta computadora: el multicotizador no cotiza en Rivadavia hasta cargarla
              {compartido?.enElServidor ? ' o traer la que tiene el servidor' : ''}.
            </Alerta>
          )}

          <div className="flex flex-col gap-2">
            <EstadoCompartido
              estado={compartido}
              nombre="la cuenta de Rivadavia"
              comoSeCarga="La carga un administrador una sola vez y el resto la adopta al abrir el programa."
            />
            {puedeTraer && (
              <div className="flex flex-wrap items-center gap-3">
                <Boton icono="nubeBajada" onClick={() => void traer()} disabled={guardando}>
                  Traer del servidor
                </Boton>
                <span className="text-xs text-slate-500">Toma ya la cuenta del servidor, sin esperar a volver a abrir el programa.</span>
              </div>
            )}
          </div>

          <Selector
            etiqueta="Ambiente"
            value={ambiente}
            onChange={(evento) => setAmbiente(evento.target.value as AmbienteRivadavia)}
            disabled={!puedeEditar}
            opciones={AMBIENTES_RIVADAVIA.map((a) => ({ valor: a, texto: NOMBRE_AMBIENTE_RIVADAVIA[a] }))}
            ayuda="Rivadavia da credenciales distintas para test y para producción (otra contraseña, otro client_id y otro client_secret). Lo que se cotiza en test no vale para el cliente."
          />

          <p className="text-sm font-semibold text-slate-900">Credenciales de la API (las dio Rivadavia para la agencia)</p>
          <Campo
            etiqueta="Usuario de la API"
            value={usuarioApi}
            onChange={(evento) => setUsuarioApi(evento.target.value)}
            disabled={!puedeEditar}
            placeholder="El usuario que mandó Rivadavia para la API Broker"
            autoComplete="off"
          />
          <CampoClave
            etiqueta="Contraseña de la API"
            value={clave}
            onChange={(evento) => setClave(evento.target.value)}
            disabled={!puedeEditar}
            placeholder={estado.configurada ? '•••••••• (dejala vacía para conservar la guardada)' : ''}
            ayuda="La del ambiente elegido. No es la del portal de documentación: es la de «Api Broker»."
            autoComplete="off"
          />
          <Campo
            etiqueta="client_id"
            value={clientId}
            onChange={(evento) => setClientId(evento.target.value)}
            disabled={!puedeEditar}
            placeholder="Una tira corta de letras y números"
            className="font-mono"
            autoComplete="off"
          />
          <CampoClave
            etiqueta="client_secret"
            value={clientSecret}
            onChange={(evento) => setClientSecret(evento.target.value)}
            disabled={!puedeEditar}
            placeholder={estado.configurada ? `•••••••• (termina en ${estado.finDeClientSecret}; dejalo vacío para conservarlo)` : ''}
            ayuda="Va junto con el client_id; con ellos, el usuario y la contraseña se pide el token al SSO de Rivadavia."
            autoComplete="off"
          />

          <p className="text-sm font-semibold text-slate-900">El productor con el que se opera</p>
          <Campo
            etiqueta="Número de productor"
            value={productor}
            onChange={(evento) => setProductor(evento.target.value)}
            disabled={!puedeEditar}
            inputMode="numeric"
            placeholder="El número de PAS en Rivadavia"
            className="tabular-nums"
            error={productorInvalido ? 'El número de productor de Rivadavia es numérico (hasta 5 números).' : null}
            ayuda="Rivadavia lo pide en cada cotización, consulta de cartera y pedido de PDF."
            autoComplete="off"
          />
          <CampoClave
            etiqueta="Clave personal del productor"
            value={claveProductor}
            onChange={(evento) => setClaveProductor(evento.target.value)}
            disabled={!puedeEditar}
            placeholder={estado.tieneClaveProductor ? '•••••••• (dejala vacía para conservar la guardada)' : ''}
            error={claveProductorLarga ? 'La clave del productor tiene como máximo 10 caracteres.' : null}
            ayuda="La contraseña de ese número de PAS en Rivadavia. Si cambiás el número de productor, escribila de nuevo."
            autoComplete="off"
          />

          {puedeEditar && (
            <div className="flex flex-wrap items-center gap-3">
              <Boton icono="enlace" onClick={() => void probar()} cargando={probando} disabled={!estado.configurada}>
                Probar conexión
              </Boton>
              <span className="text-xs text-slate-500">Prueba la cuenta guardada en esta computadora, no lo que está escrito: si cambiaste algo, guardá primero.</span>
            </div>
          )}

          {prueba && <Alerta tono={prueba.ok ? 'exito' : 'error'}>{prueba.detalle}</Alerta>}

          {!puedeEditar && (
            <Alerta tono="info">La cuenta de Rivadavia la carga un administrador con permiso para editar Administración: vale para todas las computadoras.</Alerta>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">De dónde sale cada dato</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                El usuario, la contraseña, el client_id y el client_secret vienen en el mail de Rivadavia, uno para «Api Broker Test» y otro para «Api Broker
                Producción». El del portal de documentación (<code className="rounded bg-white px-1 font-mono text-xs">{PORTAL_DE_RIVADAVIA}</code>) no va acá.
              </li>
              <li>El número de productor y su clave personal son los del PAS con el que trabaja la agencia en Rivadavia.</li>
              <li>
                Rivadavia identifica el vehículo por su código de InfoAuto. Para encontrarlo por nombre se usa la tabla de InfoAuto que baja ATM (API Aseguradoras → ATM);
                si no está, sirve el código elegido al cotizar en ATM o Mercantil Andina.
              </li>
            </ul>
          </div>
        </div>
      </Tarjeta>
    </div>
  )
}
