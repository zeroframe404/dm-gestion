// Los cierres de mes que el super administrador deshizo, tal como los conoce esta computadora.
//
// Por qué existe: la bajada y la importación frenan cuando una pestaña vuelve VACÍA habiendo conocido
// varias filas (parece un respaldo restaurado o una pestaña recreada: ver `bajada.ts`). Deshacer un
// cierre deja justamente eso —la pestaña del mes con todas sus filas borradas—, y sin una señal aparte
// las otras computadoras lo tomarían por un accidente y se quedarían mostrando el mes que ya no existe.
//
// La señal es un ajuste compartido en la base (`cierres_deshechos`, lo publica `deshacerCierre.ts`).
// Acá sólo vive lo que esta computadora leyó de él: el motor lo trae antes de cada bajada.

export interface CierreDeshecho {
  /** AAAA-MM del mes que se abrió por error. */
  periodo: string
  /** Título de la pestaña que quedó vacía en la base. */
  pestana: string
  /** Cuándo se deshizo (ISO). */
  en: string
  /** Quién lo deshizo. */
  por: string
}

/** Un cierre deshecho deja de valer a los 7 días: la señal es para la sincronización de ese momento, no para siempre. */
const DIAS_QUE_VALE = 7

let conocidos: CierreDeshecho[] = []

/** Lo que dice el ajuste compartido, sin confiar en su forma (lo escribió otra computadora). */
export function cierresDeshechosDesde(valor: unknown): CierreDeshecho[] {
  const lista = (valor as { cierres?: unknown } | null | undefined)?.cierres
  if (!Array.isArray(lista)) return []
  const validos: CierreDeshecho[] = []
  for (const crudo of lista) {
    const c = crudo as Partial<CierreDeshecho> | null
    if (!c || typeof c.periodo !== 'string' || typeof c.pestana !== 'string' || typeof c.en !== 'string') continue
    validos.push({ periodo: c.periodo, pestana: c.pestana, en: c.en, por: typeof c.por === 'string' ? c.por : '' })
  }
  return validos
}

export function recordarCierresDeshechos(lista: CierreDeshecho[]): void {
  conocidos = lista
}

/** Para las pruebas: que una computadora no herede lo que leyó la anterior. */
export function olvidarCierresDeshechos(): void {
  conocidos = []
}

/** ¿Esta pestaña vacía es un cierre que se deshizo a propósito? Entonces sus filas sí se dan por borradas. */
export function esCierreDeshecho(pestana: string, ahora: Date = new Date()): boolean {
  const limite = ahora.getTime() - DIAS_QUE_VALE * 24 * 60 * 60 * 1000
  return conocidos.some((c) => c.pestana === pestana && Date.parse(c.en) >= limite)
}

// ---------------------------------------------------------------------------
// El ajuste compartido en la base
// ---------------------------------------------------------------------------

export const CLAVE_CIERRES_DESHECHOS = 'cierres_deshechos'

/** Lo único que se le pide a la base: leer y guardar un ajuste. `FuenteVps` lo cumple; las pruebas ponen uno en memoria. */
export interface AlmacenDeAjustes {
  leerAjuste(clave: string): Promise<{ valor?: unknown } | null>
  guardarAjuste(clave: string, valor: unknown, actualizadoPor: string | null): Promise<unknown>
}

const MINUTOS_ENTRE_LECTURAS = 0.5
let ultimaLectura = 0

/**
 * Trae de la base los cierres deshechos y los deja a mano de la bajada. Se llama antes de cada bajada, así
 * que no pregunta más de una vez cada medio minuto (`forzar` se salta la espera).
 */
export async function traerCierresDeshechos(almacen: AlmacenDeAjustes, opciones: { forzar?: boolean; ahoraMs?: number } = {}): Promise<void> {
  const ahora = opciones.ahoraMs ?? Date.now()
  if (!opciones.forzar && ahora - ultimaLectura < MINUTOS_ENTRE_LECTURAS * 60_000) return
  ultimaLectura = ahora
  const ajuste = await almacen.leerAjuste(CLAVE_CIERRES_DESHECHOS)
  recordarCierresDeshechos(cierresDeshechosDesde(ajuste?.valor))
}

/** Para las pruebas: que la próxima lectura no espere. */
export function reiniciarLecturaDeCierresDeshechos(): void {
  ultimaLectura = 0
  conocidos = []
}

async function cambiarLista(almacen: AlmacenDeAjustes, por: string | null, cambiar: (lista: CierreDeshecho[]) => CierreDeshecho[]): Promise<void> {
  const actual = cierresDeshechosDesde((await almacen.leerAjuste(CLAVE_CIERRES_DESHECHOS))?.valor)
  const nueva = cambiar(actual)
  await almacen.guardarAjuste(CLAVE_CIERRES_DESHECHOS, { cierres: nueva }, por)
  recordarCierresDeshechos(nueva)
}

/** Avisa a todas las computadoras que esta pestaña quedó vacía a propósito. Va ANTES de borrar las filas. */
export async function publicarCierreDeshecho(almacen: AlmacenDeAjustes, cierre: CierreDeshecho): Promise<void> {
  await cambiarLista(almacen, cierre.por, (lista) => [...lista.filter((c) => c.pestana !== cierre.pestana), cierre])
}

/** El mes se volvió a cerrar y la pestaña tiene filas otra vez: la señal ya no corresponde. */
export async function retirarCierreDeshecho(almacen: AlmacenDeAjustes, pestana: string, por: string | null): Promise<void> {
  const hay = cierresDeshechosDesde((await almacen.leerAjuste(CLAVE_CIERRES_DESHECHOS))?.valor).some((c) => c.pestana === pestana)
  if (!hay) return
  await cambiarLista(almacen, por, (lista) => lista.filter((c) => c.pestana !== pestana))
}
