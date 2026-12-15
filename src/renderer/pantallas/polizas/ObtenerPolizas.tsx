// Pólizas → Obtener pólizas: se busca al asegurado por el dato que se tenga a mano (nombre, DNI/CUIT,
// patente o número de póliza) y, de cada póliza, se trae el PDF directo de la compañía.
//
// Si la compañía no entrega la póliza por una API cargada en el programa, se dice «Sin API para obtener
// la póliza» y que se busque en su web. Si la entrega, se baja y se ofrece descargarla, imprimirla en
// la impresora A4, mandarla por WhatsApp o por mail (estos dos, sólo si el asegurado tiene cargado el
// celular o el mail; si no, el botón queda gris y al pasar el mouse dice por qué).
import { useState, type FormEvent } from 'react'
import {
  CRITERIOS_PARA_OBTENER,
  NOMBRE_CRITERIO_PARA_OBTENER,
  type AseguradoParaObtener,
  type CriterioParaObtener,
  type PolizaObtenida,
  type PolizaParaObtener,
} from '../../../shared/tipos'
import { NOMBRE_ESTADO_POLIZA } from '../../../shared/polizas'
import { BotonAyuda } from '../../componentes/Ayuda'
import { Icono } from '../../componentes/Icono'
import { Alerta, Boton, Campo, Cargando, cx, Dialogo, Etiqueta } from '../../componentes/ui'
import { hojasDelPdf } from './hojasDelPdf'
import { TONO_DE_ESTADO } from './Polizas'

export function ObtenerPolizas() {
  const [criterio, setCriterio] = useState<CriterioParaObtener>('todos')
  const [texto, setTexto] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [resultados, setResultados] = useState<AseguradoParaObtener[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [elegida, setElegida] = useState<{ asegurado: AseguradoParaObtener; item: PolizaParaObtener } | null>(null)

  const buscar = async (evento?: FormEvent) => {
    evento?.preventDefault()
    setBuscando(true)
    setError(null)
    const resultado = await window.dm.polizas.buscarParaObtener({ criterio, texto })
    setBuscando(false)
    if (resultado.ok) setResultados(resultado.datos)
    else {
      setResultados(null)
      setError(resultado.error)
    }
  }

  return (
    <div className="flex flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-xl font-extrabold tracking-tight text-slate-900">Obtener pólizas</h1>
        <p className="max-w-xl text-sm text-slate-500">
          Buscá al asegurado y traé el PDF de su póliza directo de la compañía, para descargarlo, imprimirlo o mandárselo.
        </p>
        <div className="ml-auto">
          <BotonAyuda clave="polizas.obtener" />
        </div>
      </div>

      <form onSubmit={(evento) => void buscar(evento)} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Buscar por
          <select
            value={criterio}
            onChange={(evento) => setCriterio(evento.target.value as CriterioParaObtener)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            {CRITERIOS_PARA_OBTENER.map((valor) => (
              <option key={valor} value={valor}>
                {NOMBRE_CRITERIO_PARA_OBTENER[valor]}
              </option>
            ))}
          </select>
        </label>
        <div className="min-w-64 flex-1">
          <Campo
            etiqueta="Asegurado"
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            placeholder={criterio === 'patente' ? 'AB123CD' : criterio === 'documento' ? '20123456789' : 'Escribí lo que tengas a mano'}
            autoFocus
          />
        </div>
        <Boton type="submit" variante="primario" icono="lupa" cargando={buscando} disabled={texto.trim().length < 2}>
          Buscar
        </Boton>
      </form>

      {error && <Alerta tono="error">{error}</Alerta>}
      {buscando && <Cargando texto="Buscando…" />}

      {!buscando && resultados && resultados.length === 0 && (
        <Alerta tono="info">No hay ningún asegurado que coincida con «{texto}». Probá con otro dato o con «Todos los datos».</Alerta>
      )}

      {!buscando &&
        resultados?.map((asegurado) => (
          <section key={asegurado.clienteId} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-suave">
            <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-5 py-3">
              <h2 className="font-display text-base font-bold text-slate-900">{asegurado.nombre}</h2>
              {asegurado.documento && <span className="text-sm text-slate-500">DNI/CUIT {asegurado.documento}</span>}
              <span className={cx('text-sm', asegurado.tieneWhatsapp ? 'text-slate-500' : 'text-slate-400 italic')}>
                {asegurado.telefono || 'Sin celular'}
              </span>
              <span className={cx('text-sm', asegurado.tieneEmail ? 'text-slate-500' : 'text-slate-400 italic')}>{asegurado.email || 'Sin mail'}</span>
            </header>
            <ul className="divide-y divide-slate-100">
              {asegurado.polizas.map((item) => (
                <li key={item.poliza.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-slate-900">{item.compania ?? 'Sin compañía'}</span>
                      <span className="text-slate-600">{item.poliza.numero ? `N° ${item.poliza.numero}` : 'Sin número'}</span>
                      <Etiqueta tono={TONO_DE_ESTADO[item.poliza.estado]}>{NOMBRE_ESTADO_POLIZA[item.poliza.estado]}</Etiqueta>
                      {item.conApi ? <Etiqueta tono="marca">Con API</Etiqueta> : <Etiqueta tono="neutro">Sin API</Etiqueta>}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {[item.poliza.cobertura, item.poliza.patente, item.poliza.vigenciaHasta ? `vence ${item.poliza.vigenciaHasta}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <Boton icono="nubeBajada" onClick={() => setElegida({ asegurado, item })}>
                    Obtener póliza
                  </Boton>
                </li>
              ))}
            </ul>
          </section>
        ))}

      {elegida && <DialogoObtenerPoliza asegurado={elegida.asegurado} item={elegida.item} alCerrar={() => setElegida(null)} />}
    </div>
  )
}

const SIN_CELULAR = 'Sin celular cargado del cliente'
const SIN_MAIL = 'Sin mail cargado del cliente'

type Accion = 'pdf' | 'imprimir' | 'whatsapp' | 'mail'

function DialogoObtenerPoliza({
  asegurado,
  item,
  alCerrar,
}: {
  asegurado: AseguradoParaObtener
  item: PolizaParaObtener
  alCerrar: () => void
}) {
  const [rama, setRama] = useState('4')
  const [obteniendo, setObteniendo] = useState(false)
  const [obtenida, setObtenida] = useState<PolizaObtenida | null>(null)
  const [haciendo, setHaciendo] = useState<Accion | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const obtener = async () => {
    setObteniendo(true)
    setError(null)
    const resultado = await window.dm.polizas.obtenerDeCompania({ polizaId: item.poliza.id, rama: item.pideRama ? rama : null })
    setObteniendo(false)
    if (resultado.ok) setObtenida(resultado.datos)
    else setError(resultado.error)
  }

  const hacer = async (accion: Accion) => {
    if (!obtenida) return
    setHaciendo(accion)
    setError(null)
    setAviso(null)
    try {
      if (accion === 'pdf') {
        const resultado = await window.dm.polizas.guardarObtenida(obtenida.ruta)
        if (!resultado.ok) setError(resultado.error)
        else if (resultado.datos.ruta) setAviso(`Se guardó en ${resultado.datos.ruta}.`)
      } else if (accion === 'imprimir') {
        const pdf = await window.dm.polizas.leerObtenida(obtenida.ruta)
        if (!pdf.ok) return setError(pdf.error)
        const hojas = await hojasDelPdf(pdf.datos)
        const resultado = await window.dm.polizas.imprimirHojas(hojas)
        if (!resultado.ok) setError(resultado.error)
        else if (resultado.datos) setAviso(`Se mandó a imprimir (${hojas.length} ${hojas.length === 1 ? 'hoja' : 'hojas'}).`)
      } else if (accion === 'whatsapp') {
        const resultado = await window.dm.polizas.whatsappObtenida({ polizaId: obtenida.polizaId, ruta: obtenida.ruta })
        if (!resultado.ok) setError(resultado.error)
        else
          setAviso(
            'Se abrió el WhatsApp del asegurado con el mensaje y la carpeta con el PDF. Pegalo en el chat con Ctrl+V (o arrastralo desde la carpeta) y mandá.',
          )
      } else {
        const resultado = await window.dm.polizas.mailObtenida({ polizaId: obtenida.polizaId, ruta: obtenida.ruta })
        if (!resultado.ok) setError(resultado.error)
        else setAviso(`Se mandó la póliza por mail a ${resultado.datos.email}.`)
      }
    } catch (fallo) {
      setError(`No se pudo terminar: ${fallo instanceof Error ? fallo.message : String(fallo)}`)
    } finally {
      setHaciendo(null)
    }
  }

  const ocupado = haciendo !== null || obteniendo

  return (
    <Dialogo
      abierto
      titulo={obtenida ? '¿Qué querés hacer con la póliza?' : 'Obtener póliza'}
      descripcion={`${asegurado.nombre} · ${item.compania ?? 'Sin compañía'}${item.poliza.numero ? ` · N° ${item.poliza.numero}` : ''}`}
      alCerrar={alCerrar}
      ancho="md"
      pie={
        <Boton variante="secundario" onClick={alCerrar}>
          Cerrar
        </Boton>
      }
    >
      <div className="flex flex-col gap-4">
        {!item.conApi && (
          <Alerta tono="aviso">
            <strong>Sin API para obtener la póliza.</strong> {item.motivoSinApi ?? 'Buscala en la web de la compañía.'}
          </Alerta>
        )}

        {item.conApi && !obtenida && (
          <>
            {item.pideRama && (
              <Campo
                etiqueta="Rama de la póliza en Galeno"
                ayuda="Automotores es la 4."
                value={rama}
                onChange={(evento) => setRama(evento.target.value.replace(/\D/g, '').slice(0, 3))}
              />
            )}
            <p className="text-sm text-slate-600">Se pide el PDF de la póliza a {item.compania}. Puede tardar unos segundos.</p>
            <div>
              <Boton variante="primario" icono="nubeBajada" cargando={obteniendo} onClick={() => void obtener()}>
                Obtener de {item.compania}
              </Boton>
            </div>
          </>
        )}

        {obtenida && (
          <div className="grid grid-cols-2 gap-2">
            <Boton icono="descargar" cargando={haciendo === 'pdf'} disabled={ocupado} onClick={() => void hacer('pdf')}>
              Descargar PDF
            </Boton>
            <Boton icono="impresora" cargando={haciendo === 'imprimir'} disabled={ocupado} onClick={() => void hacer('imprimir')}>
              Imprimir
            </Boton>
            <span title={asegurado.tieneWhatsapp ? 'Mandar la póliza por WhatsApp' : SIN_CELULAR} className="flex">
              <button
                type="button"
                onClick={() => void hacer('whatsapp')}
                disabled={!asegurado.tieneWhatsapp || ocupado}
                aria-label={asegurado.tieneWhatsapp ? 'Mandar por WhatsApp' : SIN_CELULAR}
                className={cx(
                  'inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2',
                  asegurado.tieneWhatsapp
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-500/40 disabled:opacity-60'
                    : 'cursor-not-allowed bg-slate-200 text-slate-400',
                )}
              >
                <Icono nombre={haciendo === 'whatsapp' ? 'cargando' : 'whatsapp'} tamano={16} className={haciendo === 'whatsapp' ? 'animate-spin' : undefined} />
                WhatsApp
              </button>
            </span>
            <span title={asegurado.tieneEmail ? 'Mandar la póliza al mail del asegurado' : SIN_MAIL} className="flex">
              <button
                type="button"
                onClick={() => void hacer('mail')}
                disabled={!asegurado.tieneEmail || ocupado}
                aria-label={asegurado.tieneEmail ? 'Mandar por mail' : SIN_MAIL}
                className={cx(
                  'inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2',
                  asegurado.tieneEmail
                    ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-marino-500/40 disabled:opacity-60'
                    : 'cursor-not-allowed border-slate-200 bg-slate-200 text-slate-400',
                )}
              >
                <Icono nombre={haciendo === 'mail' ? 'cargando' : 'enviar'} tamano={16} className={haciendo === 'mail' ? 'animate-spin' : undefined} />
                Mandar por mail
              </button>
            </span>
          </div>
        )}

        {aviso && <Alerta tono="exito">{aviso}</Alerta>}
        {error && <Alerta tono="error">{error}</Alerta>}
      </div>
    </Dialogo>
  )
}
