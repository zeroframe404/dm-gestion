// Administración → Ciberseguridad → Registro y sesiones: quién ingresó, quién falló, qué se hizo de sensible, y las
// sesiones abiertas ahora (con botón para cerrar una). Sólo del superadministrador; sale del servidor.
import { useCallback, useEffect, useState } from 'react'
import { ETIQUETA_DE_EVENTO, type EventoDeSeguridad, type SesionAbierta } from '../../../shared/seguridad'
import { RangoDeFecha } from '../../componentes/RangoDeFecha'
import { Alerta, Boton, Campo, Cargando, Dialogo, Etiqueta, Selector, Tarjeta, fechaCorta, haceCuanto } from '../../componentes/ui'

function fechaHora(iso: string): string {
  const fecha = new Date(iso)
  return Number.isNaN(fecha.getTime())
    ? iso
    : fecha.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const TONO_FALLO = new Set(['ingreso-fallido', 'ingreso-bloqueado'])

export function RegistroDeSeguridad() {
  const [tipo, setTipo] = useState('')
  const [usuario, setUsuario] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [eventos, setEventos] = useState<EventoDeSeguridad[] | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const buscar = useCallback(async () => {
    setCargando(true)
    setError(null)
    const resultado = await window.dm.seguridad.eventos({ tipo, usuario, desde, hasta })
    setCargando(false)
    if (resultado.ok) setEventos(resultado.datos)
    else setError(resultado.error)
  }, [tipo, usuario, desde, hasta])

  useEffect(() => {
    void buscar()
    // Sólo al abrir: después se busca con el botón.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex flex-col gap-4">
      <SesionesAbiertas />
      <Tarjeta titulo="Registro de seguridad" descripcion="Ingresos, ingresos fallidos y acciones sensibles de los últimos 6 meses. No se puede borrar desde el programa.">
        <div className="flex flex-wrap items-end gap-3 px-6 pb-4">
          <div className="w-64">
            <Selector
              etiqueta="Qué pasó"
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
              opciones={[{ valor: '', texto: 'Todo' }, ...Object.entries(ETIQUETA_DE_EVENTO).map(([valor, texto]) => ({ valor, texto }))]}
            />
          </div>
          <div className="w-48">
            <Campo etiqueta="Persona" value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Usuario de ingreso" />
          </div>
          <RangoDeFecha
            etiqueta="Fecha"
            desde={desde}
            hasta={hasta}
            alCambiar={(d, h) => {
              setDesde(d)
              setHasta(h)
            }}
          />
          <Boton variante="primario" icono="lupa" cargando={cargando} onClick={() => void buscar()}>
            Buscar
          </Boton>
        </div>
        {error && (
          <div className="px-6 pb-4">
            <Alerta tono="error">{error}</Alerta>
          </div>
        )}
        {!eventos ? (
          <Cargando texto="Cargando el registro…" />
        ) : eventos.length === 0 ? (
          <p className="px-6 pb-8 text-center text-sm text-slate-500">No hay nada que coincida.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-y border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                  <th className="px-4 py-2 pl-6">Cuándo</th>
                  <th className="px-4 py-2">Qué</th>
                  <th className="px-4 py-2">Persona</th>
                  <th className="px-4 py-2">Sobre</th>
                  <th className="px-4 py-2 pr-6">Desde</th>
                </tr>
              </thead>
              <tbody>
                {eventos.map((e) => (
                  <tr key={e.id} className="border-b border-slate-100 last:border-b-0">
                    <td className="whitespace-nowrap px-4 py-2 pl-6 text-slate-600">{fechaHora(e.creadoEn)}</td>
                    <td className="px-4 py-2">
                      <Etiqueta tono={TONO_FALLO.has(e.tipo) ? 'peligro' : e.tipo === 'ingreso-ip-nueva' ? 'aviso' : 'neutro'}>
                        {ETIQUETA_DE_EVENTO[e.tipo] ?? e.tipo}
                      </Etiqueta>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{e.usuario || '—'}</td>
                    <td className="px-4 py-2 text-slate-700">
                      {e.objetivo || '—'}
                      {e.detalle && <span className="block text-xs text-slate-400">{e.detalle}</span>}
                    </td>
                    <td className="px-4 py-2 pr-6 text-xs text-slate-500">
                      {e.ip || '—'}
                      {e.equipo && <span className="block">{e.equipo}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
    </div>
  )
}

function SesionesAbiertas() {
  const [sesiones, setSesiones] = useState<SesionAbierta[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aCerrar, setACerrar] = useState<SesionAbierta | null>(null)
  const [cerrando, setCerrando] = useState(false)

  const cargar = useCallback(async () => {
    const resultado = await window.dm.seguridad.sesiones()
    if (resultado.ok) {
      setSesiones(resultado.datos)
      setError(null)
    } else setError(resultado.error)
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function cerrar() {
    if (!aCerrar) return
    setCerrando(true)
    const resultado = await window.dm.seguridad.cerrarSesion(aCerrar.id)
    setCerrando(false)
    if (resultado.ok) {
      setSesiones(resultado.datos)
      setACerrar(null)
    } else {
      setError(resultado.error)
      setACerrar(null)
    }
  }

  return (
    <Tarjeta
      titulo="Sesiones abiertas"
      descripcion="Quién tiene el programa abierto y desde dónde. Si una computadora se perdió o alguien se fue, cerrá su sesión: tiene que volver a ingresar."
      acciones={
        <Boton icono="refrescar" onClick={() => void cargar()}>
          Actualizar
        </Boton>
      }
    >
      {error && (
        <div className="px-6 pb-4">
          <Alerta tono="error">{error}</Alerta>
        </div>
      )}
      {!sesiones ? (
        <Cargando texto="Cargando sesiones…" />
      ) : sesiones.length === 0 ? (
        <p className="px-6 pb-8 text-center text-sm text-slate-500">No hay sesiones abiertas.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {sesiones.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-4 px-6 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">
                  {s.usuario}
                  {s.esLaTuya && <span className="ml-2 text-xs font-medium text-slate-400">(esta sesión)</span>}
                </p>
                <p className="text-xs text-slate-500">
                  {s.equipo || 'Computadora sin nombre'} · IP {s.ip || '—'} · ingresó el {fechaCorta(s.creadaEn)} · último uso {haceCuanto(s.ultimoUsoEn)}
                </p>
              </div>
              <Boton variante="peligro" tamano="sm" disabled={s.esLaTuya} onClick={() => setACerrar(s)}>
                Cerrar sesión
              </Boton>
            </li>
          ))}
        </ul>
      )}
      <Dialogo
        abierto={aCerrar !== null}
        ancho="sm"
        titulo={`¿Cerrar la sesión de ${aCerrar?.usuario ?? ''}?`}
        alCerrar={() => setACerrar(null)}
        pie={
          <>
            <Boton onClick={() => setACerrar(null)} disabled={cerrando}>
              Cancelar
            </Boton>
            <Boton variante="peligro" cargando={cerrando} onClick={() => void cerrar()}>
              Cerrar sesión
            </Boton>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          La persona sale del programa en su computadora y tiene que ingresar de nuevo. No pierde lo que ya guardó.
        </p>
      </Dialogo>
    </Tarjeta>
  )
}
