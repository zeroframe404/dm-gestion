// Las hojas de un PDF como imágenes, para imprimirlo por la impresora de documentos A4.
//
// Electron no sabe mandar un PDF a una impresora sin mostrarlo en su visor, así que se dibuja cada hoja
// con pdf.js (a 150 ppp, de sobra para una póliza) y el proceso principal las imprime como cualquier
// otro papel del programa (`impresion.ts`), por la impresora elegida en Administración → Impresora.
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import trabajador from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = trabajador

/** Escala de pdf.js: 1 = 72 ppp. 150 ppp alcanzan y sobran para leer la letra chica de una póliza. */
const ESCALA = 150 / 72

function deBase64(base64: string): Uint8Array {
  const binario = atob(base64)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return bytes
}

export async function hojasDelPdf(base64: string): Promise<string[]> {
  const carga = getDocument({ data: deBase64(base64) })
  const documento = await carga.promise
  try {
    const hojas: string[] = []
    for (let numero = 1; numero <= documento.numPages; numero++) {
      const pagina = await documento.getPage(numero)
      const vista = pagina.getViewport({ scale: ESCALA })
      const lienzo = document.createElement('canvas')
      lienzo.width = Math.ceil(vista.width)
      lienzo.height = Math.ceil(vista.height)
      await pagina.render({ canvas: lienzo, viewport: vista, background: '#ffffff' }).promise
      hojas.push(lienzo.toDataURL('image/png'))
      pagina.cleanup()
    }
    return hojas
  } finally {
    void carga.destroy()
  }
}
