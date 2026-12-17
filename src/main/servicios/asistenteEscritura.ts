// Lo que la IA puede HACER, además de consultar: sólo con la «IA avanzada» (Administración → Permisos).
//
// Reglas que ordenan todo el archivo:
//
// 1. NADA SE HACE SOLO. La IA no ejecuta nada: propone. Cada herramienta tiene dos pasos: `preparar`
//    (valida lo que pidió la IA y arma el texto que lee la persona) y `aplicar` (lo hace de verdad).
//    `aplicar` sólo corre cuando la PERSONA aprieta «Confirmar» en el chat (ver `resolverAccion` en
//    asistente.ts); la IA no tiene ninguna forma de confirmar.
// 2. LOS MISMOS CONTROLES QUE LA PANTALLA. Cada acción llama a la misma función de servicio que usa la
//    pantalla equivalente con la sesión de quien confirmó, y pide poder EDITAR el mismo módulo. Borrar
//    sigue la regla de `rolPuedeEliminar` y pasa por la misma cascada con historial que el botón.
// 3. SIN PLATA. Pólizas, cobranzas, caja y comisiones no tienen herramienta de escritura: lo que mueve
//    plata se hace en su pantalla.
// 4. SE VUELVE A MIRAR EL PERMISO AL CONFIRMAR: si entre la propuesta y el clic le sacaron la «IA
//    avanzada» o el módulo, no se hace.
import { BrowserWindow } from 'electron'
import type { Area } from '../../shared/permisos'
import { NOMBRE_ELIMINABLE, esTipoEliminable, motivoDeNoPoderEliminar, rolPuedeEliminar, type TipoEliminable } from '../../shared/eliminacion'
import type { TipoDeAccion } from '../../shared/asistente'
import { hoyLocal } from '../../shared/semaforo'
import { ESTADOS_DE_LEAD, ESTADOS_DE_SINIESTRO, ESTADOS_DE_TAREA, PRIORIDADES_DE_TAREA, type DatosDeCliente, type DatosDeLead, type SesionUsuario } from '../../shared/tipos'
import { agregarNota, editarCliente, fichaDeCliente } from './clientes'
import { ErrorDeNegocio } from './errores'
import { eliminarRegistro, previsualizarEliminacion } from './eliminacion'
import { xlsxGenerico } from './excelGenerico'
import { guardarBinarioComo, paraNombreDeArchivo } from './exportacion'
import { guardarHtmlComoPdf } from './impresion'
import { agregarNotaDeLead, cambiarEstadoDeLead, crearLead } from './leads'
import { puedeEditar } from './permisos'
import { agregarObservacion, cambiarEstadoDeSiniestro } from './siniestros'
import { cambiarEstadoDeTareaDelModulo, crearTareaCompleta } from './tareas'
import { enteroPositivo } from './validacion'

type Entrada = Record<string, unknown>

export interface HerramientaDeEscritura {
  nombre: string
  tipo: TipoDeAccion
  descripcion: string
  /** El módulo que hay que poder EDITAR; null = sólo pide la «IA avanzada» (los archivos descargables). */
  area: Area | null
  propiedades: Record<string, unknown>
  requeridas?: string[]
  /** Valida y arma lo que va a leer la persona. Tira ErrorDeNegocio si el pedido no sirve. No toca nada. */
  preparar: (entrada: Entrada, actor: SesionUsuario) => { titulo: string; detalle: string[] }
  /** Lo hace de verdad. Devuelve qué pasó, en una frase para la persona. */
  aplicar: (entrada: Entrada, actor: SesionUsuario) => string | Promise<string>
}

function cadena(entrada: Entrada, campo: string, maximo = 2000): string {
  const valor = entrada[campo]
  return typeof valor === 'string' ? valor.trim().slice(0, maximo) : ''
}

function id(entrada: Entrada, campo: string, nombre: string): number {
  return enteroPositivo(typeof entrada[campo] === 'number' ? entrada[campo] : Number(entrada[campo]), nombre)
}

function elegida<T extends string>(valor: string, opciones: readonly T[], campo: string): T {
  const encontrada = opciones.find((o) => o.toLowerCase() === valor.trim().toLowerCase())
  if (!encontrada) throw new ErrorDeNegocio(`${campo} tiene que ser uno de: ${opciones.join(', ')}.`)
  return encontrada
}

const T = (descripcion: string) => ({ type: 'string', description: descripcion })
const N = (descripcion: string) => ({ type: 'integer', description: descripcion })

function ventana(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
}

function escapar(valor: string): string {
  return valor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Un PDF A4 simple: título, párrafos y una tabla opcional. */
export function htmlDelPdf(titulo: string, parrafos: string[], columnas: string[], filas: string[][]): string {
  const tabla = columnas.length
    ? `<table><thead><tr>${columnas.map((c) => `<th>${escapar(c)}</th>`).join('')}</tr></thead><tbody>${filas
        .map((f) => `<tr>${columnas.map((_, i) => `<td>${escapar(f[i] ?? '')}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`
    : ''
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 0 }
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; padding: 18mm; font-size: 11pt }
    h1 { font-size: 18pt; margin: 0 0 4mm } .fecha { color: #64748b; font-size: 9pt; margin-bottom: 6mm }
    p { line-height: 1.45; margin: 0 0 3mm } table { border-collapse: collapse; width: 100%; margin-top: 4mm; font-size: 9.5pt }
    th { background: #e2e8f0; text-align: left } th, td { border: 1px solid #cbd5e1; padding: 1.5mm 2mm }
  </style></head><body><h1>${escapar(titulo)}</h1><div class="fecha">${escapar(hoyLocal())}</div>${parrafos
    .map((p) => `<p>${escapar(p)}</p>`)
    .join('')}${tabla}</body></html>`
}

function matriz(entrada: Entrada): { columnas: string[]; filas: string[][] } {
  const columnas = Array.isArray(entrada.columnas) ? entrada.columnas.slice(0, 30).map((c) => String(c ?? '').slice(0, 80)) : []
  const filas = Array.isArray(entrada.filas)
    ? entrada.filas.slice(0, 2000).map((f) => (Array.isArray(f) ? f.slice(0, columnas.length).map((c) => String(c ?? '').slice(0, 500)) : []))
    : []
  return { columnas, filas }
}

const AREA_DE_TIPO: Record<'tarea' | 'lead' | 'cliente', Area> = { tarea: 'tareas', lead: 'leads', cliente: 'clientes' }

export const HERRAMIENTAS_DE_ESCRITURA: HerramientaDeEscritura[] = [
  {
    nombre: 'crear_tarea',
    tipo: 'agregar',
    descripcion: 'Propone crear una tarea interna (opcionalmente vinculada a un cliente). La persona tiene que confirmarla.',
    area: 'tareas',
    propiedades: {
      titulo: T('Título corto de la tarea.'),
      detalle: T('Detalle opcional.'),
      venceEl: T('AAAA-MM-DD, opcional.'),
      prioridad: T('ALTA, NORMAL o BAJA.'),
      clienteId: N('Id del cliente, opcional.'),
    },
    requeridas: ['titulo'],
    preparar: (e) => {
      const titulo = cadena(e, 'titulo', 160)
      if (!titulo) throw new ErrorDeNegocio('La tarea necesita un título.')
      const venceEl = cadena(e, 'venceEl', 10)
      if (venceEl && !/^\d{4}-\d{2}-\d{2}$/.test(venceEl)) throw new ErrorDeNegocio('La fecha de vencimiento tiene que ser AAAA-MM-DD.')
      const prioridad = cadena(e, 'prioridad', 10) ? elegida(cadena(e, 'prioridad', 10), PRIORIDADES_DE_TAREA, 'La prioridad') : 'NORMAL'
      return {
        titulo: `Crear la tarea «${titulo}»`,
        detalle: [`Prioridad: ${prioridad}`, venceEl ? `Vence el ${venceEl}` : 'Sin vencimiento', ...(cadena(e, 'detalle') ? [cadena(e, 'detalle', 300)] : []), ...(e.clienteId ? [`Vinculada al cliente #${e.clienteId}`] : [])],
      }
    },
    aplicar: (e, actor) => {
      const prioridad = cadena(e, 'prioridad', 10) ? elegida(cadena(e, 'prioridad', 10), PRIORIDADES_DE_TAREA, 'La prioridad') : 'NORMAL'
      crearTareaCompleta(
        {
          titulo: cadena(e, 'titulo', 160),
          detalle: cadena(e, 'detalle'),
          responsableId: null,
          sucursal: actor.sucursal.nombre,
          venceEl: cadena(e, 'venceEl', 10),
          prioridad,
          clienteId: e.clienteId ? id(e, 'clienteId', 'El cliente') : null,
          polizaId: null,
          siniestroId: null,
          renovacionId: null,
          leadId: null,
          presupuestoId: null,
        },
        actor,
      )
      return 'Tarea creada.'
    },
  },
  {
    nombre: 'cambiar_estado_de_tarea',
    tipo: 'modificar',
    descripcion: 'Propone cambiar el estado de una tarea (pendiente, en gestion, hecha).',
    area: 'tareas',
    propiedades: { tareaId: N('Id de la tarea.'), estado: T('pendiente, en gestion o hecha.') },
    requeridas: ['tareaId', 'estado'],
    preparar: (e) => {
      const estado = elegida(cadena(e, 'estado', 20), ESTADOS_DE_TAREA, 'El estado')
      return { titulo: `Pasar la tarea #${id(e, 'tareaId', 'La tarea')} a «${estado}»`, detalle: [] }
    },
    aplicar: (e, actor) => {
      cambiarEstadoDeTareaDelModulo(id(e, 'tareaId', 'La tarea'), elegida(cadena(e, 'estado', 20), ESTADOS_DE_TAREA, 'El estado'), actor)
      return 'Estado de la tarea cambiado.'
    },
  },
  {
    nombre: 'agregar_nota_de_cliente',
    tipo: 'agregar',
    descripcion: 'Propone agregar una nota a la ficha de un cliente.',
    area: 'clientes',
    propiedades: { clienteId: N('Id del cliente.'), nota: T('Texto de la nota.') },
    requeridas: ['clienteId', 'nota'],
    preparar: (e) => {
      const nota = cadena(e, 'nota')
      if (!nota) throw new ErrorDeNegocio('La nota está vacía.')
      return { titulo: `Agregar una nota al cliente #${id(e, 'clienteId', 'El cliente')}`, detalle: [nota.slice(0, 300)] }
    },
    aplicar: (e, actor) => {
      agregarNota(id(e, 'clienteId', 'El cliente'), cadena(e, 'nota'), actor)
      return 'Nota agregada.'
    },
  },
  {
    nombre: 'editar_contacto_de_cliente',
    tipo: 'modificar',
    descripcion: 'Propone cambiar el teléfono, email, dirección o localidad de un cliente. Mandá sólo lo que cambia.',
    area: 'clientes',
    propiedades: { clienteId: N('Id del cliente.'), telefono: T('Teléfono nuevo.'), email: T('Email nuevo.'), direccion: T('Dirección nueva.'), localidad: T('Localidad nueva.') },
    requeridas: ['clienteId'],
    preparar: (e) => {
      const cambios = (['telefono', 'email', 'direccion', 'localidad'] as const).filter((c) => cadena(e, c) !== '')
      if (!cambios.length) throw new ErrorDeNegocio('No dijiste qué dato cambiar.')
      return { titulo: `Cambiar datos de contacto del cliente #${id(e, 'clienteId', 'El cliente')}`, detalle: cambios.map((c) => `${c}: ${cadena(e, c, 200)}`) }
    },
    aplicar: (e, actor) => {
      const ficha = fichaDeCliente(id(e, 'clienteId', 'El cliente'))
      const datos: DatosDeCliente = {
        nombre: ficha.nombre,
        documento: ficha.documento ?? '',
        telefono: cadena(e, 'telefono', 60) || (ficha.telefono ?? ''),
        email: cadena(e, 'email', 120) || (ficha.email ?? ''),
        direccion: cadena(e, 'direccion', 200) || (ficha.direccion ?? ''),
        localidad: cadena(e, 'localidad', 100) || (ficha.localidad ?? ''),
        sucursal: ficha.sucursal ?? '',
        fechaNacimiento: ficha.fechaNacimiento ?? '',
        profesion: ficha.profesion ?? '',
        direccionDetalle: ficha.direccionDetalle,
      }
      editarCliente(ficha.id, datos, actor)
      return 'Datos del cliente actualizados.'
    },
  },
  {
    nombre: 'crear_lead',
    tipo: 'agregar',
    descripcion: 'Propone cargar una consulta nueva (lead).',
    area: 'leads',
    propiedades: { nombre: T('Nombre.'), telefono: T('Teléfono.'), interes: T('Qué busca.'), nota: T('Nota opcional.') },
    requeridas: ['nombre'],
    preparar: (e) => {
      if (!cadena(e, 'nombre', 120)) throw new ErrorDeNegocio('El lead necesita un nombre.')
      return { titulo: `Cargar el lead «${cadena(e, 'nombre', 120)}»`, detalle: [cadena(e, 'telefono', 60), cadena(e, 'interes', 200), cadena(e, 'nota', 300)].filter(Boolean) }
    },
    aplicar: (e, actor) => {
      const datos: DatosDeLead = {
        nombre: cadena(e, 'nombre', 120),
        telefono: cadena(e, 'telefono', 60),
        sucursal: actor.sucursal.nombre,
        interes: cadena(e, 'interes', 200),
        tipoVehiculo: '',
        origen: '',
        estado: '',
        documento: '',
        email: '',
        nota: cadena(e, 'nota'),
      }
      crearLead(datos, actor)
      return 'Lead cargado.'
    },
  },
  {
    nombre: 'cambiar_estado_de_lead',
    tipo: 'modificar',
    descripcion: 'Propone cambiar el estado de un lead (NUEVO, EN CHARLA, COTIZADO, GANADO, PERDIDO).',
    area: 'leads',
    propiedades: { leadId: N('Id del lead.'), estado: T('El estado nuevo.') },
    requeridas: ['leadId', 'estado'],
    preparar: (e) => ({ titulo: `Pasar el lead #${id(e, 'leadId', 'El lead')} a «${elegida(cadena(e, 'estado', 20), ESTADOS_DE_LEAD, 'El estado')}»`, detalle: [] }),
    aplicar: (e, actor) => {
      cambiarEstadoDeLead(id(e, 'leadId', 'El lead'), elegida(cadena(e, 'estado', 20), ESTADOS_DE_LEAD, 'El estado'), actor)
      return 'Estado del lead cambiado.'
    },
  },
  {
    nombre: 'agregar_nota_de_lead',
    tipo: 'agregar',
    descripcion: 'Propone agregar una nota a un lead.',
    area: 'leads',
    propiedades: { leadId: N('Id del lead.'), nota: T('Texto de la nota.') },
    requeridas: ['leadId', 'nota'],
    preparar: (e) => {
      if (!cadena(e, 'nota')) throw new ErrorDeNegocio('La nota está vacía.')
      return { titulo: `Agregar una nota al lead #${id(e, 'leadId', 'El lead')}`, detalle: [cadena(e, 'nota', 300)] }
    },
    aplicar: (e, actor) => {
      agregarNotaDeLead(id(e, 'leadId', 'El lead'), cadena(e, 'nota'), actor)
      return 'Nota agregada.'
    },
  },
  {
    nombre: 'agregar_observacion_de_siniestro',
    tipo: 'agregar',
    descripcion: 'Propone agregar una observación a un siniestro.',
    area: 'siniestros',
    propiedades: { siniestroId: N('Id del siniestro.'), observacion: T('Texto.') },
    requeridas: ['siniestroId', 'observacion'],
    preparar: (e) => {
      if (!cadena(e, 'observacion')) throw new ErrorDeNegocio('La observación está vacía.')
      return { titulo: `Agregar una observación al siniestro #${id(e, 'siniestroId', 'El siniestro')}`, detalle: [cadena(e, 'observacion', 300)] }
    },
    aplicar: (e, actor) => {
      agregarObservacion(id(e, 'siniestroId', 'El siniestro'), cadena(e, 'observacion'), actor)
      return 'Observación agregada.'
    },
  },
  {
    nombre: 'cambiar_estado_de_siniestro',
    tipo: 'modificar',
    descripcion: `Propone cambiar el estado de un siniestro (${ESTADOS_DE_SINIESTRO.join(', ')}).`,
    area: 'siniestros',
    propiedades: { siniestroId: N('Id del siniestro.'), estado: T('El estado nuevo.') },
    requeridas: ['siniestroId', 'estado'],
    preparar: (e) => ({
      titulo: `Pasar el siniestro #${id(e, 'siniestroId', 'El siniestro')} a «${elegida(cadena(e, 'estado', 40), ESTADOS_DE_SINIESTRO, 'El estado')}»`,
      detalle: [],
    }),
    aplicar: (e, actor) => {
      cambiarEstadoDeSiniestro(id(e, 'siniestroId', 'El siniestro'), elegida(cadena(e, 'estado', 40), ESTADOS_DE_SINIESTRO, 'El estado'), actor)
      return 'Estado del siniestro cambiado.'
    },
  },
  {
    nombre: 'eliminar_registro',
    tipo: 'eliminar',
    descripcion:
      'Propone BORRAR para siempre una tarea, un lead o un cliente. Sólo si la persona lo pidió con esas palabras. Usa las mismas reglas y la misma cascada que el botón de borrar del programa.',
    area: 'tareas',
    propiedades: { tipo: T('tarea, lead o cliente.'), id: N('Id del registro.') },
    requeridas: ['tipo', 'id'],
    preparar: (e, actor) => {
      const tipo = cadena(e, 'tipo', 20)
      if (!esTipoEliminable(tipo) || !(tipo in AREA_DE_TIPO)) throw new ErrorDeNegocio('Sólo se pueden borrar tareas, leads o clientes.')
      if (!puedeEditar(actor, AREA_DE_TIPO[tipo as keyof typeof AREA_DE_TIPO])) throw new ErrorDeNegocio('No tenés permiso para editar ese módulo.')
      if (!rolPuedeEliminar(actor.rol, tipo)) throw new ErrorDeNegocio(motivoDeNoPoderEliminar(tipo))
      const vista = previsualizarEliminacion(tipo, id(e, 'id', 'El registro'))
      return { titulo: `BORRAR ${NOMBRE_ELIMINABLE[tipo].articulo} ${NOMBRE_ELIMINABLE[tipo].singular}: ${vista.titulo}`, detalle: [vista.detalle, ...vista.advertencias].flat().map(String).filter(Boolean) }
    },
    aplicar: (e, actor) => {
      const tipo = cadena(e, 'tipo', 20) as TipoEliminable
      const resultado = eliminarRegistro(tipo, id(e, 'id', 'El registro'), actor)
      return `Se borró: ${resultado.titulo}.`
    },
  },
  {
    nombre: 'generar_excel',
    tipo: 'archivo',
    descripcion: 'Propone armar una planilla Excel descargable con los datos que ya consultaste (columnas y filas de texto o números).',
    area: null,
    propiedades: {
      titulo: T('Título de la planilla.'),
      columnas: { type: 'array', items: { type: 'string' }, description: 'Encabezados.' },
      filas: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'Una lista por fila.' },
    },
    requeridas: ['titulo', 'columnas', 'filas'],
    preparar: (e) => {
      const { columnas, filas } = matriz(e)
      if (!columnas.length) throw new ErrorDeNegocio('La planilla necesita columnas.')
      return { titulo: `Armar la planilla de Excel «${cadena(e, 'titulo', 120)}»`, detalle: [`${columnas.length} columnas, ${filas.length} filas`, 'Al confirmar te pregunta dónde guardarla.'] }
    },
    aplicar: async (e) => {
      const { columnas, filas } = matriz(e)
      const archivo = xlsxGenerico({ titulo: cadena(e, 'titulo', 120), columnas, filas })
      const { ruta } = await guardarBinarioComo({ ...archivo, descripcion: 'Planilla de Excel' }, ventana())
      return ruta ? `Planilla guardada en ${ruta}.` : 'Elegiste no guardar la planilla.'
    },
  },
  {
    nombre: 'generar_pdf',
    tipo: 'archivo',
    descripcion: 'Propone armar un PDF A4 descargable con un título, párrafos de texto y una tabla opcional.',
    area: null,
    propiedades: {
      titulo: T('Título del documento.'),
      parrafos: { type: 'array', items: { type: 'string' }, description: 'Párrafos de texto.' },
      columnas: { type: 'array', items: { type: 'string' }, description: 'Encabezados de la tabla (opcional).' },
      filas: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'Filas de la tabla (opcional).' },
    },
    requeridas: ['titulo'],
    preparar: (e) => {
      if (!cadena(e, 'titulo', 120)) throw new ErrorDeNegocio('El PDF necesita un título.')
      return { titulo: `Armar el PDF «${cadena(e, 'titulo', 120)}»`, detalle: ['Al confirmar te pregunta dónde guardarlo.'] }
    },
    aplicar: async (e) => {
      const { columnas, filas } = matriz(e)
      const parrafos = Array.isArray(e.parrafos) ? e.parrafos.slice(0, 100).map((p) => String(p ?? '').slice(0, 3000)) : []
      const titulo = cadena(e, 'titulo', 120)
      const html = htmlDelPdf(titulo, parrafos, columnas, filas)
      const { ruta } = await guardarHtmlComoPdf(html, `${paraNombreDeArchivo(titulo)} ${hoyLocal()}.pdf`, ventana(), 'Guardar el PDF')
      return ruta ? `PDF guardado en ${ruta}.` : 'Elegiste no guardar el PDF.'
    },
  },
]

/** El permiso de módulo que pide cada herramienta: eliminar pide el del tipo que borra. */
export function areaDe(herramienta: HerramientaDeEscritura, entrada: Entrada): Area | null {
  if (herramienta.nombre === 'eliminar_registro') {
    const tipo = cadena(entrada, 'tipo', 20) as keyof typeof AREA_DE_TIPO
    return AREA_DE_TIPO[tipo] ?? 'tareas'
  }
  return herramienta.area
}
