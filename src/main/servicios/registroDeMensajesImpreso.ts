// Administración → Registro de mensajes → imprimir. Arma la hoja A4 con los mismos filtros de la
// pantalla (todo lo que los cumple, no sólo la página que se ve) y la manda a la impresora de
// documentos. Sólo SUPER_ADMIN: la misma frontera que el registro.
import type { PedidoDeImpresionDelRegistro, RenglonDelLogDeMensajes, ResultadoDeImpresionDelRegistro, SesionUsuario } from '../../shared/tipos'
import { escaparHtml, htmlDeHojaA4 } from './hojaA4'
import { imprimirHtmlConDialogo } from './impresion'
import { TOPE_DE_RENGLONES_IMPRESOS, registroCompletoDeMensajes } from './mensajeria'

function fechaLegible(iso: string): string {
  const fecha = new Date(iso)
  if (Number.isNaN(fecha.getTime())) return iso
  return fecha.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function diaLegible(iso: string): string {
  return iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('es-AR') : ''
}

export function descripcionDeLosFiltros(filtros: PedidoDeImpresionDelRegistro['filtros']): string[] {
  const lineas: string[] = []
  if (filtros.usuario) lineas.push(`Persona: ${filtros.usuario}`)
  if (filtros.texto) lineas.push(`Texto: «${filtros.texto}»`)
  const desde = filtros.desde ? diaLegible(filtros.desde.slice(0, 10)) : ''
  const hasta = filtros.hasta ? diaLegible(filtros.hasta.slice(0, 10)) : ''
  if (desde && hasta) lineas.push(`Del ${desde} al ${hasta}`)
  else if (desde) lineas.push(`Desde el ${desde}`)
  else if (hasta) lineas.push(`Hasta el ${hasta}`)
  if (filtros.horaDesde || filtros.horaHasta) lineas.push(`Horario: de ${filtros.horaDesde || '00:00'} a ${filtros.horaHasta || '23:59'}`)
  return lineas
}

function textoDelMensaje(renglon: RenglonDelLogDeMensajes): string {
  if (renglon.claseDeMensaje === 'ZUMBIDO') return '(Zumbido)'
  const adjuntos = renglon.adjuntos ? `\n[Archivos: ${renglon.adjuntos}]` : ''
  return `${renglon.cuerpo || '—'}${adjuntos}`
}

function nota(renglon: RenglonDelLogDeMensajes): string {
  return renglon.eliminadoEn ? `Lo borró ${renglon.eliminadoPor ?? 'alguien'} el ${fechaLegible(renglon.eliminadoEn)}` : ''
}

/** El registro como tabla, una fila por mensaje (apaisado: son siete columnas). */
export function htmlDelRegistro(renglones: RenglonDelLogDeMensajes[], filtros: string[], aviso?: string): string {
  return htmlDeHojaA4({
    titulo: 'Registro de mensajes',
    filtros,
    aviso,
    apaisada: true,
    columnas: [
      { titulo: 'Cuándo', ancho: 10 },
      { titulo: 'Quién', ancho: 12 },
      { titulo: 'Conversación', ancho: 16 },
      { titulo: 'Qué dijo', ancho: 38 },
      { titulo: 'Archivos', ancho: 8 },
      { titulo: 'Llegada y lectura', ancho: 9 },
      { titulo: 'Reacc.', ancho: 7 },
    ],
    filas: renglones.map((renglon) => [
      fechaLegible(renglon.creadoEn),
      `${renglon.autorNombre} (${renglon.autorClave})`,
      renglon.conversacion,
      [textoDelMensaje(renglon), nota(renglon)].filter(Boolean).join('\n'),
      renglon.adjuntos || '—',
      renglon.acuse,
      renglon.reacciones || '—',
    ]),
    filasMarcadas: new Set(renglones.flatMap((renglon, posicion) => (renglon.eliminadoEn ? [posicion] : []))),
  })
}

/** Los mensajes leídos como conversaciones: un bloque por charla, de lo más viejo a lo más nuevo. */
export function htmlDeLasConversaciones(renglones: RenglonDelLogDeMensajes[], filtros: string[], aviso?: string): string {
  const grupos = new Map<string, RenglonDelLogDeMensajes[]>()
  for (const renglon of [...renglones].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn))) {
    const clave = `${renglon.tipo}|${renglon.conversacion}|${renglon.participantes}`
    grupos.set(clave, [...(grupos.get(clave) ?? []), renglon])
  }
  const cuerpoHtml = grupos.size
    ? [...grupos.values()]
        .map((mensajes) => {
          const primero = mensajes[0]
          return `<section><h2>${escaparHtml(primero.conversacion)}</h2>
${primero.tipo === 'GRUPO' ? `<p class="participantes">Participantes: ${escaparHtml(primero.participantes)}</p>` : ''}
${mensajes
  .map(
    (mensaje) => `<div class="mensaje${mensaje.eliminadoEn ? ' borrado' : ''}">
  <span class="quien">${escaparHtml(mensaje.autorNombre)}</span><span class="cuando">${escaparHtml(fechaLegible(mensaje.creadoEn))}</span>
  <div class="texto">${escaparHtml(textoDelMensaje(mensaje))}</div>
  ${mensaje.eliminadoEn ? `<div class="nota">${escaparHtml(nota(mensaje))}</div>` : ''}
</div>`,
  )
  .join('\n')}
</section>`
        })
        .join('\n')
    : '<p class="vacio">No hay nada para imprimir con esos filtros.</p>'
  return htmlDeHojaA4({ titulo: 'Mensajes del chat interno', filtros, aviso, cuerpoHtml })
}

export async function imprimirRegistroDeMensajes(actor: SesionUsuario, pedido: PedidoDeImpresionDelRegistro): Promise<ResultadoDeImpresionDelRegistro> {
  const { renglones, truncado } = await registroCompletoDeMensajes(actor, { ...pedido.filtros, pagina: 1 })
  const filtros = descripcionDeLosFiltros(pedido.filtros)
  const aviso = truncado
    ? `Se imprimieron los primeros ${TOPE_DE_RENGLONES_IMPRESOS} mensajes. Acotá las fechas o la persona para sacar el resto.`
    : undefined
  const html =
    pedido.formato === 'conversaciones' ? htmlDeLasConversaciones(renglones, filtros, aviso) : htmlDelRegistro(renglones, filtros, aviso)
  const impreso = await imprimirHtmlConDialogo(html)
  return { impreso, cantidad: renglones.length, truncado }
}
