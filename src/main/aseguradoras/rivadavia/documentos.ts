// Los PDF de una póliza de Rivadavia: `GET solicitud/api/emision/v1/solicitud/poliza_pdf` con el número de
// productor, su clave y el número de póliza. `tipoMail=DESCARGAR_PDF` hace que el PDF vuelva en la
// respuesta en vez de salir por mail. Qué documento lo dice `tipoDocumentacion` (ver su Swagger).
import { RUTA_SOLICITUD, type ClienteRivadavia } from './cliente'

export const RUTA_POLIZA_PDF = `${RUTA_SOLICITUD}/poliza_pdf`

export type DocumentoRivadavia = 'POLIZA' | 'CUPONERA'

/** El `tipoDocumentacion` de cada documento: la póliza completa, o los recibos para pagar en Pago Fácil / Bapro. */
export const TIPO_DE_DOCUMENTACION: Record<DocumentoRivadavia, string> = {
  POLIZA: 'DOCUMENTACION_POLIZA_COMPLETA',
  CUPONERA: 'RECIBO_DE_PAGO_FACIL_BAPRO_PAGO',
}

/** El número de póliza como lo pide Rivadavia: sólo números (hasta 13). */
export function numeroDePolizaRivadavia(numero: string): string | null {
  const limpio = numero.replace(/\D/g, '')
  return limpio.length > 0 && limpio.length <= 13 ? limpio : null
}

export async function bajarDocumentoRivadavia(
  cliente: ClienteRivadavia,
  datos: { productor: string; claveProductor: string; poliza: string; documento: DocumentoRivadavia },
): Promise<Buffer> {
  return cliente.getArchivo(
    RUTA_POLIZA_PDF,
    {
      nroProductor: datos.productor,
      claveProductor: datos.claveProductor,
      nroPoliza: datos.poliza,
      tipoDocumentacion: TIPO_DE_DOCUMENTACION[datos.documento],
      tipoMail: 'DESCARGAR_PDF',
    },
    datos.documento === 'POLIZA' ? 'el PDF de la póliza' : 'los recibos de pago',
  )
}
