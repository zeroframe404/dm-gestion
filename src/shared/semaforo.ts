// El semáforo de la planilla del mes. Vive en shared porque lo usa la pantalla y lo prueba el banco
// de pruebas: es la regla que la gente mira todo el día, así que tiene que ser una sola y estar sola.
//
// La cobertura financiera son los días que la compañía sigue cubriendo al cliente después del
// vencimiento (ATM 7, EQUIDAD 5, METROPOL 3, AGROSALTA 0…). Se configura en Administración → Compañías.

export type ColorAlerta = 'verde' | 'azul' | 'amarillo' | 'naranja' | 'rojo' | 'neutro' | 'violeta'

export interface Alerta {
  color: ColorAlerta
  /** Texto corto para la celda. */
  etiqueta: string
  /** Explicación para el tooltip. */
  detalle: string
  /** Días hasta el vencimiento (negativo = ya venció); null si no hay día cargado. */
  diasParaVencer: number | null
  /** Último día en que la compañía sigue cubriendo, 'AAAA-MM-DD'; null si no se puede calcular. */
  finCobertura: string | null
  /** Si arrastra cuotas impagas de meses anteriores, el período 'AAAA-MM' de la más vieja. */
  debeDesde?: string
}

export interface DatosDeAlerta {
  /** Período de la planilla, 'AAAA-MM'. */
  periodo: string
  /** Día del mes en que vence la cuota (1-31); null si la fila no lo tiene cargado. */
  diaVencimiento: number | null
  /** true si la cuota está paga (fecha en CUANDO PAGO o pago registrado en la aplicación). */
  pagada: boolean
  /** Texto de FORMA DE PAGO tal cual está en la planilla. */
  formaPago: string | null
  /** Días de cobertura financiera de la compañía. */
  diasCobertura: number
  /**
   * true si la cuota está IMPUTADA: la agencia ya se la pagó a la compañía y falta que el cliente
   * pague. La cobertura está, pero la plata no entró: es lo que hay que cobrar, no lo que hay que avisar.
   */
  imputada?: boolean
  /** true si la fila tiene un pago adelantado esperando que alguien lo impute. */
  adelantoPendiente?: boolean
  /**
   * Las cuotas de meses anteriores de la misma póliza que siguen impagas (`FilaCartera.deudaAnterior`).
   * Con alguna ya vencida, la fila dice «Debe desde …» y toma el color de la más atrasada: los meses
   * van encadenados y un cliente que debe noviembre no está «al día» en diciembre.
   */
  deudaAnterior?: ReadonlyArray<CuotaAnteriorImpaga>
}

/** Lo mínimo de una cuota anterior impaga que el semáforo necesita mirar. */
export interface CuotaAnteriorImpaga {
  /** 'AAAA-MM' */
  periodo: string
  diaVencimiento: number | null
  /** La agencia ya la imputó a la compañía; falta que el cliente la pague. */
  imputada?: boolean
}

export const DIAS_COBERTURA_POR_DEFECTO = 30

/**
 * La alerta de AVISAR VTO viene ENCENDIDA en todas las filas: una celda vacía (o con AVISAR) cuenta como
 * marcada, y cada empleado la apaga fila por fila. Apagarla escribe este texto, que es lo único que la
 * distingue de la celda vacía.
 */
export const AVISAR_VTO_APAGADO = 'NO AVISAR'

export function avisarVtoActivo(valor: string | null | undefined): boolean {
  const texto = (valor ?? '').trim().toUpperCase().replace(/\s+/g, ' ')
  return texto !== AVISAR_VTO_APAGADO && texto !== 'NO'
}

/** Formas de pago que se cobran solas: no hay que avisar ni perseguir el pago. */
const FORMAS_AUTOMATICAS = new Set(['TARJETA', 'CBU', 'DEBITO', 'DEBITO AUTOMATICO', 'TARJETA DE CREDITO', 'TARJETA DE DEBITO', 'DEBITO EN CUENTA', 'TC', 'DB'])

function normalizar(valor: string | null | undefined): string {
  return (valor ?? '')
    .replace(/ /g, ' ')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}

export function esDebitoAutomatico(formaPago: string | null | undefined): boolean {
  return FORMAS_AUTOMATICAS.has(normalizar(formaPago))
}

/** Cantidad de días del mes (mes 1-12). */
function diasDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate()
}

function aDia(iso: string): number {
  const [anio, mes, dia] = iso.split('-').map(Number)
  return Math.floor(Date.UTC(anio ?? 1970, (mes ?? 1) - 1, dia ?? 1) / 86_400_000)
}

function desdeDia(dias: number): string {
  return new Date(dias * 86_400_000).toISOString().slice(0, 10)
}

/**
 * Fecha de vencimiento de la cuota: el día indicado dentro del período. Si el día no existe en ese mes
 * (un 31 en febrero) se toma el último día del mes, que es lo que hace la agencia.
 */
export function fechaDeVencimiento(periodo: string, diaVencimiento: number | null): string | null {
  if (diaVencimiento === null || diaVencimiento < 1) return null
  const anio = Number(periodo.slice(0, 4))
  const mes = Number(periodo.slice(5, 7))
  if (!Number.isFinite(anio) || !Number.isFinite(mes) || mes < 1 || mes > 12) return null
  const dia = Math.min(diaVencimiento, diasDelMes(anio, mes))
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

const SIN_ALERTA: Alerta = { color: 'neutro', etiqueta: '', detalle: 'Todavía falta para el vencimiento.', diasParaVencer: null, finCobertura: null }

/**
 * Calcula el color de la fila, con lo que la póliza arrastra de los meses anteriores.
 *
 * Si debe alguna cuota anterior ya vencida, manda la deuda: la etiqueta dice desde qué mes debe
 * («Debe desde nov») y el color es el más urgente entre el de la cuota más atrasada y el de la de
 * este mes. El detalle cuenta las dos cosas. `diasParaVencer` y `finCobertura` siguen siendo los de la
 * cuota de ESTE mes: con ellos cuentan los contadores del tablero («Vencen hoy», «A avisar»…).
 */
export function calcularAlerta(datos: DatosDeAlerta, hoy: string): Alerta {
  const delMes = alertaDelMes(datos, hoy)
  const deuda = (datos.deudaAnterior ?? [])
    .map((cuota) => ({ ...cuota, vencimiento: fechaDeVencimiento(cuota.periodo, cuota.diaVencimiento) }))
    .filter((cuota): cuota is CuotaAnteriorImpaga & { vencimiento: string } => cuota.periodo < datos.periodo && cuota.vencimiento !== null && cuota.vencimiento < hoy)
    .sort((a, b) => a.periodo.localeCompare(b.periodo))
  const masVieja = deuda[0]
  if (!masVieja) return delMes

  const deLaMasVieja = alertaDelMes(
    { periodo: masVieja.periodo, diaVencimiento: masVieja.diaVencimiento, pagada: false, formaPago: null, diasCobertura: datos.diasCobertura },
    hoy,
  )
  const color = ORDEN_COLORES.indexOf(deLaMasVieja.color) <= ORDEN_COLORES.indexOf(delMes.color) ? deLaMasVieja.color : delMes.color
  const cuales = deuda.map((cuota) => `${nombreDePeriodo(cuota.periodo).toLowerCase()} (venció el ${cuota.vencimiento}${cuota.imputada ? ', imputada' : ''})`)
  const cuantas = deuda.length === 1 ? 'Debe 1 cuota de un mes anterior' : `Debe ${deuda.length} cuotas de meses anteriores`
  const detalleDelMes = delMes.detalle ? ` Este mes: ${delMes.detalle}` : ''
  return {
    color,
    etiqueta: `Debe desde ${mesCorto(masVieja.periodo, datos.periodo)}`,
    detalle: `${cuantas}: ${cuales.join(', ')}.${detalleDelMes}`,
    diasParaVencer: delMes.diasParaVencer,
    finCobertura: delMes.finCobertura,
    debeDesde: masVieja.periodo,
  }
}

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** '2026-11' → 'nov'; si es de otro año que la planilla que se mira, 'dic 25'. */
function mesCorto(periodo: string, periodoDeLaPlanilla: string): string {
  const mes = MESES_CORTOS[Number(periodo.slice(5, 7)) - 1] ?? periodo
  return periodo.slice(0, 4) === periodoDeLaPlanilla.slice(0, 4) ? mes : `${mes} ${periodo.slice(2, 4)}`
}

/**
 * El color de la cuota de un mes, sola. El orden importa:
 *  1. pagada             → verde
 *  1b. adelanto sin imputar / imputada sin cobrar → violeta (hay un pago dando vueltas, no una deuda con la compañía)
 *  2. débito automático  → azul
 *  3. faltan 4 a 7 días  → amarillo
 *  4. faltan 1 a 3 días  → naranja
 *  5. vence hoy          → rojo
 *  6. venció pero todavía corre la cobertura financiera → amarillo (naranja el último día)
 *  7. venció y se terminó la cobertura → rojo
 */
function alertaDelMes(datos: DatosDeAlerta, hoy: string): Alerta {
  if (datos.pagada) {
    return { color: 'verde', etiqueta: 'Al día', detalle: 'La cuota de este mes está paga.', diasParaVencer: null, finCobertura: null }
  }
  if (datos.adelantoPendiente) {
    return {
      color: 'violeta',
      etiqueta: 'Adelanto sin imputar',
      detalle: 'Esta cuota se pagó por adelantado el mes pasado y todavía no se imputó a la fila: imputala con el botón de la fila.',
      diasParaVencer: null,
      finCobertura: null,
    }
  }
  if (datos.imputada) {
    return {
      color: 'violeta',
      etiqueta: 'Imputado · falta cobrar',
      detalle: 'La cuota ya se imputó a la compañía (la pagó la agencia) y el cliente todavía no transfirió. Cuando pague, registrá el pago como «Pagó».',
      diasParaVencer: null,
      finCobertura: null,
    }
  }
  if (esDebitoAutomatico(datos.formaPago)) {
    return { color: 'azul', etiqueta: 'Débito automático', detalle: `Se cobra solo por ${datos.formaPago}: no hay que avisar.`, diasParaVencer: null, finCobertura: null }
  }

  const vencimiento = fechaDeVencimiento(datos.periodo, datos.diaVencimiento)
  if (!vencimiento) {
    return { color: 'neutro', etiqueta: 'Sin vencimiento', detalle: 'La fila no tiene día de vencimiento cargado.', diasParaVencer: null, finCobertura: null }
  }

  const dias = aDia(vencimiento) - aDia(hoy)
  const diasCobertura = Number.isFinite(datos.diasCobertura) && datos.diasCobertura >= 0 ? datos.diasCobertura : DIAS_COBERTURA_POR_DEFECTO
  const finCobertura = desdeDia(aDia(vencimiento) + diasCobertura)

  if (dias >= 8) return { ...SIN_ALERTA, diasParaVencer: dias, finCobertura }
  if (dias >= 4) {
    return { color: 'amarillo', etiqueta: `Vence en ${dias} d`, detalle: `Vence el ${vencimiento}.`, diasParaVencer: dias, finCobertura }
  }
  if (dias >= 1) {
    return { color: 'naranja', etiqueta: dias === 1 ? 'Vence mañana' : `Vence en ${dias} d`, detalle: `Vence el ${vencimiento}.`, diasParaVencer: dias, finCobertura }
  }
  if (dias === 0) {
    return { color: 'rojo', etiqueta: 'Vence hoy', detalle: `Vence hoy (${vencimiento}) y no figura paga.`, diasParaVencer: 0, finCobertura }
  }

  // Ya venció: manda la cobertura financiera de la compañía.
  const diasHastaFin = aDia(finCobertura) - aDia(hoy)
  if (diasHastaFin > 0) {
    return {
      color: 'amarillo',
      etiqueta: `Cubierto ${diasHastaFin} d`,
      detalle: `Venció el ${vencimiento} sin pago, pero la compañía cubre hasta el ${finCobertura}.`,
      diasParaVencer: dias,
      finCobertura,
    }
  }
  if (diasHastaFin === 0) {
    return {
      color: 'naranja',
      etiqueta: 'Último día cob.',
      detalle: `Venció el ${vencimiento} y hoy es el último día que la compañía lo cubre.`,
      diasParaVencer: dias,
      finCobertura,
    }
  }
  return {
    color: 'rojo',
    etiqueta: `Vencido +${-dias} d`,
    detalle: `Venció el ${vencimiento} sin pago y la cobertura terminó el ${finCobertura}.`,
    diasParaVencer: dias,
    finCobertura,
  }
}

export const NOMBRE_COLOR: Record<ColorAlerta, string> = {
  verde: 'Al día',
  azul: 'Débito automático',
  amarillo: 'Vence pronto',
  naranja: 'Urgente',
  rojo: 'Vencido',
  neutro: 'Sin alerta',
  violeta: 'Imputado / adelanto',
}

/** Orden en que se muestran los colores en los filtros y al ordenar por urgencia. */
export const ORDEN_COLORES: ColorAlerta[] = ['rojo', 'naranja', 'amarillo', 'violeta', 'neutro', 'azul', 'verde']

/** Fecha de hoy en 'AAAA-MM-DD', en hora local (la agencia trabaja en su huso). */
export function hoyLocal(fecha = new Date()): string {
  const desplazado = new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60_000)
  return desplazado.toISOString().slice(0, 10)
}

/** Período 'AAAA-MM' de hoy. */
export function periodoDeHoy(fecha = new Date()): string {
  return hoyLocal(fecha).slice(0, 7)
}

/** Primer mes desde el que se marca y se lista a los deudores: nada anterior cuenta. */
export const PRIMER_MES_DE_DEUDORES = '2026-11'

/** Las cuotas adeudadas que cuentan para «deudor» (período >= desde). Es deudor si queda alguna. */
export function cuotasDeDeudor<T extends { periodo: string }>(
  deuda: ReadonlyArray<T>,
  desde = PRIMER_MES_DE_DEUDORES,
): T[] {
  return deuda.filter((c) => c.periodo >= desde)
}

/**
 * «Hace cuánto» debe alguien, a partir del vencimiento más viejo de lo que le falta pagar.
 * Hasta un mes se cuenta en días; después en meses (de a 30 días) y, desde los dos años, en años.
 * Una cuota que todavía no venció no es atraso: dice cuándo vence.
 */
export function antiguedadDeDeuda(desde: string | null, hoy: string): string | null {
  if (!desde) return null
  const dias = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000)
  if (Number.isNaN(dias)) return null
  if (dias < 0) return dias === -1 ? 'Vence mañana' : `Vence en ${-dias} días`
  if (dias === 0) return 'Venció hoy'
  if (dias === 1) return 'Debe hace 1 día'
  if (dias < 30) return `Debe hace ${dias} días`
  const meses = Math.floor(dias / 30)
  if (meses < 24) return meses === 1 ? 'Debe hace 1 mes' : `Debe hace ${meses} meses`
  return `Debe hace ${Math.floor(meses / 12)} años`
}

/** Período siguiente a uno dado ('2026-08' → '2026-09'). */
export function periodoSiguiente(periodo: string): string {
  const anio = Number(periodo.slice(0, 4))
  const mes = Number(periodo.slice(5, 7))
  return mes === 12 ? `${anio + 1}-01` : `${anio}-${String(mes + 1).padStart(2, '0')}`
}

/** Período anterior a uno dado ('2026-10' → '2026-09'). */
export function periodoAnteriorA(periodo: string): string {
  const anio = Number(periodo.slice(0, 4))
  const mes = Number(periodo.slice(5, 7))
  return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, '0')}`
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** '2026-08' → 'Agosto 2026'. */
export function nombreDePeriodo(periodo: string): string {
  const mes = MESES[Number(periodo.slice(5, 7)) - 1]
  if (!mes) return periodo
  return `${mes[0]!.toUpperCase()}${mes.slice(1)} ${periodo.slice(0, 4)}`
}
