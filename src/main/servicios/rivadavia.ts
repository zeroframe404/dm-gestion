// Servicio de Seguros Rivadavia: la cuenta de su API Broker y la prueba de conexión. Llama a
// `main/aseguradoras/rivadavia/*` y no deja escapar un `ErrorDeRivadavia`: `ipc.ts` sólo muestra el mensaje
// de un `ErrorDeNegocio`.
//
// Como RUS, Mercantil y Equidad, la cuenta vive en cada computadora (config.json): Rivadavia no pide que
// los pedidos salgan de una IP dada de alta, así que cada PC le habla directo. Se carga una vez y viaja a
// las demás como el ajuste compartido `rivadaviaApi` (ver ajustesCompartidos.ts). Cotizar se cotiza desde
// el multicotizador (`main/multicotizador/rivadavia.ts`); la póliza en PDF, desde la póliza («De la
// compañía», `servicios/documentosDeCompania.ts`).
//
// Los permisos (`exigirVista`/`exigirEdicion`) los controla `ipc.ts`, como en el resto de la app.
import type { EstadoDeAjusteCompartido, EstadoDeRivadavia, PruebaDeRivadavia } from '../../shared/tipos'
import { planesRivadavia, tarifasRivadavia, TIPOS_DE_VEHICULO_RIVADAVIA } from '../aseguradoras/rivadavia/catalogos'
import { crearClienteRivadavia, ErrorDeRivadavia, olvidarTokensDeRivadavia, type CuentaRivadavia } from '../aseguradoras/rivadavia/cliente'
import { esDemo } from '../canal'
import { estadoDeRivadaviaDemo, pruebaDeRivadaviaDemo } from '../demo/apis'
import { olvidarListasDeRivadavia } from '../multicotizador/rivadavia'
import { borrarRivadaviaDelVps, estadoCompartidoDeRivadavia, publicarSinRomper, traerRivadaviaDelVps } from './ajustesCompartidos'
import { borrarRivadavia, credencialesRivadavia, cuentaRivadaviaVisible, guardarRivadavia, type CredencialesRivadavia } from './config'
import { ErrorDeNegocio } from './errores'

const AMBIENTE_CORTO: Record<CredencialesRivadavia['ambiente'], string> = { produccion: 'producción', test: 'test' }

function motivo(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function cuentaDe(credenciales: CredencialesRivadavia): CuentaRivadavia {
  return {
    ambiente: credenciales.ambiente,
    usuario: credenciales.usuario,
    clave: credenciales.clave,
    clientId: credenciales.clientId,
    clientSecret: credenciales.clientSecret,
  }
}

/** Al cambiar la cuenta: ni el token ni las listas de la anterior sirven. */
function olvidarLoDeLaCuentaAnterior(): void {
  olvidarTokensDeRivadavia()
  olvidarListasDeRivadavia()
}

// --- La cuenta -------------------------------------------------------------

/** Cómo está la cuenta en el servidor. No rompe nunca: si no se pudo saber, null y la pantalla lo dice. */
async function compartidoSinRomper(): Promise<EstadoDeAjusteCompartido | null> {
  try {
    return await estadoCompartidoDeRivadavia()
  } catch (error) {
    console.error('[rivadavia] No se pudo saber cómo está la cuenta de Rivadavia en el servidor:', motivo(error))
    return null
  }
}

function armarEstado(compartido: EstadoDeAjusteCompartido | null): EstadoDeRivadavia {
  return { ...cuentaRivadaviaVisible(), compartido }
}

export async function estadoRivadavia(): Promise<EstadoDeRivadavia> {
  // Demo: la cuenta de Rivadavia figura cargada (ver demo/apis.ts).
  if (esDemo()) return estadoDeRivadaviaDemo()
  return armarEstado(await compartidoSinRomper())
}

/**
 * Guarda la cuenta en esta computadora y la publica para las demás. Si publicar falla, lo guardado acá
 * queda igual: el motivo vuelve en `compartido.error` y la pantalla lo muestra.
 */
export async function guardarCuentaRivadavia(datos: unknown, quien: string | null): Promise<EstadoDeRivadavia> {
  if (esDemo()) return estadoDeRivadaviaDemo()
  guardarRivadavia(datos)
  olvidarLoDeLaCuentaAnterior()
  return armarEstado(await publicarSinRomper('rivadaviaApi', quien))
}

export async function borrarCuentaRivadavia(): Promise<EstadoDeRivadavia> {
  if (esDemo()) return estadoDeRivadaviaDemo()
  borrarRivadavia()
  olvidarLoDeLaCuentaAnterior()
  await borrarRivadaviaDelVps().catch((error) => console.error('[ajustes] No se pudo borrar la cuenta de Rivadavia del VPS:', motivo(error)))
  return estadoRivadavia()
}

/** El botón «Traer del servidor»: adopta la cuenta publicada aunque esta computadora tenga otra. */
export async function traerRivadaviaDelServidor(): Promise<EstadoDeRivadavia> {
  if (esDemo()) return estadoDeRivadaviaDemo()
  let resultado: Awaited<ReturnType<typeof traerRivadaviaDelVps>>
  try {
    resultado = await traerRivadaviaDelVps()
  } catch (error) {
    if (error instanceof ErrorDeNegocio) throw error
    throw new ErrorDeNegocio(`No se pudo traer la cuenta de Rivadavia del servidor: ${motivo(error)}`)
  }
  if (resultado.adoptadas) olvidarLoDeLaCuentaAnterior()
  const estado = await estadoRivadavia()
  if (!resultado.adoptadas && !estado.compartido?.alDia) throw new ErrorDeNegocio(resultado.detalle)
  return estado
}

// --- Probar conexión ---------------------------------------------------------

/** Lo que conviene revisar según cómo falló. */
function pistaDelFallo(error: unknown): string {
  if (!(error instanceof ErrorDeRivadavia) || error.esDeRed) return ''
  if (error.status === 404) return ' Puede que el ambiente elegido no sea el de las credenciales.'
  return ''
}

function cuando(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

/**
 * «Probar conexión». No tira nunca: devuelve qué anduvo y qué no, en tres pasos: el token (prueba el
 * usuario, la contraseña, el client_id y el client_secret), los planes vigentes (prueba el servicio de
 * consultas) y la tarifa de autos particulares del productor (prueba el número de productor).
 *
 * La clave del productor no se puede probar sin cotizar o pedir una póliza: Rivadavia la mira recién ahí.
 */
export async function probarRivadavia(): Promise<PruebaDeRivadavia> {
  if (esDemo()) return pruebaDeRivadaviaDemo()
  const credenciales = credencialesRivadavia()
  if (!credenciales) {
    return {
      ok: false,
      detalle:
        'No hay una cuenta de Rivadavia cargada en esta computadora: completá el usuario y la contraseña de la API, el client_id, el client_secret, el número de productor y su clave, y guardá antes de probar.',
      tokenVenceEn: null,
      planes: 0,
    }
  }
  const cliente = crearClienteRivadavia(cuentaDe(credenciales))
  const ambiente = AMBIENTE_CORTO[credenciales.ambiente]

  let tokenVenceEn: string | null = null
  try {
    const token = await cliente.token()
    tokenVenceEn = token.venceSegunRivadavia ? new Date(token.venceSegunRivadavia).toISOString() : null
  } catch (error) {
    return { ok: false, detalle: `${motivo(error)}${pistaDelFallo(error)}`, tokenVenceEn: null, planes: 0 }
  }
  const partes = [`Rivadavia (${ambiente}) aceptó el usuario ${credenciales.usuario} y el client_id ${credenciales.clientId}${tokenVenceEn ? ` (token válido hasta las ${cuando(new Date(tokenVenceEn).getTime())})` : ''}.`]

  const [planes, tarifas] = await Promise.allSettled([
    planesRivadavia(cliente),
    tarifasRivadavia(cliente, credenciales.productor, TIPOS_DE_VEHICULO_RIVADAVIA.AUTO, '1'),
  ])
  const cuantosPlanes = planes.status === 'fulfilled' ? planes.value.length : 0
  partes.push(
    planes.status === 'fulfilled'
      ? cuantosPlanes > 0
        ? `Planes vigentes: ${cuantosPlanes} (${planes.value.map((p) => p.codigo).join(', ')}).`
        : 'Rivadavia no devolvió planes vigentes.'
      : `No se pudieron leer los planes (${motivo(planes.reason).replace(/\.$/, '')}).${pistaDelFallo(planes.reason)}`,
  )
  partes.push(
    tarifas.status === 'fulfilled'
      ? tarifas.value.length > 0
        ? `Productor ${credenciales.productor}: tarifa de autos particulares «${tarifas.value[0]!.descripcion}».`
        : `Rivadavia no tiene tarifas de autos particulares para el productor ${credenciales.productor}: revisá el número.`
      : `No se pudo leer la tarifa del productor ${credenciales.productor} (${motivo(tarifas.reason).replace(/\.$/, '')}).`,
  )
  partes.push('La clave del productor se controla recién al cotizar o al pedir una póliza.')
  const ok = cuantosPlanes > 0 && tarifas.status === 'fulfilled' && tarifas.value.length > 0
  return { ok, detalle: partes.join(' '), tokenVenceEn, planes: cuantosPlanes }
}
