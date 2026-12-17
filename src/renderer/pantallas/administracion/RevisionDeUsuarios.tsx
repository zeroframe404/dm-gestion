// Administración → Ciberseguridad → Revisión de usuarios: los usuarios activos que hace más de 60 días que no ingresan
// (o que nunca ingresaron), para decidir si siguen trabajando en la agencia. Archivar los saca de la lista y les corta el
// acceso; se pueden restaurar desde Administración → Usuarios → Archivados.
import { useCallback, useEffect, useState } from 'react'
import { DIAS_SIN_INGRESAR, type UsuarioSinIngresar } from '../../../shared/seguridad'
import { Alerta, Boton, Cargando, Dialogo, Tarjeta } from '../../componentes/ui'

export function RevisionDeUsuarios() {
  const [lista, setLista] = useState<UsuarioSinIngresar[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [aArchivar, setAArchivar] = useState<UsuarioSinIngresar | null>(null)
  const [guardando, setGuardando] = useState(false)

  const cargar = useCallback(async () => {
    const resultado = await window.dm.seguridad.sinIngresar()
    if (resultado.ok) {
      setLista(resultado.datos)
      setError(null)
    } else setError(resultado.error)
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function archivar() {
    if (!aArchivar) return
    setGuardando(true)
    const resultado = await window.dm.usuarios.archivar(aArchivar.id, true)
    setGuardando(false)
    if (resultado.ok) {
      setAviso(`Se archivó a «${aArchivar.nombre}».`)
      setError(null)
      await cargar()
    } else setError(resultado.error)
    setAArchivar(null)
  }

  return (
    <Tarjeta
      titulo="Revisión de usuarios"
      descripcion={`Usuarios activos que hace más de ${DIAS_SIN_INGRESAR} días que no ingresan o que nunca ingresaron. Un usuario que ya no trabaja con un acceso abierto es una puerta que nadie vigila.`}
    >
      {aviso && (
        <div className="px-6 pb-4">
          <Alerta tono="exito">{aviso}</Alerta>
        </div>
      )}
      {error && (
        <div className="px-6 pb-4">
          <Alerta tono="error">{error}</Alerta>
        </div>
      )}
      {!lista ? (
        <Cargando texto="Revisando los ingresos…" />
      ) : lista.length === 0 ? (
        <p className="px-6 pb-8 text-center text-sm text-slate-500">Todos los usuarios activos ingresaron en los últimos {DIAS_SIN_INGRESAR} días.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {lista.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-4 px-6 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {u.nombre} <span className="font-mono text-xs font-normal text-slate-500">{u.usuario}</span>
                </p>
                <p className="text-xs text-slate-500">
                  {u.sucursalNombre} · {u.dias === null ? 'Nunca ingresó' : `Último ingreso hace ${u.dias} días`}
                </p>
              </div>
              <Boton tamano="sm" icono="bandeja" onClick={() => setAArchivar(u)}>
                Archivar
              </Boton>
            </li>
          ))}
        </ul>
      )}
      <Dialogo
        abierto={aArchivar !== null}
        ancho="sm"
        titulo={`¿Archivar a ${aArchivar?.nombre ?? ''}?`}
        alCerrar={() => setAArchivar(null)}
        pie={
          <>
            <Boton onClick={() => setAArchivar(null)} disabled={guardando}>
              Cancelar
            </Boton>
            <Boton variante="peligro" cargando={guardando} onClick={() => void archivar()}>
              Archivar
            </Boton>
          </>
        }
      >
        <p className="text-sm text-slate-600">Sale de la lista y no puede ingresar. Se conserva todo lo que hizo y se puede restaurar cuando quieras.</p>
      </Dialogo>
    </Tarjeta>
  )
}
