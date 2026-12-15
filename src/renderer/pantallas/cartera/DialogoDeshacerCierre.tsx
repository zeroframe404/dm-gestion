// Deshacer «Cerrar mes»: sólo el super administrador. Antes de ofrecer el botón de confirmar mira si el
// mes nuevo ya tiene trabajo encima (pagos, avisos, bajas, cambios): si lo tiene, lo dice y no deja
// seguir, porque se perdería junto con las filas.
import { useEffect, useState } from 'react'
import { nombreDePeriodo } from '../../../shared/semaforo'
import type { EstadoDelCierreDeMes } from '../../../shared/tipos'
import { Alerta, Boton, Cargando, Dialogo } from '../../componentes/ui'

interface Props {
  abierto: boolean
  alCerrar: () => void
  /** Se deshizo: `periodo` es el mes que queda abierto. */
  alDeshacer: (periodo: string, filasSacadas: number) => void
}

export function DialogoDeshacerCierre({ abierto, alCerrar, alDeshacer }: Props) {
  const [estado, setEstado] = useState<EstadoDelCierreDeMes | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    if (!abierto) return
    let vigente = true
    setEstado(null)
    setError(null)
    void window.dm.cartera.estadoDelCierre().then((resultado) => {
      if (!vigente) return
      if (resultado.ok) setEstado(resultado.datos)
      else setError(resultado.error)
    })
    return () => {
      vigente = false
    }
  }, [abierto])

  const deshacer = async () => {
    setEnviando(true)
    setError(null)
    const resultado = await window.dm.cartera.deshacerCierre()
    setEnviando(false)
    if (resultado.ok) alDeshacer(resultado.datos.periodo, resultado.datos.filasSacadas)
    else setError(resultado.error)
  }

  const mes = estado?.periodo ? nombreDePeriodo(estado.periodo) : 'el mes'
  const anterior = estado?.anterior ? nombreDePeriodo(estado.anterior) : 'el mes anterior'

  return (
    <Dialogo
      abierto={abierto}
      titulo="Deshacer el cierre del mes"
      alCerrar={alCerrar}
      ancho="md"
      pie={
        <>
          <Boton onClick={alCerrar} disabled={enviando}>
            {estado && !estado.puede ? 'Entendido' : 'Cancelar'}
          </Boton>
          {estado?.puede && (
            <Boton variante="peligro" icono="basura" onClick={() => void deshacer()} cargando={enviando}>
              Deshacer el cierre
            </Boton>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alerta tono="error">{error}</Alerta>}
        {!estado && !error && <Cargando />}
        {estado?.puede && (
          <>
            <p className="text-sm text-slate-700">
              Se saca <strong className="font-semibold">{mes}</strong> ({estado.filas} filas, una por póliza) y la planilla vuelve a quedar en{' '}
              <strong className="font-semibold">{anterior}</strong>, como antes de cerrar. Lo hace en todas las computadoras.
            </p>
            <p className="text-sm text-slate-700">Los pagos adelantados que el cierre había dejado pagos vuelven a quedar esperando. El mes se puede volver a cerrar cuando corresponda.</p>
            <Alerta tono="info">Necesita conexión con la base. Si ya se cargó algo en {mes}, no se puede deshacer.</Alerta>
          </>
        )}
        {estado && !estado.puede && (
          <>
            <p className="text-sm text-slate-700">
              <strong className="font-semibold">No se puede deshacer el cierre de {mes}.</strong>
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
              {estado.motivos.map((motivo) => (
                <li key={motivo}>{motivo}</li>
              ))}
            </ul>
            <p className="text-xs text-slate-500">Sacar el mes borraría ese trabajo.</p>
          </>
        )}
      </div>
    </Dialogo>
  )
}
