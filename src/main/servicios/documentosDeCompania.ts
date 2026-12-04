// Documentos que la propia compañía entrega de una póliza: la póliza en PDF y la cuponera de pago.
//
// Qué se puede lo dice `DOCUMENTOS_POR_COMPANIA` (shared/tipos.ts) y sale de lo que cada API documenta:
//  - ATM: póliza y cuponera (`AUTOS_Reportes`, main/aseguradoras/atm/documentos.ts).
//  - La Equidad: cuponera (`ImprimirCuponeraPoliza`, main/aseguradoras/equidad/documentos.ts).
//  - Galeno: póliza (`/api/imprimir`, ya usado por API Aseguradoras → Galeno).
//  - Seguros Rivadavia: póliza y recibos de pago (`poliza_pdf`, main/aseguradoras/rivadavia/documentos.ts).
//  - Mercantil Andina y el resto: nada; la pantalla lo dice en vez de mostrar un botón que no anda.
//
// El PDF se baja a una carpeta temporal de ESTA computadora y se abre (igual que la impresión de Galeno):
// no es un adjunto de la póliza ni se sincroniza, se vuelve a pedir cuando haga falta. No escribe nada en
// el VPS ni en la cartera, así que la versión beta y la normal no se pisan.
//
// Los permisos (`exigirVista`) los controla `ipc.ts`.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { claveDeAseguradora, NOMBRE_DE_ASEGURADORA_CON_API, type AseguradoraConApi } from '../../shared/listados/asegurados'
import {
  DOCUMENTOS_DE_COMPANIA,
  DOCUMENTOS_POR_COMPANIA,
  NOMBRE_DOCUMENTO_DE_COMPANIA,
  type DocumentoDeCompania,
  type DocumentoDeCompaniaBajado,
  type DocumentosDeCompaniaDePoliza,
} from '../../shared/tipos'
import { descargarDocumentoAtm } from '../aseguradoras/atm/documentos'
import { crearClienteAtm, ErrorDeAtm } from '../aseguradoras/atm/cliente'
import { crearClienteEquidad, ErrorDeEquidad } from '../aseguradoras/equidad/cliente'
import { bajarCuponeraDeEquidad } from '../aseguradoras/equidad/documentos'
import { crearClienteRivadavia, ErrorDeRivadavia } from '../aseguradoras/rivadavia/cliente'
import { bajarDocumentoRivadavia, numeroDePolizaRivadavia } from '../aseguradoras/rivadavia/documentos'
import { esDemo } from '../canal'
import { carpetaDatos } from '../rutas'
import { credencialesAtm, credencialesEquidad, credencialesRivadavia } from './config'
import { ErrorDeNegocio } from './errores'
import { cuentaDe as cuentaDeEquidad } from './equidad'
import { imprimirPolizaGaleno } from './galeno'
import { verPoliza } from './polizas'
import { enteroPositivo, objeto } from './validacion'

/** Cuando la compañía no está entre las que tienen servicio: por qué, escrito para mostrar. */
function motivoSinServicio(compania: string | null, clave: string): string {
  if (!compania?.trim()) return 'La póliza no tiene cargada la compañía. Completala para ver qué documentos se pueden bajar.'
  if (clave === 'MERCANTIL') {
    return 'Mercantil Andina no ofrece bajar la póliza ni la cuponera en su API (la integración sólo cotiza). Hay que bajarlos de su portal de productores.'
  }
  return `${compania} no tiene una conexión con DM Gestión que permita bajar la póliza o la cuponera. Hay que bajarlos de su portal de productores.`
}

export function documentosDeCompaniaDePoliza(polizaId: number): DocumentosDeCompaniaDePoliza {
  const poliza = verPoliza(polizaId)
  const clave = claveDeAseguradora(poliza.compania)
  const documentos = DOCUMENTOS_POR_COMPANIA[clave] ?? []
  const nombre = (NOMBRE_DE_ASEGURADORA_CON_API as Record<string, string>)[clave] ?? (clave === 'RIVADAVIA' ? 'Seguros Rivadavia' : poliza.compania)
  if (documentos.length === 0) {
    return { aseguradora: null, compania: poliza.compania, documentos: [], pideRama: false, motivo: motivoSinServicio(poliza.compania, clave) }
  }
  return { aseguradora: clave, compania: nombre, documentos, pideRama: clave === 'GALENO', motivo: null }
}

function soloNombreSeguro(valor: string): string {
  return valor.replace(/[^A-Za-z0-9_-]+/g, '').slice(0, 40) || 'poliza'
}

function guardar(aseguradora: string, documento: DocumentoDeCompania, numero: string, pdf: Buffer): DocumentoDeCompaniaBajado {
  const carpeta = path.join(carpetaDatos(), 'temp', 'documentos-compania')
  mkdirSync(carpeta, { recursive: true })
  const nombre = `${aseguradora.toLowerCase()}-${documento === 'POLIZA' ? 'poliza' : 'cuponera'}-${soloNombreSeguro(numero)}-${Date.now()}.pdf`
  const ruta = path.join(carpeta, nombre)
  writeFileSync(ruta, pdf)
  return { ruta, nombre }
}

/** «2026-12-31» o vacío. Una fecha mal escrita es un error y no un «sin fecha» silencioso. */
function fechaOpcional(valor: unknown): string | null {
  if (valor === undefined || valor === null || valor === '') return null
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor.trim())) throw new ErrorDeNegocio('La fecha de la cuponera tiene que ser una fecha válida.')
  return valor.trim()
}

function numeroDePoliza(poliza: { numero: string | null }): string {
  const numero = (poliza.numero ?? '').trim()
  if (!numero) throw new ErrorDeNegocio('La póliza no tiene número cargado, y la compañía lo pide para buscarla.')
  return numero
}

function comoErrorDeNegocio(error: unknown, compania: string): ErrorDeNegocio {
  if (error instanceof ErrorDeNegocio) return error
  if (error instanceof ErrorDeAtm || error instanceof ErrorDeEquidad || error instanceof ErrorDeRivadavia) return new ErrorDeNegocio(error.message)
  console.error(`[documentos-compania] ${compania}:`, error)
  return new ErrorDeNegocio(`No se pudo bajar el documento de ${compania}: ${error instanceof Error ? error.message : String(error)}`)
}

export async function bajarDocumentoDeCompania(pedidoCrudo: unknown): Promise<DocumentoDeCompaniaBajado> {
  const p = objeto(pedidoCrudo, 'El pedido')
  const polizaId = enteroPositivo(p.polizaId, 'La póliza')
  const documento = (DOCUMENTOS_DE_COMPANIA as readonly unknown[]).includes(p.documento) ? (p.documento as DocumentoDeCompania) : null
  if (!documento) throw new ErrorDeNegocio('Ese documento no se puede bajar.')
  const hasta = fechaOpcional(p.hasta)

  const poliza = verPoliza(polizaId)
  const disponibles = documentosDeCompaniaDePoliza(polizaId)
  if (!disponibles.aseguradora) throw new ErrorDeNegocio(disponibles.motivo ?? 'Esa compañía no permite bajar documentos.')
  if (!disponibles.documentos.includes(documento)) {
    throw new ErrorDeNegocio(`${disponibles.compania ?? 'La compañía'} no permite bajar ${NOMBRE_DOCUMENTO_DE_COMPANIA[documento].toLowerCase()} desde su API.`)
  }
  if (esDemo()) throw new ErrorDeNegocio('La versión de demostración no se conecta con las compañías.')

  const aseguradora = disponibles.aseguradora as AseguradoraConApi
  const numero = numeroDePoliza(poliza)
  if (disponibles.aseguradora === 'RIVADAVIA') {
    try {
      const cuenta = credencialesRivadavia()
      if (!cuenta) throw new ErrorDeNegocio('No hay una cuenta de Rivadavia cargada en esta computadora (API Aseguradoras → Rivadavia).')
      const nroPoliza = numeroDePolizaRivadavia(numero)
      if (!nroPoliza) throw new ErrorDeNegocio(`Rivadavia busca la póliza por su número (hasta 13 números), y «${numero}» no lo es.`)
      const cliente = crearClienteRivadavia({ ambiente: cuenta.ambiente, usuario: cuenta.usuario, clave: cuenta.clave, clientId: cuenta.clientId, clientSecret: cuenta.clientSecret })
      const pdf = await bajarDocumentoRivadavia(cliente, { productor: cuenta.productor, claveProductor: cuenta.claveProductor, poliza: nroPoliza, documento })
      return guardar('rivadavia', documento, numero, pdf)
    } catch (error) {
      throw comoErrorDeNegocio(error, disponibles.compania ?? 'Seguros Rivadavia')
    }
  }
  try {
    switch (aseguradora) {
      case 'ATM': {
        const cuenta = credencialesAtm()
        if (!cuenta) throw new ErrorDeNegocio('No hay una cuenta de ATM cargada en esta computadora (API Aseguradoras → ATM).')
        const cliente = crearClienteAtm({ ambiente: cuenta.ambiente, usuario: cuenta.usuario, clave: cuenta.clave })
        // ATM identifica la póliza por su número sin ceros a la izquierda, como en sus reportes.
        const reporte = await descargarDocumentoAtm(cliente, {
          poliza: numero.replace(/\D/g, '').replace(/^0+/, '') || numero,
          reporte: documento === 'POLIZA' ? 'POL' : 'CUPONERA',
          hasta,
        })
        return guardar('atm', documento, numero, reporte.pdf)
      }
      case 'EQUIDAD': {
        const cuenta = credencialesEquidad()
        if (!cuenta) throw new ErrorDeNegocio('No hay una cuenta de Equidad cargada en esta computadora (API Aseguradoras → Equidad).')
        const patente = (poliza.patente ?? '').replace(/\s+/g, '').toUpperCase()
        if (!patente) {
          throw new ErrorDeNegocio('La cuponera de Equidad se busca por la patente del vehículo, y esta póliza no tiene una cargada.')
        }
        const cuponera = await bajarCuponeraDeEquidad(crearClienteEquidad(cuentaDeEquidad(cuenta)), patente, hasta)
        return guardar('equidad', documento, cuponera.poliza, cuponera.pdf)
      }
      case 'GALENO': {
        const rama = typeof p.rama === 'string' ? p.rama.trim() : ''
        if (!/^\d{1,3}$/.test(rama)) throw new ErrorDeNegocio('Falta la rama de la póliza de Galeno (un número; automotores es la 4).')
        const impresion = await imprimirPolizaGaleno(numero, Number(rama))
        return { ruta: impresion.ruta, nombre: impresion.nombre }
      }
      default:
        throw new ErrorDeNegocio(disponibles.motivo ?? 'Esa compañía no permite bajar documentos.')
    }
  } catch (error) {
    throw comoErrorDeNegocio(error, disponibles.compania ?? aseguradora)
  }
}
