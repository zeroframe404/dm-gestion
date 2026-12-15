// Administración → Sincronización: qué está esperando para subir, qué pasó últimamente y los respaldos.
//
// Los respaldos son DOS cosas distintas y la pantalla los muestra por separado a propósito: los del
// SERVIDOR (12.5), que se hacen solos aunque nadie encienda una computadora y sirven para rebobinar la
// base de toda la agencia, y las copias .xlsx de ESTA computadora, que sirven para abrir en Excel.
import { useCallback, useEffect, useState } from 'react'
import type { PanelSincronizacion } from '../../../shared/tipos'
import { Icono } from '../../componentes/Icono'
import { Alerta, Boton, Cargando, Dialogo, Etiqueta, Tarjeta, cx } from '../../componentes/ui'
import { useEsDemo } from '../../canal'
import { usePuedeEditar } from '../../contexto/Permisos'
import { RespaldosDelServidor } from './RespaldosDelServidor'

function fecha(iso: string | null): string {
  if (!iso) return '—'
  const f = new Date(iso)
  return Number.isNaN(f.getTime()) ? iso : f.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function tamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const TONO_EVENTO: Record<string, 'marca' | 'exito' | 'aviso' | 'neutro' | 'peligro'> = {
  subida: 'exito',
  bajada: 'marca',
  respaldo: 'neutro',
  conflicto: 'aviso',
  conexion: 'aviso',
  error: 'peligro',
  motor: 'neutro',
}

const NOMBRE_OPERACION: Record<string, string> = {
  actualizar: 'Editar',
  crear: 'Agregar fila',
  borrar: 'Quitar fila',
}

/**
 * Lo que nació en la aplicación y todavía no tiene pestaña en la hoja se guarda con la pestaña
 * «(cargado en DM Gestión)» (`PESTANA_APP` en main/servicios/filas.ts). Ese valor no se toca porque está
 * en la base; en pantalla se muestra con una etiqueta que no nombra al programa (ver
 * `pestanaParaMostrar` en ese mismo archivo, que esta pantalla no puede importar).
 */
function pestanaParaMostrar(pestana: string): string {
  return pestana === '(cargado en DM Gestión)' ? '(cargado en el programa)' : pestana
}

export function Sincronizacion() {
  // Sincronizar y forzar la bajada los usa todo el equipo desde la barra superior; reintentar la cola
  // y respaldar a mano sí piden «ver y editar» en Administración.
  const puedeEditar = usePuedeEditar('administracion')
  // La demo no sale a internet: el respaldo se guarda en la computadora pero no se sube a ningún Drive.
  const esDemo = useEsDemo()
  const [panel, setPanel] = useState<PanelSincronizacion | null>(null)
  const [cargando, setCargando] = useState(true)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  /** Qué se está por descartar: `'todas'` o el id de un renglón. Pide confirmación (18.1.14). */
  const [aDescartar, setADescartar] = useState<'todas' | number | null>(null)

  const cargar = useCallback(async () => {
    const resultado = await window.dm.sincronizacion.panel()
    if (resultado.ok) setPanel(resultado.datos)
    else setError(resultado.error)
    setCargando(false)
  }, [])

  // Sin reloj (14.0): el motor avisa cada vez que cambia su estado —encolar, subir, fallar, bajar— y
  // el panel entero se lee de esa misma señal. El medio minuto era la red de seguridad de cuando la
  // subida corría sola por reloj y podía moverse sin avisar; ahora nada se mueve sin evento, y leer
  // la cola entera cada 30 segundos para dibujar lo mismo era el costo más caro de esta pantalla.
  useEffect(() => {
    void cargar()
    return window.dm.sincronizacion.alCambiarEstado(() => void cargar())
  }, [cargar])

  const correr = async (que: string, accion: () => Promise<void>) => {
    setOcupado(que)
    setError(null)
    setAviso(null)
    await accion()
    await cargar()
    setOcupado(null)
  }

  if (cargando) return <Cargando />
  if (!panel) return <Alerta tono="error">{error ?? 'No se pudo leer el estado de la sincronización.'}</Alerta>

  const { estado } = panel
  const encabezado = 'px-3 py-2 text-left text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500 whitespace-nowrap'

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      {error && <Alerta tono="error">{error}</Alerta>}
      {aviso && <Alerta tono="exito">{aviso}</Alerta>}
      {!estado.configurada && (
        <Alerta tono="aviso">
          La conexión con la base del VPS no está disponible en esta computadora, así que la sincronización está apagada y todo se guarda sólo acá.
        </Alerta>
      )}
      {estado.ultimoError && <Alerta tono="error">Último error de sincronización: {estado.ultimoError}</Alerta>}

      <Tarjeta
        titulo="Estado"
        descripcion="Desde la 14.0 no hay relojes: lo que se toca sube en el momento y lo que cargan las otras computadoras baja apenas lo avisa el canal en vivo."
        acciones={
          <>
            <Boton
              icono="cargando"
              cargando={ocupado === 'ahora'}
              disabled={!estado.configurada}
              onClick={() =>
                void correr('ahora', async () => {
                  const r = await window.dm.sincronizacion.ahora(false)
                  if (!r.ok) setError(r.error)
                })
              }
            >
              Sincronizar ahora
            </Boton>
            <Boton
              variante="primario"
              icono="nubeBajada"
              cargando={ocupado === 'completa'}
              disabled={!estado.configurada}
              onClick={() =>
                void correr('completa', async () => {
                  const r = await window.dm.sincronizacion.ahora(true)
                  if (r.ok) setAviso('Bajada completa terminada.')
                  else setError(r.error)
                })
              }
            >
              Forzar bajada completa
            </Boton>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Cifra etiqueta="Por subir" valor={estado.pendientes} tono={estado.pendientes > 0 ? 'aviso' : 'neutro'} />
          <Cifra etiqueta="Con problemas" valor={estado.fallidas} tono={estado.fallidas > 0 ? 'peligro' : 'neutro'} />
          <Dato etiqueta="Última bajada" valor={fecha(estado.ultimaBajada)} />
          <Dato etiqueta="Última subida" valor={fecha(estado.ultimaSubida)} />
        </div>
        {estado.fallidas > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Boton
              tamano="sm"
              cargando={ocupado === 'reintentar'}
              disabled={!puedeEditar}
              onClick={() =>
                void correr('reintentar', async () => {
                  const r = await window.dm.sincronizacion.reintentar()
                  if (r.ok) setAviso(`${r.datos} cambios vuelven a la cola.`)
                  else setError(r.error)
                })
              }
            >
              Volver a intentar los que fallaron
            </Boton>
            <Boton tamano="sm" variante="fantasma" cargando={ocupado === 'descartar'} disabled={!puedeEditar} onClick={() => setADescartar('todas')}>
              Descartar los que fallaron
            </Boton>
            <span className="text-xs text-slate-500">
              Lo que lleva días sin poder subir se descarta solo y esa fila queda como está en el VPS.
            </span>
          </div>
        )}
      </Tarjeta>

      <Dialogo
        abierto={aDescartar !== null}
        titulo={aDescartar === 'todas' ? 'Descartar los cambios que no se pudieron subir' : 'Descartar este cambio'}
        alCerrar={() => setADescartar(null)}
        pie={
          <>
            <Boton variante="fantasma" onClick={() => setADescartar(null)}>
              Cancelar
            </Boton>
            <Boton
              variante="peligro"
              onClick={() => {
                const cual = aDescartar
                setADescartar(null)
                void correr('descartar', async () => {
                  const r = await window.dm.sincronizacion.descartar(cual === 'todas' || cual === null ? undefined : [cual])
                  if (r.ok) setAviso(`${r.datos} ${r.datos === 1 ? 'cambio descartado' : 'cambios descartados'}: esas filas quedan como están en el VPS.`)
                  else setError(r.error)
                })
              }}
            >
              Descartar
            </Boton>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          El cambio no llegó nunca a la base del VPS. Al descartarlo, esa fila vuelve a quedar en esta computadora exactamente como está en el
          VPS, igual que en las demás computadoras. Si el dato hacía falta, se vuelve a cargar a mano.
        </p>
      </Dialogo>

      <Tarjeta titulo="Cola de subida" descripcion="Lo que todavía no llegó a la base del VPS. Si no hay internet, espera acá sin perderse." alRas>
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className={encabezado}>Cuándo</th>
                <th className={encabezado}>Qué</th>
                <th className={encabezado}>Pestaña</th>
                <th className={encabezado}>Campos</th>
                <th className={encabezado}>Quién</th>
                <th className={encabezado}>Estado</th>
                <th className={encabezado} />
              </tr>
            </thead>
            <tbody>
              {panel.cola.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                    {estado.configurada
                      ? `No hay nada esperando: todo lo de esta computadora ya está en la base del VPS.`
                      : `No hay nada encolado todavía. Cuando haya conexión con la base, lo que se vaya tocando va a aparecer acá hasta que suba.`}
                  </td>
                </tr>
              )}
              {panel.cola.map((entrada) => (
                <tr key={entrada.id} className="border-b border-slate-100 last:border-b-0">
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{fecha(entrada.creadoEn)}</td>
                  <td className="px-3 py-2 text-slate-700">{NOMBRE_OPERACION[entrada.operacion] ?? entrada.operacion}</td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-600">{pestanaParaMostrar(entrada.pestana)}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{entrada.campos.join(', ') || '—'}</td>
                  <td className="px-3 py-2 text-slate-600">{entrada.usuarioNombre ?? '—'}</td>
                  <td className="px-3 py-2">
                    {entrada.estado === 'fallido' ? (
                      <div className="flex max-w-xs flex-col gap-1">
                        <span title={entrada.ultimoError ?? undefined}>
                          <Etiqueta tono="peligro">No se pudo</Etiqueta>
                        </span>
                        {/* El motivo a la vista (18.1.14): hasta acá sólo aparecía pasando el mouse. */}
                        {entrada.ultimoError && <span className="text-[11px] leading-snug text-slate-500">{entrada.ultimoError}</span>}
                      </div>
                    ) : entrada.intentos > 0 ? (
                      <span title={entrada.ultimoError ?? undefined}>
                        <Etiqueta tono="aviso">Reintentando ({entrada.intentos})</Etiqueta>
                      </span>
                    ) : (
                      <Etiqueta tono="neutro">Esperando</Etiqueta>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {entrada.estado === 'fallido' && puedeEditar && (
                      <Boton tamano="sm" variante="fantasma" onClick={() => setADescartar(entrada.id)}>
                        Descartar
                      </Boton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>

      <Tarjeta titulo="Últimos movimientos" descripcion="Los 50 más recientes." alRas>
        <ul className="max-h-80 divide-y divide-slate-100 overflow-auto">
          {panel.eventos.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">Todavía no pasó nada.</li>}
          {panel.eventos.map((evento) => (
            <li key={evento.id} className="flex items-start gap-3 px-4 py-2">
              <span className="mt-0.5 shrink-0">
                <Etiqueta tono={evento.conError ? 'peligro' : (TONO_EVENTO[evento.tipo] ?? 'neutro')}>{evento.tipo}</Etiqueta>
              </span>
              <div className="min-w-0 flex-1">
                <p className={cx('text-sm', evento.conError ? 'text-red-700' : 'text-slate-700')}>{evento.detalle}</p>
                <p className="text-xs text-slate-400">
                  {fecha(evento.fecha)}
                  {evento.duracionMs !== null ? ` · ${evento.duracionMs} ms` : ''}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Tarjeta>

      {/* Primero los del servidor: son los que sirven para VOLVER, y son los que la agencia pidió
          ver. Los de acá abajo, los .xlsx de esta computadora, quedan para mirar en Excel. */}
      <RespaldosDelServidor />

      <Tarjeta
        titulo="Respaldos en esta computadora"
        descripcion={
          esDemo
            ? 'Además de los del servidor, todos los días después de las 20:00 esta computadora guarda una copia de la base entera en formato Excel. En la demo no se sube nada a ningún lado: el programa no se conecta a internet y la copia queda sólo en esta computadora. Se conservan las últimas 30. Sirven para abrir en Excel y mirar; para volver atrás están los del servidor.'
            : 'Además de los del servidor, todos los días después de las 20:00 esta computadora guarda una copia de la base entera en formato Excel y, si la cuenta de Google sigue cargada, la sube a la carpeta de respaldos del Drive. Se conservan las últimas 30. Sirven para abrir en Excel y mirar; para volver atrás están los del servidor.'
        }
        acciones={
          <Boton
            icono="descargar"
            cargando={ocupado === 'respaldo'}
            disabled={!estado.configurada || !puedeEditar}
            onClick={() =>
              void correr('respaldo', async () => {
                const r = await window.dm.sincronizacion.respaldarAhora()
                if (r.ok) setAviso(r.datos ? 'Respaldo guardado.' : 'No se pudo hacer el respaldo: revisá los movimientos de acá abajo.')
                else setError(r.error)
              })
            }
          >
            Respaldar ahora
          </Boton>
        }
        alRas
      >
        <div className="max-h-60 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50">
              <tr className="border-b border-slate-200">
                <th className={encabezado}>Archivo</th>
                <th className={encabezado}>Fecha</th>
                <th className={cx(encabezado, 'text-right')}>Tamaño</th>
              </tr>
            </thead>
            <tbody>
              {panel.respaldos.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-slate-500">
                    Todavía no hay copias en esta computadora. La primera sale hoy después de las 20:00.
                  </td>
                </tr>
              )}
              {panel.respaldos.map((respaldo) => (
                <tr key={respaldo.archivo} className="border-b border-slate-100 last:border-b-0">
                  <td className="px-3 py-2 font-mono text-xs text-slate-700">
                    <span className="inline-flex items-center gap-1.5">
                      <Icono nombre="tabla" tamano={13} className="text-slate-400" />
                      {respaldo.archivo}
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-slate-600">{fecha(respaldo.fecha)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600">{tamano(respaldo.tamano)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
    </div>
  )
}

function Cifra({ etiqueta, valor, tono }: { etiqueta: string; valor: number; tono: 'neutro' | 'aviso' | 'peligro' }) {
  const clases = {
    neutro: 'border-slate-200 bg-white text-slate-900',
    aviso: 'border-amber-200 bg-amber-50 text-amber-800',
    peligro: 'border-red-200 bg-red-50 text-red-800',
  }[tono]
  return (
    <div className={cx('rounded-lg border px-3 py-2', clases)}>
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] opacity-70">{etiqueta}</p>
      <p className="font-display text-xl font-extrabold tabular-nums">{valor.toLocaleString('es-AR')}</p>
    </div>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">{etiqueta}</p>
      <p className="text-sm font-semibold text-slate-800">{valor}</p>
    </div>
  )
}
