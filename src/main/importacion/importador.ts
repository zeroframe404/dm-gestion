// Orquestador de la importación. No depende de Electron: recibe la base y una FuenteHoja, así se puede
// probar en Node contra un servidor simulado.
//
// Reglas de negocio que implementa:
//  - La planilla mensual más NUEVA define el estado actual: de ella salen clientes, vehículos y pólizas activas.
//  - Las planillas más viejas sólo aportan sus cuotas_mes; las pestañas de bajas, sus bajas históricas.
//  - Cliente único por DNI/CUIT (si se repite, se unifica y se guardan todas sus pólizas).
//  - Los valores se guardan tal cual; sólo se limpian espacios sobrantes al comparar.
//  - Cada fila recibe un _ID estable en la hoja; re-importar no duplica nada.
//  - Los datos raros se registran en el informe y NO frenan la importación.
import type { BaseDeDatos } from '../db/base'
import { esVehiculo } from '../../shared/riesgos'
import { estadoDeTareaDesdeTexto, prioridadDeTareaDesdeTexto } from '../../shared/tareas'
import { claveDeSucursal, sucursalCanonica, sucursalesEnTexto } from '../../shared/sucursales'
import {
  NOMBRE_TIPO_PESTANA,
  type EstadoImportacion,
  type EstadoPestanaImportada,
  type InformeImportacion,
  type ProblemaImportacion,
  type ProgresoImportacion,
  type ProgresoPestana,
  type ResumenPestana,
  type TipoPestana,
  type TotalesImportacion,
} from '../../shared/tipos'
import {
  columnaIdPorContenido,
  columnaLibreParaId,
  repiteEncabezados,
  ENCABEZADO_ID,
  mapearEncabezados,
  type Campo,
  type MapeoDeColumnas,
} from './encabezados'
import type { FuenteHoja, PestanaDeHoja } from './fuente'
import {
  ahoraIso,
  esTextoDeCuotaConocido,
  generarId,
  interpretarAviso,
  interpretarDiaDeVencimiento,
  interpretarEntero,
  interpretarFecha,
  interpretarFechaDePeriodo,
  interpretarNumero,
  letraColumna,
  limpiar,
  normalizarDocumento,
  normalizarNumeroPoliza,
  normalizarPatente,
  normalizarTexto,
  esMarcadorDeSinPatente,
} from './normalizar'
import {
  FILAS_PARA_ENCABEZADOS,
  resolverLayouts,
  TIPOS_CON_MAPEO,
  type Layout,
  type PestanaParaLayout,
} from './layouts'
import { clasificarPestanas, periodoDesdeTextoDeMes, revisarCoherenciaDePeriodos, type PestanaClasificada } from './pestanas'
import { huellaDeFila } from '../sincronizacion/hoja'
import { guardarAnexoDeLaHoja } from '../sincronizacion/anexos'
import { esCierreDeshecho } from '../sincronizacion/cierresDeshechos'
import { alDesaparecerDeLaHoja, alLlegarUnaBaja, cuotaDelMesDeLaBaja, filasConCambiosSinSubir } from '../servicios/filas'
import {
  estadoDeLeadDesdeTexto,
  estadoDePresupuestoDesdeTexto,
  guardarOpcionesDePresupuesto,
  opcionesDesdeLaHoja,
  origenDeLeadDesdeTexto,
  resolverVinculoDeTarea,
} from '../sincronizacion/vinculos'
import { cuotaDelPago, normalizarEstadoDeCobro } from '../servicios/pagos'
import { tipoDeMovimientoDesdeTexto } from '../servicios/caja'

interface PestanaParaDuenios {
  titulo: string
  indice: number
  periodo: string | null
  columnaId: number | null
  valores: string[][]
}

/**
 * De qué pestaña es cada _ID de la grilla: la del período más viejo que lo lleva (una pestaña sin
 * período cuenta como la más nueva de todas) y, a igual período, la de más a la izquierda.
 *
 * Es la regla que hace que duplicar la pestaña del mes para armar el que viene no le robe los _ID al
 * original (la copia es la más nueva, y arranca con identificadores propios), y que una pestaña
 * renombrada conserve todos los suyos. Y como sale sólo de la grilla, todas las computadoras llegan a
 * la misma respuesta: hasta la 12.5 se decidía con `filas_crudas` de cada base, y una _ID que una PC
 * recordaba en otra pestaña se renombraba en la base compartida, con lo que en las demás la fila
 * vieja «desaparecía» y la nueva aparecía como una cuota más.
 */
export function duenioDeCadaId(pestanas: PestanaParaDuenios[]): Map<string, string> {
  const duenios = new Map<string, { titulo: string; periodo: string; indice: number }>()
  for (const p of pestanas) {
    if (p.columnaId === null) continue
    const periodo = p.periodo ?? '9999-99'
    for (const fila of p.valores) {
      const id = limpiar(fila[p.columnaId])
      if (!id) continue
      const actual = duenios.get(id)
      if (!actual || periodo < actual.periodo || (periodo === actual.periodo && p.indice < actual.indice)) {
        duenios.set(id, { titulo: p.titulo, periodo, indice: p.indice })
      }
    }
  }
  return new Map([...duenios].map(([id, duenio]) => [id, duenio.titulo]))
}

/**
 * Los _ID de la grilla a los que otras pestañas hacen referencia: «PAGO:<_ID>» en APP PAGOS,
 * «BAJA:<_ID>» en BAJAS, «PAGO:ADELANTO:<_ID>»… Lo que sigue al último «:» es el renglón referido.
 */
export function idsReferenciadosEnLaGrilla(pestanas: Array<{ columnaId: number | null; valores: string[][] }>): Set<string> {
  const referidos = new Set<string>()
  for (const p of pestanas) {
    if (p.columnaId === null) continue
    for (const fila of p.valores) {
      const id = limpiar(fila[p.columnaId])
      const separador = id.lastIndexOf(':')
      if (separador > 0 && separador < id.length - 1) referidos.add(id.slice(separador + 1))
    }
  }
  return referidos
}

export interface OpcionesImportacion {
  db: BaseDeDatos
  fuente: FuenteHoja
  importacionId: number
  alProgresar?: (progreso: ProgresoImportacion) => void
  estaCancelada?: () => boolean
  anioActual?: number
  /** El mes de hoy (1-12). Sólo lo usa el clasificador para anclar planillas sin año; las pruebas lo fijan. */
  mesActual?: number
  /**
   * Importación acotada (12.7): se lee y decide todo como siempre (qué planilla es la del mes, de qué
   * pestaña es cada _ID), pero sólo se GUARDAN estas pestañas. Es lo que corre la bajada cuando en
   * otra computadora apareció una fila nueva en SINIESTROS: hasta la 12.6 eso reimportaba las 25
   * pestañas enteras, y con cinco computadoras cargando, casi todo el tiempo. Sin la planilla más
   * nueva en la lista no se toca el estado activo/inactivo de las pólizas.
   */
  soloPestanas?: string[]
}

/** Cantidad máxima de problemas que se listan uno por uno; el resto sólo se cuenta. */
const LIMITE_PROBLEMAS_LISTADOS = 3000

/** Cuántos problemas del MISMO tipo se listan uno por uno (el resto sólo se cuenta). */
const LIMITE_PROBLEMAS_POR_TIPO = 200

/** Cuántas pestañas se piden por llamada al leer la grilla entera (ver `leerTodasLasPestanas`). */
const PESTANAS_POR_LECTURA = 6

type PestanaTrabajo = PestanaDeHoja & PestanaClasificada

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function oNulo(texto: string): string | null {
  return texto === '' ? null : texto
}

/**
 * Dos vigencias (ISO) se superponen, o son iguales; a falta de las dos puntas en cualquiera de las dos
 * no hay con qué adivinar, así que se considera que NO se superponen (conservador: mejor no fusionar
 * que fusionar mal). Usada por `anclarPolizaSinNumero` para no pegarle a ciegas el número de una fila
 * nueva a una póliza sin número del mismo cliente/vehículo/compañía si en realidad es de otro período.
 */
function seSuperponenVigencias(a: { desde: string | null; hasta: string | null }, b: { desde: string | null; hasta: string | null }): boolean {
  if (!a.desde || !a.hasta || !b.desde || !b.hasta) return false
  return a.desde <= b.hasta && b.desde <= a.hasta
}

/** Una fila de datos con acceso por campo (según el mapeo de encabezados de su pestaña). */
class Fila {
  constructor(
    private readonly mapeo: MapeoDeColumnas,
    readonly celdas: string[],
    /** Número de fila en la hoja (la 1 es el encabezado). */
    readonly numero: number,
    readonly id: string,
    /** Columna donde va el _ID de esta pestaña (no cuenta como dato de la fila). */
    readonly columnaDelId: number = -1,
  ) {}

  /**
   * Valor del campo. Si varias columnas caen en el mismo campo hay dos casos:
   *  - se suman (APELLIDO + NOMBRE, dos OBS): se concatenan en orden;
   *  - son alternativas (DNI + CUIT, PAGO + FECHA DE PAGO): se usa la primera que tenga algo.
   */
  valor(campo: Campo): string {
    const indice = this.mapeo.porCampo.get(campo)
    if (indice === undefined) return ''
    let principal = limpiar(this.celdas[indice])
    if (!principal) {
      for (const alternativa of this.mapeo.alternativas.get(campo) ?? []) {
        const valor = limpiar(this.celdas[alternativa])
        if (valor) {
          principal = valor
          break
        }
      }
    }
    const extras = this.mapeo.extras.get(campo)
    if (!extras || extras.length === 0) return principal
    const separador = campo === 'nombre' ? ' ' : ' | '
    return [principal, ...extras.map((i) => limpiar(this.celdas[i]))].filter(Boolean).join(separador)
  }

  /** true si la fila repite el texto de los encabezados (pasa cuando se repite el título a mitad de la hoja). */
  repiteLosEncabezados(): boolean {
    return repiteEncabezados(this.celdas, this.mapeo.encabezados)
  }

  /** true si la pestaña tiene una columna para ese campo (aunque esta fila la tenga vacía). */
  tieneColumna(campo: Campo): boolean {
    return this.mapeo.porCampo.has(campo)
  }

  /** true si el mapeo de la pestaña no reconoció ninguna columna. */
  sinMapeo(): boolean {
    return this.mapeo.porCampo.size === 0
  }

  /** true si ninguna columna mapeada tiene algo cargado en esta fila. */
  sinCamposMapeados(): boolean {
    for (const indice of this.mapeo.porCampo.values()) if (limpiar(this.celdas[indice])) return false
    return true
  }

  /** Todas las celdas tal cual, por encabezado original. Las columnas sin encabezado van como "(columna X)". */
  crudo(): Record<string, string> {
    const datos: Record<string, string> = {}
    const cantidad = Math.max(this.mapeo.encabezados.length, this.celdas.length)
    for (let i = 0; i < cantidad; i++) {
      if (i === this.columnaDelId || this.mapeo.columnasId.includes(i)) continue
      const encabezado = this.mapeo.encabezados[i] ?? ''
      const valor = this.celdas[i] ?? ''
      if (!encabezado && valor === '') continue
      let clave = encabezado || `(columna ${letraColumna(i)})`
      if (clave in datos) clave = `${clave} (${letraColumna(i)})`
      datos[clave] = valor
    }
    return datos
  }
}

/** Lo que una planilla vieja aporta a una póliza que la más nueva trae en blanco (15.10.3). */
interface RellenoDePoliza {
  cobertura?: string
  vigencia_desde?: string
  vigencia_hasta?: string
  vigencia_desde_iso?: string | null
  vigencia_hasta_iso?: string | null
  prima?: string
  prima_monto?: number | null
  productor?: string
  avisar_vto?: string
}

interface Identidad {
  nombre: string
  nombreNormalizado: string
  documento: string
  documentoNormalizado: string
  documentoValido: boolean
  patente: string
  patenteNormalizada: string
  compania: string
  companiaNormalizada: string
  numero: string
  numeroNormalizado: string
  numeroValido: boolean
}

/**
 * Sentencias para «anclar» un registro al _ID de la fila que lo originó. Si la clave calculada cambia
 * (se corrigió el DNI, se patentó un 0KM, la póliza recibió número) se renombra el registro existente
 * en vez de crear uno nuevo al lado.
 *
 * `columna` es por qué _ID se ancla: `fila_id` para las tres tablas de siempre, y desde la 15.4
 * también `fila_id_app_clientes` para el cliente por su fila propia en APP CLIENTES —sin esto, un
 * cliente sin póliza al que se le corrige el DNI después de la primera sincronización se duplicaba en
 * la otra computadora: la fila seguía siendo la F1 de siempre, pero la clave nueva (`DOC:...`) ya no
 * era la del cliente que esa F1 había creado, y el upsert por clave no encontraba a quién actualizar.
 */
function sentenciasDeAncla(db: BaseDeDatos, tabla: 'clientes' | 'vehiculos' | 'polizas', columna: string = 'fila_id') {
  return {
    porFila: db.prepare(`SELECT id, clave FROM ${tabla} WHERE ${columna} = ?`),
    porClave: db.prepare(`SELECT id FROM ${tabla} WHERE clave = ?`),
    renombrar: db.prepare(`UPDATE ${tabla} SET clave = @clave, actualizado_en = @ahora WHERE id = @id`),
    soltarFila: db.prepare(`UPDATE ${tabla} SET ${columna} = NULL WHERE id = ?`),
  }
}

type SentenciasDeAncla = ReturnType<typeof sentenciasDeAncla>

function prepararSentencias(db: BaseDeDatos) {
  return {
    anclaClientes: sentenciasDeAncla(db, 'clientes'),
    anclaClientesPorAppClientes: sentenciasDeAncla(db, 'clientes', 'fila_id_app_clientes'),
    anclaVehiculos: sentenciasDeAncla(db, 'vehiculos'),
    anclaPolizas: sentenciasDeAncla(db, 'polizas'),
    filaCruda: db.prepare(`
      INSERT INTO filas_crudas (fila_id, pestana, tipo_pestana, periodo, numero_fila, datos_json, importacion_id, en_la_hoja, vista_en, sheet_id, huella, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @tipo_pestana, @periodo, @numero_fila, @datos_json, @importacion_id, 1, @ahora, @sheet_id, @huella, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, tipo_pestana = excluded.tipo_pestana, periodo = excluded.periodo,
        numero_fila = excluded.numero_fila, datos_json = excluded.datos_json,
        importacion_id = excluded.importacion_id, en_la_hoja = 1, vista_en = excluded.vista_en,
        sheet_id = excluded.sheet_id, huella = excluded.huella,
        actualizado_en = excluded.actualizado_en`),

    // Filas que estaban en esta pestaña y ya no aparecen: se marcan, nunca se borran.
    marcarFilasQueYaNoEstan: db.prepare(`
      UPDATE filas_crudas SET en_la_hoja = 0
      WHERE pestana = @pestana AND en_la_hoja = 1 AND (vista_en IS NULL OR vista_en <> @ahora)`),
    /**
     * Un pago que la base tiene sólo con su _ID (17.7.3): sigue en la hoja, pero vacío. Se anota así —sin
     * tocar el pago— para que no cuente como desaparecido y la reparación sepa que hay que reenviarlo.
     */
    renglonDePagoSinDatos: db.prepare(`
      UPDATE filas_crudas SET datos_json = '{}', huella = @huella, numero_fila = @numero_fila, sheet_id = @sheet_id,
        importacion_id = @importacion_id, vista_en = @ahora, actualizado_en = @ahora
      WHERE fila_id = @fila_id AND pestana = @pestana AND en_la_hoja = 1`),
    /** Las mismas filas que va a marcar la sentencia anterior, para saber cuáles fueron. */
    filasQueYaNoEstan: db.prepare(`
      SELECT fila_id FROM filas_crudas
      WHERE pestana = @pestana AND en_la_hoja = 1 AND (vista_en IS NULL OR vista_en <> @ahora)`),

    /** En qué pestaña se registró un _ID: sirve para saber quién es el dueño cuando aparece repetido. */
    // Primera vez que aparece el cliente en esta corrida: lo que dice la planilla más nueva manda.
    clienteCompleto: db.prepare(`
      INSERT INTO clientes (clave, documento, documento_normalizado, nombre, telefono, email, direccion, localidad,
                            provincia, codigo_postal, sucursal_id, sucursal_texto, fecha_nacimiento, fila_id, pestana_origen, creado_en, actualizado_en)
      VALUES (@clave, @documento, @documento_normalizado, @nombre, @telefono, @email, @direccion, @localidad,
              @provincia, @codigo_postal, @sucursal_id, @sucursal_texto, @fecha_nacimiento, @fila_id, @pestana_origen, @ahora, @ahora)
      -- Lo que la fila trae manda sobre lo que hay acá, MIENTRAS esta computadora no tenga un cambio
      -- suyo esperando subir (12.7, issue #75): es el mismo freno que la fila del mes, y por el mismo
      -- motivo. La ficha que alguien acaba de completar todavía no llegó a la base compartida, así que
      -- la fila viene con los datos viejos; sin el freno, la reimportación —que corre sola cada vez que
      -- otra computadora agrega una fila— le devolvía el email, el domicilio o la sucursal anteriores
      -- delante de quien los estaba cargando.
      ON CONFLICT(clave) DO UPDATE SET
        documento = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.documento ELSE excluded.documento END, clientes.documento),
        documento_normalizado = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.documento_normalizado ELSE excluded.documento_normalizado END, clientes.documento_normalizado),
        nombre = CASE WHEN excluded.nombre <> '' AND @sin_subir = 0 THEN excluded.nombre ELSE clientes.nombre END,
        telefono = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.telefono ELSE excluded.telefono END, clientes.telefono),
        email = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.email ELSE excluded.email END, clientes.email),
        direccion = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.direccion ELSE excluded.direccion END, clientes.direccion),
        localidad = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.localidad ELSE excluded.localidad END, clientes.localidad),
        provincia = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.provincia ELSE excluded.provincia END, clientes.provincia),
        codigo_postal = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.codigo_postal ELSE excluded.codigo_postal END, clientes.codigo_postal),
        -- El texto manda, pero el id sólo se pisa si se pudo resolver: una sucursal escrita como no
        -- está en el catálogo devuelve texto sin id (ver resolverSucursal), y con el CASE de antes ese
        -- texto borraba el id que ya estaba bien resuelto.
        sucursal_id = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.sucursal_id ELSE excluded.sucursal_id END, clientes.sucursal_id),
        sucursal_texto = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.sucursal_texto ELSE excluded.sucursal_texto END, clientes.sucursal_texto),
        fecha_nacimiento = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.fecha_nacimiento ELSE excluded.fecha_nacimiento END, clientes.fecha_nacimiento),
        fila_id = excluded.fila_id, pestana_origen = excluded.pestana_origen, actualizado_en = excluded.actualizado_en
      RETURNING id`),

    // Un cliente que existía sólo por nombre recibe su documento (en vez de crear un duplicado).
    migrarClaveCliente: db.prepare(`
      UPDATE clientes SET clave = @clave, documento = @documento, documento_normalizado = @documento_normalizado, actualizado_en = @ahora
      WHERE id = @id AND (documento_normalizado IS NULL OR documento_normalizado = '')`),

    // Filas siguientes del mismo cliente en la corrida (otra póliza): sólo completan lo que falta.
    clienteCompletar: db.prepare(`
      UPDATE clientes SET
        nombre = CASE WHEN nombre = '' THEN @nombre ELSE nombre END,
        telefono = COALESCE(telefono, @telefono),
        email = COALESCE(email, @email),
        direccion = COALESCE(direccion, @direccion),
        localidad = COALESCE(localidad, @localidad),
        provincia = COALESCE(provincia, @provincia),
        codigo_postal = COALESCE(codigo_postal, @codigo_postal),
        sucursal_id = COALESCE(sucursal_id, @sucursal_id),
        sucursal_texto = COALESCE(sucursal_texto, @sucursal_texto),
        fecha_nacimiento = COALESCE(fecha_nacimiento, @fecha_nacimiento)
      WHERE id = @id`),

    /**
     * Completa la sucursal de un cliente que no la tiene. Sólo rellena el hueco: nunca pisa una
     * sucursal ya cargada. Hace falta porque `guardarCliente` corre únicamente para la planilla MÁS
     * NUEVA, y si a esa pestaña le falta la columna LOCAL —el caso de un mes recién duplicado a mano—
     * ningún cliente llega a tener sucursal, ni siquiera los que sí la tienen en los meses anteriores.
     */
    completarSucursalDelCliente: db.prepare(`
      UPDATE clientes SET
        sucursal_id = COALESCE(sucursal_id, @sucursal_id),
        sucursal_texto = @sucursal_texto
      WHERE id = @id AND (sucursal_texto IS NULL OR TRIM(sucursal_texto) = '')`),

    /**
     * La fila propia del cliente en APP CLIENTES (15.4): la única que crea o actualiza un cliente sin
     * pasar por `fila_id`/`pestana_origen` (esas dos son de la planilla mensual, para la presencia).
     * Omitirlas de las dos listas —el INSERT y el ON CONFLICT— es lo que evita que pisen la fila de
     * una póliza que el cliente sí tiene: nunca se mencionan, así que quedan como estaban.
     */
    clienteDesdeAppClientes: db.prepare(`
      INSERT INTO clientes (clave, documento, documento_normalizado, nombre, telefono, email, direccion, localidad,
                            provincia, codigo_postal, sucursal_id, sucursal_texto, fecha_nacimiento,
                            fila_id_app_clientes, creado_en, actualizado_en)
      VALUES (@clave, @documento, @documento_normalizado, @nombre, @telefono, @email, @direccion, @localidad,
              @provincia, @codigo_postal, @sucursal_id, @sucursal_texto, @fecha_nacimiento,
              @fila_id, @ahora, @ahora)
      ON CONFLICT(clave) DO UPDATE SET
        documento = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.documento ELSE excluded.documento END, clientes.documento),
        documento_normalizado = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.documento_normalizado ELSE excluded.documento_normalizado END, clientes.documento_normalizado),
        nombre = CASE WHEN excluded.nombre <> '' AND @sin_subir = 0 THEN excluded.nombre ELSE clientes.nombre END,
        telefono = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.telefono ELSE excluded.telefono END, clientes.telefono),
        email = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.email ELSE excluded.email END, clientes.email),
        direccion = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.direccion ELSE excluded.direccion END, clientes.direccion),
        localidad = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.localidad ELSE excluded.localidad END, clientes.localidad),
        provincia = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.provincia ELSE excluded.provincia END, clientes.provincia),
        codigo_postal = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.codigo_postal ELSE excluded.codigo_postal END, clientes.codigo_postal),
        sucursal_id = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.sucursal_id ELSE excluded.sucursal_id END, clientes.sucursal_id),
        sucursal_texto = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.sucursal_texto ELSE excluded.sucursal_texto END, clientes.sucursal_texto),
        fecha_nacimiento = COALESCE(CASE WHEN @sin_subir = 1 THEN clientes.fecha_nacimiento ELSE excluded.fecha_nacimiento END, clientes.fecha_nacimiento),
        fila_id_app_clientes = excluded.fila_id_app_clientes, actualizado_en = excluded.actualizado_en
      RETURNING id`),

    clientePorClave: db.prepare('SELECT id FROM clientes WHERE clave = ?'),
    clientePorId: db.prepare('SELECT id, nombre, documento FROM clientes WHERE id = ?'),
    clienteDeLaPoliza: db.prepare('SELECT cliente_id FROM polizas WHERE id = ?'),
    titularDeVehiculo: db.prepare('SELECT cliente_id FROM vehiculos WHERE clave = ?'),
    /** El riesgo que ya tiene la póliza de esa fila, si es de este cliente. Ver `riesgoSinVehiculo`. */
    riesgoDeLaFila: db.prepare(`
      SELECT p.vehiculo_id, v.tipo FROM polizas p JOIN vehiculos v ON v.id = p.vehiculo_id
      WHERE p.fila_id = @fila_id AND v.cliente_id = @cliente_id`),

    vehiculo: db.prepare(`
      INSERT INTO vehiculos (clave, patente, patente_normalizada, marca, modelo, anio, anio_numero, motor, chasis, tipo, uso, color,
                             suma_asegurada, cliente_id, fila_id, creado_en, actualizado_en)
      VALUES (@clave, @patente, @patente_normalizada, @marca, @modelo, @anio, @anio_numero, @motor, @chasis, @tipo, @uso, @color,
              @suma_asegurada, @cliente_id, @fila_id, @ahora, @ahora)
      ON CONFLICT(clave) DO UPDATE SET
        patente = COALESCE(excluded.patente, vehiculos.patente),
        patente_normalizada = COALESCE(excluded.patente_normalizada, vehiculos.patente_normalizada),
        marca = COALESCE(excluded.marca, vehiculos.marca),
        modelo = COALESCE(excluded.modelo, vehiculos.modelo),
        anio = COALESCE(excluded.anio, vehiculos.anio),
        anio_numero = COALESCE(excluded.anio_numero, vehiculos.anio_numero),
        motor = COALESCE(excluded.motor, vehiculos.motor),
        chasis = COALESCE(excluded.chasis, vehiculos.chasis),
        tipo = COALESCE(excluded.tipo, vehiculos.tipo),
        uso = COALESCE(excluded.uso, vehiculos.uso),
        color = COALESCE(excluded.color, vehiculos.color),
        suma_asegurada = COALESCE(excluded.suma_asegurada, vehiculos.suma_asegurada),
        cliente_id = COALESCE(excluded.cliente_id, vehiculos.cliente_id),
        fila_id = excluded.fila_id, actualizado_en = excluded.actualizado_en
      RETURNING id`),

    poliza: db.prepare(`
      INSERT INTO polizas (clave, fila_id, cliente_id, vehiculo_id, compania, numero, numero_normalizado, cobertura, prima, prima_monto,
                           forma_pago, productor, estado_texto, vigencia_desde, vigencia_hasta, vigencia_desde_iso, vigencia_hasta_iso,
                           alta, avisar_vto, observaciones, periodo_origen, pestana_origen,
                           activa, creado_en, actualizado_en)
      VALUES (@clave, @fila_id, @cliente_id, @vehiculo_id, @compania, @numero, @numero_normalizado, @cobertura, @prima, @prima_monto,
              @forma_pago, @productor, @estado_texto, @vigencia_desde, @vigencia_hasta, @vigencia_desde_iso, @vigencia_hasta_iso,
              @alta, @avisar_vto, @observaciones, @periodo_origen, @pestana_origen,
              1, @ahora, @ahora)
      ON CONFLICT(clave) DO UPDATE SET
        fila_id = excluded.fila_id, cliente_id = excluded.cliente_id, vehiculo_id = excluded.vehiculo_id,
        compania = excluded.compania, numero = excluded.numero, numero_normalizado = excluded.numero_normalizado,
        -- Lo que describe a la póliza (cobertura, vigencias, prima, productor…) se conserva cuando la
        -- planilla lo trae VACÍO (15.10.3). Una celda en blanco no es «no tiene cobertura»: es la fila
        -- del mes nuevo que nació sin esas columnas, una planilla a la que le faltan, o una edición de
        -- la aplicación que todavía no viajó. Hasta la 15.10.2 cada una de esas tres cosas dejaba la
        -- cartera entera sin cobertura ni vigencias en el primer ciclo. Lo que sí viene con valor pisa,
        -- como siempre: la hoja manda. Las derivadas van atadas a su texto (vigencia_desde_iso sigue
        -- a vigencia_desde) para no quedar de un mes y el texto de otro.
        cobertura = COALESCE(excluded.cobertura, polizas.cobertura),
        prima = COALESCE(excluded.prima, polizas.prima),
        prima_monto = CASE WHEN excluded.prima IS NULL THEN polizas.prima_monto ELSE excluded.prima_monto END,
        forma_pago = COALESCE(excluded.forma_pago, polizas.forma_pago),
        productor = COALESCE(excluded.productor, polizas.productor),
        estado_texto = excluded.estado_texto,
        vigencia_desde = COALESCE(excluded.vigencia_desde, polizas.vigencia_desde),
        vigencia_hasta = COALESCE(excluded.vigencia_hasta, polizas.vigencia_hasta),
        vigencia_desde_iso = CASE WHEN excluded.vigencia_desde IS NULL THEN polizas.vigencia_desde_iso ELSE excluded.vigencia_desde_iso END,
        vigencia_hasta_iso = CASE WHEN excluded.vigencia_hasta IS NULL THEN polizas.vigencia_hasta_iso ELSE excluded.vigencia_hasta_iso END,
        alta = COALESCE(excluded.alta, polizas.alta),
        avisar_vto = COALESCE(excluded.avisar_vto, polizas.avisar_vto),
        observaciones = COALESCE(excluded.observaciones, polizas.observaciones),
        periodo_origen = excluded.periodo_origen, pestana_origen = excluded.pestana_origen,
        activa = 1, actualizado_en = excluded.actualizado_en
      RETURNING id`),

    // Lo que una planilla VIEJA sabe de una póliza que la más nueva trae en blanco (15.10.3): el
    // relleno de lo que el cierre de mes dejó sin copiar antes de esta versión. Sólo completa huecos,
    // nunca pisa: si la más nueva lo trae, ya quedó guardado arriba. Las derivadas siguen a su texto.
    completarPolizaDesdeMesViejo: db.prepare(`
      UPDATE polizas SET
        cobertura = COALESCE(cobertura, @cobertura),
        vigencia_desde_iso = CASE WHEN vigencia_desde IS NULL THEN @vigencia_desde_iso ELSE vigencia_desde_iso END,
        vigencia_hasta_iso = CASE WHEN vigencia_hasta IS NULL THEN @vigencia_hasta_iso ELSE vigencia_hasta_iso END,
        vigencia_desde = COALESCE(vigencia_desde, @vigencia_desde),
        vigencia_hasta = COALESCE(vigencia_hasta, @vigencia_hasta),
        prima_monto = CASE WHEN prima IS NULL THEN @prima_monto ELSE prima_monto END,
        prima = COALESCE(prima, @prima),
        productor = COALESCE(productor, @productor),
        avisar_vto = COALESCE(avisar_vto, @avisar_vto),
        actualizado_en = @ahora
      WHERE id = @id AND (
        (cobertura IS NULL AND @cobertura IS NOT NULL) OR (vigencia_desde IS NULL AND @vigencia_desde IS NOT NULL)
        OR (vigencia_hasta IS NULL AND @vigencia_hasta IS NOT NULL) OR (prima IS NULL AND @prima IS NOT NULL)
        OR (productor IS NULL AND @productor IS NOT NULL) OR (avisar_vto IS NULL AND @avisar_vto IS NOT NULL))`),

    polizasParaIndice: db.prepare(`
      SELECT p.id, p.clave, p.numero_normalizado, v.patente_normalizada, c.documento_normalizado
      FROM polizas p
      LEFT JOIN vehiculos v ON v.id = p.vehiculo_id
      LEFT JOIN clientes c ON c.id = p.cliente_id`),

    // Candidatas a «pegarle» el número que acaba de llegar (ver `anclarPolizaSinNumero`): del mismo
    // cliente y vehículo, sin número propio y sin fila que ya las tenga enganchadas. NO se exige
    // `activa = 1`: la huérfana puede haber quedado inactiva por el barrido de `inactivarPolizas` en
    // alguna importación intermedia (normal: `renovar()` es una acción manual, no corre dentro de una
    // importación, así que puede pasar más de un ciclo de importación —de este cliente o de cualquier
    // otro— antes de que el número real aparezca en la hoja). Tampoco es candidata una que ya tenga una
    // baja anotada (se dio de baja de verdad, con motivo) ni una que ya tenga una sucesora (ya está
    // enganchada a otra renovación): en los dos casos la ambigüedad de la vigencia decide si corresponde.
    polizasSinNumeroDelVehiculo: db.prepare(`
      SELECT p.id, p.compania, p.vigencia_desde_iso, p.vigencia_hasta_iso FROM polizas p
      WHERE p.cliente_id = @cliente_id AND p.vehiculo_id = @vehiculo_id
        AND p.fila_id IS NULL AND (p.numero IS NULL OR p.numero = '')
        AND NOT EXISTS (SELECT 1 FROM bajas b WHERE b.poliza_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM polizas s WHERE s.poliza_anterior_id = p.id)`),

    polizaPorId: db.prepare('SELECT cliente_id, vehiculo_id FROM polizas WHERE id = ?'),

    inactivarPolizas: db.prepare(`UPDATE polizas SET activa = 0, actualizado_en = @ahora WHERE activa = 1 AND actualizado_en <> @ahora`),

    cuota: db.prepare(`
      INSERT INTO cuotas_mes (fila_id, periodo, pestana, poliza_id, cliente_id, cliente_nombre, documento, compania, numero_poliza, patente,
                              sucursal_texto, cuota, cuota_monto, dia_vencimiento, dia_vencimiento_numero, aviso, aviso_enviado, pago, pago_fecha,
                              observaciones, obs_pago, forma_pago, fecha_envio, avisar_vto, creado_en, actualizado_en)
      VALUES (@fila_id, @periodo, @pestana, @poliza_id, @cliente_id, @cliente_nombre, @documento, @compania, @numero_poliza, @patente,
              @sucursal_texto, @cuota, @cuota_monto, @dia_vencimiento, @dia_vencimiento_numero, @aviso, @aviso_enviado, @pago, @pago_fecha,
              @observaciones, @obs_pago, @forma_pago, @fecha_envio, @avisar_vto, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        periodo = excluded.periodo, pestana = excluded.pestana,
        poliza_id = COALESCE(excluded.poliza_id, cuotas_mes.poliza_id), cliente_id = COALESCE(excluded.cliente_id, cuotas_mes.cliente_id),
        cliente_nombre = excluded.cliente_nombre, documento = excluded.documento, compania = excluded.compania,
        numero_poliza = excluded.numero_poliza, patente = excluded.patente,
        -- Una pestaña SIN columna de sucursal no sabe nada de sucursales: no puede borrar la que ya
        -- estaba. Fila.valor() devuelve '' tanto si la columna no existe como si la celda está vacía y
        -- oNulo() convierte las dos en NULL, así que sin este CASE una hoja a la que le falta la
        -- columna LOCAL dejaba sin sucursal, en silencio, a todas las filas que ya la tenían.
        sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE cuotas_mes.sucursal_texto END,
        -- Lo que se corrige desde la planilla del mes (cuota, vencimiento, aviso, pago, observaciones…)
        -- no se pisa mientras esta computadora tenga un cambio suyo esperando subir (12.7): la hoja va
        -- atrás de lo local, y sin este freno un pago recién anotado volvía a «sin pagar» al reimportar.
        cuota = CASE WHEN @sin_subir = 1 THEN cuotas_mes.cuota ELSE excluded.cuota END,
        cuota_monto = CASE WHEN @sin_subir = 1 THEN cuotas_mes.cuota_monto ELSE excluded.cuota_monto END,
        dia_vencimiento = CASE WHEN @sin_subir = 1 THEN cuotas_mes.dia_vencimiento ELSE excluded.dia_vencimiento END,
        dia_vencimiento_numero = CASE WHEN @sin_subir = 1 THEN cuotas_mes.dia_vencimiento_numero ELSE excluded.dia_vencimiento_numero END,
        aviso = CASE WHEN @sin_subir = 1 THEN cuotas_mes.aviso ELSE excluded.aviso END,
        aviso_enviado = CASE WHEN @sin_subir = 1 THEN cuotas_mes.aviso_enviado ELSE excluded.aviso_enviado END,
        pago = CASE WHEN @sin_subir = 1 THEN cuotas_mes.pago ELSE excluded.pago END,
        pago_fecha = CASE WHEN @sin_subir = 1 THEN cuotas_mes.pago_fecha ELSE excluded.pago_fecha END,
        observaciones = CASE WHEN @sin_subir = 1 THEN cuotas_mes.observaciones ELSE excluded.observaciones END,
        obs_pago = CASE WHEN @sin_subir = 1 THEN cuotas_mes.obs_pago ELSE excluded.obs_pago END,
        forma_pago = CASE WHEN @sin_subir = 1 THEN cuotas_mes.forma_pago ELSE excluded.forma_pago END,
        fecha_envio = CASE WHEN @sin_subir = 1 THEN cuotas_mes.fecha_envio ELSE excluded.fecha_envio END,
        avisar_vto = CASE WHEN @sin_subir = 1 THEN cuotas_mes.avisar_vto ELSE excluded.avisar_vto END,
        -- La fila está en la planilla de la hoja, así que está vigente: si acá figuraba dada de baja es
        -- porque la baja se deshizo desde otra computadora. Salvo que sea esta computadora la que
        -- todavía no subió su cambio (la baja de recién, cuyo borrado espera su ventana): ahí manda lo local.
        dada_de_baja = CASE WHEN @sin_subir = 1 THEN cuotas_mes.dada_de_baja ELSE 0 END,
        actualizado_en = excluded.actualizado_en`),

    baja: db.prepare(`
      INSERT INTO bajas (fila_id, pestana, periodo, mes_texto, poliza_id, cliente_id, cliente_nombre, documento, compania, numero_poliza,
                         patente, sucursal_texto, motivo, fecha_baja, fecha_baja_iso, observaciones, cuota_fila_id, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @periodo, @mes_texto, @poliza_id, @cliente_id, @cliente_nombre, @documento, @compania, @numero_poliza,
              @patente, @sucursal_texto, @motivo, @fecha_baja, @fecha_baja_iso, @observaciones, @cuota_fila_id, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, periodo = excluded.periodo, mes_texto = excluded.mes_texto,
        poliza_id = COALESCE(excluded.poliza_id, bajas.poliza_id), cliente_id = COALESCE(excluded.cliente_id, bajas.cliente_id), cliente_nombre = excluded.cliente_nombre, documento = excluded.documento,
        compania = excluded.compania, numero_poliza = excluded.numero_poliza, patente = excluded.patente,
        sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE bajas.sucursal_texto END, motivo = excluded.motivo,
        fecha_baja = excluded.fecha_baja, fecha_baja_iso = excluded.fecha_baja_iso, observaciones = excluded.observaciones,
        cuota_fila_id = COALESCE(bajas.cuota_fila_id, excluded.cuota_fila_id),
        actualizado_en = excluded.actualizado_en`),

    // Los avisos de rechazo del débito. Es la única pestaña APP que se lee de vuelta a su tabla, y es
    // lo que hace que el aviso cargado en una sucursal llegue a la computadora de la otra. Lo que ya se
    // sabe acá manda sobre lo que trae la hoja salvo en el estado, que es justamente lo que la otra
    // sucursal cambia (COALESCE al revés dejaría un aviso resuelto como pendiente para siempre).
    // Las tareas que llegan de otra computadora. Se identifican por su _ID, igual que todo lo demás.
    //
    // Al actualizar NO se tocan `creado_en`, `creado_por`, `visto_en` ni los vínculos (cliente, póliza,
    // siniestro…): son de esta base y de esta persona. `visto_en` en particular es lo que apaga el
    // punto rojo de la campana, y pisarlo en cada importación haría que una tarea ya leída volviera a
    // avisar. La tarea nueva entra con `visto_en` en NULL a propósito: eso es exactamente lo que
    // enciende la campana de quien la recibió.
    tarea: db.prepare(`
      INSERT INTO tareas (fila_id, pestana, titulo, detalle, responsable_id, responsable_nombre, sucursal_texto,
                          vence_el, prioridad, estado, creado_por, visto_en, creado_en, actualizado_en,
                          vinculo_clave, siniestro_id, renovacion_id, presupuesto_id, lead_id, poliza_id, cliente_id)
      VALUES (@fila_id, @pestana, @titulo, @detalle, @responsable_id, @responsable_nombre, @sucursal_texto,
              @vence_el, @prioridad, @estado, @creado_por, NULL, @creado_en, @ahora,
              @vinculo_clave, @siniestro_id, @renovacion_id, @presupuesto_id, @lead_id, @poliza_id, @cliente_id)
      ON CONFLICT(fila_id) WHERE fila_id IS NOT NULL DO UPDATE SET
        pestana = excluded.pestana,
        titulo = excluded.titulo,
        detalle = excluded.detalle,
        responsable_id = excluded.responsable_id,
        responsable_nombre = excluded.responsable_nombre,
        sucursal_texto = excluded.sucursal_texto,
        vence_el = excluded.vence_el,
        prioridad = excluded.prioridad,
        estado = excluded.estado,
        -- El vínculo (12.7): la clave viaja en la fila y de ella salen los id locales. Si la ficha
        -- todavía no está en esta computadora, se conserva lo que ya se sabía.
        vinculo_clave = COALESCE(excluded.vinculo_clave, tareas.vinculo_clave),
        siniestro_id = COALESCE(excluded.siniestro_id, tareas.siniestro_id),
        renovacion_id = COALESCE(excluded.renovacion_id, tareas.renovacion_id),
        presupuesto_id = COALESCE(excluded.presupuesto_id, tareas.presupuesto_id),
        lead_id = COALESCE(excluded.lead_id, tareas.lead_id),
        poliza_id = COALESCE(excluded.poliza_id, tareas.poliza_id),
        cliente_id = COALESCE(excluded.cliente_id, tareas.cliente_id),
        actualizado_en = excluded.actualizado_en`),

    // Las consultas y los presupuestos (12.7): hasta la 12.6 se leían sólo a los datos crudos, así que
    // cada computadora tenía únicamente los que había cargado ella. Lo que es de esta base (a qué cliente
    // se convirtió el lead, la opción aceptada, la póliza que salió del presupuesto) no se toca.
    lead: db.prepare(`
      INSERT INTO leads (fila_id, pestana, nombre, telefono, documento, documento_normalizado, sucursal_id, sucursal_texto,
                         interes, tipo_vehiculo, origen, estado, usuario_nombre, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @nombre, @telefono, @documento, @documento_normalizado, @sucursal_id, @sucursal_texto,
              @interes, @tipo_vehiculo, @origen, @estado, @usuario_nombre, @creado_en, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, nombre = excluded.nombre, telefono = excluded.telefono,
        documento = excluded.documento, documento_normalizado = excluded.documento_normalizado,
        sucursal_id = COALESCE(excluded.sucursal_id, leads.sucursal_id),
        sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE leads.sucursal_texto END,
        interes = excluded.interes, tipo_vehiculo = excluded.tipo_vehiculo, origen = excluded.origen, estado = excluded.estado,
        usuario_nombre = COALESCE(leads.usuario_nombre, excluded.usuario_nombre),
        actualizado_en = excluded.actualizado_en`),

    presupuesto: db.prepare(`
      INSERT INTO presupuestos (fila_id, pestana, numero, version, presupuesto_anterior_id, vigente, lead_id, cliente_id, cliente_nombre,
                                telefono, documento, sucursal_texto, patente, marca, modelo, anio, tipo_vehiculo, observaciones, estado,
                                usuario_nombre, vinculo_clave, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @numero, @version,
              (SELECT id FROM presupuestos WHERE numero = @numero AND version = @version - 1),
              1, @lead_id, @cliente_id, @cliente_nombre,
              @telefono, @documento, @sucursal_texto, @patente, @marca, @modelo, @anio, @tipo_vehiculo, @observaciones, @estado,
              @usuario_nombre, @vinculo_clave, @creado_en, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, numero = excluded.numero, version = excluded.version,
        lead_id = COALESCE(excluded.lead_id, presupuestos.lead_id),
        cliente_id = COALESCE(excluded.cliente_id, presupuestos.cliente_id),
        cliente_nombre = excluded.cliente_nombre, telefono = excluded.telefono, documento = excluded.documento,
        sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE presupuestos.sucursal_texto END,
        patente = excluded.patente, marca = excluded.marca, modelo = excluded.modelo, anio = excluded.anio,
        tipo_vehiculo = CASE WHEN @hay_columna_tipo_vehiculo = 1 THEN excluded.tipo_vehiculo ELSE presupuestos.tipo_vehiculo END,
        observaciones = excluded.observaciones, estado = excluded.estado,
        usuario_nombre = COALESCE(presupuestos.usuario_nombre, excluded.usuario_nombre),
        vinculo_clave = COALESCE(excluded.vinculo_clave, presupuestos.vinculo_clave),
        actualizado_en = excluded.actualizado_en`),
    /** Sólo la versión más alta de cada número queda vigente. */
    vigenciaDePresupuestos: db.prepare(`
      UPDATE presupuestos SET vigente = CASE WHEN version = (SELECT MAX(version) FROM presupuestos o WHERE o.numero = presupuestos.numero) THEN 1 ELSE 0 END
      WHERE numero = @numero`),

    // Un renglón de la caja chica que llegó de otra computadora (APP CAJA). La apertura y el cierre
    // traen un _ID armado con el día y la sucursal, así que dos computadoras que cierren la misma caja
    // escriben la misma fila: el ON CONFLICT la corrige en vez de duplicarla.
    movimientoDeCaja: db.prepare(`
      INSERT INTO caja_movimientos (fila_id, pestana, fecha_iso, sucursal, tipo, detalle, importe, usuario_nombre,
                                    creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @fecha_iso, @sucursal, @tipo, @detalle, @importe, @usuario_nombre, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, fecha_iso = excluded.fecha_iso, sucursal = excluded.sucursal,
        tipo = excluded.tipo, detalle = excluded.detalle, importe = excluded.importe,
        usuario_nombre = excluded.usuario_nombre, actualizado_en = excluded.actualizado_en`),

    rechazo: db.prepare(`
      INSERT INTO rechazos_debito (fila_id, pestana, poliza_id, cliente_id, cliente_nombre, documento, telefono, compania,
                                   numero_poliza, patente, forma_pago, cuota, periodo, sucursal_texto, motivo, nota,
                                   estado, fecha, avisado_por, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @poliza_id, @cliente_id, @cliente_nombre, @documento, @telefono, @compania,
              @numero_poliza, @patente, @forma_pago, @cuota, @periodo, @sucursal_texto, @motivo, @nota,
              @estado, @fecha, @avisado_por, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana,
        poliza_id = COALESCE(excluded.poliza_id, rechazos_debito.poliza_id),
        cliente_id = COALESCE(excluded.cliente_id, rechazos_debito.cliente_id),
        cliente_nombre = excluded.cliente_nombre, documento = excluded.documento, telefono = excluded.telefono,
        compania = excluded.compania, numero_poliza = excluded.numero_poliza, patente = excluded.patente,
        forma_pago = excluded.forma_pago, cuota = excluded.cuota, periodo = excluded.periodo,
        sucursal_texto = excluded.sucursal_texto, motivo = excluded.motivo, nota = excluded.nota,
        estado = excluded.estado, fecha = excluded.fecha, avisado_por = excluded.avisado_por,
        actualizado_en = excluded.actualizado_en`),

    riesgo: db.prepare(`
      INSERT INTO riesgos_varios (fila_id, pestana, cliente_id, cliente_nombre, documento, telefono, sucursal_texto, emision, emision_iso,
                                  tipo_riesgo, descripcion,
                                  compania, numero_poliza, patente, prima, cuota, cuota_monto, dia_vencimiento, aviso, pago,
                                  vigencia_desde, vigencia_hasta, forma_pago, observaciones, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @cliente_id, @cliente_nombre, @documento, @telefono, @sucursal_texto, @emision, @emision_iso,
              @tipo_riesgo, @descripcion,
              @compania, @numero_poliza, @patente, @prima, @cuota, @cuota_monto, @dia_vencimiento, @aviso, @pago,
              @vigencia_desde, @vigencia_hasta, @forma_pago, @observaciones, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, cliente_id = excluded.cliente_id, cliente_nombre = excluded.cliente_nombre, documento = excluded.documento,
        telefono = excluded.telefono, sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE riesgos_varios.sucursal_texto END, emision = excluded.emision, emision_iso = excluded.emision_iso,
        tipo_riesgo = excluded.tipo_riesgo,
        descripcion = excluded.descripcion, compania = excluded.compania, numero_poliza = excluded.numero_poliza, patente = excluded.patente,
        prima = excluded.prima, cuota = excluded.cuota, cuota_monto = excluded.cuota_monto, dia_vencimiento = excluded.dia_vencimiento,
        aviso = excluded.aviso, pago = excluded.pago, vigencia_desde = excluded.vigencia_desde, vigencia_hasta = excluded.vigencia_hasta,
        forma_pago = excluded.forma_pago, observaciones = excluded.observaciones, actualizado_en = excluded.actualizado_en`),

    amp: db.prepare(`
      INSERT INTO amp (fila_id, pestana, cliente_id, poliza_id, sucursal_texto, fecha, fecha_iso, cliente_nombre, documento, telefono,
                       forma_pago, patente, marca, modelo, compania, numero_poliza, detalle, vencimiento, vencimiento_iso,
                       observaciones, resuelto, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @cliente_id, @poliza_id, @sucursal_texto, @fecha, @fecha_iso, @cliente_nombre, @documento, @telefono,
              @forma_pago, @patente, @marca, @modelo, @compania, @numero_poliza, @detalle, @vencimiento, @vencimiento_iso,
              @observaciones, @resuelto, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, cliente_id = COALESCE(excluded.cliente_id, amp.cliente_id),
        poliza_id = COALESCE(excluded.poliza_id, amp.poliza_id), sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE amp.sucursal_texto END,
        fecha = excluded.fecha, fecha_iso = excluded.fecha_iso, cliente_nombre = excluded.cliente_nombre,
        documento = excluded.documento, telefono = excluded.telefono, forma_pago = excluded.forma_pago,
        patente = excluded.patente, marca = excluded.marca, modelo = excluded.modelo, compania = excluded.compania,
        numero_poliza = excluded.numero_poliza, detalle = excluded.detalle, vencimiento = excluded.vencimiento,
        vencimiento_iso = excluded.vencimiento_iso, observaciones = excluded.observaciones,
        -- El tilde de «resuelto» sólo lo manda la hoja si la pestaña TIENE esa columna. Cuando no la
        -- tiene, la lista se lleva en DM Gestión y una importación no puede destildar lo ya resuelto.
        resuelto = CASE WHEN @hay_columna_resuelto = 1 THEN excluded.resuelto ELSE amp.resuelto END,
        actualizado_en = excluded.actualizado_en`),

    siniestro: db.prepare(`
      INSERT INTO siniestros (fila_id, pestana, cliente_id, poliza_id, fecha, fecha_iso, fecha_carga, fecha_carga_iso, cliente_nombre,
                              documento, patente, sucursal_texto,
                              compania, numero_poliza, cobertura, numero_siniestro, descripcion, estado, importe, observaciones,
                              abogado, tercero_compania, tercero_telefono, tercero_patente, tercero_lesionados, tercero_lesionados_detalle,
                              creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @cliente_id, @poliza_id, @fecha, @fecha_iso, @fecha_carga, @fecha_carga_iso, @cliente_nombre,
              @documento, @patente, @sucursal_texto,
              @compania, @numero_poliza, @cobertura, @numero_siniestro, @descripcion, @estado, @importe, @observaciones,
              @abogado, @tercero_compania, @tercero_telefono, @tercero_patente, @tercero_lesionados, @tercero_lesionados_detalle,
              @ahora, @ahora)
      -- Una columna que la pestaña NO tiene llega siempre vacía, y pisar con eso borra lo que se cargó
      -- desde la ficha. De ahí salía el «cargo la fecha y el número de siniestro y después no están»:
      -- una pestaña SINIESTROS sin N° SINIESTRO o sin FECHA DE CARGA los dejaba en blanco en cada
      -- importación, y encima esos mismos campos tampoco se pueden subir (la entrada de la cola queda
      -- fallida porque no hay columna donde escribirlos), así que el dato no tenía dónde sobrevivir.
      -- Mismo criterio que la SUCURSAL de acá al lado y que el RESUELTO de AMP: si la hoja no tiene
      -- dónde decirlo, la hoja no puede desdecirlo.
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, cliente_id = COALESCE(excluded.cliente_id, siniestros.cliente_id),
        poliza_id = COALESCE(excluded.poliza_id, siniestros.poliza_id),
        fecha = CASE WHEN @hay_columna_fecha = 1 THEN excluded.fecha ELSE siniestros.fecha END,
        fecha_iso = CASE WHEN @hay_columna_fecha = 1 THEN excluded.fecha_iso ELSE siniestros.fecha_iso END,
        fecha_carga = CASE WHEN @hay_columna_fecha_carga = 1 THEN excluded.fecha_carga ELSE siniestros.fecha_carga END,
        fecha_carga_iso = CASE WHEN @hay_columna_fecha_carga = 1 THEN excluded.fecha_carga_iso ELSE siniestros.fecha_carga_iso END,
        -- Sin columna de nombre o documento, lo que ya se sabía manda; pero si no se sabía nada, entra
        -- lo que se dedujo de la póliza (12.7): un siniestro sin asegurado no le sirve a nadie.
        cliente_nombre = CASE WHEN @hay_columna_nombre = 1 THEN excluded.cliente_nombre ELSE COALESCE(siniestros.cliente_nombre, excluded.cliente_nombre) END,
        documento = CASE WHEN @hay_columna_documento = 1 THEN excluded.documento ELSE COALESCE(siniestros.documento, excluded.documento) END,
        patente = CASE WHEN @hay_columna_patente = 1 THEN excluded.patente ELSE siniestros.patente END,
        sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE siniestros.sucursal_texto END,
        compania = CASE WHEN @hay_columna_compania = 1 THEN excluded.compania ELSE siniestros.compania END,
        numero_poliza = CASE WHEN @hay_columna_numero_poliza = 1 THEN excluded.numero_poliza ELSE siniestros.numero_poliza END,
        cobertura = CASE WHEN @hay_columna_cobertura = 1 THEN excluded.cobertura ELSE siniestros.cobertura END,
        numero_siniestro = CASE WHEN @hay_columna_numero_siniestro = 1 THEN excluded.numero_siniestro ELSE siniestros.numero_siniestro END,
        descripcion = CASE WHEN @hay_columna_descripcion = 1 THEN excluded.descripcion ELSE siniestros.descripcion END,
        estado = CASE WHEN @hay_columna_estado = 1 THEN excluded.estado ELSE siniestros.estado END,
        importe = CASE WHEN @hay_columna_importe = 1 THEN excluded.importe ELSE siniestros.importe END,
        observaciones = CASE WHEN @hay_columna_observaciones = 1 THEN excluded.observaciones ELSE siniestros.observaciones END,
        -- 12.7: los datos de la ficha que ahora tienen columna. Mismo criterio: sin columna no se pisan.
        abogado = CASE WHEN @hay_columna_abogado = 1 THEN excluded.abogado ELSE siniestros.abogado END,
        tercero_compania = CASE WHEN @hay_columna_tercero_compania = 1 THEN excluded.tercero_compania ELSE siniestros.tercero_compania END,
        tercero_telefono = CASE WHEN @hay_columna_tercero_telefono = 1 THEN excluded.tercero_telefono ELSE siniestros.tercero_telefono END,
        tercero_patente = CASE WHEN @hay_columna_tercero_patente = 1 THEN excluded.tercero_patente ELSE siniestros.tercero_patente END,
        tercero_lesionados = CASE WHEN @hay_columna_tercero_lesionados = 1 THEN excluded.tercero_lesionados ELSE siniestros.tercero_lesionados END,
        tercero_lesionados_detalle = CASE WHEN @hay_columna_tercero_lesionados_detalle = 1 THEN excluded.tercero_lesionados_detalle ELSE siniestros.tercero_lesionados_detalle END,
        actualizado_en = excluded.actualizado_en`),

    regla: db.prepare(`
      INSERT INTO reglas_cobertura (fila_id, pestana, compania, cobertura, incluye, franquicia, detalle, observaciones, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @compania, @cobertura, @incluye, @franquicia, @detalle, @observaciones, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        pestana = excluded.pestana, compania = excluded.compania, cobertura = excluded.cobertura, incluye = excluded.incluye,
        franquicia = excluded.franquicia, detalle = excluded.detalle, observaciones = excluded.observaciones, actualizado_en = excluded.actualizado_en`),

    pago: db.prepare(`
      INSERT INTO pagos (fila_id, pestana, cliente_id, poliza_id, fecha, fecha_iso, cliente_nombre, documento, compania, numero_poliza,
                         patente, sucursal_texto, importe, importe_monto, medio, periodo_texto, periodo, observaciones, resultado,
                         usuario_nombre, estado_cobro, cuota_fila_id, creado_en, actualizado_en)
      VALUES (@fila_id, @pestana, @cliente_id, @poliza_id, @fecha, @fecha_iso, @cliente_nombre, @documento, @compania, @numero_poliza,
              @patente, @sucursal_texto, @importe, @importe_monto, @medio, @periodo_texto, @periodo, @observaciones, @resultado,
              @usuario_nombre, @estado_cobro, @cuota_fila_id, @ahora, @ahora)
      ON CONFLICT(fila_id) DO UPDATE SET
        -- La fila que paga sale del _ID del pago (ver cuotaDelPago, en pagos.ts). La que ya se sabía acá (la del
        -- adelanto imputado, la del cobro hecho en esta computadora) no se pisa.
        cuota_fila_id = COALESCE(pagos.cuota_fila_id, excluded.cuota_fila_id),
        -- Quién cobró lo sabe la computadora que cobró (y la pestaña APP PAGOS, que lo escribe): la
        -- hoja no puede borrarlo.
        usuario_nombre = COALESCE(pagos.usuario_nombre, excluded.usuario_nombre),
        pestana = excluded.pestana, cliente_id = COALESCE(excluded.cliente_id, pagos.cliente_id),
        poliza_id = COALESCE(excluded.poliza_id, pagos.poliza_id), fecha = excluded.fecha,
        fecha_iso = excluded.fecha_iso, cliente_nombre = excluded.cliente_nombre, documento = excluded.documento, compania = excluded.compania,
        numero_poliza = excluded.numero_poliza, patente = excluded.patente, sucursal_texto = CASE WHEN @sucursal_mapeada = 1 THEN excluded.sucursal_texto ELSE pagos.sucursal_texto END, importe = excluded.importe,
        importe_monto = excluded.importe_monto, medio = excluded.medio, periodo_texto = excluded.periodo_texto, periodo = excluded.periodo,
        observaciones = excluded.observaciones,
        -- El RESULTADO sólo lo manda la hoja si la pestaña TIENE columna RESULTADO. Cuando no la tiene,
        -- la rendición se lleva a mano en DM Gestión (así lo avisa la pantalla de Imputados) y una
        -- importación no puede borrarla.
        resultado = CASE WHEN @hay_columna_resultado = 1 THEN excluded.resultado ELSE pagos.resultado END,
        -- Lo mismo con el estado del COBRO (PAGO / IMPUTADO): sin columna en la hoja, manda lo que
        -- sabe esta computadora, que es la que cobró.
        estado_cobro = CASE WHEN @hay_columna_cobro = 1 THEN excluded.estado_cobro ELSE pagos.estado_cobro END,
        actualizado_en = excluded.actualizado_en`),

    sucursales: db.prepare('SELECT id, nombre FROM sucursales'),
    contar: (tabla: string) => db.prepare(`SELECT COUNT(*) AS total FROM ${tabla}`),
    contarPolizasActivas: db.prepare('SELECT COUNT(*) AS total FROM polizas WHERE activa = 1'),
  }
}

class TrabajoDeImportacion {
  private readonly db: BaseDeDatos
  private readonly fuente: FuenteHoja
  private readonly importacionId: number
  private readonly alProgresar: (progreso: ProgresoImportacion) => void
  private readonly estaCancelada: () => boolean
  private readonly anioActual: number
  private readonly mesActual: number
  /**
   * A qué pestaña pertenece cada _ID de la grilla (12.6). Se decide mirando la grilla ENTERA y nada
   * más —la pestaña del período más viejo, y a igual período la de más a la izquierda—, así todas las
   * computadoras deciden lo mismo. Hasta la 12.5 se miraba `filas_crudas` de esta base: un _ID que
   * esta computadora recordaba en otra pestaña (una pestaña renombrada, o una que ésta no había visto
   * todavía) recibía uno nuevo, se escribía en la base compartida, y en todas las demás computadoras
   * la fila vieja «desaparecía» (baja fantasma) y la nueva aparecía (cuota duplicada).
   */
  private duenioDeId = new Map<string, string>()
  /** Marca de tiempo única de la corrida: todo lo que toca esta importación lleva este actualizado_en. */
  private readonly ahora = ahoraIso()
  /**
   * Filas con cambios locales que todavía no viajaron: sobre ellas la hoja no manda (ver filas.ts).
   * Se vuelve a tomar antes de guardar cada pestaña (12.7): la corrida dura y en el medio el mostrador
   * sigue cargando; con una sola foto del principio, lo cargado durante la importación se pisaba.
   */
  private sinSubir: Set<string>
  private readonly soloPestanas: Set<string> | null
  private readonly iniciadaEn = this.ahora
  private readonly sentencias: ReturnType<typeof prepararSentencias>

  private hojaId = ''
  private hojaTitulo = ''
  private pestanas: PestanaTrabajo[] = []
  private masNueva: PestanaTrabajo | null = null
  /**
   * Planillas mensuales que NO definen su mes porque hay otra pestaña del mismo período (la copia de la
   * pestaña que quedó en la hoja). Se leen igual y sus filas se guardan crudas, pero no escriben
   * cuotas, clientes, vehículos ni pólizas: ver `descartarPlanillasRepetidas`.
   */
  private planillasRepetidas = new Set<string>()
  /** Las planillas descartadas de cada mes, para volver a sacar sus cuotas cuando la buena ya se guardó. */
  private descartadasPorPeriodo = new Map<string, string[]>()
  private periodoPorMes = new Map<number, string>()
  private layouts = new Map<string, Layout>()
  /**
   * Lo que las planillas VIEJAS saben de cada póliza de la más nueva (15.10.3), para rellenar lo que
   * ésta trae en blanco. Se junta durante la corrida y se aplica al final: las mensuales viejas se
   * procesan de la más vieja a la más nueva, y cada una pisa a la anterior en este mapa, así el
   * relleno sale de la más reciente que lo tenga (la vigencia de la última renovación, no la de hace
   * un año). Ver `completarPolizaDesdeMesViejo`.
   */
  private rellenosDesdeMesesViejos = new Map<number, RellenoDePoliza>()

  private resumenes: ResumenPestana[] = []
  private progresoPestanas: ProgresoPestana[] = []
  private problemas: ProblemaImportacion[] = []
  private problemasPorTipo: Record<string, number> = {}
  private problemasOmitidos = 0
  private sucursalesDesconocidas: Record<string, number> = {}
  private avisos: string[] = []
  private estado: EstadoImportacion = 'EN_CURSO'
  private errorFatal: string | null = null
  private polizasInactivadas = 0
  private filasQueYaNoEstan = 0
  /** Se prende si Google rechaza la primera escritura: no se vuelve a intentar en las demás pestañas. */
  private hojaSoloLectura = false
  /** Los períodos deducidos no cierran: por las dudas no se toca el estado activo/inactivo. */
  private periodosIncoherentes = false
  /** Filas con datos de la planilla más nueva y de la anterior: alimentan el freno de seguridad. */
  private porcentajeMaximo = 0
  private filasDeLaMasNueva = 0
  private filasDeLaMensualAnterior = 0
  /** Cuotas ya escritas en esta corrida, por póliza y período: detecta la misma póliza dos veces en el mes. */
  private cuotasPorPolizaYPeriodo = new Map<string, number>()

  private sucursales = new Map<string, number>()
  /** Valores de planillas leídas al elegir la más nueva, para no pedirlas dos veces a Google. */
  private valoresCacheados = new Map<string, string[][]>()
  private polizasActivasAntes = 0
  private idsVistos = new Map<string, string>()
  private clientesEnCorrida = new Map<string, { id: number; nombre: string; fila: number }>()
  /** Claves NOM: que corresponden a más de una persona: no sirven para atribuir filas históricas. */
  private clientesAmbiguosPorNombre = new Set<string>()
  private patentesEnCorrida = new Map<string, string>()
  private vehiculosSinPatenteEnCorrida = new Map<string, number>()
  private polizasEnCorrida = new Map<string, number>()
  private polizaPorNumero = new Map<string, number | null>()
  private polizaPorPatente = new Map<string, number | null>()
  private polizaPorDocumentoYPatente = new Map<string, number | null>()
  private polizaPorDocumento = new Map<string, number | null>()

  constructor(opciones: OpcionesImportacion) {
    this.db = opciones.db
    this.fuente = opciones.fuente
    this.importacionId = opciones.importacionId
    this.alProgresar = opciones.alProgresar ?? (() => undefined)
    this.estaCancelada = opciones.estaCancelada ?? (() => false)
    this.anioActual = opciones.anioActual ?? new Date().getFullYear()
    this.mesActual = opciones.mesActual ?? new Date().getMonth() + 1
    this.sentencias = prepararSentencias(this.db)
    this.sinSubir = filasConCambiosSinSubir(this.db)
    this.soloPestanas = opciones.soloPestanas && opciones.soloPestanas.length > 0 ? new Set(opciones.soloPestanas) : null
  }

  /** En una importación acotada, si la pestaña no está en la lista se lee (para decidir) pero no se guarda. */
  private seGuarda(p: PestanaTrabajo): boolean {
    return this.soloPestanas === null || this.soloPestanas.has(p.titulo)
  }

  async ejecutar(): Promise<InformeImportacion> {
    try {
      await this.preparar()
      for (const pestana of this.ordenDeProceso()) {
        if (this.estaCancelada()) {
          this.estado = 'CANCELADA'
          this.marcarRestantesComoOmitidas()
          this.avisos.push('La importación se canceló: no se actualizó el estado activo/inactivo de las pólizas. Volvé a correrla completa.')
          break
        }
        if (!this.seGuarda(pestana)) {
          this.resumenes.push({
            titulo: pestana.titulo,
            tipo: pestana.tipo,
            periodo: pestana.periodo,
            estado: 'omitida',
            filasLeidas: 0,
            filasConDatos: 0,
            idsNuevos: 0,
            idsExistentes: 0,
            columnaId: null,
            columnas: [],
            registros: {},
            problemas: 0,
            error: 'sin novedades en esta pasada',
          })
          this.actualizarPestana(pestana.titulo, 'omitida', null, 'sin novedades en esta pasada')
          continue
        }
        await this.procesarPestana(pestana)
      }
      if (this.estado === 'EN_CURSO' && this.soloPestanas !== null && !(this.masNueva && this.seGuarda(this.masNueva))) {
        // Importación acotada sin la planilla del mes: lo que se decide de la cartera entera
        // (activas/inactivas, planillas repetidas) queda para la próxima completa.
        this.estado = this.resumenes.some((r) => r.estado === 'error') ? 'CON_ERRORES' : 'COMPLETA'
      } else if (this.estado === 'EN_CURSO') {
        this.emitirProgreso('consolidando', 'Consolidando pólizas activas y totales…')
        // Segunda pasada sobre las planillas repetidas: al preparar, la planilla buena podía no estar
        // todavía en esta base (primera vez que se la lee) y sus gemelas no tenían con qué compararse.
        for (const [periodo, titulos] of this.descartadasPorPeriodo) {
          const sacadas = this.sacarCuotasDeLasPlanillasDescartadas(periodo, titulos)
          if (sacadas > 0) this.avisos.push(`Se sacaron ${sacadas} cuotas de ${periodo} que habían entrado por una planilla repetida.`)
        }
        this.aplicarRellenosDesdeMesesViejos()
        this.consolidar()
        const huboError = this.resumenes.some((r) => r.estado === 'error') || this.hojaSoloLectura
        this.estado = huboError ? 'CON_ERRORES' : 'COMPLETA'
      }
    } catch (error) {
      this.estado = 'FALLIDA'
      this.errorFatal = mensajeDe(error)
      this.marcarRestantesComoOmitidas()
    }
    const informe = this.armarInforme()
    this.emitirProgreso('terminada', 'Importación terminada.')
    return informe
  }

  // ---------------------------------------------------------------------------
  // Preparación
  // ---------------------------------------------------------------------------
  private async preparar(): Promise<void> {
    this.emitirProgreso('preparando', 'Leyendo la estructura de la hoja…')
    const estructura = await this.fuente.estructura()
    this.hojaId = estructura.hojaId
    this.hojaTitulo = estructura.titulo

    const clasificadas = clasificarPestanas(
      estructura.pestanas.map((p) => ({ titulo: p.titulo, indice: p.indice })),
      this.anioActual,
      this.mesActual,
    )
    this.pestanas = estructura.pestanas.map((p) => {
      const c = clasificadas.find((x) => x.titulo === p.titulo && x.indice === p.indice)!
      return { ...p, ...c }
    })

    // La lista de pestañas se muestra antes de salir a leer las candidatas: leer la planilla más nueva
    // puede tardar y la pantalla no puede quedarse en blanco.
    this.progresoPestanas = this.pestanas.map((p) => ({ titulo: p.titulo, tipo: p.tipo, estado: 'pendiente', filas: null, detalle: null }))
    this.emitirProgreso('pestanas', `Se detectaron ${this.pestanas.length} pestañas.`)

    const inferidas: string[] = []
    for (const p of this.pestanas) {
      if (p.tipo !== 'MENSUAL' || !p.periodo || p.mes === null) continue
      const existente = this.periodoPorMes.get(p.mes)
      if (!existente || p.periodo > existente) this.periodoPorMes.set(p.mes, p.periodo)
      if (p.anioInferido) inferidas.push(`«${p.titulo}» → ${p.periodo}`)
    }
    for (const p of this.pestanas) {
      if (p.tipo === 'BAJAS' && p.anioInferido && p.periodo) inferidas.push(`«${p.titulo}» → ${p.periodo}`)
    }
    if (inferidas.length > 0) {
      this.avisos.push(`Planillas sin año en el título; se dedujo por el orden de las pestañas: ${inferidas.join(', ')}. Si alguna está mal, renombrá la pestaña con el año (por ejemplo «ENERO 2026»).`)
    }

    // Si los períodos no cierran, algo se movió de lugar o hay un año mal escrito: se avisa y, por las
    // dudas, esta corrida no cambia el estado activo/inactivo de la cartera.
    const incoherencias = revisarCoherenciaDePeriodos(this.pestanas, this.anioActual)
    if (incoherencias.length > 0) {
      this.periodosIncoherentes = true
      for (const aviso of incoherencias) this.avisos.push(aviso)
      this.avisos.push('Como los períodos no cierran, no se tocó el estado activo/inactivo de las pólizas en esta corrida.')
    }

    this.polizasActivasAntes = (this.sentencias.contarPolizasActivas.get() as { total: number }).total
    // La clave no lleva espacios ni tildes: en la hoja conviven «DOCK SUD», «DOCKSUD» y «LANUS».
    for (const fila of this.sentencias.sucursales.all() as Array<{ id: number; nombre: string }>) {
      this.sucursales.set(claveDeSucursal(fila.nombre), fila.id)
    }
    this.cargarIndicesDePolizas()

    this.emitirProgreso('pestanas', 'Revisando los encabezados de cada pestaña…')
    await this.resolverLayouts()

    // Toda la grilla en memoria antes de decidir nada: qué planilla ES la del mes cuando hay dos, y de
    // qué pestaña es cada _ID, son decisiones que tienen que salir de lo que todas las computadoras ven
    // igual (la grilla) y no de lo que cada una recuerda en su base. No son llamadas de más: cada
    // pestaña se leía igual al procesarla; ahora se lee antes y se guarda hasta que le toque.
    await this.leerTodasLasPestanas()
    if (this.estaCancelada()) return

    this.descartarPlanillasRepetidas()
    this.duenioDeId = duenioDeCadaId(
      this.pestanas.map((p) => ({
        titulo: p.titulo,
        indice: p.indice,
        periodo: p.periodo,
        columnaId: this.columnaIdDe(p, this.valoresCacheados.get(p.titulo) ?? []),
        valores: this.valoresCacheados.get(p.titulo) ?? [],
      })),
    )
    this.respetarDueniosDePestanasNoLeidas()

    this.masNueva = await this.elegirMasNuevaConDatos()
    if (!this.masNueva) {
      this.avisos.push('No se encontró ninguna planilla mensual (ENERO, FEBRERO, …): no se crean clientes, vehículos ni pólizas.')
    }

    const conocidasSinTabla = this.pestanas.filter((p) => !TIPOS_CON_MAPEO.includes(p.tipo) && p.tipo !== 'OTRA')
    if (conocidasSinTabla.length > 0) {
      this.avisos.push(`Pestañas que se guardan completas en filas crudas pero todavía no tienen mapeo a una tabla: ${conocidasSinTabla.map((p) => `«${p.titulo}» (${NOMBRE_TIPO_PESTANA[p.tipo]})`).join(', ')}.`)
    }
    const desconocidas = this.pestanas.filter((p) => p.tipo === 'OTRA')
    if (desconocidas.length > 0) {
      this.avisos.push(`Pestañas con un nombre que no se reconoce (se guardan completas en filas crudas): ${desconocidas.map((p) => `«${p.titulo}»`).join(', ')}. Si alguna es una planilla mensual, renombrala con el mes y el año.`)
      for (const p of desconocidas) {
        this.problema(p.titulo, null, null, 'pestaña no reconocida', `«${p.titulo}» no se reconoce como planilla mensual, bajas, riesgos, siniestros, imputados ni cobertura`)
      }
    }

    // El orden definitivo ya se sabe: la más nueva primero.
    const porTitulo = new Map(this.progresoPestanas.map((p) => [p.titulo, p]))
    this.progresoPestanas = this.ordenDeProceso().map((p) => porTitulo.get(p.titulo) ?? { titulo: p.titulo, tipo: p.tipo, estado: 'pendiente', filas: null, detalle: null })
    this.emitirProgreso('pestanas', `Planilla más nueva: ${this.masNueva?.titulo ?? '(ninguna)'}.`)
  }

  /**
   * La grilla que se vio puede estar incompleta —una pestaña de la estructura que no se pudo leer, o
   * una importación acotada (12.7) que no las lee todas— y un _ID de esa pestaña que también esté en
   * una de las que se guardan quedaría como propio de ésta: `filaCruda` le cambiaría la pestaña a la
   * fila cruda de la original, y en la próxima bajada de la original ese _ID «no estaría» ⇒ fila
   * nueva ⇒ otra importación, en bucle. Para esos _ID —y SÓLO para los de pestañas que esta corrida
   * no pudo leer— vale lo que esta base recuerda: si dice que es de una pestaña que sigue en la hoja
   * y la fila sigue en_la_hoja, es ajeno (la fila que lo trae recibe uno propio, como haría la
   * corrida que ve la grilla entera). Una pestaña que ya no existe en la hoja (renombrada) no cuenta:
   * ahí manda la grilla, que es lo que la 12.6 arregló.
   *
   * Para las pestañas que SÍ se leyeron la regla sigue siendo sólo la grilla (ver `duenioDeCadaId`):
   * lo que cada base recuerda no sirve para decidir lo que las cinco computadoras tienen que decidir
   * igual. Acá la grilla no dice nada, y lo que la base recuerda es mejor que dejar que otra pestaña
   * se quede con esos _ID.
   */
  private respetarDueniosDePestanasNoLeidas(): void {
    const noLeidas = this.pestanas.filter((p) => !this.valoresCacheados.has(p.titulo)).map((p) => p.titulo)
    if (noLeidas.length === 0) return
    const recordadas = this.db
      .prepare(`SELECT fila_id, pestana FROM filas_crudas WHERE en_la_hoja = 1 AND pestana IN (${noLeidas.map(() => '?').join(', ')})`)
      .all(...noLeidas) as Array<{ fila_id: string; pestana: string }>
    for (const { fila_id, pestana } of recordadas) {
      const duenio = this.duenioDeId.get(fila_id)
      // Si la grilla leída ya se lo atribuye a una pestaña que no se guarda en esta pasada, no cambia nada.
      if (duenio !== undefined && this.soloPestanas !== null && !this.soloPestanas.has(duenio)) continue
      this.duenioDeId.set(fila_id, pestana)
    }
  }

  /**
   * UNA sola planilla por mes. Cuando en la hoja conviven dos pestañas del mismo período —la de siempre
   * y una copia («SEPTIEMBRE» y «SEPTIEMBRE 2026», o «Copia de SEPTIEMBRE»)— las dos se importaban y la
   * misma póliza terminaba con dos cuotas del mes: la planilla mostraba cada fila dos veces. No alcanza
   * con emparejar los `_ID`, porque los renglones de la copia son renglones distintos y tienen que
   * recibir identificadores propios; lo que hay que decidir es cuál de las dos pestañas ES la planilla.
   *
   * Queda la que ya tiene las cuotas de ese mes en esta base, que es la que la agencia viene usando; si
   * ninguna las tiene todavía (primera importación), la de más a la izquierda, porque Google inserta la
   * copia inmediatamente a la derecha del original. Las otras se siguen leyendo y guardando enteras en
   * los datos crudos —no se pierde nada y basta con borrar o renombrar la pestaña en Google para volver
   * atrás—, pero no escriben cuotas, clientes, vehículos ni pólizas.
   */
  private descartarPlanillasRepetidas(): void {
    const porPeriodo = new Map<string, PestanaTrabajo[]>()
    for (const p of this.pestanas) {
      if (p.tipo !== 'MENSUAL' || !p.periodo) continue
      porPeriodo.set(p.periodo, [...(porPeriodo.get(p.periodo) ?? []), p])
    }

    // Todo lo que decide sale de la grilla, para que las cinco computadoras elijan la misma planilla
    // (hasta la 12.5 se miraban las cuotas de ESTA base, y dos computadoras podían quedarse cada una con
    // una pestaña distinta del mismo mes, para siempre). Primero la pestaña cuyos renglones tienen
    // pagos, bajas o avisos colgando en las otras pestañas de la grilla (APP PAGOS escribe
    // «PAGO:<_ID de la fila>», BAJAS «BAJA:<_ID>»): ésa es la que la agencia viene usando. Después, la
    // que tiene más filas con datos. Y en un empate, la de más a la izquierda: la copia se inserta a
    // la derecha del original.
    const referenciadas = idsReferenciadosEnLaGrilla(
      this.pestanas.map((p) => ({ columnaId: this.columnaIdDe(p, this.valoresCacheados.get(p.titulo) ?? []), valores: this.valoresCacheados.get(p.titulo) ?? [] })),
    )
    for (const [periodo, grupo] of porPeriodo) {
      if (grupo.length < 2) continue
      const medida = new Map<string, { filas: number; referidas: number }>()
      for (const p of grupo) {
        const valores = this.valoresCacheados.get(p.titulo) ?? []
        const columnaId = this.columnaIdDe(p, valores)
        const primeraFila = (this.layouts.get(p.titulo)?.filaEncabezados ?? 0) + 1
        let filas = 0
        let referidas = 0
        for (let r = primeraFila; r < valores.length; r++) {
          const celdas = valores[r] ?? []
          if (!celdas.some((valor, i) => i !== columnaId && limpiar(valor) !== '')) continue
          filas++
          if (columnaId !== null && referenciadas.has(limpiar(celdas[columnaId]))) referidas++
        }
        medida.set(p.titulo, { filas, referidas })
      }
      const referidas = (p: PestanaTrabajo) => medida.get(p.titulo)?.referidas ?? 0
      const cuantasTiene = (p: PestanaTrabajo) => medida.get(p.titulo)?.filas ?? 0
      const queda = [...grupo].sort((a, b) => referidas(b) - referidas(a) || cuantasTiene(b) - cuantasTiene(a) || a.indice - b.indice)[0]!
      const descartadas = grupo.filter((p) => p !== queda)
      for (const p of descartadas) this.planillasRepetidas.add(p.titulo)
      this.descartadasPorPeriodo.set(periodo, descartadas.map((p) => p.titulo))
      const sacadas = this.sacarCuotasDeLasPlanillasDescartadas(periodo, descartadas.map((p) => p.titulo))
      this.avisos.push(
        `Hay más de una planilla mensual para ${periodo}: se toma «${queda.titulo}» y se ignoran ` +
          `${descartadas.map((p) => `«${p.titulo}»`).join(', ')}, que quedan guardadas en los datos crudos. ` +
          (sacadas > 0 ? `Se sacaron ${sacadas} cuotas que habían entrado por ahí y salían repetidas en la planilla del mes. ` : '') +
          'Si la buena es otra, borrá o renombrá la que sobra en Google (sin el mes en el nombre) y volvé a importar.',
      )
      for (const p of descartadas) {
        this.problema(
          p.titulo,
          null,
          null,
          'planilla mensual repetida',
          `«${p.titulo}» es del mismo mes que «${queda.titulo}» (${periodo}); no se leyó como planilla del mes para no duplicar cada fila`,
        )
      }
    }
  }

  /**
   * Las cuotas que ya habían entrado por una planilla repetida. Como esa pestaña deja de leerse, sacarlas
   * es durable: no vuelven en la próxima importación. Se saca sólo lo que no tiene nada colgando —ni un
   * cobro, ni una baja, ni un aviso de rechazo, ni un adelanto— y lo que no tenga un cambio esperando
   * subir; si algo de eso hay, la fila se deja y se ve repetida, que es preferible a perder un cobro.
   */
  private sacarCuotasDeLasPlanillasDescartadas(periodo: string, titulos: string[]): number {
    if (titulos.length === 0) return 0
    const marcas = titulos.map(() => '?').join(', ')
    const candidatas = this.db
      .prepare(
        `SELECT c.fila_id FROM cuotas_mes c
          WHERE c.periodo = ? AND c.pestana IN (${marcas})
            -- La gemela tiene que estar en la planilla QUE QUEDA. Si la póliza sólo figura en las
            -- pestañas descartadas, sacarla la dejaría sin cuota del mes: en ese caso no se toca.
            AND EXISTS (
              SELECT 1 FROM cuotas_mes o
               WHERE o.periodo = c.periodo AND o.poliza_id = c.poliza_id AND o.fila_id <> c.fila_id
                 AND o.pestana NOT IN (${marcas})
            )
            AND NOT EXISTS (SELECT 1 FROM pagos pg WHERE pg.cuota_fila_id = c.fila_id)
            AND NOT EXISTS (SELECT 1 FROM pagos pa WHERE pa.fila_id = 'PAGO:ADELANTO:' || c.fila_id)
            AND NOT EXISTS (SELECT 1 FROM bajas b WHERE b.cuota_fila_id = c.fila_id)
            AND NOT EXISTS (SELECT 1 FROM rechazos_debito rd WHERE rd.cuota_fila_id = c.fila_id)`,
      )
      .all(periodo, ...titulos, ...titulos) as Array<{ fila_id: string }>

    const borrar = this.db.prepare('DELETE FROM cuotas_mes WHERE fila_id = ?')
    let sacadas = 0
    this.db.transaction(() => {
      for (const { fila_id } of candidatas) {
        if (this.sinSubir.has(fila_id)) continue
        sacadas += borrar.run(fila_id).changes
      }
    })()
    return sacadas
  }

  /**
   * La planilla más nueva es la de mayor período QUE TENGA DATOS: una pestaña del mes próximo creada con
   * sólo los encabezados (o con encabezados irreconocibles) no puede definir la cartera ni inactivar pólizas.
   */
  private async elegirMasNuevaConDatos(): Promise<PestanaTrabajo | null> {
    const candidatas = this.pestanas
      .filter((p) => p.tipo === 'MENSUAL' && p.periodo && !this.planillasRepetidas.has(p.titulo))
      .sort((a, b) => b.periodo!.localeCompare(a.periodo!) || b.indice - a.indice)

    const ocultas = candidatas.filter((p) => p.oculta)
    if (ocultas.length > 0) {
      this.avisos.push(`Planillas mensuales ocultas en Google (no se toman como la más nueva): ${ocultas.map((p) => `«${p.titulo}»`).join(', ')}.`)
    }

    let elegida: PestanaTrabajo | null = null
    for (const candidata of candidatas.filter((p) => !p.oculta)) {
      if (this.estaCancelada()) return null
      const valores = this.valoresCacheados.get(candidata.titulo) ?? (await this.fuente.leerValores(candidata.titulo))
      this.valoresCacheados.set(candidata.titulo, valores)
      const mapeo = mapearEncabezados(valores[0] ?? [], 'MENSUAL')
      const reconoceIdentidad = mapeo.porCampo.has('nombre') || mapeo.porCampo.has('documento') || mapeo.porCampo.has('patente')
      const filasConDatos = valores.slice(1).filter((fila) => fila.some((valor, i) => !mapeo.columnasId.includes(i) && limpiar(valor) !== '')).length
      if (reconoceIdentidad && filasConDatos > 0) {
        elegida = candidata
        this.filasDeLaMasNueva = filasConDatos
        // Referencia para el freno de seguridad: cuántas filas traía la planilla del mes anterior.
        const anterior = candidatas.find((p) => p.periodo! < candidata.periodo!)
        if (anterior) {
          const valoresAnterior = this.valoresCacheados.get(anterior.titulo) ?? (await this.fuente.leerValores(anterior.titulo))
          this.valoresCacheados.set(anterior.titulo, valoresAnterior)
          const mapeoAnterior = mapearEncabezados(valoresAnterior[0] ?? [], 'MENSUAL')
          this.filasDeLaMensualAnterior = valoresAnterior.slice(1).filter((fila) => fila.some((valor, i) => !mapeoAnterior.columnasId.includes(i) && limpiar(valor) !== '')).length
        }
        break
      }
      this.avisos.push(
        `La planilla «${candidata.titulo}» (${candidata.periodo}) ${filasConDatos === 0 ? 'no tiene filas con datos' : 'no tiene columnas de nombre, documento ni patente reconocibles'}: no se la toma como planilla más nueva.`,
      )
    }
    return elegida
  }

  /**
   * Averigua, para cada pestaña, en qué fila están sus encabezados. En la hoja real hay pestañas cuyo
   * título ocupa las primeras filas (SINIESTROS empieza en la 4) y pestañas de BAJAS que directamente
   * NO tienen fila de encabezados: arrancan con datos y usan las mismas columnas que otra pestaña.
   */
  private async resolverLayouts(): Promise<void> {
    const entradas: PestanaParaLayout[] = []
    if (this.estaCancelada()) return
    // Las cabeceras de todas las pestañas en UNA llamada (12.7), como hace la bajada: con 25 pestañas
    // eran 25 viajes al VPS, uno atrás del otro, antes de leer un solo dato. Si la tanda falla se
    // vuelve a pedir de a una, que es lo que sabe informar el problema pestaña por pestaña.
    let cabeceras = new Map<string, string[][]>()
    try {
      const lecturas = await this.fuente.leerVarias(
        this.pestanas.map((p) => p.titulo),
        FILAS_PARA_ENCABEZADOS,
      )
      cabeceras = new Map(lecturas.map((lectura) => [lectura.titulo, lectura.valores]))
    } catch {
      // Sin cabeceras en tanda: el bucle de abajo las pide de a una.
    }
    for (const p of this.pestanas) {
      if (this.estaCancelada()) return
      const filas = cabeceras.get(p.titulo)
      if (filas !== undefined) {
        entradas.push({ titulo: p.titulo, tipo: p.tipo, filas })
        continue
      }
      try {
        entradas.push({ titulo: p.titulo, tipo: p.tipo, filas: await this.fuente.leerPrimerasFilas(p.titulo, FILAS_PARA_ENCABEZADOS) })
      } catch (error) {
        this.problema(p.titulo, null, null, 'no se pudo leer la pestaña', mensajeDe(error))
      }
    }

    const resultado = resolverLayouts(entradas)
    this.layouts = resultado.layouts
    for (const aviso of resultado.avisos) this.avisos.push(aviso)
    for (const { titulo, detalle } of resultado.sinResolver) {
      this.problema(titulo, null, null, 'pestaña sin encabezados', detalle)
    }
  }

  /**
   * Lee todas las pestañas de la grilla y las deja en la caché, en tandas de unas pocas por llamada
   * (12.7), mostrando el avance. Hasta la 12.6 era un viaje al VPS por pestaña; la tanda no es la
   * grilla entera de una vez porque una respuesta con 28.000 filas se pasa del tiempo por pedido.
   */
  private async leerTodasLasPestanas(): Promise<void> {
    const pendientes = this.pestanas.filter((p) => !this.valoresCacheados.has(p.titulo))
    for (let desde = 0; desde < pendientes.length; desde += PESTANAS_POR_LECTURA) {
      if (this.estaCancelada()) return
      const tanda = pendientes.slice(desde, desde + PESTANAS_POR_LECTURA)
      for (const p of tanda) this.actualizarPestana(p.titulo, 'leyendo', null, 'leyendo la grilla')
      let faltantes = tanda
      try {
        const lecturas = await this.fuente.leerVarias(tanda.map((p) => p.titulo))
        const porTitulo = new Map(lecturas.map((lectura) => [lectura.titulo, lectura.valores]))
        for (const p of tanda) {
          const valores = porTitulo.get(p.titulo)
          if (valores !== undefined) {
            this.valoresCacheados.set(p.titulo, valores)
            this.actualizarPestana(p.titulo, 'pendiente', null, null)
          }
        }
        faltantes = tanda.filter((p) => !this.valoresCacheados.has(p.titulo))
      } catch {
        // La tanda entera se cae por una sola pestaña: una pestaña renombrada o borrada entre la
        // estructura y la lectura devuelve 400 para todo el pedido (lo mismo hace el batchGet de
        // Google con un rango inválido). Las otras cinco se piden de a una acá abajo.
      }
      // Quedar fuera de la caché no es sólo un dato que falta: la pestaña queda fuera de
      // `duenioDeCadaId`, y si es la original de una pestaña duplicada la copia se queda con sus _ID
      // y a la original se le escriben identificadores nuevos en la hoja. Por eso se reintenta de a
      // una antes de rendirse (y lo que igual no se pueda leer lo cubre `respetarDueniosDePestanasNoLeidas`).
      for (const p of faltantes) {
        if (this.estaCancelada()) return
        try {
          this.valoresCacheados.set(p.titulo, await this.fuente.leerValores(p.titulo))
          this.actualizarPestana(p.titulo, 'pendiente', null, null)
        } catch (error) {
          // Se anota y la pestaña se vuelve a intentar al procesarla, que es donde el error se informa.
          this.actualizarPestana(p.titulo, 'pendiente', null, mensajeDe(error))
        }
      }
    }
  }

  /**
   * La columna del _ID de una pestaña, con la misma regla que `procesarPestana`: por el encabezado
   * «_ID» y, en una pestaña sin fila de encabezados, por el contenido. Null si todavía no tiene una
   * (sus filas no llevan _ID y no son dueñas de ninguno).
   */
  private columnaIdDe(p: PestanaTrabajo, valores: string[][]): number | null {
    const layout = this.layouts.get(p.titulo)
    const filaEncabezados = layout?.filaEncabezados ?? 0
    if (filaEncabezados < 0) return columnaIdPorContenido(valores) ?? layout?.mapeo.columnaId ?? null
    return layout?.mapeo.columnaId ?? null
  }

  /** Pólizas ya existentes en la base (de corridas anteriores) para poder enlazar históricos. */
  private cargarIndicesDePolizas(): void {
    const filas = this.sentencias.polizasParaIndice.all() as Array<{
      id: number
      clave: string
      numero_normalizado: string | null
      patente_normalizada: string | null
      documento_normalizado: string | null
    }>
    for (const fila of filas) {
      this.indexarPoliza(fila.id, fila.numero_normalizado ?? '', fila.patente_normalizada ?? '', fila.documento_normalizado ?? '')
    }
  }

  private indexarPoliza(id: number, numero: string, patente: string, documento: string): void {
    const registrar = (mapa: Map<string, number | null>, clave: string) => {
      if (!clave) return
      const existente = mapa.get(clave)
      if (existente === undefined) mapa.set(clave, id)
      else if (existente !== id) mapa.set(clave, null) // ambigua: más de una póliza con la misma clave
    }
    registrar(this.polizaPorNumero, numero)
    registrar(this.polizaPorPatente, patente)
    registrar(this.polizaPorDocumento, documento)
    if (documento && patente) registrar(this.polizaPorDocumentoYPatente, `${documento}|${patente}`)
  }

  /** La más nueva primero (define clientes y pólizas), después el resto de mensuales en orden, bajas y demás. */
  private ordenDeProceso(): PestanaTrabajo[] {
    const orden: PestanaTrabajo[] = []
    if (this.masNueva) orden.push(this.masNueva)
    const mensuales = this.pestanas
      .filter((p) => p.tipo === 'MENSUAL' && p !== this.masNueva)
      .sort((a, b) => (a.periodo ?? '').localeCompare(b.periodo ?? '') || a.indice - b.indice)
    orden.push(...mensuales)
    // Las APP_* van al final: son las que escribe la aplicación y no aportan pólizas, pero igual se
    // leen para que sus filas queden en los datos crudos y conserven su lugar en la hoja. APP CLIENTES
    // es la excepción: SÍ puede crear un cliente (el que todavía no tiene ninguna póliza), así que va
    // primera de la lista, antes de RIESGOS_VARIOS o SINIESTROS, que sólo saben referenciar a uno que
    // ya exista y en la misma corrida podrían no encontrarlo si esto corriera después.
    const prioridad: TipoPestana[] = [
      'APP_CLIENTES',
      'BAJAS',
      'RIESGOS_VARIOS',
      'PAGOS',
      'SINIESTROS',
      'COBERTURA',
      'SEGUROS_ACT',
      'AMP',
      'CONTADOR',
      'APP_LEADS',
      'APP_PRESUPUESTOS',
      'APP_TAREAS',
      'APP_RECHAZOS',
      'APP_CAJA',
      // Los anexos van después de todo lo que puede ser su ficha madre (pólizas, siniestros, tareas).
      'APP_ADJUNTOS',
      'APP_COMENTARIOS',
      'OTRA',
    ]
    for (const tipo of prioridad) {
      orden.push(...this.pestanas.filter((p) => p.tipo === tipo).sort((a, b) => a.indice - b.indice))
    }
    return orden
  }

  // ---------------------------------------------------------------------------
  // Progreso e informe
  // ---------------------------------------------------------------------------
  private emitirProgreso(fase: ProgresoImportacion['fase'], mensaje: string): void {
    const total = this.progresoPestanas.length
    const terminadas = this.progresoPestanas.filter((p) => p.estado === 'lista' || p.estado === 'error' || p.estado === 'omitida').length
    const enCurso = this.progresoPestanas.some((p) => p.estado === 'leyendo' || p.estado === 'escribiendo_ids' || p.estado === 'guardando') ? 0.5 : 0
    let porcentaje = 0
    if (fase === 'pestanas') porcentaje = total === 0 ? 0 : Math.round(((terminadas + enCurso) / total) * 96)
    else if (fase === 'consolidando') porcentaje = 98
    else if (fase === 'terminada') porcentaje = 100
    // Nunca hacia atrás: mientras se busca la planilla más nueva las pestañas cambian de estado de ida
    // y de vuelta, y una barra que retrocede parece un error.
    this.porcentajeMaximo = Math.max(this.porcentajeMaximo, porcentaje)
    porcentaje = this.porcentajeMaximo
    this.alProgresar({
      importacionId: this.importacionId,
      fase,
      porcentaje,
      mensaje,
      pestanas: this.progresoPestanas.map((p) => ({ ...p })),
    })
  }

  private actualizarPestana(titulo: string, estado: EstadoPestanaImportada, filas: number | null, detalle: string | null): void {
    const entrada = this.progresoPestanas.find((p) => p.titulo === titulo)
    if (entrada) {
      entrada.estado = estado
      entrada.filas = filas
      entrada.detalle = detalle
    }
    const mensajes: Record<EstadoPestanaImportada, string> = {
      pendiente: `«${titulo}» pendiente`,
      leyendo: `Leyendo «${titulo}»…`,
      escribiendo_ids: `Escribiendo la columna _ID en «${titulo}»…`,
      guardando: `Guardando «${titulo}» en la base local…`,
      lista: `«${titulo}» lista`,
      error: `Error en «${titulo}»`,
      omitida: `«${titulo}» omitida`,
    }
    this.emitirProgreso('pestanas', mensajes[estado])
  }

  private marcarRestantesComoOmitidas(): void {
    const motivo = this.estado === 'CANCELADA' ? 'cancelada' : 'no se procesó'
    for (const p of this.progresoPestanas) {
      if (p.estado === 'pendiente') {
        p.estado = 'omitida'
        p.detalle = motivo
      }
    }
    // El informe tiene que listar TODAS las pestañas, también las que no llegaron a procesarse: si no,
    // una corrida cortada parece que hubiera terminado bien con menos pestañas de las que hay.
    for (const p of this.ordenDeProceso()) {
      if (this.resumenes.some((r) => r.titulo === p.titulo)) continue
      this.resumenes.push({
        titulo: p.titulo,
        tipo: p.tipo,
        periodo: p.periodo,
        estado: 'omitida',
        filasLeidas: 0,
        filasConDatos: 0,
        idsNuevos: 0,
        idsExistentes: 0,
        columnaId: null,
        columnas: [],
        registros: {},
        problemas: 0,
        error: motivo,
      })
    }
  }

  private problema(pestana: string, fila: number | null, filaId: string | null, tipo: string, detalle: string): void {
    const cantidad = (this.problemasPorTipo[tipo] ?? 0) + 1
    this.problemasPorTipo[tipo] = cantidad
    const resumen = this.resumenes.find((r) => r.titulo === pestana)
    if (resumen) resumen.problemas++
    // Dos topes: uno global y otro POR TIPO, para que un problema sistemático (una sucursal fuera de
    // catálogo repetida 900 veces) no tape las fechas imposibles y las cuotas raras, que son las que
    // el usuario tiene que ir a corregir a mano.
    if (this.problemas.length < LIMITE_PROBLEMAS_LISTADOS && cantidad <= LIMITE_PROBLEMAS_POR_TIPO) {
      this.problemas.push({ pestana, fila, filaId, tipo, detalle })
    } else {
      this.problemasOmitidos++
    }
  }

  private contar(resumen: ResumenPestana, tabla: string, cantidad = 1): void {
    resumen.registros[tabla] = (resumen.registros[tabla] ?? 0) + cantidad
  }

  // ---------------------------------------------------------------------------
  // Procesamiento de una pestaña
  // ---------------------------------------------------------------------------
  private async procesarPestana(p: PestanaTrabajo): Promise<void> {
    const resumen: ResumenPestana = {
      titulo: p.titulo,
      tipo: p.tipo,
      periodo: p.periodo,
      estado: 'leyendo',
      filasLeidas: 0,
      filasConDatos: 0,
      idsNuevos: 0,
      idsExistentes: 0,
      columnaId: null,
      columnas: [],
      registros: {},
      problemas: 0,
      error: null,
    }
    this.resumenes.push(resumen)
    this.actualizarPestana(p.titulo, 'leyendo', null, null)

    try {
      const valores = this.valoresCacheados.get(p.titulo) ?? (await this.fuente.leerValores(p.titulo))
      this.valoresCacheados.delete(p.titulo)
      if (valores.length === 0) {
        resumen.estado = 'omitida'
        this.actualizarPestana(p.titulo, 'omitida', 0, 'pestaña vacía')
        return
      }

      // El layout se resolvió en la preparación: dice en qué fila están los encabezados (puede no ser la
      // 1) o, si la pestaña no tiene ninguna, cuál es el mapeo prestado de otra pestaña.
      const layout = this.layouts.get(p.titulo)
      const filaEncabezados = layout?.filaEncabezados ?? 0
      const encabezados = filaEncabezados >= 0 ? (valores[filaEncabezados] ?? []) : []
      const mapeo = layout?.mapeo ?? mapearEncabezados(encabezados, p.tipo)
      /** Índice (0-based) de la primera fila con datos. */
      const primeraFila = filaEncabezados + 1
      resumen.columnas = mapeo.columnas
      resumen.filasLeidas = Math.max(0, valores.length - primeraFila)
      if (layout?.prestadoDe) resumen.error = null
      this.revisarMapeo(p, mapeo, encabezados)

      // --- Columna _ID: se conserva la existente o se usa la primera columna vacía en todas las filas
      // después del último encabezado (nunca una columna sin encabezado que tenga datos más abajo).
      // En una pestaña sin encabezados no se puede escribir el título «_ID»: se la reconoce por contenido.
      const indiceId =
        (filaEncabezados < 0 ? columnaIdPorContenido(valores) : mapeo.columnaId) ?? mapeo.columnaId ?? columnaLibreParaId(valores)
      resumen.columnaId = letraColumna(indiceId)
      const columnasId = new Set<number>([...mapeo.columnasId, indiceId])
      const tieneDatosLaFila = (celdas: string[]) => celdas.some((valor, i) => !columnasId.has(i) && limpiar(valor) !== '')

      const ids: string[] = []
      let encabezadosRepetidos = 0
      /** Filas con datos que traían un _ID en la hoja (aunque después se les asigne otro): 0 = la pestaña volvió vacía. */
      let filasConIdLeido = 0
      /** Renglones de una pestaña de pagos que tienen su _ID pero ningún dato (ver más abajo). */
      const pagosSinDatos: Array<{ numero: number; id: string; celdas: string[] }> = []
      /**
       * Tramos contiguos de filas cuyo _ID hay que escribir en la hoja (no se pisa la columna entera).
       * `previos` lleva lo que la celda decía al decidirlo: la base escribe sólo si sigue diciendo eso,
       * así un renglón que otra computadora corrió mientras tanto no recibe el _ID de otro.
       */
      const tramos: Array<{ fila: number; valores: string[]; previos: string[] }> = []
      const agregarAEscribir = (fila: number, valor: string, previo: string) => {
        const ultimo = tramos[tramos.length - 1]
        if (ultimo && ultimo.fila + ultimo.valores.length === fila) {
          ultimo.valores.push(valor)
          ultimo.previos.push(previo)
        } else tramos.push({ fila, valores: [valor], previos: [previo] })
      }
      const escribirTitulo = mapeo.columnaId === null && filaEncabezados >= 0
      if (escribirTitulo) agregarAEscribir(filaEncabezados + 1, ENCABEZADO_ID, limpiar((valores[filaEncabezados] ?? [])[indiceId]))

      for (let r = primeraFila; r < valores.length; r++) {
        const celdas = valores[r] ?? []
        let existente = limpiar(celdas[indiceId])
        // Una fila que repite los títulos a mitad de la planilla no es un dato: no lleva _ID ni se
        // guarda. Si le pusiéramos uno, la sincronización la vería como una fila nueva en cada ciclo.
        if (!tieneDatosLaFila(celdas)) {
          // 17.7.3: un pago que está en la base con su _ID y nada más (así llegaron a IMPUTADOS los que
          // se cobraron mientras la pestaña no tenía encabezados) sigue estando: no es un borrado. Si se
          // lo diera por desaparecido, esta computadora borraría el pago, y es la única que tiene sus
          // datos. Se anota como renglón vacío y la reparación se los vuelve a mandar.
          if (p.tipo === 'PAGOS' && existente) pagosSinDatos.push({ numero: r + 1, id: existente, celdas })
          ids.push(existente)
          continue
        }
        if (repiteEncabezados(celdas, mapeo.encabezados)) {
          encabezadosRepetidos++
          ids.push(existente)
          continue
        }
        resumen.filasConDatos++
        const previo = existente
        if (previo) filasConIdLeido++
        if (existente) {
          // Duplicar la pestaña del mes es el flujo normal para armar el mes nuevo: el _ID se lo queda
          // la pestaña dueña según la grilla (la del período más viejo, ver `duenioDeCadaId`) y la
          // copia arranca con identificadores propios. Se decide con la grilla entera y no con lo que
          // esta base recuerda: una pestaña renombrada conserva todos sus _ID en todas las computadoras.
          const duenio = this.duenioDeId.get(existente)
          if (duenio !== undefined && duenio !== p.titulo) {
            this.problema(p.titulo, r + 1, existente, '_ID de otra pestaña', `el _ID ${existente} pertenece a «${duenio}» (¿se duplicó la pestaña?); esta fila recibe uno nuevo`)
            existente = ''
          } else {
            const visto = this.idsVistos.get(existente)
            if (visto !== undefined) {
              // Alguien copió filas dentro de la misma pestaña con su _ID: la copia recibe uno nuevo.
              this.problema(p.titulo, r + 1, existente, '_ID repetido', `el _ID ${existente} ya está en ${visto}; se asignó uno nuevo a esta fila`)
              existente = ''
            }
          }
        }
        if (existente) {
          resumen.idsExistentes++
        } else {
          existente = generarId()
          resumen.idsNuevos++
          agregarAEscribir(r + 1, existente, previo)
        }
        this.idsVistos.set(existente, `«${p.titulo}» fila ${r + 1}`)
        ids.push(existente)
      }

      // Última chance de cortar antes de tocar la hoja: después de escribir el _ID hay que guardar sí o sí.
      if (this.estaCancelada()) {
        resumen.estado = 'omitida'
        this.actualizarPestana(p.titulo, 'omitida', resumen.filasConDatos, 'cancelada antes de guardar')
        return
      }

      // --- Escritura en la hoja: en su propio try, porque un problema de permisos no puede tirar abajo
      // el guardado de una pestaña que ya se leyó bien.
      const { ok: escrituraOk, saltadas } = await this.escribirIds(p, resumen, indiceId, tramos, escribirTitulo)

      // --- Persistencia, una transacción por pestaña.
      this.actualizarPestana(p.titulo, 'guardando', resumen.filasConDatos, null)
      this.sinSubir = filasConCambiosSinSubir(this.db)
      const filas: Fila[] = []
      let sinIdEstable = 0
      for (let r = primeraFila; r < valores.length; r++) {
        const id = ids[r - primeraFila] ?? ''
        const celdas = valores[r] ?? []
        if (!tieneDatosLaFila(celdas) || !id) continue
        // Si no se pudo escribir el _ID, sólo se guardan las filas que YA lo tenían en la hoja: guardar
        // una fila con un _ID que la hoja no conoce haría que la próxima corrida la duplique.
        const esNuevo = !limpiar(celdas[indiceId])
        if (!escrituraOk && esNuevo) {
          sinIdEstable++
          continue
        }
        // La base no escribió ese _ID porque el renglón se corrió entre la lectura y la escritura (otra
        // computadora borró algo más arriba): esta fila se toma en la próxima importación, con la grilla
        // ya quieta. Guardarla ahora con un _ID que la base no tiene la duplicaría.
        if (saltadas.has(r + 1)) {
          sinIdEstable++
          continue
        }
        filas.push(new Fila(mapeo, celdas, r + 1, id, indiceId))
      }
      if (encabezadosRepetidos > 0) {
        this.contar(resumen, 'filas_de_encabezado_repetidas', encabezadosRepetidos)
        this.problema(p.titulo, null, null, 'encabezados repetidos en el medio', `${encabezadosRepetidos} fila(s) repiten el texto de los encabezados a mitad de la planilla; no se toman como clientes`)
      }
      if (sinIdEstable > 0) {
        this.contar(resumen, 'filas_sin_id_no_guardadas', sinIdEstable)
        this.problema(p.titulo, null, null, 'filas sin _ID no guardadas', `${sinIdEstable} filas nuevas no se guardaron porque no se pudo escribir el _ID en la hoja`)
      }
      this.db.transaction(() => {
        for (const vacio of pagosSinDatos) {
          this.sentencias.renglonDePagoSinDatos.run({
            fila_id: vacio.id,
            pestana: p.titulo,
            numero_fila: vacio.numero,
            sheet_id: p.sheetId,
            huella: huellaDeFila(vacio.celdas, indiceId),
            importacion_id: this.importacionId,
            ahora: this.ahora,
          })
        }
        for (const fila of filas) {
          this.guardarFilaCruda(p, fila)
          this.contar(resumen, 'filas_crudas')
          switch (p.tipo) {
            case 'MENSUAL':
              // La copia de la pestaña del mes se guarda cruda y nada más: si escribiera cuotas, cada
              // póliza quedaría dos veces en el mismo mes.
              if (!this.planillasRepetidas.has(p.titulo)) this.guardarFilaMensual(p, fila, resumen)
              break
            case 'BAJAS':
              this.guardarBaja(p, fila, resumen)
              break
            case 'RIESGOS_VARIOS':
              this.guardarRiesgoVario(p, fila, resumen)
              break
            case 'APP_CLIENTES':
              this.guardarFilaDeCliente(p, fila, resumen)
              break
            case 'SINIESTROS':
              this.guardarSiniestro(p, fila, resumen)
              break
            case 'AMP':
              this.guardarAmp(p, fila, resumen)
              break
            case 'PAGOS':
              this.guardarPago(p, fila, resumen)
              break
            case 'COBERTURA':
              this.guardarReglaCobertura(p, fila, resumen)
              break
            case 'APP_RECHAZOS':
              this.guardarRechazo(p, fila, resumen)
              break
            case 'APP_TAREAS':
              this.guardarTarea(p, fila, resumen)
              break
            case 'APP_LEADS':
              this.guardarLead(p, fila, resumen)
              break
            case 'APP_PRESUPUESTOS':
              this.guardarPresupuesto(p, fila, resumen)
              break
            case 'APP_ADJUNTOS':
            case 'APP_COMENTARIOS':
              this.guardarAnexo(p, fila, resumen)
              break
            case 'APP_CAJA':
              this.guardarMovimientoDeCaja(p, fila, resumen)
              break
            default:
              break
          }
        }
        // Lo que estaba en esta pestaña y ya no aparece se marca como fuera de la hoja, y lo que esa
        // fila representaba se acomoda (la cuota sale de la planilla, la baja deshecha se olvida).
        const desaparecidas = (this.sentencias.filasQueYaNoEstan.all({ pestana: p.titulo, ahora: this.ahora }) as Array<{ fila_id: string }>).map(
          (cruda) => cruda.fila_id,
        )
        // Una pestaña que vuelve sin NINGUNA fila con _ID cuando la base le conocía filas en la hoja no
        // son cien borrados a la vez: es un respaldo restaurado o una pestaña recreada. Darlas de baja
        // sacaría las cuotas del mes de todas las pólizas de golpe; se deja todo como está y se avisa.
        if (filasConIdLeido === 0 && desaparecidas.length > 0 && !esCierreDeshecho(p.titulo)) {
          // Dos casos distintos, y al usuario le importa cuál: la pestaña vacía de verdad (respaldo
          // restaurado, pestaña recreada) y la pestaña LLENA pero sin _ID (alguien pegó los datos sin
          // la columna, o le borró el encabezado). En la segunda las filas que se acaban de leer se
          // guardaron con _ID nuevos y las viejas siguen en_la_hoja: la misma póliza, cuota o siniestro
          // quedó dos veces y hay que mirarlo antes de seguir.
          if (resumen.filasConDatos > 0) {
            const detalle = `«${p.titulo}» volvió con ${resumen.filasConDatos} filas y ninguna con _ID, y la base le conocía ${desaparecidas.length} en la hoja: no se dio de baja nada, pero esas filas se guardaron como nuevas (¿se pegaron los datos sin la columna _ID?)`
            this.problema(p.titulo, null, null, 'pestaña que volvió sin _ID', detalle)
            this.avisos.push(
              `La pestaña «${p.titulo}» volvió SIN la columna _ID: sus ${resumen.filasConDatos} filas se guardaron como nuevas y las ${desaparecidas.length} que la aplicación ya le conocía siguen en la base, así que puede haber quedado todo duplicado. Revisala antes de seguir cargando.`,
            )
          } else {
            const detalle = `«${p.titulo}» volvió sin ninguna fila con _ID y la base le conocía ${desaparecidas.length} en la hoja: no se dio de baja nada (¿se restauró un respaldo o se recreó la pestaña?)`
            this.problema(p.titulo, null, null, 'pestaña que volvió vacía', detalle)
            this.avisos.push(`La pestaña «${p.titulo}» volvió vacía: no se dio de baja nada. Revisala en la base: la aplicación le conocía ${desaparecidas.length} filas.`)
          }
          return
        }
        const yaNoEstan = this.sentencias.marcarFilasQueYaNoEstan.run({ pestana: p.titulo, ahora: this.ahora }).changes
        alDesaparecerDeLaHoja(
          this.db,
          desaparecidas.map((filaId) => ({ filaId, tipo: p.tipo })),
          this.sinSubir,
        )
        if (yaNoEstan > 0) {
          this.filasQueYaNoEstan += yaNoEstan
          this.contar(resumen, 'filas_que_ya_no_estan', yaNoEstan)
        }
      })()

      resumen.estado = 'lista'
      this.actualizarPestana(p.titulo, 'lista', resumen.filasConDatos, resumen.problemas > 0 ? `${resumen.problemas} problemas` : null)
    } catch (error) {
      resumen.estado = 'error'
      resumen.error = mensajeDe(error)
      this.problema(p.titulo, null, null, 'error de pestaña', resumen.error)
      this.actualizarPestana(p.titulo, 'error', resumen.filasConDatos, resumen.error)
    }
  }

  /**
   * Escribe en la hoja los _ID que faltan (sólo los tramos nuevos, nunca la columna entera) y oculta la
   * columna si la acaba de crear. Devuelve false si la hoja no se pudo escribir: en ese caso las filas
   * sin _ID no se guardan, porque la próxima corrida no tendría cómo reconocerlas y las duplicaría.
   */
  private async escribirIds(
    p: PestanaTrabajo,
    resumen: ResumenPestana,
    indiceId: number,
    tramos: Array<{ fila: number; valores: string[]; previos: string[] }>,
    columnaNueva: boolean,
  ): Promise<{ ok: boolean; saltadas: Set<number> }> {
    const saltadas = new Set<number>()
    if (tramos.length === 0) return { ok: true, saltadas }
    if (this.hojaSoloLectura) return { ok: false, saltadas }

    this.actualizarPestana(p.titulo, 'escribiendo_ids', resumen.filasConDatos, `${resumen.idsNuevos} _ID nuevos`)
    try {
      await this.fuente.asegurarColumnas(p.sheetId, indiceId + 1)
      const resultado = await this.fuente.escribirTramos(p.titulo, indiceId, tramos)
      for (const fila of resultado.saltadas) saltadas.add(fila)
      if (saltadas.size > 0) {
        this.problema(
          p.titulo,
          null,
          null,
          'renglones corridos durante la importación',
          `${saltadas.size} fila(s) cambiaron de lugar en la base mientras se importaba (otra computadora borró renglones): se toman en la próxima importación`,
        )
      }
    } catch (error) {
      this.hojaSoloLectura = true
      const mensaje = mensajeDe(error)
      this.avisos.push(
        `No se pudo escribir la columna _ID en la hoja: ${mensaje} — Compartí la hoja con la cuenta de servicio como EDITOR (no como lector) y volvé a correr la importación. Sin _ID no hay forma de reconocer las filas, así que las que todavía no lo tienen no se guardaron.`,
      )
      this.problema(p.titulo, null, null, 'no se pudo escribir el _ID', mensaje)
      return { ok: false, saltadas }
    }

    // Ocultar la columna es cosmético: si falla, se avisa pero no se pierde la pestaña.
    if (columnaNueva) {
      try {
        await this.fuente.ocultarColumna(p.sheetId, indiceId)
      } catch (error) {
        this.problema(p.titulo, null, null, 'no se pudo ocultar el _ID', mensajeDe(error))
      }
    }
    return { ok: true, saltadas }
  }

  /** Deja en el informe lo que el mapeo de encabezados no pudo resolver. */
  private revisarMapeo(p: PestanaTrabajo, mapeo: MapeoDeColumnas, encabezados: string[]): void {
    if (!TIPOS_CON_MAPEO.includes(p.tipo)) return
    if (mapeo.porCampo.size === 0) {
      this.problema(
        p.titulo,
        1,
        null,
        'encabezados no reconocidos',
        `Ningún encabezado de la fila 1 coincide con los campos de «${NOMBRE_TIPO_PESTANA[p.tipo]}»: ${encabezados.filter((e) => limpiar(e)).join(' | ')}`,
      )
      return
    }

    const sinMapeo = mapeo.columnas.filter((c) => c.encabezado !== '' && c.campo === null && (c.nota ?? '').startsWith('sin mapeo'))
    if (sinMapeo.length > 0) {
      this.problema(p.titulo, 1, null, 'columna sin mapeo', `${sinMapeo.length} columna(s) sin campo asignado (quedan sólo en los datos crudos): ${sinMapeo.map((c) => `${c.columna} «${c.encabezado}»`).join(', ')}`)
    }
    const repetidas = mapeo.columnas.filter((c) => (c.nota ?? '').includes('se usa aquella'))
    if (repetidas.length > 0) {
      this.problema(p.titulo, 1, null, 'columna repetida', `${repetidas.length} columna(s) repiten un campo ya asignado; se usan de respaldo: ${repetidas.map((c) => `${c.columna} «${c.encabezado}»`).join(', ')}`)
    }

    if (p.tipo === 'MENSUAL') {
      const faltan: string[] = []
      if (!mapeo.porCampo.has('nombre') && !mapeo.porCampo.has('documento')) faltan.push('nombre o documento')
      if (!mapeo.porCampo.has('cuota')) faltan.push('cuota')
      if (!mapeo.porCampo.has('dia_vencimiento')) faltan.push('día de vencimiento')
      if (faltan.length > 0) {
        this.problema(p.titulo, 1, null, 'columna clave no encontrada', `la planilla mensual no tiene columna de ${faltan.join(', ')}`)
      }
      // La sucursal no impide importar, pero si falta la columna la pantalla queda con la columna
      // «Sucursal» vacía y el filtro por sucursal no devuelve nada, sin decir por qué. Que se vea acá,
      // que es donde el usuario va a mirar («Columnas reconocidas por pestaña»).
      if (!mapeo.porCampo.has('sucursal')) {
        this.problema(
          p.titulo,
          1,
          null,
          'columna de sucursal no encontrada',
          'la planilla mensual no tiene columna LOCAL (ni SUCURSAL, SUC, OFICINA, SEDE o AGENCIA): las filas se ' +
            'quedan con la sucursal del cliente y, si el cliente tampoco la tiene, la columna sale en blanco',
        )
      }
    }
  }

  private guardarFilaCruda(p: PestanaTrabajo, fila: Fila): void {
    this.sentencias.filaCruda.run({
      fila_id: fila.id,
      pestana: p.titulo,
      tipo_pestana: p.tipo,
      periodo: p.periodo,
      numero_fila: fila.numero,
      datos_json: JSON.stringify(fila.crudo()),
      importacion_id: this.importacionId,
      // La huella y la pestaña de origen son lo que después usa la sincronización para saber, sin
      // rearmar nada, si esta fila cambió en la hoja.
      sheet_id: p.sheetId,
      huella: huellaDeFila(fila.celdas, fila.columnaDelId),
      ahora: this.ahora,
    })
  }

  // ---------------------------------------------------------------------------
  // Identidad de la fila y enlaces
  // ---------------------------------------------------------------------------
  private identificar(p: PestanaTrabajo, fila: Fila): Identidad {
    const nombre = fila.valor('nombre')
    const documento = fila.valor('documento')
    const documentoNormalizado = normalizarDocumento(documento)
    const documentoValido = documentoNormalizado.length >= 6 && documentoNormalizado.length <= 11
    if (documento && !documentoValido) {
      this.problema(p.titulo, fila.numero, fila.id, 'documento dudoso', `"${documento}" no parece un DNI/CUIT; el cliente se identifica por nombre`)
    }
    const patente = fila.valor('patente')
    const patenteNormalizada = normalizarPatente(patente)
    if (patente && !patenteNormalizada && !esMarcadorDeSinPatente(patente)) {
      this.problema(p.titulo, fila.numero, fila.id, 'patente ilegible', `"${patente}" no parece una patente; el vehículo no se identifica por dominio`)
    }
    const compania = fila.valor('compania')
    const numero = fila.valor('numero_poliza')
    const numeroNormalizado = normalizarNumeroPoliza(numero)
    return {
      nombre,
      nombreNormalizado: normalizarTexto(nombre),
      documento,
      documentoNormalizado,
      documentoValido,
      patente,
      patenteNormalizada,
      compania,
      companiaNormalizada: normalizarTexto(compania),
      numero,
      numeroNormalizado,
      numeroValido: numeroNormalizado.length >= 3 && /\d/.test(numeroNormalizado),
    }
  }

  /**
   * Prepara el registro que ya nació de esta misma fila para recibir la clave nueva. Devuelve true si
   * hubo que renombrarlo (el dato de identidad cambió en la hoja entre dos importaciones).
   */
  private anclarPorFila(ancla: SentenciasDeAncla, filaId: string, claveNueva: string): boolean {
    const actual = ancla.porFila.get(filaId) as { id: number; clave: string } | undefined
    if (!actual || actual.clave === claveNueva) return false
    const ocupada = ancla.porClave.get(claveNueva) as { id: number } | undefined
    if (ocupada) {
      // Ya existe otro registro con la clave nueva (dos filas terminaron siendo lo mismo): el viejo
      // suelta el _ID para que la fila quede asociada al que corresponde.
      ancla.soltarFila.run(actual.id)
    } else {
      ancla.renombrar.run({ clave: claveNueva, id: actual.id, ahora: this.ahora })
    }
    return true
  }

  /**
   * Busca una póliza del mismo cliente y vehículo (activa o ya barrida a inactiva) que todavía no tiene
   * número propio ni fila que la tenga enganchada, para pegarle encima el número que acaba de llegar en
   * vez de crear una póliza aparte. Es el caso de una renovación que se guardó sin período abierto: la
   * póliza nueva queda sin `fila_id` y con una clave provisoria (`DOCPAT:`/`NOMPAT:`), así que cuando el
   * número real aparece en una fila de la hoja el upsert de siempre no la encuentra —esa clave la
   * calcula esta fila, no la vieja— y sin esto quedaría duplicada, con la original convertida en una
   * baja sin motivo por el barrido de `inactivarPolizas`.
   *
   * Sólo actúa con UN candidato: con dos o más (dos renovaciones sin número del mismo auto, por
   * ejemplo) no hay forma conservadora de elegir y se deja el comportamiento de siempre —una póliza
   * nueva, a revisar a mano— en vez de adivinar. Tampoco alcanza con que compañía y vehículo coincidan:
   * la vigencia de la fila nueva tiene que superponerse con la de la candidata (si a cualquiera de las
   * dos le falta una punta, no se adivina), porque sin eso «misma compañía, mismo auto» también describe
   * a dos pólizas de períodos distintos que no tienen nada que ver entre sí.
   */
  private anclarPolizaSinNumero(
    p: PestanaTrabajo,
    fila: Fila,
    clienteId: number,
    vehiculoId: number | null,
    companiaNormalizada: string,
    claveNueva: string,
    vigenciaDesdeIso: string | null,
    vigenciaHastaIso: string | null,
  ): void {
    if (!vehiculoId || !companiaNormalizada) return
    // La clave ya es de alguien (el caso normal: la renovación conservó el número): alcanza el upsert de siempre.
    if (this.sentencias.anclaPolizas.porClave.get(claveNueva)) return
    const candidatas = this.sentencias.polizasSinNumeroDelVehiculo.all({ cliente_id: clienteId, vehiculo_id: vehiculoId }) as Array<{
      id: number
      compania: string | null
      vigencia_desde_iso: string | null
      vigencia_hasta_iso: string | null
    }>
    const compatibles = candidatas.filter(
      (c) =>
        normalizarTexto(c.compania) === companiaNormalizada &&
        seSuperponenVigencias({ desde: c.vigencia_desde_iso, hasta: c.vigencia_hasta_iso }, { desde: vigenciaDesdeIso, hasta: vigenciaHastaIso }),
    )
    if (compatibles.length !== 1) return
    this.sentencias.anclaPolizas.renombrar.run({ clave: claveNueva, id: compatibles[0]!.id, ahora: this.ahora })
    this.problema(
      p.titulo,
      fila.numero,
      fila.id,
      'número asignado a una póliza sin número',
      'se enganchó con la póliza sin número que ya tenía este cliente en este vehículo y esta compañía, en vez de crear una nueva',
    )
  }

  private claveCliente(ident: Identidad, filaId: string): string {
    if (ident.documentoValido) return `DOC:${ident.documentoNormalizado}`
    if (ident.nombreNormalizado) return `NOM:${ident.nombreNormalizado}`
    return `FILA:${filaId}`
  }

  private buscarCliente(ident: Identidad): number | null {
    const claves = [ident.documentoValido ? `DOC:${ident.documentoNormalizado}` : null, ident.nombreNormalizado ? `NOM:${ident.nombreNormalizado}` : null]
    for (const clave of claves) {
      if (!clave) continue
      // Un nombre que corresponde a dos personas distintas no sirve para atribuir nada.
      if (clave.startsWith('NOM:') && this.clientesAmbiguosPorNombre.has(clave)) continue
      const enCorrida = this.clientesEnCorrida.get(clave)
      if (enCorrida) return enCorrida.id
      const fila = this.sentencias.clientePorClave.get(clave) as { id: number } | undefined
      if (fila) return fila.id
    }
    return null
  }

  /**
   * Enlaza una fila histórica con una póliza conocida: por número, por documento+patente o por patente.
   * Si la fila TRAE número de póliza o patente y ninguna búsqueda por esos datos acertó, se devuelve null
   * en vez de adivinar: caer al "única póliza de este documento" enganchaba la cuota del auto a la moto.
   */
  private buscarPoliza(ident: Identidad): number | null {
    if (ident.numeroValido) {
      const exacta = this.polizasEnCorrida.get(`POL:${ident.companiaNormalizada}|${ident.numeroNormalizado}`)
      if (exacta !== undefined) return exacta
      const porNumero = this.polizaPorNumero.get(ident.numeroNormalizado)
      if (porNumero) return porNumero
    }
    if (ident.documentoValido && ident.patenteNormalizada) {
      const porAmbos = this.polizaPorDocumentoYPatente.get(`${ident.documentoNormalizado}|${ident.patenteNormalizada}`)
      if (porAmbos) return porAmbos
    }
    if (ident.patenteNormalizada) {
      const porPatente = this.polizaPorPatente.get(ident.patenteNormalizada)
      if (porPatente) return porPatente
    }
    // El último escalón sólo vale cuando la fila no trae ningún dato propio de la póliza.
    if (ident.documentoValido && !ident.numeroValido && !ident.patenteNormalizada) {
      const porDocumento = this.polizaPorDocumento.get(ident.documentoNormalizado)
      if (porDocumento) return porDocumento
    }
    return null
  }

  /**
   * El texto de la columna LOCAL escrito como lo escribe el catálogo: «AVELLANEDA» y «DOCK SUD» son el
   * mismo mostrador y los dos se guardan como «Dock Sud». Así el desplegable ofrece las cuatro
   * sucursales de la agencia y no una opción por cada forma de escribirlas. Lo que no es ninguna de las
   * cuatro se guarda tal cual y se lista en el informe.
   */
  private sucursalDeLaFila(fila: Fila): string {
    const texto = fila.valor('sucursal')
    return sucursalCanonica(texto) ?? texto
  }

  private resolverSucursal(p: PestanaTrabajo, fila: Fila, texto: string): number | null {
    if (!texto) return null
    const id = this.sucursales.get(claveDeSucursal(texto))
    if (id !== undefined) return id
    const clave = texto.toUpperCase()
    this.sucursalesDesconocidas[clave] = (this.sucursalesDesconocidas[clave] ?? 0) + 1
    this.problema(p.titulo, fila.numero, fila.id, 'sucursal fuera de catálogo', `"${texto}" no es ${sucursalesEnTexto()}; se guardó el texto tal cual`)
    return null
  }

  private anioDelPeriodo(periodo: string | null): number | null {
    return periodo ? Number(periodo.slice(0, 4)) : null
  }

  /**
   * Fila de totales al pie de la planilla: "TOTAL" (o "SUBTOTAL", "TOTAL DOCK SUD"…) en la columna del nombre,
   * o una fila sin ningún dato identificatorio pero con un importe en cuota/prima.
   */
  private esFilaDeTotales(ident: Identidad, fila: Fila): boolean {
    // Una fila con DNI, patente, compañía o número de póliza es un cliente, aunque se llame
    // «TOTAL AUSTRAL S.A.»: el texto del nombre sólo alcanza cuando no hay ningún otro dato.
    const sinDatosDePoliza = !ident.documentoValido && !ident.patenteNormalizada && !ident.numeroValido && !ident.companiaNormalizada
    if (sinDatosDePoliza && (/^(SUB ?)?TOTAL(ES)?\b/.test(ident.nombreNormalizado) || /^SUMA(TORIA)?\b/.test(ident.nombreNormalizado))) return true
    // Sin nombre, sin ningún dato de póliza y con un importe: es el subtotal al pie de la planilla.
    const sinIdentidad = sinDatosDePoliza && !ident.nombreNormalizado && !fila.valor('telefono')
    return sinIdentidad && (interpretarNumero(fila.valor('cuota')) !== null || interpretarNumero(fila.valor('prima')) !== null)
  }

  // ---------------------------------------------------------------------------
  // Planilla mensual
  // ---------------------------------------------------------------------------
  private guardarFilaMensual(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    const ident = this.identificar(p, fila)
    if (this.esFilaDeTotales(ident, fila)) {
      this.problema(p.titulo, fila.numero, fila.id, 'fila de totales', `"${ident.nombre || '(sin nombre)'}" con importe ${fila.valor('cuota') || fila.valor('prima')}: no es una póliza; se guardó sólo en filas crudas`)
      return
    }
    if (!ident.nombreNormalizado && !ident.documentoValido && !ident.patenteNormalizada) {
      this.problema(p.titulo, fila.numero, fila.id, 'fila sin datos identificatorios', 'sin nombre, documento ni patente; se guardó sólo en filas crudas')
      return
    }

    // El año del vehículo se revisa en todas las planillas (aunque el vehículo sólo se cree desde la más nueva).
    const anioTexto = fila.valor('anio')
    const anioNumero = interpretarEntero(anioTexto, 1950, this.anioActual + 1)
    if (anioTexto && anioNumero === null) {
      this.problema(p.titulo, fila.numero, fila.id, 'año de vehículo dudoso', `"${anioTexto}" no es un año entre 1950 y ${this.anioActual + 1}`)
    }

    const esLaMasNueva = p === this.masNueva
    const sucursalTexto = this.sucursalDeLaFila(fila)
    const sucursalId = this.resolverSucursal(p, fila, sucursalTexto)

    let clienteId: number | null
    let polizaId: number | null
    if (esLaMasNueva) {
      clienteId = this.guardarCliente(p, fila, ident, sucursalId, sucursalTexto, resumen)
      const vehiculoId = this.guardarVehiculo(p, fila, ident, clienteId, anioNumero, resumen)
      polizaId = this.guardarPoliza(p, fila, ident, clienteId, vehiculoId, resumen)
    } else {
      clienteId = this.buscarCliente(ident)
      polizaId = this.buscarPoliza(ident)
      if (polizaId === null) this.contar(resumen, 'cuotas_sin_poliza_vigente')
      // Las mensuales viejas no crean clientes, pero sí saben de qué sucursal es cada uno. Si a la más
      // nueva le falta la columna LOCAL, son la única fuente que queda: sin esto, una computadora recién
      // instalada importa la hoja entera y termina con TODOS los clientes sin sucursal, y como la
      // planilla del mes se respalda en el cliente, la columna sale en blanco en todas las filas.
      if (clienteId !== null && sucursalTexto) {
        this.sentencias.completarSucursalDelCliente.run({ id: clienteId, sucursal_id: sucursalId, sucursal_texto: sucursalTexto })
      }
      // Y lo mismo con la cobertura, las vigencias y demás datos de la póliza (15.10.3): si la más
      // nueva los trae en blanco, la última planilla vieja que los tenga es la que los sabe.
      if (polizaId !== null) this.anotarRellenoDesdeMesViejo(p, fila, polizaId)
    }

    const cuota = fila.valor('cuota')
    const cuotaMonto = interpretarNumero(cuota)
    if (cuota && cuotaMonto === null) {
      if (esTextoDeCuotaConocido(cuota)) this.contar(resumen, 'cuotas_con_texto')
      else this.problema(p.titulo, fila.numero, fila.id, 'cuota no numérica', `"${cuota}" no es un importe ni un texto conocido (A/D, ---)`)
    }
    const diaTexto = fila.valor('dia_vencimiento')
    const dia = interpretarDiaDeVencimiento(diaTexto)
    if (diaTexto && dia === null) this.problema(p.titulo, fila.numero, fila.id, 'vencimiento ilegible', `"${diaTexto}" no tiene un día del mes`)
    const pagoTexto = fila.valor('pago')
    const pago = interpretarFechaDePeriodo(pagoTexto, p.periodo, this.anioActual)
    if (pago.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de pago inválida', pago.problema)

    this.sentencias.cuota.run({
      fila_id: fila.id,
      periodo: p.periodo ?? 'sin-periodo',
      pestana: p.titulo,
      poliza_id: polizaId,
      cliente_id: clienteId,
      cliente_nombre: oNulo(ident.nombre),
      documento: oNulo(ident.documento),
      compania: oNulo(ident.compania),
      numero_poliza: oNulo(ident.numero),
      patente: oNulo(ident.patente),
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      cuota: oNulo(cuota),
      cuota_monto: cuotaMonto,
      dia_vencimiento: oNulo(diaTexto),
      dia_vencimiento_numero: dia,
      aviso: oNulo(fila.valor('aviso')),
      aviso_enviado: interpretarAviso(fila.valor('aviso')),
      pago: oNulo(pagoTexto),
      pago_fecha: pago.iso,
      observaciones: oNulo(fila.valor('observaciones')),
      obs_pago: oNulo(fila.valor('obs_pago')),
      forma_pago: oNulo(fila.valor('forma_pago')),
      fecha_envio: oNulo(fila.valor('fecha_envio')),
      avisar_vto: oNulo(fila.valor('avisar_vto')),
      sin_subir: this.sinSubir.has(fila.id) ? 1 : 0,
      ahora: this.ahora,
    })
    this.contar(resumen, 'cuotas_mes')

    // El pliego pide una fila por póliza y mes: si la planilla repite la póliza, se avisa (no se frena).
    if (polizaId !== null) {
      const clave = `${polizaId}|${p.periodo ?? 'sin-periodo'}`
      const anterior = this.cuotasPorPolizaYPeriodo.get(clave)
      if (anterior !== undefined) {
        this.problema(p.titulo, fila.numero, fila.id, 'póliza repetida en el mes', `la misma póliza (${ident.compania} ${ident.numero || ident.patente}) ya tenía una cuota de ${p.periodo} en la fila ${anterior}; quedaron las dos`)
      } else {
        this.cuotasPorPolizaYPeriodo.set(clave, fila.numero)
      }
    }
  }

  /**
   * Si el cliente ya existía identificado sólo por nombre y esta fila trae documento, se le asigna el
   * documento (misma fila de la base) en vez de crear un duplicado. Devuelve la clave por nombre, que
   * es la que después arma el alias de la corrida.
   *
   * Lo usan las dos filas que son del cliente: la de la planilla más nueva y la de APP CLIENTES. En la
   * segunda no es un detalle (issue #116): un cliente sin fila en la planilla del mes —porque
   * su póliza se dio de baja, o porque nunca tuvo una— sólo sincroniza por APP CLIENTES, así que el DNI
   * que alguien le carga a la ficha llega a la otra computadora ÚNICAMENTE por ahí. Sin esto, la fila
   * creaba un cliente nuevo al lado del que ya estaba y los datos personales —la dirección, el teléfono,
   * el email— aterrizaban en esa copia: la ficha de siempre, la que tiene las pólizas, seguía en blanco.
   */
  private migrarClienteQuePasoATenerDocumento(p: PestanaTrabajo, fila: Fila, ident: Identidad, clave: string, resumen: ResumenPestana): string | null {
    const claveNombre = ident.nombreNormalizado ? `NOM:${ident.nombreNormalizado}` : null
    if (!ident.documentoValido || !claveNombre || this.clientesEnCorrida.has(clave)) return claveNombre

    const existentePorDocumento = this.sentencias.clientePorClave.get(clave) as { id: number } | undefined
    const porNombre = this.clientesEnCorrida.get(claveNombre)?.id ?? (this.sentencias.clientePorClave.get(claveNombre) as { id: number } | undefined)?.id
    if (existentePorDocumento || porNombre === undefined) return claveNombre

    const cambios = this.sentencias.migrarClaveCliente.run({ id: porNombre, clave, documento: oNulo(ident.documento), documento_normalizado: ident.documentoNormalizado, ahora: this.ahora }).changes
    if (cambios > 0) {
      this.contar(resumen, 'clientes_con_documento_nuevo')
      this.problema(p.titulo, fila.numero, fila.id, 'cliente que pasó a tener documento', `a "${ident.nombre}", que estaba sin DNI/CUIT, se le asignó ${ident.documento}; revisá que sea la misma persona`)
    } else {
      // El cliente con ese nombre ya tenía OTRO documento: son dos personas con el mismo nombre.
      this.problema(p.titulo, fila.numero, fila.id, 'homónimos con documentos distintos', `hay otro cliente llamado "${ident.nombre}" con un DNI/CUIT distinto del de esta fila (${ident.documento}); se los trata como dos personas`)
      this.clientesAmbiguosPorNombre.add(claveNombre)
    }
    return claveNombre
  }

  private guardarCliente(p: PestanaTrabajo, fila: Fila, ident: Identidad, sucursalId: number | null, sucursalTexto: string, resumen: ResumenPestana): number {
    const clave = this.claveCliente(ident, fila.id)
    if (!ident.documentoValido && !ident.documento) this.problema(p.titulo, fila.numero, fila.id, 'cliente sin documento', `"${ident.nombre || '(sin nombre)'}" no tiene DNI/CUIT; se identifica por nombre`)

    // La fila ya creó un cliente en otra corrida: si le corrigieron el DNI, se renombra ese registro.
    if (this.anclarPorFila(this.sentencias.anclaClientes, fila.id, clave)) this.contar(resumen, 'clientes_con_clave_corregida')

    const claveNombre = this.migrarClienteQuePasoATenerDocumento(p, fila, ident, clave, resumen)

    const datos = {
      clave,
      documento: oNulo(ident.documento),
      documento_normalizado: oNulo(ident.documentoNormalizado),
      nombre: ident.nombre,
      telefono: oNulo(fila.valor('telefono')),
      email: oNulo(fila.valor('email')),
      direccion: oNulo(fila.valor('direccion')),
      localidad: oNulo(fila.valor('localidad')),
      provincia: oNulo(fila.valor('provincia')),
      codigo_postal: oNulo(fila.valor('codigo_postal')),
      sucursal_id: sucursalId,
      sucursal_texto: oNulo(sucursalTexto),
      fecha_nacimiento: oNulo(fila.valor('fecha_nacimiento')),
      fila_id: fila.id,
      pestana_origen: p.titulo,
      ahora: this.ahora,
    }

    const visto = this.clientesEnCorrida.get(clave)
    if (!visto) {
      // `sin_subir` va sólo acá: `clienteCompletar` rellena huecos y nunca pisa nada, así que no
      // necesita el freno (y better-sqlite3 rechaza un parámetro con nombre que la sentencia no usa).
      const { id } = this.sentencias.clienteCompleto.get({ ...datos, sin_subir: this.sinSubir.has(fila.id) ? 1 : 0 }) as { id: number }
      const entrada = { id, nombre: ident.nombre, fila: fila.numero }
      this.clientesEnCorrida.set(clave, entrada)
      // Alias por nombre: las planillas viejas (o filas sin DNI) del mismo nombre enlazan con este cliente.
      // Si dos clientes con documentos distintos comparten el nombre, el alias se marca ambiguo.
      if (claveNombre) {
        const aliasPrevio = this.clientesEnCorrida.get(claveNombre)
        if (!aliasPrevio) this.clientesEnCorrida.set(claveNombre, entrada)
        else if (aliasPrevio.id !== id) this.clientesAmbiguosPorNombre.add(claveNombre)
      }
      this.contar(resumen, 'clientes')
      return id
    }

    // Misma clave en otra fila: se unifica (varias pólizas) y se completa lo que falte.
    this.sentencias.clienteCompletar.run({ ...datos, id: visto.id })
    if (!visto.nombre && ident.nombre) visto.nombre = ident.nombre
    const nombreVisto = normalizarTexto(visto.nombre)
    this.contar(resumen, 'clientes_unificados')
    if (clave.startsWith('NOM:')) {
      this.problema(p.titulo, fila.numero, fila.id, 'homónimos sin documento unificados', `"${ident.nombre}" aparece en las filas ${visto.fila} y ${fila.numero} sin DNI/CUIT; se trató como la misma persona`)
    } else if (nombreVisto && ident.nombreNormalizado && nombreVisto !== ident.nombreNormalizado) {
      this.problema(p.titulo, fila.numero, fila.id, 'DNI/CUIT repetido', `${ident.documento} está en la fila ${visto.fila} como "${visto.nombre}" y en la fila ${fila.numero} como "${ident.nombre}": son nombres distintos y se unificaron en el primero`)
    } else {
      this.problema(p.titulo, fila.numero, fila.id, 'DNI/CUIT repetido', `${ident.documento} aparece en las filas ${visto.fila} y ${fila.numero} ("${ident.nombre}"); se unificaron en un solo cliente con todas sus pólizas`)
    }
    return visto.id
  }

  private guardarVehiculo(p: PestanaTrabajo, fila: Fila, ident: Identidad, clienteId: number, anio: number | null, resumen: ResumenPestana): number | null {
    const marca = fila.valor('marca')
    const modelo = fila.valor('modelo')
    if (!ident.patenteNormalizada && !marca && !modelo) return this.riesgoSinVehiculo(fila, clienteId, resumen)
    const anioTexto = fila.valor('anio')

    if (ident.patenteNormalizada) {
      const duenio = this.patentesEnCorrida.get(ident.patenteNormalizada)
      if (duenio !== undefined && duenio !== fila.id) {
        this.problema(p.titulo, fila.numero, fila.id, 'patente repetida en la planilla', `la patente ${ident.patente} también está en otra fila de esta planilla; se trata como el mismo vehículo`)
      } else {
        this.patentesEnCorrida.set(ident.patenteNormalizada, fila.id)
      }
    }

    // Sin patente, el vehículo se identifica por cliente + marca + modelo (más motor o chasis si están,
    // para no fundir dos unidades iguales del mismo titular), estable de un mes al otro.
    const motor = fila.valor('motor')
    const chasis = fila.valor('chasis')
    const distintivo = normalizarTexto(chasis) || normalizarTexto(motor)
    const claveVehiculo = ident.patenteNormalizada
      ? `PAT:${ident.patenteNormalizada}`
      : `CLI:${clienteId}|${normalizarTexto(marca)}|${normalizarTexto(modelo)}${distintivo ? `|${distintivo}` : ''}`
    if (this.anclarPorFila(this.sentencias.anclaVehiculos, fila.id, claveVehiculo)) this.contar(resumen, 'vehiculos_con_clave_corregida')
    if (!ident.patenteNormalizada && !distintivo) {
      const yaVisto = this.vehiculosSinPatenteEnCorrida.get(claveVehiculo)
      if (yaVisto !== undefined && yaVisto !== fila.numero) {
        this.problema(p.titulo, fila.numero, fila.id, 'vehículos sin patente iguales', `"${marca} ${modelo}" del mismo cliente ya estaba en la fila ${yaVisto} sin patente ni motor/chasis: se toman como el mismo vehículo`)
      } else {
        this.vehiculosSinPatenteEnCorrida.set(claveVehiculo, fila.numero)
      }
    }
    const titularPrevio = this.sentencias.titularDeVehiculo.get(claveVehiculo) as { cliente_id: number | null } | undefined
    if (titularPrevio?.cliente_id != null && titularPrevio.cliente_id !== clienteId) {
      this.problema(p.titulo, fila.numero, fila.id, 'vehículo que cambió de titular', `la patente ${ident.patente} figuraba a nombre de otro cliente; ahora queda a nombre de "${ident.nombre}"`)
    }
    const { id } = this.sentencias.vehiculo.get({
      clave: claveVehiculo,
      patente: oNulo(ident.patente),
      patente_normalizada: oNulo(ident.patenteNormalizada),
      marca: oNulo(marca),
      modelo: oNulo(modelo),
      anio: oNulo(anioTexto),
      anio_numero: anio,
      motor: oNulo(motor),
      chasis: oNulo(chasis),
      tipo: oNulo(fila.valor('tipo_vehiculo')),
      uso: oNulo(fila.valor('uso')),
      color: oNulo(fila.valor('color')),
      suma_asegurada: oNulo(fila.valor('suma_asegurada')),
      cliente_id: clienteId,
      fila_id: fila.id,
      ahora: this.ahora,
    }) as { id: number }
    this.contar(resumen, 'vehiculos')
    return id
  }

  /**
   * Una fila sin patente, marca ni modelo no describe un vehículo. Pero puede ser una póliza de hogar,
   * de accidentes personales, de comercio o de «otros», cargada desde «Nueva póliza»: lo que la
   * distingue —la dirección de la casa, las personas cubiertas— la planilla no tiene dónde guardarlo.
   *
   * Si en esta computadora la póliza de esa fila ya tiene un riesgo que no es vehículo, se conserva
   * tal cual (antes la re-importación se lo borraba: `vehiculo_id` volvía NULL y la casa quedaba
   * huérfana). No se mira el TIPO de la fila para eso, porque no todas las planillas tienen esa
   * columna. Si no había ninguno —la fila la cargó otra computadora— y la planilla sí dice de qué tipo
   * es, se crea uno pelado con el tipo, para que la póliza al menos diga «Hogar» y no nada.
   */
  private riesgoSinVehiculo(fila: Fila, clienteId: number, resumen: ResumenPestana): number | null {
    const existente = this.sentencias.riesgoDeLaFila.get({ fila_id: fila.id, cliente_id: clienteId }) as
      | { vehiculo_id: number; tipo: string | null }
      | undefined
    if (existente && !esVehiculo(existente.tipo)) return existente.vehiculo_id

    const tipo = fila.valor('tipo_vehiculo')
    if (!tipo || esVehiculo(tipo)) return null

    const { id } = this.sentencias.vehiculo.get({
      clave: `RIESGO:${clienteId}|${normalizarTexto(tipo)}|FILA:${fila.id}`,
      patente: null,
      patente_normalizada: null,
      marca: null,
      modelo: null,
      anio: null,
      anio_numero: null,
      motor: null,
      chasis: null,
      tipo,
      uso: null,
      color: null,
      suma_asegurada: null,
      cliente_id: clienteId,
      fila_id: fila.id,
      ahora: this.ahora,
    }) as { id: number }
    this.contar(resumen, 'vehiculos')
    return id
  }

  /**
   * La clave de flota ('POL:<cía>|<número>|<patente>') cuando la fila comparte número con otra póliza del
   * mismo cliente y es de otro vehículo; si no, la clave de siempre. La decisión sale de lo que ya
   * guardó esta fila (su _ID): una póliza que ya es de flota lo sigue siendo aunque cambie el orden de
   * las filas en la hoja, y la que ya tiene la clave base la conserva.
   */
  private claveSiEsDeFlota(fila: Fila, claveBase: string, patenteNormalizada: string, clienteId: number, vehiculoId: number | null): string {
    const claveDeFlota = `${claveBase}|${patenteNormalizada}`
    const propia = this.sentencias.anclaPolizas.porFila.get(fila.id) as { id: number; clave: string } | undefined
    if (propia?.clave === claveDeFlota) return claveDeFlota
    if (propia?.clave === claveBase) return claveBase
    const duena = this.polizasEnCorrida.get(claveBase) ?? (this.sentencias.anclaPolizas.porClave.get(claveBase) as { id: number } | undefined)?.id
    if (duena === undefined || duena === propia?.id) return claveBase
    const datos = this.sentencias.polizaPorId.get(duena) as { cliente_id: number | null; vehiculo_id: number | null } | undefined
    const otroVehiculo = vehiculoId === null || datos?.vehiculo_id !== vehiculoId
    return datos?.cliente_id === clienteId && otroVehiculo ? claveDeFlota : claveBase
  }

  private guardarPoliza(p: PestanaTrabajo, fila: Fila, ident: Identidad, clienteId: number, vehiculoId: number | null, resumen: ResumenPestana): number {
    let clave: string
    if (ident.numeroValido) clave = `POL:${ident.companiaNormalizada}|${ident.numeroNormalizado}`
    else if (ident.documentoValido && ident.patenteNormalizada) clave = `DOCPAT:${ident.documentoNormalizado}|${ident.patenteNormalizada}`
    else if (ident.nombreNormalizado && ident.patenteNormalizada) clave = `NOMPAT:${ident.nombreNormalizado}|${ident.patenteNormalizada}`
    else {
      clave = `FILA:${fila.id}`
      this.problema(p.titulo, fila.numero, fila.id, 'póliza sin identificador', 'sin número de póliza ni patente: si en otra planilla cambia de fila no se la va a reconocer')
    }
    // Una flota: varios vehículos del mismo cliente con el MISMO número de póliza. Cada uno es su póliza,
    // con la clave de siempre más la patente; sin esto la segunda fila se fusionaba con la primera.
    if (ident.numeroValido && ident.patenteNormalizada) clave = this.claveSiEsDeFlota(fila, clave, ident.patenteNormalizada, clienteId, vehiculoId)
    const repetida = this.polizasEnCorrida.get(clave)
    if (repetida !== undefined) {
      // No se crea una segunda póliza activa: inflaría la cartera y el freno de seguridad. La fila queda
      // enganchada a la misma póliza y el informe avisa para que se revise en la hoja.
      this.problema(p.titulo, fila.numero, fila.id, 'póliza repetida en la planilla', `${ident.compania} ${ident.numero || ident.patente} aparece en más de una fila de esta planilla; las dos filas quedan en la misma póliza`)
      return repetida
    }
    // Las vigencias vienen como texto («27/4/2026»). La bandeja de renovaciones y el estado de la
    // póliza necesitan la fecha de verdad, así que se derivan acá igual que `cuota_monto` o `pago_fecha`:
    // sin reemplazar al texto original. Para la de HASTA se corre un año la ventana de años aceptados,
    // porque una vigencia que termina el año que viene es lo normal, no una fecha fuera de rango. Se
    // calculan ANTES de `anclarPolizaSinNumero` porque esa fusión necesita comparar esta vigencia contra
    // la de la candidata (ver el comentario de esa función).
    const { desdeTexto, hastaTexto, desdeIso, hastaIso } = this.vigenciasDeLaFila(p, fila)

    if (this.anclarPorFila(this.sentencias.anclaPolizas, fila.id, clave)) this.contar(resumen, 'polizas_con_clave_corregida')
    // La fila trae un número recién asignado: si nadie más tiene todavía esa clave, puede ser la
    // renovación (u otra alta) que se guardó sin él. Sólo cuando el número es el que decide la clave:
    // con DOCPAT/NOMPAT/FILA de por medio la coincidencia no viene de un número nuevo y no hay nada que
    // enganchar acá (ver `anclarPolizaSinNumero`).
    else if (ident.numeroValido) this.anclarPolizaSinNumero(p, fila, clienteId, vehiculoId, ident.companiaNormalizada, clave, desdeIso, hastaIso)

    const prima = fila.valor('prima')

    const { id } = this.sentencias.poliza.get({
      clave,
      fila_id: fila.id,
      cliente_id: clienteId,
      vehiculo_id: vehiculoId,
      compania: oNulo(ident.compania),
      numero: oNulo(ident.numero),
      numero_normalizado: oNulo(ident.numeroNormalizado),
      cobertura: oNulo(fila.valor('cobertura')),
      prima: oNulo(prima),
      prima_monto: interpretarNumero(prima),
      forma_pago: oNulo(fila.valor('forma_pago')),
      productor: oNulo(fila.valor('productor')),
      estado_texto: oNulo(fila.valor('estado')),
      vigencia_desde: oNulo(desdeTexto),
      vigencia_hasta: oNulo(hastaTexto),
      vigencia_desde_iso: desdeIso,
      vigencia_hasta_iso: hastaIso,
      alta: oNulo(fila.valor('alta')),
      avisar_vto: oNulo(fila.valor('avisar_vto')),
      observaciones: oNulo(fila.valor('observaciones')),
      periodo_origen: p.periodo ?? 'sin-periodo',
      pestana_origen: p.titulo,
      ahora: this.ahora,
    }) as { id: number }
    this.polizasEnCorrida.set(clave, id)
    this.indexarPoliza(id, ident.numeroNormalizado, ident.patenteNormalizada, ident.documentoValido ? ident.documentoNormalizado : '')
    this.contar(resumen, 'polizas')
    return id
  }

  /**
   * Las vigencias de la fila, como texto y como fecha. El año base es el del período de la planilla;
   * para la de HASTA se corre un año la ventana de años aceptados, porque una vigencia que termina el
   * año que viene es lo normal, no una fecha fuera de rango.
   */
  private vigenciasDeLaFila(p: PestanaTrabajo, fila: Fila): { desdeTexto: string; hastaTexto: string; desdeIso: string | null; hastaIso: string | null } {
    const anioBase = this.anioDelPeriodo(p.periodo) ?? p.anio ?? this.anioDelPeriodo(this.masNueva?.periodo ?? null)
    const desdeTexto = fila.valor('vigencia_desde')
    const hastaTexto = fila.valor('vigencia_hasta')
    return {
      desdeTexto,
      hastaTexto,
      desdeIso: interpretarFecha(desdeTexto, anioBase, this.anioActual).iso,
      hastaIso: interpretarFecha(hastaTexto, anioBase, this.anioActual + 1).iso,
    }
  }

  /**
   * Anota lo que una planilla vieja dice de una póliza de la cartera (ver `rellenosDesdeMesesViejos`).
   * Sólo lo que viene con valor: un campo en blanco acá no borra lo que anotó un mes anterior.
   */
  private anotarRellenoDesdeMesViejo(p: PestanaTrabajo, fila: Fila, polizaId: number): void {
    const { desdeTexto, hastaTexto, desdeIso, hastaIso } = this.vigenciasDeLaFila(p, fila)
    const prima = fila.valor('prima')
    const nuevo: RellenoDePoliza = {}
    const cobertura = fila.valor('cobertura')
    if (cobertura) nuevo.cobertura = cobertura
    if (desdeTexto) {
      nuevo.vigencia_desde = desdeTexto
      nuevo.vigencia_desde_iso = desdeIso
    }
    if (hastaTexto) {
      nuevo.vigencia_hasta = hastaTexto
      nuevo.vigencia_hasta_iso = hastaIso
    }
    if (prima) {
      nuevo.prima = prima
      nuevo.prima_monto = interpretarNumero(prima)
    }
    const productor = fila.valor('productor')
    if (productor) nuevo.productor = productor
    const avisarVto = fila.valor('avisar_vto')
    if (avisarVto) nuevo.avisar_vto = avisarVto
    if (Object.keys(nuevo).length === 0) return
    this.rellenosDesdeMesesViejos.set(polizaId, { ...this.rellenosDesdeMesesViejos.get(polizaId), ...nuevo })
  }

  /** Completa con lo anotado por las planillas viejas lo que la más nueva dejó en blanco. */
  private aplicarRellenosDesdeMesesViejos(): void {
    if (this.rellenosDesdeMesesViejos.size === 0) return
    let completadas = 0
    const corrida = this.db.transaction(() => {
      for (const [id, relleno] of this.rellenosDesdeMesesViejos) {
        const resultado = this.sentencias.completarPolizaDesdeMesViejo.run({
          id,
          cobertura: relleno.cobertura ?? null,
          vigencia_desde: relleno.vigencia_desde ?? null,
          vigencia_hasta: relleno.vigencia_hasta ?? null,
          vigencia_desde_iso: relleno.vigencia_desde_iso ?? null,
          vigencia_hasta_iso: relleno.vigencia_hasta_iso ?? null,
          prima: relleno.prima ?? null,
          prima_monto: relleno.prima_monto ?? null,
          productor: relleno.productor ?? null,
          avisar_vto: relleno.avisar_vto ?? null,
          ahora: this.ahora,
        })
        completadas += resultado.changes
      }
    })
    corrida()
    if (completadas > 0) {
      this.avisos.push(`${completadas} pólizas tenían la cobertura o las vigencias en blanco en «${this.masNueva?.titulo ?? 'la planilla más nueva'}» y se completaron con lo que decían las planillas anteriores.`)
    }
  }

  // ---------------------------------------------------------------------------
  // Otras pestañas
  // ---------------------------------------------------------------------------
  private guardarBaja(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    // Una baja que esta computadora está deshaciendo (su borrado todavía no viajó) no se vuelve a
    // guardar desde la hoja: la hoja va atrás de lo local, y el registro reaparecería hasta que el
    // borrado salga. Lo mismo si acaba de hacerla y todavía no la subió: ya está guardada entera.
    if (this.sinSubir.has(fila.id)) return
    const ident = this.identificar(p, fila)
    const mesTexto = fila.valor('mes')
    const anioMasNueva = this.anioDelPeriodo(this.masNueva?.periodo ?? null)
    let periodo = p.periodo ?? periodoDesdeTextoDeMes(mesTexto, this.periodoPorMes, p.anio ?? anioMasNueva)
    if (mesTexto && !periodo) this.problema(p.titulo, fila.numero, fila.id, 'mes ilegible', `"${mesTexto}" no se reconoce como mes`)
    const fechaTexto = fila.valor('fecha_baja')
    const fecha = interpretarFecha(fechaTexto, this.anioDelPeriodo(periodo) ?? p.anio ?? anioMasNueva, this.anioActual)
    if (fecha.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de baja inválida', fecha.problema)
    // Sin mes en el título ni en una columna, el período sale de la fecha de baja.
    if (!periodo && fecha.iso) periodo = fecha.iso.slice(0, 7)
    // El pliego pide las bajas «con motivo y mes»: si no hay forma de saber el mes, se informa.
    if (!periodo) this.problema(p.titulo, fila.numero, fila.id, 'baja sin mes', 'no se pudo determinar el mes de la baja (ni por el nombre de la pestaña, ni por una columna MES, ni por la fecha)')
    if (fila.tieneColumna('motivo') && !fila.valor('motivo')) {
      this.problema(p.titulo, fila.numero, fila.id, 'baja sin motivo', 'la fila no dice por qué se dio de baja')
    }
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)

    const polizaId = this.buscarPoliza(ident)
    this.sentencias.baja.run({
      fila_id: fila.id,
      pestana: p.titulo,
      periodo,
      mes_texto: oNulo(mesTexto),
      poliza_id: polizaId,
      cliente_id: this.buscarCliente(ident),
      cliente_nombre: oNulo(ident.nombre),
      documento: oNulo(ident.documento),
      compania: oNulo(ident.compania),
      numero_poliza: oNulo(ident.numero),
      patente: oNulo(ident.patente),
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      motivo: oNulo(fila.valor('motivo')),
      fecha_baja: oNulo(fechaTexto),
      fecha_baja_iso: fecha.iso,
      observaciones: oNulo(fila.valor('observaciones')),
      // Una baja hecha en la aplicación (en cualquier computadora) nombra a su cuota en el _ID.
      cuota_fila_id: cuotaDelMesDeLaBaja(this.db, fila.id, periodo),
      ahora: this.ahora,
    })
    // La cuota que esta baja nombra sale de la planilla también acá, aunque su fila todavía esté en la
    // hoja: es lo que hace que la baja hecha en otra sucursal no se pueda volver a hacer desde ésta.
    alLlegarUnaBaja(this.db, fila.id, periodo, this.sinSubir)
    this.contar(resumen, 'bajas')
    if (polizaId === null) this.contar(resumen, 'bajas_sin_poliza_conocida')
  }

  /** Una fila donde ninguna columna reconocida tiene datos no se guarda como registro vacío. */
  private sinDatosUtiles(p: PestanaTrabajo, fila: Fila): boolean {
    if (!fila.sinCamposMapeados()) return false
    // Si la pestaña entera quedó sin encabezados ya está informada una vez: no hace falta repetirlo por fila.
    if (!fila.sinMapeo()) {
      this.problema(p.titulo, fila.numero, fila.id, 'fila sin campos reconocidos', 'ninguna columna con encabezado reconocido tiene datos; la fila queda sólo en los datos crudos')
    }
    return true
  }

  private guardarRiesgoVario(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    // Con una corrección local esperando subir, la hoja va atrás de esta computadora (ver guardarSiniestro).
    if (this.sinSubir.has(fila.id)) return
    const ident = this.identificar(p, fila)
    const cuota = fila.valor('cuota')
    const cuotaMonto = interpretarNumero(cuota)
    if (cuota && cuotaMonto === null && !esTextoDeCuotaConocido(cuota)) this.problema(p.titulo, fila.numero, fila.id, 'cuota no numérica', `"${cuota}" no es un importe ni un texto conocido (A/D, ---)`)
    const clienteId = this.buscarCliente(ident)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    const emisionTexto = fila.valor('emision')
    const emision = interpretarFecha(emisionTexto, null, this.anioActual)
    if (emision.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de emisión inválida', emision.problema)
    this.sentencias.riesgo.run({
      fila_id: fila.id,
      pestana: p.titulo,
      cliente_id: clienteId,
      cliente_nombre: oNulo(ident.nombre),
      documento: oNulo(ident.documento),
      telefono: oNulo(fila.valor('telefono')),
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      emision: oNulo(emisionTexto),
      emision_iso: emision.iso,
      tipo_riesgo: oNulo(fila.valor('tipo_riesgo')),
      descripcion: oNulo(fila.valor('descripcion')),
      compania: oNulo(ident.compania),
      numero_poliza: oNulo(ident.numero),
      patente: oNulo(ident.patente),
      prima: oNulo(fila.valor('prima')),
      cuota: oNulo(cuota),
      cuota_monto: cuotaMonto,
      dia_vencimiento: oNulo(fila.valor('dia_vencimiento')),
      aviso: oNulo(fila.valor('aviso')),
      pago: oNulo(fila.valor('pago')),
      vigencia_desde: oNulo(fila.valor('vigencia_desde')),
      vigencia_hasta: oNulo(fila.valor('vigencia_hasta')),
      forma_pago: oNulo(fila.valor('forma_pago')),
      observaciones: oNulo(fila.valor('observaciones')),
      ahora: this.ahora,
    })
    this.contar(resumen, 'riesgos_varios')
    if (clienteId === null) this.contar(resumen, 'riesgos_sin_cliente_en_cartera')
  }

  /**
   * La fila propia de un cliente en APP CLIENTES (15.4): a diferencia de RIESGOS_VARIOS o SINIESTROS
   * —que sólo REFERENCIAN a un cliente que ya existe—, esta fila es la ficha misma. Por eso, si no
   * hay un cliente con esa clave todavía, ACÁ SÍ se crea uno: es exactamente el caso que esta pestaña
   * viene a resolver, un cliente que en esta computadora todavía no tiene ninguna póliza.
   */
  private guardarFilaDeCliente(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    const ident = this.identificar(p, fila)
    const clave = this.claveCliente(ident, fila.id)

    // Si el DNI o el nombre cambiaron desde la última vez que esta fila creó o encontró un cliente, la
    // clave calculada ya no es la del registro que esta fila es dueña: sin anclar por `fila_id_app_clientes`
    // (igual que `guardarCliente` ancla por `fila_id`), el upsert de más abajo no lo encontraría por la
    // clave nueva y crearía un cliente duplicado al lado. `sin_subir` no importa acá —el ancla no toca
    // ningún dato del cliente, sólo su clave— así que corre siempre, con la corrección la haya hecho
    // esta computadora o cualquier otra.
    if (this.anclarPorFila(this.sentencias.anclaClientesPorAppClientes, fila.id, clave)) this.contar(resumen, 'clientes_con_clave_corregida')

    // Y si el DNI se lo cargaron a un cliente que esta computadora conoce sólo por su nombre —y que no
    // tiene fila en la planilla del mes, que es de dónde vendría si no—, la fila es del que ya está: se
    // le asigna el documento en vez de dejar que el upsert de abajo cree otro al lado.
    this.migrarClienteQuePasoATenerDocumento(p, fila, ident, clave, resumen)

    const sucursalTexto = this.sucursalDeLaFila(fila)
    const sucursalId = this.resolverSucursal(p, fila, sucursalTexto)
    this.sentencias.clienteDesdeAppClientes.get({
      clave,
      fila_id: fila.id,
      documento: oNulo(ident.documento),
      documento_normalizado: oNulo(ident.documentoNormalizado),
      nombre: ident.nombre,
      telefono: oNulo(fila.valor('telefono')),
      email: oNulo(fila.valor('email')),
      direccion: oNulo(fila.valor('direccion')),
      localidad: oNulo(fila.valor('localidad')),
      provincia: oNulo(fila.valor('provincia')),
      codigo_postal: oNulo(fila.valor('codigo_postal')),
      sucursal_id: sucursalId,
      sucursal_texto: oNulo(sucursalTexto),
      fecha_nacimiento: oNulo(fila.valor('fecha_nacimiento')),
      sin_subir: this.sinSubir.has(fila.id) ? 1 : 0,
      ahora: this.ahora,
    })
    this.contar(resumen, 'clientes')
  }

  private guardarSiniestro(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    // Un siniestro que esta computadora acaba de corregir y todavía no subió no se vuelve a leer de la
    // hoja: le devolvería el valor viejo, y la corrección quedaría sólo en la hoja después de subir
    // (la bajada no la trae de vuelta porque la huella ya coincide). Mismo criterio que las tareas.
    if (this.sinSubir.has(fila.id)) return
    const ident = this.identificar(p, fila)
    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    if (fecha.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de siniestro inválida', fecha.problema)
    const cargaTexto = fila.valor('fecha_carga')
    const carga = interpretarFecha(cargaTexto, null, this.anioActual)
    if (carga.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de carga inválida', carga.problema)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    const polizaId = this.buscarPoliza(ident)
    let clienteId = this.buscarCliente(ident)
    // 12.7: si la fila no trae con qué reconocer al cliente (la pestaña no tenía columna de nombre ni
    // de documento) pero la póliza sí se reconoció por número o patente, el asegurado es el titular
    // de esa póliza. Antes el siniestro entraba sin cliente y el listado lo mostraba sin asegurado.
    if (clienteId === null && polizaId !== null) {
      clienteId = (this.sentencias.clienteDeLaPoliza.get(polizaId) as { cliente_id: number | null } | undefined)?.cliente_id ?? null
    }
    const titular =
      clienteId !== null && (!ident.nombre || !ident.documento)
        ? (this.sentencias.clientePorId.get(clienteId) as { id: number; nombre: string; documento: string | null } | undefined)
        : undefined
    this.sentencias.siniestro.run({
      fila_id: fila.id,
      pestana: p.titulo,
      cliente_id: clienteId,
      poliza_id: polizaId,
      fecha: oNulo(fechaTexto),
      fecha_iso: fecha.iso,
      fecha_carga: oNulo(cargaTexto),
      fecha_carga_iso: carga.iso,
      cliente_nombre: oNulo(ident.nombre) ?? titular?.nombre ?? null,
      documento: oNulo(ident.documento) ?? titular?.documento ?? null,
      patente: oNulo(ident.patente),
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      compania: oNulo(ident.compania),
      numero_poliza: oNulo(ident.numero),
      cobertura: oNulo(fila.valor('cobertura')),
      numero_siniestro: oNulo(fila.valor('numero_siniestro')),
      descripcion: oNulo(fila.valor('descripcion')),
      estado: oNulo(fila.valor('estado')),
      importe: oNulo(fila.valor('importe')),
      observaciones: oNulo(fila.valor('observaciones')),
      abogado: oNulo(fila.valor('abogado')),
      tercero_compania: oNulo(fila.valor('tercero_compania')),
      tercero_telefono: oNulo(fila.valor('tercero_telefono')),
      tercero_patente: oNulo(fila.valor('tercero_patente')),
      tercero_lesionados: oNulo(fila.valor('tercero_lesionados')),
      tercero_lesionados_detalle: oNulo(fila.valor('tercero_lesionados_detalle')),
      // Qué columnas tiene realmente esta pestaña: las que no están no pisan lo que ya hay guardado.
      hay_columna_fecha: fila.tieneColumna('fecha') ? 1 : 0,
      hay_columna_fecha_carga: fila.tieneColumna('fecha_carga') ? 1 : 0,
      hay_columna_nombre: fila.tieneColumna('nombre') ? 1 : 0,
      hay_columna_documento: fila.tieneColumna('documento') ? 1 : 0,
      hay_columna_patente: fila.tieneColumna('patente') ? 1 : 0,
      hay_columna_compania: fila.tieneColumna('compania') ? 1 : 0,
      hay_columna_numero_poliza: fila.tieneColumna('numero_poliza') ? 1 : 0,
      hay_columna_cobertura: fila.tieneColumna('cobertura') ? 1 : 0,
      hay_columna_numero_siniestro: fila.tieneColumna('numero_siniestro') ? 1 : 0,
      hay_columna_descripcion: fila.tieneColumna('descripcion') ? 1 : 0,
      hay_columna_estado: fila.tieneColumna('estado') ? 1 : 0,
      hay_columna_importe: fila.tieneColumna('importe') ? 1 : 0,
      hay_columna_observaciones: fila.tieneColumna('observaciones') ? 1 : 0,
      hay_columna_abogado: fila.tieneColumna('abogado') ? 1 : 0,
      hay_columna_tercero_compania: fila.tieneColumna('tercero_compania') ? 1 : 0,
      hay_columna_tercero_telefono: fila.tieneColumna('tercero_telefono') ? 1 : 0,
      hay_columna_tercero_patente: fila.tieneColumna('tercero_patente') ? 1 : 0,
      hay_columna_tercero_lesionados: fila.tieneColumna('tercero_lesionados') ? 1 : 0,
      hay_columna_tercero_lesionados_detalle: fila.tieneColumna('tercero_lesionados_detalle') ? 1 : 0,
      ahora: this.ahora,
    })
    this.contar(resumen, 'siniestros')
    if (clienteId === null) this.contar(resumen, 'siniestros_sin_cliente_en_cartera')
  }

  /**
   * AMP: las ampliaciones pendientes. La fila trae el cliente y, si la patente está en la cartera, se
   * engancha con su póliza para poder abrirla desde la lista. La «fecha de vto» de esta pestaña es una
   * fecha entera (no un día del mes como en la planilla), así que se interpreta como tal.
   */
  private guardarAmp(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    if (this.sinSubir.has(fila.id)) return
    const ident = this.identificar(p, fila)
    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    if (fecha.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de AMP inválida', fecha.problema)
    const vencimientoTexto = fila.valor('dia_vencimiento')
    const vencimiento = interpretarFecha(vencimientoTexto, null, this.anioActual)
    if (vencimiento.problema) this.problema(p.titulo, fila.numero, fila.id, 'vencimiento de AMP inválido', vencimiento.problema)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    this.sentencias.amp.run({
      fila_id: fila.id,
      pestana: p.titulo,
      cliente_id: this.buscarCliente(ident),
      poliza_id: this.buscarPoliza(ident),
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      fecha: oNulo(fechaTexto),
      fecha_iso: fecha.iso,
      cliente_nombre: oNulo(ident.nombre),
      documento: oNulo(ident.documento),
      telefono: oNulo(fila.valor('telefono')),
      forma_pago: oNulo(fila.valor('forma_pago')),
      patente: oNulo(ident.patente),
      marca: oNulo(fila.valor('marca')),
      modelo: oNulo(fila.valor('modelo')),
      compania: oNulo(ident.compania),
      numero_poliza: oNulo(ident.numero),
      detalle: oNulo(fila.valor('descripcion')),
      vencimiento: oNulo(vencimientoTexto),
      vencimiento_iso: vencimiento.iso,
      observaciones: oNulo(fila.valor('observaciones')),
      resuelto: interpretarAviso(fila.valor('resuelto')) === 1 ? 1 : 0,
      hay_columna_resuelto: fila.tieneColumna('resuelto') ? 1 : 0,
      ahora: this.ahora,
    })
    this.contar(resumen, 'amp')
  }

  private guardarPago(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    const ident = this.identificar(p, fila)
    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    if (fecha.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de pago inválida', fecha.problema)
    const importe = fila.valor('importe')
    const importeMonto = interpretarNumero(importe)
    if (importe && importeMonto === null) this.problema(p.titulo, fila.numero, fila.id, 'importe no numérico', `"${importe}" no es un importe`)
    const mesTexto = fila.valor('mes')
    const periodo = periodoDesdeTextoDeMes(mesTexto, this.periodoPorMes, fecha.iso ? Number(fecha.iso.slice(0, 4)) : this.anioDelPeriodo(this.masNueva?.periodo ?? null)) ?? (fecha.iso ? fecha.iso.slice(0, 7) : null)
    if (mesTexto && !periodo) this.problema(p.titulo, fila.numero, fila.id, 'mes ilegible', `"${mesTexto}" no se reconoce como mes`)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    this.sentencias.pago.run({
      fila_id: fila.id,
      pestana: p.titulo,
      cliente_id: this.buscarCliente(ident),
      poliza_id: this.buscarPoliza(ident),
      fecha: oNulo(fechaTexto),
      fecha_iso: fecha.iso,
      cliente_nombre: oNulo(ident.nombre),
      documento: oNulo(ident.documento),
      compania: oNulo(ident.compania),
      numero_poliza: oNulo(ident.numero),
      patente: oNulo(ident.patente),
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      importe: oNulo(importe),
      importe_monto: importeMonto,
      medio: oNulo(fila.valor('medio_pago')),
      periodo_texto: oNulo(mesTexto),
      periodo,
      observaciones: oNulo(fila.valor('observaciones')),
      // El RESULTADO de la rendición se guarda tal cual está en la hoja; la pantalla lo normaliza.
      resultado: oNulo(fila.valor('resultado')),
      hay_columna_resultado: fila.tieneColumna('resultado') ? 1 : 0,
      // «COBRADO POR» sólo lo trae APP PAGOS: es el nombre de quien cobró en la otra computadora.
      usuario_nombre: oNulo(fila.valor('usuario')),
      // «COBRO» también: PAGO, o IMPUTADO cuando la agencia le pagó a la compañía y falta cobrarle al cliente.
      estado_cobro: normalizarEstadoDeCobro(fila.valor('cobro')),
      hay_columna_cobro: fila.tieneColumna('cobro') ? 1 : 0,
      cuota_fila_id: cuotaDelPago(fila.id),
      ahora: this.ahora,
    })
    this.contar(resumen, 'pagos')
  }

  /**
   * Un renglón de la caja chica de un mostrador: con cuánto cambio abrió el día, un gasto, la plata
   * que bajó a la caja fuerte o lo que se contó al cerrar (pestaña APP CAJA).
   *
   * Es la vuelta del viaje: lo carga quien está en el mostrador, sube a la pestaña y de ahí baja a las
   * otras computadoras, que es cómo dos personas de la misma sucursal ven el mismo arqueo. Lo COBRADO
   * no está acá —viaja por APP PAGOS, como siempre— así que la cuenta se rehace sola de este lado.
   *
   * Una fila sin TIPO reconocido o sin importe no es un renglón de caja: se saltea sin romper nada,
   * que es lo mismo que hace el importador con una fila a medio escribir de cualquier otra pestaña.
   */
  private guardarMovimientoDeCaja(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    // Un renglón que esta computadora acaba de cargar y todavía no subió no se vuelve a leer de la
    // hoja: allá está el valor viejo y le pisaría el nuevo. Mismo criterio que las tareas y las bajas.
    if (this.sinSubir.has(fila.id)) return
    const tipo = tipoDeMovimientoDesdeTexto(fila.valor('tipo_registro'))
    if (!tipo) return
    const importe = interpretarNumero(fila.valor('importe'))
    if (importe === null) return
    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    if (fecha.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de caja inválida', fecha.problema)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    try {
      this.sentencias.movimientoDeCaja.run({
        fila_id: fila.id,
        pestana: p.titulo,
        fecha_iso: fecha.iso ?? (limpiar(fechaTexto) || this.ahora.slice(0, 10)),
        sucursal: sucursalCanonica(sucursalTexto) ?? limpiar(sucursalTexto),
        tipo,
        detalle: oNulo(fila.valor('detalle')),
        importe,
        usuario_nombre: oNulo(fila.valor('usuario')),
        ahora: this.ahora,
      })
    } catch (error) {
      // La apertura y el cierre son uno por día y mostrador. Dos filas que digan ser el mismo —una
      // escrita a mano en la pestaña, con su propio _ID— chocan contra ese índice: se informa cuál es
      // y se sigue, en vez de cortar la importación entera por un renglón repetido.
      const motivo = error instanceof Error ? error.message : String(error)
      if (!/UNIQUE constraint/i.test(motivo)) throw error
      this.problema(p.titulo, fila.numero, fila.id, 'renglón de caja repetido', `ya hay ${tipo} de ese día en ese mostrador: se conserva el que estaba`)
      return
    }
    this.contar(resumen, 'caja_movimientos')
  }

  /**
   * Un aviso de rechazo del débito, tal como lo escribió la computadora que avisó. Es la vuelta del
   * viaje: el aviso se carga en una sucursal, sube a «APP RECHAZOS» y desde ahí baja acá, que es cómo
   * llega a la computadora de la sucursal avisada.
   *
   * El ESTADO se guarda normalizado a los tres que la aplicación entiende. Uno escrito a mano en la
   * hoja que no sea ninguno de ellos se toma como PENDIENTE: es lo prudente, porque de los tres es el
   * único que sigue a la vista.
   */
  private guardarRechazo(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    const ident = this.identificar(p, fila)
    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    if (fecha.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de aviso inválida', fecha.problema)
    const mesTexto = fila.valor('mes')
    const periodo =
      periodoDesdeTextoDeMes(mesTexto, this.periodoPorMes, this.anioDelPeriodo(this.masNueva?.periodo ?? null)) ??
      (/^\d{4}-\d{2}$/.test(mesTexto) ? mesTexto : null)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    const estado = normalizarTexto(fila.valor('estado'))
    this.sentencias.rechazo.run({
      fila_id: fila.id,
      pestana: p.titulo,
      poliza_id: this.buscarPoliza(ident),
      cliente_id: this.buscarCliente(ident),
      cliente_nombre: oNulo(ident.nombre),
      documento: oNulo(ident.documento),
      telefono: oNulo(fila.valor('telefono')),
      compania: oNulo(ident.compania),
      numero_poliza: oNulo(ident.numero),
      patente: oNulo(ident.patente),
      forma_pago: oNulo(fila.valor('forma_pago')),
      cuota: oNulo(fila.valor('cuota')),
      periodo,
      sucursal_texto: oNulo(sucursalTexto),
      motivo: oNulo(fila.valor('motivo')),
      nota: oNulo(fila.valor('observaciones')),
      estado: estado === 'RESUELTO' ? 'RESUELTO' : estado === 'VISTO' ? 'VISTO' : 'PENDIENTE',
      fecha: fecha.iso ?? (limpiar(fechaTexto) || this.ahora.slice(0, 10)),
      avisado_por: oNulo(fila.valor('usuario')),
      ahora: this.ahora,
    })
    this.contar(resumen, 'rechazos_debito')
  }

  /**
   * Una tarea de la pestaña APP TAREAS.
   *
   * Es lo que hace que una tarea asignada en Lanús aparezca en Dock Sud: la bajada de todos los días
   * (y el carril rápido de 30 segundos) ve una fila con un _ID que esta computadora no conoce y pide la
   * importación, y esta importación es la que crea la tarea local. Las que ya conocemos las mantiene al
   * día la bajada campo por campo (`DESTINOS.APP_TAREAS` en `sincronizacion/bajada.ts`).
   *
   * En la hoja el responsable va por NOMBRE, que es lo que se lee; acá se busca a qué usuario activo
   * corresponde, porque la campana y «las mías» trabajan con el id. Con ninguno o con dos que se llamen
   * igual la tarea queda con el nombre a la vista y sin dueño: mejor sin dueño que del equivocado.
   */
  private guardarTarea(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    // Una tarea que esta computadora acaba de tocar y todavía no subió no se vuelve a leer de la hoja:
    // la hoja va atrás de lo local y le devolvería el estado viejo. Queda para la próxima vuelta, con su
    // entrada de la cola ya viajada. Es el mismo criterio que con las bajas.
    if (this.sinSubir.has(fila.id)) return
    const titulo = limpiar(fila.valor('titulo'))
    // Sin título no es una tarea: no hay nada que mostrar en el listado ni con qué reconocerla.
    if (!titulo) return

    const responsableNombre = limpiar(fila.valor('responsable'))
    const responsables = responsableNombre
      ? (this.db.prepare('SELECT id FROM usuarios WHERE activo = 1 AND nombre = ?').all(responsableNombre) as Array<{ id: number }>)
      : []

    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    if (fecha.problema) this.problema(p.titulo, fila.numero, fila.id, 'fecha de tarea inválida', fecha.problema)
    const vence = interpretarFecha(fila.valor('vence'), null, this.anioActual)
    if (vence.problema) this.problema(p.titulo, fila.numero, fila.id, 'vencimiento de tarea inválido', vence.problema)

    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    // 12.7: de qué ficha cuelga. La clave viaja en la fila; los id son los de esta computadora.
    const clave = limpiar(fila.valor('vinculo_clave'))
    const vinculo = clave ? resolverVinculoDeTarea(this.db, clave) : null
    if (clave && !vinculo) this.contar(resumen, 'tareas_sin_ficha')

    this.sentencias.tarea.run({
      fila_id: fila.id,
      pestana: p.titulo,
      titulo,
      detalle: oNulo(fila.valor('descripcion')),
      responsable_id: responsables.length === 1 ? (responsables[0]?.id ?? null) : null,
      responsable_nombre: oNulo(responsableNombre),
      sucursal_texto: oNulo(sucursalTexto),
      vence_el: vence.iso,
      prioridad: prioridadDeTareaDesdeTexto(fila.valor('prioridad')),
      estado: estadoDeTareaDesdeTexto(fila.valor('estado')),
      // `creado_por` es NOT NULL y en la hoja puede venir vacío (una fila escrita a mano).
      creado_por: limpiar(fila.valor('usuario')) || 'Sincronización',
      creado_en: fecha.iso ?? (limpiar(fechaTexto) || this.ahora.slice(0, 10)),
      ahora: this.ahora,
      vinculo_clave: oNulo(clave),
      siniestro_id: vinculo?.siniestro_id ?? null,
      renovacion_id: vinculo?.renovacion_id ?? null,
      presupuesto_id: vinculo?.presupuesto_id ?? null,
      lead_id: vinculo?.lead_id ?? null,
      poliza_id: vinculo?.poliza_id ?? null,
      cliente_id: vinculo?.cliente_id ?? null,
    })
    this.contar(resumen, 'tareas')
  }

  /**
   * Una consulta (lead) de la pestaña APP LEADS (12.7). Hasta la 12.6 la pestaña se leía sólo a los
   * datos crudos: un lead cargado en Lanús no existía en Dock Sud. Las notas viajan aparte, por APP
   * COMENTARIOS; la columna NOTAS de la pestaña es el resumen para mirar desde Google.
   */
  private guardarLead(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    if (this.sinSubir.has(fila.id)) return
    const nombre = limpiar(fila.valor('nombre'))
    if (!nombre) return
    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    const sucursalId = this.resolverSucursal(p, fila, sucursalTexto)
    const documento = limpiar(fila.valor('documento'))
    this.sentencias.lead.run({
      fila_id: fila.id,
      pestana: p.titulo,
      nombre: nombre.slice(0, 160),
      telefono: oNulo(fila.valor('telefono')),
      documento: oNulo(documento),
      documento_normalizado: normalizarDocumento(documento) || null,
      sucursal_id: sucursalId,
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      interes: oNulo(fila.valor('interes')),
      tipo_vehiculo: oNulo(fila.valor('tipo_vehiculo')),
      origen: origenDeLeadDesdeTexto(fila.valor('origen')),
      estado: estadoDeLeadDesdeTexto(fila.valor('estado')),
      usuario_nombre: oNulo(fila.valor('usuario')),
      creado_en: fecha.iso ?? (limpiar(fechaTexto) || this.ahora.slice(0, 10)),
      ahora: this.ahora,
    })
    this.contar(resumen, 'leads')
  }

  /**
   * Un presupuesto de APP PRESUPUESTOS (12.7). Las opciones vienen enteras en OPCIONES JSON; si la
   * fila es de antes, se rearman como se pueda del texto legible. La versión más alta de cada número
   * es la vigente, como cuando se crea acá.
   */
  private guardarPresupuesto(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    if (this.sinSubir.has(fila.id)) return
    const numero = limpiar(fila.valor('numero_presupuesto'))
    if (!numero) return
    const version = Number.parseInt(limpiar(fila.valor('version')), 10)
    const ident = this.identificar(p, fila)
    const fechaTexto = fila.valor('fecha')
    const fecha = interpretarFecha(fechaTexto, null, this.anioActual)
    const sucursalTexto = this.sucursalDeLaFila(fila)
    this.resolverSucursal(p, fila, sucursalTexto)
    const clave = limpiar(fila.valor('vinculo_clave'))
    const vinculo = clave ? resolverVinculoDeTarea(this.db, clave) : null
    this.sentencias.presupuesto.run({
      fila_id: fila.id,
      pestana: p.titulo,
      numero: numero.slice(0, 40),
      version: Number.isFinite(version) && version > 0 ? version : 1,
      lead_id: vinculo?.lead_id ?? null,
      cliente_id: this.buscarCliente(ident),
      cliente_nombre: ident.nombre || 'Sin nombre',
      telefono: oNulo(fila.valor('telefono')),
      documento: oNulo(ident.documento),
      sucursal_texto: oNulo(sucursalTexto),
      sucursal_mapeada: fila.tieneColumna('sucursal') ? 1 : 0,
      patente: oNulo(ident.patente),
      marca: oNulo(fila.valor('marca')),
      modelo: oNulo(fila.valor('modelo')),
      anio: oNulo(fila.valor('anio')),
      tipo_vehiculo: oNulo(fila.valor('tipo_vehiculo')),
      hay_columna_tipo_vehiculo: fila.tieneColumna('tipo_vehiculo') ? 1 : 0,
      observaciones: oNulo(fila.valor('observaciones')),
      estado: estadoDePresupuestoDesdeTexto(fila.valor('estado')),
      usuario_nombre: oNulo(fila.valor('usuario')),
      vinculo_clave: oNulo(clave),
      creado_en: fecha.iso ?? (limpiar(fechaTexto) || this.ahora.slice(0, 10)),
      ahora: this.ahora,
    })
    this.sentencias.vigenciaDePresupuestos.run({ numero: numero.slice(0, 40) })
    const presupuesto = this.db.prepare('SELECT id FROM presupuestos WHERE fila_id = ?').get(fila.id) as { id: number } | undefined
    if (presupuesto) {
      const companias = (this.db.prepare('SELECT DISTINCT compania FROM polizas WHERE compania IS NOT NULL').all() as Array<{ compania: string }>).map((c) => c.compania)
      const opciones = opcionesDesdeLaHoja(fila.valor('opciones_json'), fila.valor('opciones'), companias)
      if (opciones.length > 0 || fila.tieneColumna('opciones_json')) guardarOpcionesDePresupuesto(this.db, presupuesto.id, opciones)
    }
    this.contar(resumen, 'presupuestos')
  }

  /**
   * Una fila de APP ADJUNTOS o APP COMENTARIOS (12.6): la ficha de un archivo o un comentario que
   * escribió otra computadora. Lo que sabe hacer con ella está en sincronizacion/anexos.ts, que es
   * lo mismo que usa la bajada de todos los días; acá sólo se le acerca la fila. Si la ficha madre
   * todavía no está (la póliza que la importación procesa en otra pestaña), queda para la próxima.
   */
  private guardarAnexo(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    if (this.sinSubir.has(fila.id)) return
    if (p.tipo !== 'APP_ADJUNTOS' && p.tipo !== 'APP_COMENTARIOS') return
    const resultado = guardarAnexoDeLaHoja(p.tipo, { filaId: fila.id, pestana: p.titulo, valor: (campo) => fila.valor(campo) }, this.db)
    if (resultado === 'guardado') this.contar(resumen, p.tipo === 'APP_ADJUNTOS' ? 'adjuntos' : 'comentarios')
    else if (resultado === 'sin-padre') this.contar(resumen, 'anexos_sin_ficha')
  }

  private guardarReglaCobertura(p: PestanaTrabajo, fila: Fila, resumen: ResumenPestana): void {
    if (this.sinDatosUtiles(p, fila)) return
    if (this.sinSubir.has(fila.id)) return
    this.sentencias.regla.run({
      fila_id: fila.id,
      pestana: p.titulo,
      compania: oNulo(fila.valor('compania')),
      cobertura: oNulo(fila.valor('cobertura')),
      incluye: oNulo(fila.valor('incluye')),
      franquicia: oNulo(fila.valor('franquicia')),
      detalle: oNulo(fila.valor('detalle')),
      observaciones: oNulo(fila.valor('observaciones')),
      ahora: this.ahora,
    })
    this.contar(resumen, 'reglas_cobertura')
  }

  // ---------------------------------------------------------------------------
  // Cierre
  // ---------------------------------------------------------------------------
  private consolidar(): void {
    const resumenMasNueva = this.masNueva ? this.resumenes.find((r) => r.titulo === this.masNueva!.titulo) : undefined
    if (this.periodosIncoherentes) return
    if (this.hojaSoloLectura) {
      this.avisos.push('No se pudo escribir en la hoja: no se tocó el estado activo/inactivo de las pólizas.')
      return
    }
    if (resumenMasNueva?.estado === 'lista') {
      const polizasNuevas = resumenMasNueva.registros.polizas ?? 0
      // Referencia: lo que había activo antes o, en la primera corrida, las filas del mes anterior.
      const referencia = Math.max(this.polizasActivasAntes, this.filasDeLaMensualAnterior)
      if (this.filasDeLaMasNueva > 0 && polizasNuevas < this.filasDeLaMasNueva * 0.5) {
        this.avisos.push(`De las ${this.filasDeLaMasNueva} filas con datos de «${this.masNueva!.titulo}» sólo ${polizasNuevas} se pudieron leer como póliza: revisá el informe antes de dar por buena la cartera.`)
      }
      if (polizasNuevas === 0) {
        this.avisos.push(`La planilla más nueva «${this.masNueva!.titulo}» no generó ninguna póliza: por seguridad no se tocó el estado activo/inactivo de la cartera.`)
      } else if (referencia > 0 && polizasNuevas < referencia * 0.5) {
        // Freno de seguridad: una planilla a medio cargar no puede dejar la cartera sin pólizas vigentes.
        this.avisos.push(
          `La planilla más nueva «${this.masNueva!.titulo}» tiene ${polizasNuevas} pólizas y la referencia anterior era de ${referencia} (menos de la mitad): parece estar a medio cargar, así que por seguridad NO se inactivó ninguna póliza. Si la planilla está completa y es correcta, volvé a correr la importación cuando termines de cargarla.`,
        )
      } else {
        // Las pólizas que esta corrida no tocó ya no están en la planilla más nueva: dejan de estar activas.
        const resultado = this.sentencias.inactivarPolizas.run({ ahora: this.ahora })
        this.polizasInactivadas = resultado.changes
        if (this.polizasInactivadas > 0) this.avisos.push(`${this.polizasInactivadas} pólizas ya no figuran en «${this.masNueva!.titulo}» y quedaron inactivas (no se borran).`)
      }
    } else if (this.masNueva) {
      this.avisos.push(`La planilla más nueva «${this.masNueva.titulo}» no se pudo procesar: no se actualizó el estado activo/inactivo de las pólizas.`)
    }
  }

  private totales(): TotalesImportacion {
    const contar = (tabla: string) => (this.sentencias.contar(tabla).get() as { total: number }).total
    const problemas = Object.values(this.problemasPorTipo).reduce((suma, n) => suma + n, 0)
    return {
      clientes: contar('clientes'),
      vehiculos: contar('vehiculos'),
      polizas: (this.sentencias.contarPolizasActivas.get() as { total: number }).total,
      polizasInactivadas: this.polizasInactivadas,
      cuotasMes: contar('cuotas_mes'),
      bajas: contar('bajas'),
      riesgosVarios: contar('riesgos_varios'),
      siniestros: contar('siniestros'),
      amp: contar('amp'),
      reglasCobertura: contar('reglas_cobertura'),
      pagos: contar('pagos'),
      filasCrudas: contar('filas_crudas'),
      filasQueYaNoEstan: this.filasQueYaNoEstan,
      problemas,
    }
  }

  private armarInforme(): InformeImportacion {
    let totales: TotalesImportacion
    try {
      totales = this.totales()
    } catch {
      totales = { clientes: 0, vehiculos: 0, polizas: 0, polizasInactivadas: 0, cuotasMes: 0, bajas: 0, riesgosVarios: 0, siniestros: 0, amp: 0, reglasCobertura: 0, pagos: 0, filasCrudas: 0, filasQueYaNoEstan: 0, problemas: 0 }
    }
    return {
      id: this.importacionId,
      iniciadaEn: this.iniciadaEn,
      terminadaEn: ahoraIso(),
      estado: this.estado,
      hojaId: this.hojaId,
      hojaTitulo: this.hojaTitulo,
      pestanaMasNueva: this.masNueva?.titulo ?? null,
      pestanas: this.resumenes,
      totales,
      problemasPorTipo: this.problemasPorTipo,
      sucursalesDesconocidas: this.sucursalesDesconocidas,
      problemas: this.problemas,
      problemasOmitidos: this.problemasOmitidos,
      avisos: this.avisos,
      rutaInforme: null,
      error: this.errorFatal,
    }
  }
}

export async function ejecutarImportacion(opciones: OpcionesImportacion): Promise<InformeImportacion> {
  return new TrabajoDeImportacion(opciones).ejecutar()
}
