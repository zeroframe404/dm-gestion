// «Documentos de la compañía»: baja de la propia aseguradora el PDF de la póliza y la cuponera de pago, sin
// entrar a su portal. Qué se ofrece depende de la compañía de la póliza (ver `DOCUMENTOS_POR_COMPANIA`):
// si no hay servicio, se dice por qué en vez de mostrar un botón que no anda. El PDF se abre solo al terminar.
import { useEffect, useState } from 'react'
import { NOMBRE_DOCUMENTO_DE_COMPANIA, type DocumentoDeCompania, type DocumentosDeCompaniaDePoliza } from '../../../shared/tipos'
import { Alerta, Boton, Campo, Cargando, Dialogo } from '../../componentes/ui'

interface Props {
  polizaId: number
  abierto: boolean
  alCerrar: () => void
}

export function DialogoDocumentosDeCompania({ polizaId, abierto, alCerrar }: Props) {
  const [disponibles, setDisponibles] = useState<DocumentosDeCompaniaDePoliza | null>(null)
  const [hasta, setHasta] = useState('')
  // Galeno no devuelve la rama con la que busca; 4 es automotores, la que usa la agencia (como en API Aseguradoras → Galeno).
  const [rama, setRama] = useState('4')
  const [bajando, setBajando] = useState<DocumentoDeCompania | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  useEffect(() => {
    if (!abierto) return
    let vigente = true
    setDisponibles(null)
    setError(null)
    setAviso(null)
    void window.dm.polizas.documentosDeCompania(polizaId).then((resultado) => {
      if (!vigente) return
      if (resultado.ok) setDisponibles(resultado.datos)
      else setError(resultado.error)
    })
    return () => {
      vigente = false
    }
  }, [abierto, polizaId])

  const bajar = async (documento: DocumentoDeCompania) => {
    setBajando(documento)
    setError(null)
    setAviso(null)
    const resultado = await window.dm.polizas.bajarDocumentoDeCompania({
      polizaId,
      documento,
      hasta: documento === 'CUPONERA' && hasta ? hasta : null,
      rama: disponibles?.pideRama ? rama : null,
    })
    setBajando(null)
    if (resultado.ok) setAviso(`Se bajó y se abrió «${resultado.datos.nombre}».`)
    else setError(resultado.error)
  }

  return (
    <Dialogo
      abierto={abierto}
      titulo="Documentos de la compañía"
      descripcion={disponibles?.compania ? `Se bajan directo de ${disponibles.compania}.` : undefined}
      alCerrar={alCerrar}
      ancho="sm"
      pie={<Boton onClick={alCerrar}>Cerrar</Boton>}
    >
      <div className="flex flex-col gap-4">
        {!disponibles && !error && <Cargando />}
        {disponibles?.motivo && <Alerta tono="aviso">{disponibles.motivo}</Alerta>}

        {disponibles && disponibles.documentos.length > 0 && (
          <>
            {disponibles.pideRama && (
              <Campo
                etiqueta="Rama de la póliza"
                ayuda="Galeno la pide para buscar la póliza. Automotores es la 4."
                value={rama}
                inputMode="numeric"
                onChange={(evento) => setRama(evento.target.value.replace(/\D/g, '').slice(0, 3))}
              />
            )}
            {disponibles.documentos.includes('CUPONERA') && (
              <Campo
                etiqueta="Cupones hasta (opcional)"
                ayuda="Sin fecha, la compañía manda los cupones que ella decida (en ATM, los próximos 3 meses)."
                type="date"
                value={hasta}
                onChange={(evento) => setHasta(evento.target.value)}
              />
            )}
            <div className="flex flex-wrap gap-2">
              {disponibles.documentos.map((documento) => (
                <Boton
                  key={documento}
                  variante="primario"
                  icono="descargar"
                  cargando={bajando === documento}
                  disabled={bajando !== null || (disponibles.pideRama && rama === '')}
                  onClick={() => void bajar(documento)}
                >
                  Bajar {NOMBRE_DOCUMENTO_DE_COMPANIA[documento].toLowerCase()}
                </Boton>
              ))}
            </div>
          </>
        )}

        {error && <Alerta tono="error">{error}</Alerta>}
        {aviso && <Alerta tono="exito">{aviso}</Alerta>}
      </div>
    </Dialogo>
  )
}
