// Administración → Registro de mensajes: todo lo que se dijo por el chat interno de la agencia.
//
// Es del superadministrador y de nadie más. La frontera está en tres lugares y en los tres a propósito:
// esta pestaña sólo se arma para SUPER_ADMIN, el manejador de IPC pide el rol antes de llamar a nada, y
// el servidor —que es el que tiene los mensajes— lo vuelve a pedir. Un dato que llega a la pantalla ya
// está afuera: no ofrecer el botón no es lo mismo que no dar el dato.
//
// Sale del servidor y no de la base de esta computadora porque esta computadora sólo tiene las
// conversaciones de quien la está usando, y el registro es justamente el de las otras.
//
// Muestra los mensajes borrados con su texto original y la marca de quién los borró. Es la razón de
// ser de esto: si borrar borrara de verdad, el registro no serviría para lo único que sirve.
import { useCallback, useEffect, useState } from 'react'
import type { FormatoDelRegistroImpreso, LogDeMensajes, Usuario } from '../../../shared/tipos'
import { Icono } from '../../componentes/Icono'
import { RangoDeFecha } from '../../componentes/RangoDeFecha'
import { Alerta, Boton, Campo, Cargando, Etiqueta, Selector, Tarjeta, cx } from '../../componentes/ui'

function fechaLegible(iso: string): string {
  const fecha = new Date(iso)
  if (Number.isNaN(fecha.getTime())) return iso
  return fecha.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function RegistroDeMensajes() {
  const [usuario, setUsuario] = useState('')
  const [texto, setTexto] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [horaDesde, setHoraDesde] = useState('')
  const [horaHasta, setHoraHasta] = useState('')
  const [personas, setPersonas] = useState<Usuario[]>([])
  const [imprimiendo, setImprimiendo] = useState<FormatoDelRegistroImpreso | null>(null)
  const [limpiezas, setLimpiezas] = useState(0)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pagina, setPagina] = useState(1)

  const [log, setLog] = useState<LogDeMensajes | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const buscar = useCallback(
    async (quePagina: number) => {
      setCargando(true)
      setError(null)
      const respuesta = await window.dm.mensajes.registro({
        usuario: usuario.trim() || null,
        texto: texto.trim(),
        // Las fechas del campo son días sueltos; al servidor van como momentos, con el día entero
        // adentro: si «hasta» fuera la medianoche, el último día del rango quedaría afuera.
        desde: desde ? new Date(`${desde}T00:00:00`).toISOString() : null,
        hasta: hasta ? new Date(`${hasta}T23:59:59.999`).toISOString() : null,
        horaDesde: horaDesde || null,
        horaHasta: horaHasta || null,
        pagina: quePagina,
      })
      setCargando(false)
      if (!respuesta.ok) {
        setError(respuesta.error)
        return
      }
      setLog(respuesta.datos)
      setPagina(respuesta.datos.pagina)
    },
    [usuario, texto, desde, hasta, horaDesde, horaHasta],
  )

  // Los mismos filtros para buscar y para imprimir: lo que se ve es lo que sale en la hoja.
  const filtrosActuales = useCallback(
    () => ({
      usuario: usuario.trim() || null,
      texto: texto.trim(),
      desde: desde ? new Date(`${desde}T00:00:00`).toISOString() : null,
      hasta: hasta ? new Date(`${hasta}T23:59:59.999`).toISOString() : null,
      horaDesde: horaDesde || null,
      horaHasta: horaHasta || null,
    }),
    [usuario, texto, desde, hasta, horaDesde, horaHasta],
  )

  async function imprimir(formato: FormatoDelRegistroImpreso) {
    setImprimiendo(formato)
    setError(null)
    setAviso(null)
    const respuesta = await window.dm.mensajes.imprimirRegistro({ filtros: filtrosActuales(), formato })
    setImprimiendo(null)
    if (!respuesta.ok) {
      setError(respuesta.error)
      return
    }
    if (!respuesta.datos.impreso) return
    setAviso(
      `Se mandaron a imprimir ${respuesta.datos.cantidad} mensaje${respuesta.datos.cantidad === 1 ? '' : 's'}` +
        (respuesta.datos.truncado ? ' (el máximo por hoja; acotá la búsqueda para sacar el resto).' : '.'),
    )
  }

  useEffect(() => {
    if (limpiezas > 0) void buscar(1)
    // Sólo cuando se aprieta «Limpiar»: ahí `buscar` ya tiene los filtros vacíos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limpiezas])

  useEffect(() => {
    void window.dm.usuarios.listar().then((respuesta) => {
      if (respuesta.ok) setPersonas(respuesta.datos)
    })
  }, [])

  useEffect(() => {
    void buscar(1)
    // Sólo al abrir: después se busca con el botón. Buscar en cada tecla contra el servidor sería un
    // pedido por letra sobre una tabla que puede tener años de conversaciones.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const paginas = log ? Math.max(1, Math.ceil(log.total / log.porPagina)) : 1

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <Tarjeta titulo="Buscar">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-52">
            <Selector
              etiqueta="Persona"
              value={usuario}
              onChange={(evento) => setUsuario(evento.target.value)}
              opciones={[
                { valor: '', texto: 'Todas' },
                ...personas.map((persona) => ({ valor: persona.usuario, texto: `${persona.nombre}${persona.activo ? '' : ' (archivada)'}` })),
              ]}
              ayuda="De o para esa persona"
            />
          </div>
          <div className="w-64">
            <Campo etiqueta="Texto" value={texto} onChange={(evento) => setTexto(evento.target.value)} placeholder="Qué decía" />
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
          <div className="w-32">
            <Campo etiqueta="Desde las" type="time" value={horaDesde} onChange={(evento) => setHoraDesde(evento.target.value)} />
          </div>
          <div className="w-32">
            <Campo etiqueta="Hasta las" type="time" value={horaHasta} onChange={(evento) => setHoraHasta(evento.target.value)} ayuda="Cualquier día del rango" />
          </div>
          <Boton variante="primario" icono="lupa" cargando={cargando} onClick={() => void buscar(1)}>
            Buscar
          </Boton>
          <Boton
            variante="secundario"
            onClick={() => {
              setUsuario('')
              setTexto('')
              setDesde('')
              setHasta('')
              setHoraDesde('')
              setHoraHasta('')
              // `buscar` todavía ve los filtros viejos en este turno: se busca cuando ya se limpiaron.
              setLimpiezas((cuenta) => cuenta + 1)
            }}
          >
            Limpiar
          </Boton>
        </div>
      </Tarjeta>

      {error && <Alerta tono="error">{error}</Alerta>}
      {aviso && <Alerta tono="exito">{aviso}</Alerta>}

      <Tarjeta
        alRas
        titulo={log ? `${log.total} mensaje${log.total === 1 ? '' : 's'}` : 'Mensajes'}
        descripcion={log && log.total > log.porPagina ? `Página ${pagina} de ${paginas}` : undefined}
        acciones={
          log ? (
            <div className="flex items-center gap-2">
              <Boton
                tamano="sm"
                variante="secundario"
                disabled={log.total === 0 || imprimiendo !== null}
                cargando={imprimiendo === 'conversaciones'}
                onClick={() => void imprimir('conversaciones')}
              >
                Imprimir mensajes
              </Boton>
              <Boton
                tamano="sm"
                variante="secundario"
                disabled={log.total === 0 || imprimiendo !== null}
                cargando={imprimiendo === 'registro'}
                onClick={() => void imprimir('registro')}
              >
                Imprimir registro
              </Boton>
              {paginas > 1 && (
                <>
              <Boton tamano="sm" variante="secundario" disabled={pagina <= 1 || cargando} onClick={() => void buscar(pagina - 1)}>
                Anteriores
              </Boton>
              <Boton tamano="sm" variante="secundario" disabled={pagina >= paginas || cargando} onClick={() => void buscar(pagina + 1)}>
                Siguientes
              </Boton>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {cargando && !log ? (
          <Cargando texto="Pidiéndole el registro al servidor…" />
        ) : !log || log.renglones.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No hay mensajes que respondan a esa búsqueda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Cuándo</th>
                  <th className="px-3 py-2 font-semibold">Quién</th>
                  <th className="px-3 py-2 font-semibold">Conversación</th>
                  <th className="px-3 py-2 font-semibold">Qué dijo</th>
                  <th className="px-3 py-2 font-semibold">Archivos</th>
                  <th className="px-3 py-2 font-semibold">Llegada y lectura</th>
                  <th className="px-3 py-2 font-semibold">Reacciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {log.renglones.map((renglon) => (
                  <tr key={renglon.remotoId} className={cx('align-top', renglon.eliminadoEn && 'bg-red-50')}>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500 tabular-nums">
                      {fechaLegible(renglon.creadoEn)}
                    </td>
                    <td className="px-3 py-2">
                      <span className="block font-medium text-slate-800">{renglon.autorNombre}</span>
                      <span className="block text-xs text-slate-500">{renglon.autorClave}</span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="flex items-center gap-1.5">
                        <span className="text-slate-400">
                          <Icono nombre={renglon.tipo === 'GRUPO' ? 'clientes' : 'usuario'} tamano={14} />
                        </span>
                        <span className="text-slate-800">{renglon.conversacion}</span>
                      </span>
                      {renglon.tipo === 'GRUPO' && <span className="block text-xs text-slate-500">{renglon.participantes}</span>}
                    </td>
                    <td className="max-w-md px-3 py-2">
                      {/* Un zumbido no tiene texto: sin decir qué fue, el renglón quedaría en blanco y
                          parecería un error del registro. */}
                      {renglon.claseDeMensaje === 'ZUMBIDO' ? (
                        <Etiqueta tono="aviso">Zumbido</Etiqueta>
                      ) : (
                        <span className="whitespace-pre-wrap break-words text-slate-800">{renglon.cuerpo || '—'}</span>
                      )}
                      {renglon.eliminadoEn && (
                        <span className="mt-1 block">
                          <Etiqueta tono="peligro">
                            Lo borró {renglon.eliminadoPor ?? 'alguien'} el {fechaLegible(renglon.eliminadoEn)}
                          </Etiqueta>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">{renglon.adjuntos || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-600">{renglon.acuse}</td>
                    {/* «👍 2, ❤️ 1» (14.0), tal como lo arma el servicio. Acá van las cuentas y no los
                        nombres: el registro se lee de un barrido, y una columna con cinco nombres por
                        renglón lo vuelve ilegible. Quién reaccionó se ve en el chat, en la pastilla. */}
                    <td className="px-3 py-2 text-sm text-slate-700">{renglon.reacciones || '—'}</td>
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
