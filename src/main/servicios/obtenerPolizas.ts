// Pólizas → Obtener pólizas: buscar a un asegurado por el dato que se tenga a mano y traer el PDF de
// su póliza directo de la compañía, para descargarlo, imprimirlo o mandárselo por WhatsApp o por mail.
//
// QUÉ COMPAÑÍAS. Las que tienen una API cargada en DM Gestión que entrega la póliza emitida en PDF
// (`DOCUMENTOS_POR_COMPANIA` con 'POLIZA': ATM, Galeno y Seguros Rivadavia) y, en ATM y Rivadavia, con
// la cuenta cargada en API Aseguradoras de esta computadora (Galeno va por el VPS). El resto —Mercantil
// Andina, La Equidad, Río Uruguay y las que no tienen integración— no entregan la póliza por API: la
// pantalla dice «Sin API para obtener la póliza» y que se busque en la web de la compañía.
//
// NO ESCRIBE NADA EN EL VPS NI EN LA CARTERA. El PDF queda en la carpeta temporal de esta computadora
// (la misma de «Documentos de la compañía»), así que la beta y la versión normal no se pisan.
import { clipboard, dialog, shell, type BrowserWindow } from 'electron'
import { copyFileSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import nodemailer from 'nodemailer'
import { claveDeAseguradora } from '../../shared/listados/asegurados'
import {
  CRITERIOS_PARA_OBTENER,
  DOCUMENTOS_POR_COMPANIA,
  type AseguradoParaObtener,
  type CriterioParaObtener,
  type PolizaDeCliente,
  type PolizaObtenida,
  type PolizaParaObtener,
} from '../../shared/tipos'
import { db } from '../db/base'
import { carpetaDatos } from '../rutas'
import { telefonoParaWhatsapp } from './cartera'
import { credencialesAtm, credencialesDeCorreo, credencialesRivadavia, pareceMail } from './config'
import { bajarDocumentoDeCompania, documentosDeCompaniaDePoliza } from './documentosDeCompania'
import { ErrorDeNegocio } from './errores'
import { imprimirHtmlConDialogo } from './impresion'
import { polizasParaObtener, verPoliza } from './polizas'
import { enteroPositivo, objeto, texto } from './validacion'

const NOMBRE_SIN_API: Record<string, string> = {
  MERCANTIL: 'Mercantil Andina',
  EQUIDAD: 'La Equidad',
  RUS: 'Río Uruguay Seguros',
}

/** Si la compañía entrega la póliza por API y la cuenta está cargada; si no, por qué (para mostrar). */
function situacionDeApi(compania: string | null): Pick<PolizaParaObtener, 'conApi' | 'compania' | 'pideRama' | 'motivoSinApi'> {
  const clave = claveDeAseguradora(compania)
  const nombre = compania?.trim() || null
  if (!nombre) {
    return { conApi: false, compania: null, pideRama: false, motivoSinApi: 'La póliza no tiene cargada la compañía.' }
  }
  const entregaPoliza = (DOCUMENTOS_POR_COMPANIA[clave] ?? []).includes('POLIZA')
  if (!entregaPoliza) {
    const quien = NOMBRE_SIN_API[clave] ?? nombre
    return {
      conApi: false,
      compania: nombre,
      pideRama: false,
      motivoSinApi: `Sin API para obtener la póliza: ${quien} no la entrega por una API cargada en DM Gestión. Buscala en la web de la compañía.`,
    }
  }
  if (clave === 'ATM' && !credencialesAtm()) {
    return { conApi: false, compania: nombre, pideRama: false, motivoSinApi: 'Sin API para obtener la póliza: la cuenta de ATM no está cargada en esta computadora (API Aseguradoras → ATM). Buscala en la web de la compañía.' }
  }
  if (clave === 'RIVADAVIA' && !credencialesRivadavia()) {
    return { conApi: false, compania: nombre, pideRama: false, motivoSinApi: 'Sin API para obtener la póliza: la cuenta de Rivadavia no está cargada en esta computadora (API Aseguradoras → Rivadavia). Buscala en la web de la compañía.' }
  }
  return { conApi: true, compania: nombre, pideRama: clave === 'GALENO', motivoSinApi: null }
}

interface ContactoCrudo {
  id: number
  nombre: string | null
  documento: string | null
  telefono: string | null
  email: string | null
}

function contactosDe(ids: number[]): Map<number, ContactoCrudo> {
  const mapa = new Map<number, ContactoCrudo>()
  if (ids.length === 0) return mapa
  const filas = db()
    .prepare(`SELECT id, nombre, documento, telefono, email FROM clientes WHERE id IN (${ids.map(() => '?').join(', ')})`)
    .all(...ids) as ContactoCrudo[]
  for (const fila of filas) mapa.set(fila.id, fila)
  return mapa
}

/** El primer mail con forma de mail del campo (a veces hay dos separados por coma o barra). */
export function mailDelCliente(email: string | null): string | null {
  for (const parte of (email ?? '').split(/[\s,;/]+/)) {
    if (parte && pareceMail(parte)) return parte.trim()
  }
  return null
}

/** El teléfono para WhatsApp: tiene que tener al menos los 10 números de un celular argentino. */
export function whatsappDelCliente(telefono: string | null): string | null {
  // Con varios números («11 5555-1234 / 4222-3333») vale el primero.
  const primero = (telefono ?? '').split(/[/,;]|\s{2,}/)[0] ?? ''
  const numero = telefonoParaWhatsapp(primero)
  return numero.length >= 12 ? numero : null
}

export function buscarParaObtener(pedidoCrudo: unknown): AseguradoParaObtener[] {
  const p = objeto(pedidoCrudo, 'La búsqueda')
  const criterio = (CRITERIOS_PARA_OBTENER as readonly unknown[]).includes(p.criterio) ? (p.criterio as CriterioParaObtener) : 'todos'
  const busqueda = typeof p.texto === 'string' ? p.texto.trim() : ''
  if (busqueda.length < 2) throw new ErrorDeNegocio('Escribí al menos dos letras o números para buscar.')

  const polizas = polizasParaObtener(criterio, busqueda)
  const porCliente = new Map<number, PolizaDeCliente[]>()
  for (const poliza of polizas) {
    const lista = porCliente.get(poliza.clienteId) ?? []
    lista.push(poliza)
    porCliente.set(poliza.clienteId, lista)
  }
  const contactos = contactosDe([...porCliente.keys()])
  const resultado: AseguradoParaObtener[] = []
  for (const [clienteId, lista] of porCliente) {
    const contacto = contactos.get(clienteId)
    resultado.push({
      clienteId,
      nombre: contacto?.nombre ?? lista[0]?.clienteNombre ?? 'Sin nombre',
      documento: contacto?.documento ?? null,
      telefono: contacto?.telefono ?? null,
      email: contacto?.email ?? null,
      tieneWhatsapp: whatsappDelCliente(contacto?.telefono ?? null) !== null,
      tieneEmail: mailDelCliente(contacto?.email ?? null) !== null,
      polizas: lista.map((poliza) => ({ poliza, ...situacionDeApi(poliza.compania) })),
    })
  }
  return resultado
}

/** Trae el PDF de la póliza desde la compañía, a la carpeta temporal y sin abrirlo. */
export async function obtenerDeCompania(pedidoCrudo: unknown): Promise<PolizaObtenida> {
  const p = objeto(pedidoCrudo, 'El pedido')
  const polizaId = enteroPositivo(p.polizaId, 'La póliza')
  const poliza = verPoliza(polizaId)
  const situacion = situacionDeApi(poliza.compania)
  if (!situacion.conApi) throw new ErrorDeNegocio(situacion.motivoSinApi ?? 'Sin API para obtener la póliza. Buscala en la web de la compañía.')
  // Mismo camino que «Documentos de la compañía» de la ficha de la póliza.
  if (!documentosDeCompaniaDePoliza(polizaId).documentos.includes('POLIZA')) {
    throw new ErrorDeNegocio('Sin API para obtener la póliza. Buscala en la web de la compañía.')
  }
  const rama = typeof p.rama === 'string' && p.rama.trim() ? p.rama.trim() : '4'
  const bajado = await bajarDocumentoDeCompania({ polizaId, documento: 'POLIZA', rama })
  return { polizaId, ruta: bajado.ruta, nombre: bajado.nombre }
}

/**
 * Una ruta que mandó la pantalla sólo vale si es un PDF que bajó este programa (dentro de su carpeta de
 * datos). Sin esto, el canal serviría para leer o mandar por mail cualquier archivo del disco.
 */
function rutaDePolizaObtenida(rutaCruda: unknown): string {
  const ruta = texto(rutaCruda, 'El archivo', 1, 1000)
  let real: string
  let base: string
  try {
    real = realpathSync(ruta)
    base = realpathSync(carpetaDatos())
  } catch {
    throw new ErrorDeNegocio('El PDF de la póliza ya no está en esta computadora: volvé a obtenerlo.')
  }
  const relativa = path.relative(base, real)
  if (relativa.startsWith('..') || path.isAbsolute(relativa) || !/\.pdf$/i.test(real)) {
    throw new ErrorDeNegocio('Ese archivo no es una póliza obtenida por DM Gestión.')
  }
  return real
}

export async function guardarPolizaObtenida(rutaCruda: unknown, ventana: BrowserWindow | null): Promise<{ ruta: string | null }> {
  const origen = rutaDePolizaObtenida(rutaCruda)
  const opciones = {
    title: 'Guardar la póliza en PDF',
    defaultPath: path.basename(origen).replace(/-\d{10,}\.pdf$/i, '.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  }
  const elegido = ventana ? await dialog.showSaveDialog(ventana, opciones) : await dialog.showSaveDialog(opciones)
  if (elegido.canceled || !elegido.filePath) return { ruta: null }
  try {
    copyFileSync(origen, elegido.filePath)
  } catch (error) {
    throw new ErrorDeNegocio(
      `No se pudo guardar «${path.basename(elegido.filePath)}»: ${error instanceof Error ? error.message : String(error)}. Si el archivo está abierto en otro programa, cerralo y probá de nuevo.`,
    )
  }
  return { ruta: elegido.filePath }
}

export function leerPolizaObtenida(rutaCruda: unknown): string {
  return readFileSync(rutaDePolizaObtenida(rutaCruda)).toString('base64')
}

/**
 * Imprime las hojas del PDF (dibujadas por la pantalla con pdf.js) en la impresora de documentos A4
 * de Administración → Impresora, sin diálogo; si no hay una elegida, abre el de Windows. Es el mismo
 * camino que la póliza en papel y el presupuesto.
 */
export async function imprimirHojas(hojasCrudas: unknown): Promise<boolean> {
  if (!Array.isArray(hojasCrudas) || hojasCrudas.length === 0) throw new ErrorDeNegocio('El PDF no tiene hojas para imprimir.')
  if (hojasCrudas.length > 60) throw new ErrorDeNegocio('El PDF tiene demasiadas hojas para imprimirlo desde acá.')
  const hojas = hojasCrudas.map((hoja) => {
    if (typeof hoja !== 'string' || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(hoja)) {
      throw new ErrorDeNegocio('Una hoja del PDF no se pudo preparar para imprimir.')
    }
    return hoja
  })
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 0 }
    html, body { margin: 0; padding: 0 }
    .hoja { width: 210mm; height: 297mm; page-break-after: always; display: flex; align-items: center; justify-content: center; overflow: hidden }
    .hoja:last-child { page-break-after: auto }
    img { max-width: 100%; max-height: 100%; object-fit: contain }
  </style></head><body>${hojas.map((src) => `<div class="hoja"><img src="${src}"></div>`).join('')}</body></html>`
  return imprimirHtmlConDialogo(html)
}

function primerNombre(nombre: string): string {
  // La cartera guarda «APELLIDO NOMBRE»; para el saludo alcanza con algo corto y sin gritar.
  const partes = nombre.trim().split(/\s+/)
  const elegido = partes.length > 1 ? partes[partes.length - 1] : (partes[0] ?? '')
  return elegido.charAt(0).toUpperCase() + elegido.slice(1).toLowerCase()
}

function datosDelEnvio(envioCrudo: unknown) {
  const e = objeto(envioCrudo, 'El envío')
  const polizaId = enteroPositivo(e.polizaId, 'La póliza')
  const ruta = rutaDePolizaObtenida(e.ruta)
  const poliza = verPoliza(polizaId)
  const contacto = contactosDe([poliza.clienteId]).get(poliza.clienteId)
  const nombre = contacto?.nombre ?? poliza.clienteNombre ?? ''
  const numero = poliza.numero?.trim() ? ` N° ${poliza.numero.trim()}` : ''
  const compania = poliza.compania?.trim() ? ` de ${poliza.compania.trim()}` : ''
  const mensaje = `Hola ${primerNombre(nombre)}, te mandamos tu póliza${numero}${compania} en PDF. Cualquier consulta, estamos a tu disposición.`
  return { poliza, contacto, nombre, ruta, mensaje, numero, compania }
}

/**
 * WhatsApp no deja adjuntar un archivo desde un enlace: se abre el chat del asegurado con el mensaje
 * escrito, se deja el PDF en el portapapeles (en Windows se pega con Ctrl+V en el chat) y se muestra en
 * su carpeta para poder arrastrarlo si el portapapeles no alcanza.
 */
export async function whatsappPolizaObtenida(envioCrudo: unknown): Promise<{ telefono: string }> {
  const { contacto, ruta, mensaje } = datosDelEnvio(envioCrudo)
  const telefono = whatsappDelCliente(contacto?.telefono ?? null)
  if (!telefono) throw new ErrorDeNegocio('Sin celular cargado del cliente.')
  if (process.platform === 'win32') {
    try {
      clipboard.writeBuffer('FileNameW', Buffer.from(`${ruta}\0`, 'ucs2'))
    } catch (error) {
      console.error('[obtener-polizas] No se pudo dejar el PDF en el portapapeles:', error)
    }
  }
  shell.showItemInFolder(ruta)
  await shell.openExternal(`https://wa.me/${telefono}?text=${encodeURIComponent(mensaje)}`)
  return { telefono }
}

function transporteDeCorreo() {
  const cuenta = credencialesDeCorreo()
  if (!cuenta) throw new ErrorDeNegocio('Falta cargar la cuenta de correo de la agencia en Administración → Correo.')
  const transporte = nodemailer.createTransport({
    host: cuenta.servidor,
    port: cuenta.puerto,
    secure: cuenta.seguro,
    auth: { user: cuenta.usuario, pass: cuenta.clave },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 60_000,
  })
  return { transporte, remitente: cuenta.remitente || cuenta.usuario }
}

function errorDeCorreo(error: unknown): ErrorDeNegocio {
  if (error instanceof ErrorDeNegocio) return error
  const motivo = error instanceof Error ? error.message : String(error)
  if (/auth|535|534|login|credentials/i.test(motivo)) {
    return new ErrorDeNegocio('El servidor de correo rechazó el usuario o la contraseña. En Gmail hace falta una «contraseña de aplicación», no la clave de siempre.')
  }
  return new ErrorDeNegocio(`No se pudo mandar el mail: ${motivo}`)
}

export async function mailPolizaObtenida(envioCrudo: unknown): Promise<{ email: string }> {
  const { contacto, ruta, mensaje, numero, compania } = datosDelEnvio(envioCrudo)
  const email = mailDelCliente(contacto?.email ?? null)
  if (!email) throw new ErrorDeNegocio('Sin mail cargado del cliente.')
  const { transporte, remitente } = transporteDeCorreo()
  try {
    await transporte.sendMail({
      from: remitente,
      to: email,
      subject: `Tu póliza${numero}${compania}`,
      text: mensaje,
      attachments: [{ filename: path.basename(ruta).replace(/-\d{10,}\.pdf$/i, '.pdf'), path: ruta, contentType: 'application/pdf' }],
    })
  } catch (error) {
    throw errorDeCorreo(error)
  }
  return { email }
}

export async function probarCuentaDeCorreo(): Promise<{ email: string }> {
  const { transporte, remitente } = transporteDeCorreo()
  try {
    await transporte.verify()
    await transporte.sendMail({
      from: remitente,
      to: remitente,
      subject: 'DM Gestión: prueba de la cuenta de correo',
      text: 'Si te llegó este mail, DM Gestión ya puede mandar las pólizas por mail desde esta computadora.',
    })
  } catch (error) {
    throw errorDeCorreo(error)
  }
  return { email: remitente }
}
