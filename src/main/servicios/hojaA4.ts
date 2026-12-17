// Hojas A4 simples para imprimir un listado o un registro (Administración → Registro de mensajes, y
// cualquier otro registro que quiera salir en papel). Devuelve HTML listo para `imprimirHtmlConDialogo`
// (servicios/impresion.ts): la hoja decide el tamaño con `@page`, sin JavaScript y sin recursos externos.
import { nombreDeLaAgencia } from '../demo/identidad'

export function escaparHtml(valor: string): string {
  return valor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export interface ColumnaDeHoja {
  titulo: string
  /** Ancho relativo (porcentaje de la hoja). Sin esto, la columna se reparte lo que sobra. */
  ancho?: number
}

export interface DatosDeHojaA4 {
  titulo: string
  /** Una línea por filtro aplicado: «Persona: María», «Desde el 01/12/2026»… */
  filtros: string[]
  /** Aviso arriba de la tabla (por ejemplo, que se imprimió sólo una parte). */
  aviso?: string
  /** Vertical (por defecto) o apaisada: la tabla de siete columnas necesita la segunda. */
  apaisada?: boolean
  /** Cuerpo ya armado y ya escapado (conversaciones, etc.). Si se da, se ignoran columnas y filas. */
  cuerpoHtml?: string
  columnas?: ColumnaDeHoja[]
  /** Cada celda es texto plano: acá se escapa. */
  filas?: string[][]
  /** Filas a marcar (por ejemplo, mensajes borrados), por posición. */
  filasMarcadas?: ReadonlySet<number>
}

const ESTILO = `
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; font-size: 9.5pt; margin: 0; }
  header { border-bottom: 2px solid #0f172a; padding-bottom: 6px; margin-bottom: 8px; }
  header .agencia { font-size: 8.5pt; text-transform: uppercase; letter-spacing: .08em; color: #64748b; }
  header h1 { font-size: 15pt; margin: 2px 0 0; }
  .filtros { font-size: 8.5pt; color: #475569; margin: 0 0 8px; }
  .aviso { background: #fef3c7; border: 1px solid #f59e0b; padding: 5px 8px; font-size: 8.5pt; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead { display: table-header-group; }
  th { text-align: left; font-size: 8pt; text-transform: uppercase; letter-spacing: .04em; color: #475569;
       background: #f1f5f9; border-bottom: 1px solid #94a3b8; padding: 4px 5px; }
  td { vertical-align: top; padding: 4px 5px; border-bottom: 1px solid #e2e8f0; font-size: 8.5pt;
       overflow-wrap: anywhere; white-space: pre-wrap; }
  tr { page-break-inside: avoid; }
  tr.marcada td { background: #fef2f2; }
  h2 { font-size: 11pt; margin: 14px 0 4px; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; page-break-after: avoid; }
  .participantes { font-size: 8pt; color: #64748b; margin: 0 0 4px; }
  .mensaje { margin: 0 0 5px; page-break-inside: avoid; }
  .mensaje .quien { font-weight: 600; }
  .mensaje .cuando { color: #64748b; font-size: 8pt; margin-left: 6px; }
  .mensaje .texto { white-space: pre-wrap; overflow-wrap: anywhere; margin-left: 10px; }
  .mensaje.borrado .texto { color: #b91c1c; }
  .mensaje .nota { color: #b91c1c; font-size: 8pt; margin-left: 10px; }
  .vacio { text-align: center; color: #64748b; padding: 24px; }
`

function fechaDeImpresion(): string {
  return new Date().toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function htmlDeHojaA4(datos: DatosDeHojaA4): string {
  const columnas = datos.columnas ?? []
  const filas = datos.filas ?? []
  const cuerpo =
    datos.cuerpoHtml ??
    (filas.length === 0
      ? '<p class="vacio">No hay nada para imprimir con esos filtros.</p>'
      : `<table>
  ${columnas.some((columna) => columna.ancho) ? `<colgroup>${columnas.map((columna) => `<col${columna.ancho ? ` style="width:${columna.ancho}%"` : ''}>`).join('')}</colgroup>` : ''}
  <thead><tr>${columnas.map((columna) => `<th>${escaparHtml(columna.titulo)}</th>`).join('')}</tr></thead>
  <tbody>${filas
    .map(
      (fila, posicion) =>
        `<tr${datos.filasMarcadas?.has(posicion) ? ' class="marcada"' : ''}>${fila.map((celda) => `<td>${escaparHtml(celda)}</td>`).join('')}</tr>`,
    )
    .join('')}</tbody>
</table>`)

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>${escaparHtml(datos.titulo)}</title>
<style>
  @page { size: A4${datos.apaisada ? ' landscape' : ''}; margin: 12mm; }
  ${ESTILO}
</style></head>
<body>
<header>
  <div class="agencia">${escaparHtml(nombreDeLaAgencia())} · impreso el ${escaparHtml(fechaDeImpresion())}</div>
  <h1>${escaparHtml(datos.titulo)}</h1>
</header>
<p class="filtros">${datos.filtros.length ? datos.filtros.map(escaparHtml).join(' · ') : 'Sin filtros: todo el registro.'}</p>
${datos.aviso ? `<div class="aviso">${escaparHtml(datos.aviso)}</div>` : ''}
${cuerpo}
</body></html>`
}
