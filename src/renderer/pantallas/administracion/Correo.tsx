// Administración → Correo: la cuenta (SMTP) con la que esta computadora manda las pólizas por mail
// desde Pólizas → Obtener pólizas. Es de esta computadora, no un ajuste compartido: no pasa por el VPS.
// La contraseña no vuelve nunca a la pantalla; dejarla vacía al guardar conserva la que estaba.
import { useEffect, useState } from 'react'
import type { CuentaDeCorreoVisible } from '../../../shared/tipos'
import { Alerta, Boton, Campo, Cargando, Tarjeta } from '../../componentes/ui'

export function Correo() {
  const [cuenta, setCuenta] = useState<CuentaDeCorreoVisible | null>(null)
  const [servidor, setServidor] = useState('smtp.gmail.com')
  const [puerto, setPuerto] = useState('465')
  const [seguro, setSeguro] = useState(true)
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const [remitente, setRemitente] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [probando, setProbando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const aplicar = (datos: CuentaDeCorreoVisible) => {
    setCuenta(datos)
    if (datos.servidor) {
      setServidor(datos.servidor)
      setPuerto(String(datos.puerto))
      setSeguro(datos.seguro)
    }
    setUsuario(datos.usuario)
    setRemitente(datos.remitente)
    setClave('')
  }

  useEffect(() => {
    void window.dm.correo.cuenta().then((resultado) => {
      if (resultado.ok) aplicar(resultado.datos)
      else setError(resultado.error)
    })
  }, [])

  const guardar = async () => {
    setGuardando(true)
    setError(null)
    setAviso(null)
    const resultado = await window.dm.correo.guardar({ servidor, puerto: Number(puerto), seguro, usuario, clave, remitente })
    setGuardando(false)
    if (resultado.ok) {
      aplicar(resultado.datos)
      setAviso('Se guardó la cuenta de correo de esta computadora.')
    } else setError(resultado.error)
  }

  const probar = async () => {
    setProbando(true)
    setError(null)
    setAviso(null)
    const resultado = await window.dm.correo.probar()
    setProbando(false)
    if (resultado.ok) setAviso(`Se mandó un mail de prueba a ${resultado.datos.email}.`)
    else setError(resultado.error)
  }

  if (!cuenta && !error) return <Cargando />

  return (
    <Tarjeta
      titulo="Correo para mandar pólizas"
      descripcion="La cuenta con la que esta computadora manda las pólizas por mail (Pólizas → Obtener pólizas). Con Gmail: servidor smtp.gmail.com, puerto 465 con SSL, y una «contraseña de aplicación» de la cuenta de Google, no la clave de siempre."
    >
      <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
        <Campo etiqueta="Servidor (SMTP)" value={servidor} onChange={(e) => setServidor(e.target.value)} placeholder="smtp.gmail.com" />
        <Campo etiqueta="Puerto" value={puerto} onChange={(e) => setPuerto(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="465" />
        <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
          <input type="checkbox" checked={seguro} onChange={(e) => setSeguro(e.target.checked)} />
          Conexión segura SSL/TLS directa (puerto 465). Destildala para el puerto 587 (STARTTLS).
        </label>
        <Campo etiqueta="Usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="agencia@gmail.com" />
        <Campo
          etiqueta="Contraseña"
          type="password"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          placeholder={cuenta?.tieneClave ? 'Guardada (dejala vacía para no cambiarla)' : ''}
        />
        <Campo
          etiqueta="Remitente (opcional)"
          ayuda="Con qué dirección sale el mail. Vacío: el usuario."
          value={remitente}
          onChange={(e) => setRemitente(e.target.value)}
        />
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <Boton variante="primario" cargando={guardando} onClick={() => void guardar()}>
          Guardar
        </Boton>
        <Boton icono="enviar" cargando={probando} disabled={!cuenta?.configurada} onClick={() => void probar()}>
          Mandar un mail de prueba
        </Boton>
      </div>
      <div className="mt-4 flex flex-col gap-2">
        {aviso && <Alerta tono="exito">{aviso}</Alerta>}
        {error && <Alerta tono="error">{error}</Alerta>}
      </div>
    </Tarjeta>
  )
}
