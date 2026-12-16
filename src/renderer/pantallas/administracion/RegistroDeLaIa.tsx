// Administración → Registro de la IA: lo que se habló con el asistente con IA.
//
// Es del superadministrador y de nadie más (la pestaña sólo se arma para SUPER_ADMIN, el manejador de IPC
// pide el rol y el servicio lo vuelve a pedir). Lo mismo que el registro de mensajes, pero de la
// conversación entre cada persona y la IA: qué preguntó, qué contestó, qué consultó y qué cambios
// propuso la IA con lo que la persona decidió (confirmó o canceló).
import { useCallback, useEffect, useState } from 'react'
import type { RegistroDeIa } from '../../../shared/asistente'
import { RangoDeFecha } from '../../componentes/RangoDeFecha'
import { Alerta, Boton, Campo, Cargando, Etiqueta, Tarjeta } from '../../componentes/ui'

function fechaLegible(iso: string): string {
  const fecha = new Date(iso)
  if (Number.isNaN(fecha.getTime())) return iso
  return fecha.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const NOMBRE_DEL_ROL = { SUPER_ADMIN: 'Superadministrador', ADMIN: 'Administrador', EMPLEADO: 'Usuario' } as const

export function RegistroDeLaIa() {
  const [usuario, setUsuario] = useState('')
  const [tipo, setTipo] = useState<'' | 'pregunta' | 'accion'>('')
  const [texto, setTexto] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [pagina, setPagina] = useState(1)
  const [registro, setRegistro] = useState<RegistroDeIa | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const buscar = useCallback(
    async (quePagina: number) => {
      setCargando(true)
      setError(null)
      const respuesta = await window.dm.asistente.registro({
        usuario,
        tipo,
        texto: texto.trim(),
        // Los días del campo viajan como día suelto; el proceso principal los vuelve el principio y el final del día.
        desde: desde || null,
        hasta: hasta || null,
        pagina: quePagina,
      })
      setCargando(false)
      if (!respuesta.ok) {
        setError(respuesta.error)
        return
      }
      setRegistro(respuesta.datos)
      setPagina(respuesta.datos.pagina)
    },
    [usuario, tipo, texto, desde, hasta],
  )

  useEffect(() => {
    void buscar(1)
    // Sólo al abrir: después se busca con el botón.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const paginas = registro ? Math.max(1, Math.ceil(registro.total / registro.porPagina)) : 1

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <Alerta tono="info">
        Acá queda lo que cada persona le preguntó a la IA, lo que ella contestó y los cambios que propuso (con lo que la persona decidió). Es del
        superadministrador.
      </Alerta>

      <Tarjeta titulo="Buscar">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex w-52 flex-col gap-1 text-sm font-medium text-slate-700">
            Persona
            <select
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900"
            >
              <option value="">Todas</option>
              {registro?.personas.map((p) => (
                <option key={p.clave} value={p.clave}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="flex w-44 flex-col gap-1 text-sm font-medium text-slate-700">
            Qué
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as '' | 'pregunta' | 'accion')}
              className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900"
            >
              <option value="">Preguntas y acciones</option>
              <option value="pregunta">Sólo preguntas</option>
              <option value="accion">Sólo acciones</option>
            </select>
          </label>
          <div className="w-64">
            <Campo etiqueta="Texto" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Qué se preguntó o contestó" />
          </div>
          <RangoDeFecha
            etiqueta="Fecha"
            desde={desde}
            hasta={hasta}
            alCambiar={(nuevoDesde, nuevoHasta) => {
              setDesde(nuevoDesde)
              setHasta(nuevoHasta)
            }}
          />
          <Boton variante="primario" icono="lupa" cargando={cargando} onClick={() => void buscar(1)}>
            Buscar
          </Boton>
          <Boton
            variante="secundario"
            onClick={() => {
              setUsuario('')
              setTipo('')
              setTexto('')
              setDesde('')
              setHasta('')
              void buscar(1)
            }}
          >
            Limpiar
          </Boton>
        </div>
      </Tarjeta>

      {error && <Alerta tono="error">{error}</Alerta>}

      <Tarjeta
        alRas
        titulo={registro ? `${registro.total} registro${registro.total === 1 ? '' : 's'}` : 'Registro'}
        descripcion={registro && registro.total > registro.porPagina ? `Página ${pagina} de ${paginas}` : undefined}
        acciones={
          registro && paginas > 1 ? (
            <div className="flex items-center gap-2">
              <Boton tamano="sm" variante="secundario" disabled={pagina <= 1 || cargando} onClick={() => void buscar(pagina - 1)}>
                Anteriores
              </Boton>
              <Boton tamano="sm" variante="secundario" disabled={pagina >= paginas || cargando} onClick={() => void buscar(pagina + 1)}>
                Siguientes
              </Boton>
            </div>
          ) : undefined
        }
      >
        {cargando && !registro ? (
          <Cargando texto="Pidiéndole el registro al servidor…" />
        ) : !registro || registro.renglones.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No hay nada que responda a esa búsqueda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Cuándo</th>
                  <th className="px-3 py-2 font-semibold">Quién</th>
                  <th className="px-3 py-2 font-semibold">Qué dijo / pidió</th>
                  <th className="px-3 py-2 font-semibold">Qué contestó / resultado</th>
                  <th className="px-3 py-2 font-semibold">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {registro.renglones.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500 tabular-nums">{fechaLegible(r.creadoEn)}</td>
                    <td className="px-3 py-2">
                      <span className="block font-medium text-slate-800">{r.usuarioNombre || r.usuarioClave}</span>
                      <span className="block text-xs text-slate-500">
                        {NOMBRE_DEL_ROL[r.rol] ?? r.rol} · {r.sucursal || 'sin sucursal'}
                      </span>
                    </td>
                    <td className="max-w-sm px-3 py-2">
                      {r.tipo === 'accion' && (
                        <span className="mb-1 block">
                          <Etiqueta tono="aviso">Acción propuesta por la IA</Etiqueta>
                        </span>
                      )}
                      <span className="whitespace-pre-wrap break-words text-slate-800">{r.texto || '—'}</span>
                    </td>
                    <td className="max-w-md px-3 py-2">
                      <span className="whitespace-pre-wrap break-words text-slate-800">{r.respuesta || '—'}</span>
                    </td>
                    <td className="max-w-xs px-3 py-2 text-xs text-slate-600">{r.detalle.length ? r.detalle.join(' · ') : '—'}</td>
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
