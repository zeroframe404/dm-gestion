// Documentos de póliza de ATM: «Documentos de póliza» del manual (capítulo de impresiones). Se pide con
// `AUTOS_Reportes_PHP` y ATM contesta el PDF codificado en base64 dentro del XML:
//
//   POL = la póliza, CUPONERA = los cupones de pago (con `fecha_vencimiento` se elige hasta cuándo;
//   sin fecha trae 3 meses para adelante). También existen MER (Mercosur) y TAR (tarjeta de circulación),
//   que acá no se ofrecen.
//
// La sección es obligatoria: 3 = autos, 4 = motos (ver «Tablas»: ws_au_marcas). La cartera de la agencia
// no guarda la sección, así que se prueba con las dos (ver `descargarDocumentoAtm`).
import { ErrorDeAtm, type ClienteAtm } from './cliente'
import { escaparXml, textoDe, hijo, type NodoXml } from './xml'

export const METODO_REPORTES = 'AUTOS_Reportes_PHP'

export type ReporteAtm = 'POL' | 'CUPONERA'

/** Las secciones de auto y de moto, en el orden en que se prueban. */
export const SECCIONES_ATM = ['3', '4'] as const

export interface PedidoDeReporteAtm {
  seccion: string
  poliza: string
  reporte: ReporteAtm
  /** aaaa-mm-dd: sólo para la cuponera. */
  hasta?: string | null
  endoso?: string
}

export interface ReporteDeAtm {
  nombre: string
  pdf: Buffer
}

/** «2026-12-31» → «20261231» (AAAAmmdd). Lo que no tenga esa forma se descarta: ATM usaría sus 3 meses. */
export function fechaDeVencimientoParaAtm(fecha: string | null | undefined): string | null {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec((fecha ?? '').trim())
  return partes ? `${partes[1]}${partes[2]}${partes[3]}` : null
}

function etiqueta(nombre: string, valor: string): string {
  return `<${nombre}>${escaparXml(valor)}</${nombre}>`
}

export function armarPedidoDeReporte(cuenta: { usuario: string; clave: string }, pedido: PedidoDeReporteAtm): string {
  const vencimiento = pedido.reporte === 'CUPONERA' ? fechaDeVencimientoParaAtm(pedido.hasta) : null
  return [
    '<auto_imp>',
    `<usuario>${etiqueta('usa', cuenta.usuario)}${etiqueta('pass', cuenta.clave)}</usuario>`,
    `<pdf>${[
      etiqueta('seccion', pedido.seccion),
      etiqueta('poliza', pedido.poliza),
      etiqueta('reporte', pedido.reporte),
      pedido.endoso ? etiqueta('endoso', pedido.endoso) : '',
      vencimiento ? etiqueta('fecha_vencimiento', vencimiento) : '',
    ].join('')}</pdf>`,
    '</auto_imp>',
  ].join('')
}

/** Los `<msg>` del `statusText` de un rechazo (o su texto suelto). */
function motivosDelRechazo(respuesta: NodoXml): string[] {
  const nodo = hijo(respuesta, 'statusText')
  const lista = (nodo?.hijos ?? []).filter((h) => h.nombre === 'msg').map((h) => h.texto.trim()).filter(Boolean)
  if (lista.length === 0 && nodo?.texto.trim()) lista.push(nodo.texto.trim())
  return lista
}

/** El PDF de la respuesta aceptada, o `ErrorDeAtm` con los motivos del rechazo. */
export function leerRespuestaDeReporte(respuesta: NodoXml): ReporteDeAtm {
  if (textoDe(respuesta, 'statusSuccess').toUpperCase() !== 'TRUE') {
    throw new ErrorDeAtm(`ATM no dio el documento: ${motivosDelRechazo(respuesta).join(' · ') || 'no dio el motivo'}.`, false)
  }
  const base64 = textoDe(respuesta, 'archivo').replace(/\s+/g, '')
  if (!base64) throw new ErrorDeAtm('ATM aceptó el pedido pero no mandó el archivo.', false)
  const pdf = Buffer.from(base64, 'base64')
  // Un PDF empieza con «%PDF»: si no, lo que llegó es otra cosa (un error escrito como archivo).
  if (pdf.subarray(0, 4).toString('latin1') !== '%PDF') throw new ErrorDeAtm('ATM mandó un archivo que no es un PDF.', false)
  if (pdfEnBlanco(pdf)) {
    throw new ErrorDeAtm('ATM devolvió el documento en blanco (sin contenido). Suele pasar con la sección equivocada o con una póliza que ATM todavía no tiene lista para imprimir; probá de nuevo en un rato.', false)
  }
  return { nombre: textoDe(respuesta, 'nombre') || 'documento.pdf', pdf }
}

/**
 * ATM a veces contesta «aceptado» con un PDF válido pero de una página vacía (≈850 bytes, sin tipografías ni
 * imágenes). Se lo trata como «no encontrada» para que se pruebe la otra sección en vez de guardar una hoja blanca.
 */
export function pdfEnBlanco(pdf: Buffer): boolean {
  if (pdf.length > 5000) return false
  const texto = pdf.toString('latin1')
  return /\/Type\s*\/Page(?![s\w])/.test(texto) && !/\/Font|\/XObject/.test(texto)
}

export async function pedirReporteAtm(cliente: ClienteAtm, pedido: PedidoDeReporteAtm): Promise<ReporteDeAtm> {
  return leerRespuestaDeReporte(await cliente.soap(METODO_REPORTES, armarPedidoDeReporte(cliente.cuenta, pedido)))
}

/**
 * Prueba con la sección de autos y, si ATM no encuentra la póliza ahí, con la de motos. Si ninguna la
 * tiene, el error es el de la primera (autos), que es el caso común. Una falla de red o de cuenta corta
 * enseguida: probar la otra sección no la arregla.
 */
export async function descargarDocumentoAtm(cliente: ClienteAtm, pedido: Omit<PedidoDeReporteAtm, 'seccion'>): Promise<ReporteDeAtm> {
  let primerError: ErrorDeAtm | null = null
  for (const seccion of SECCIONES_ATM) {
    try {
      return await pedirReporteAtm(cliente, { ...pedido, seccion })
    } catch (error) {
      if (!(error instanceof ErrorDeAtm) || error.esDeRed || error.status !== undefined) throw error
      primerError ??= error
    }
  }
  throw primerError!
}
