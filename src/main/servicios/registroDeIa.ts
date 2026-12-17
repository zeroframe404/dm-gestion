// El registro de lo que se habla con la IA del programa (Administración → Registro de la IA).
//
// Asi como existe el registro de mensajes entre empleados, esto deja saber qué le preguntó cada persona
// al asistente, qué contestó él y qué cambios propuso y se hicieron o se cancelaron. Es del
// superadministrador y de nadie más.
//
// Cómo viaja, igual que el registro de cotizaciones: primero se anota en ESTA computadora (no se pierde
// si no hay conexión) y enseguida se sube al VPS, que es de donde lee el superadministrador lo de TODAS
// las computadoras. Anotar y subir fallan en silencio: el registro nunca puede romper una consulta, y lo
// que no subió se vuelve a intentar con la próxima anotación o al abrir la pantalla.
import { randomUUID } from 'node:crypto'
import type { EntradaDelRegistroDeIa, FiltrosDelRegistroDeIa, RegistroDeIa } from '../../shared/asistente'
import type { SesionUsuario } from '../../shared/tipos'
import { db } from '../db/base'
import { ahoraIso } from '../importacion/normalizar'
import { ErrorDeNegocio } from './errores'
import { crearFuenteVps } from './sincronizacion'

const POR_PAGINA = 50
const LARGO_DEL_TEXTO = 8_000

interface FilaLocal {
  id: string
  tipo: 'pregunta' | 'accion'
  conversacion_id: string
  usuario_clave: string
  usuario_nombre: string
  rol: EntradaDelRegistroDeIa['rol']
  sucursal: string
  creado_en: string
  texto: string
  respuesta: string
  detalle: string
}

const COLUMNAS = 'id, tipo, conversacion_id, usuario_clave, usuario_nombre, rol, sucursal, creado_en, texto, respuesta, detalle'

function deFila(fila: FilaLocal): EntradaDelRegistroDeIa {
  let detalle: string[] = []
  try {
    const valor = JSON.parse(fila.detalle) as unknown
    if (Array.isArray(valor)) detalle = valor.map(String)
  } catch {
    // un detalle ilegible queda vacío: el resto del renglón sirve igual
  }
  return {
    id: fila.id,
    tipo: fila.tipo,
    conversacionId: fila.conversacion_id,
    usuarioClave: fila.usuario_clave,
    usuarioNombre: fila.usuario_nombre,
    rol: fila.rol,
    sucursal: fila.sucursal,
    creadoEn: fila.creado_en,
    texto: fila.texto,
    respuesta: fila.respuesta,
    detalle,
  }
}

export function claveDelRegistro(actor: SesionUsuario): string {
  return actor.usuario.trim().toLowerCase()
}

/** Anota algo que pasó con la IA. Nunca tira. */
export function anotarEnElRegistroDeIa(
  actor: SesionUsuario,
  datos: { tipo: 'pregunta' | 'accion'; conversacionId: string; texto: string; respuesta: string; detalle?: string[] },
): void {
  try {
    db()
      .prepare(`INSERT INTO ia_registro (${COLUMNAS}, subida) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`)
      .run(
        randomUUID(),
        datos.tipo,
        datos.conversacionId,
        claveDelRegistro(actor),
        actor.nombre,
        actor.rol,
        actor.sucursal.nombre,
        ahoraIso(),
        datos.texto.slice(0, LARGO_DEL_TEXTO),
        datos.respuesta.slice(0, LARGO_DEL_TEXTO),
        JSON.stringify((datos.detalle ?? []).slice(0, 40).map((d) => d.slice(0, 400))),
      )
  } catch (error) {
    console.warn('[ia] No se pudo anotar en el registro de la IA:', error instanceof Error ? error.message : error)
    return
  }
  void subirPendientesDelRegistroDeIa()
}

let subiendo: Promise<void> | null = null

/** Sube al VPS lo que todavía no subió. Nunca tira; si ya hay una subida en curso, es esa misma. */
export function subirPendientesDelRegistroDeIa(): Promise<void> {
  subiendo ??= (async () => {
    try {
      const vps = crearFuenteVps()
      if (!vps) return
      for (;;) {
        const pendientes = db().prepare(`SELECT ${COLUMNAS} FROM ia_registro WHERE subida = 0 ORDER BY creado_en LIMIT 100`).all() as FilaLocal[]
        if (!pendientes.length) return
        await vps.registrarEntradasDeIa(pendientes.map(deFila))
        const marcar = db().prepare('UPDATE ia_registro SET subida = 1 WHERE id = ?')
        db().transaction(() => pendientes.forEach((fila) => marcar.run(fila.id)))()
      }
    } catch (error) {
      // Sin conexión, o un servidor que todavía no tiene el registro: queda para la próxima.
      console.warn('[ia] No se pudo subir el registro de la IA al VPS:', error instanceof Error ? error.message : error)
    } finally {
      subiendo = null
    }
  })()
  return subiendo
}

function localSegunFiltros(filtros: FiltrosDelRegistroDeIa, pagina: number): RegistroDeIa {
  const condiciones: string[] = []
  const valores: Record<string, string> = {}
  if (filtros.usuario) {
    condiciones.push('usuario_clave = @usuario')
    valores.usuario = filtros.usuario.toLowerCase()
  }
  if (filtros.tipo) {
    condiciones.push('tipo = @tipo')
    valores.tipo = filtros.tipo
  }
  if (filtros.texto) {
    condiciones.push('(texto LIKE @texto OR respuesta LIKE @texto)')
    valores.texto = `%${filtros.texto}%`
  }
  if (filtros.desde) {
    condiciones.push('creado_en >= @desde')
    valores.desde = filtros.desde
  }
  if (filtros.hasta) {
    condiciones.push('creado_en <= @hasta')
    valores.hasta = filtros.hasta
  }
  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : ''
  const total = (db().prepare(`SELECT COUNT(*) AS n FROM ia_registro ${donde}`).get(valores) as { n: number }).n
  const filas = db()
    .prepare(`SELECT ${COLUMNAS} FROM ia_registro ${donde} ORDER BY creado_en DESC LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`)
    .all(valores) as FilaLocal[]
  const personas = db()
    .prepare('SELECT usuario_clave AS clave, MAX(usuario_nombre) AS nombre FROM ia_registro GROUP BY usuario_clave ORDER BY nombre')
    .all() as Array<{ clave: string; nombre: string }>
  return { total, pagina, porPagina: POR_PAGINA, renglones: filas.map(deFila), personas }
}

/** 'AAAA-MM-DD' del selector → instante ISO (el inicio o el final de ese día, en la hora de la agencia). */
function instanteDelDia(dia: unknown, final: boolean): string | null {
  if (typeof dia !== 'string' || !dia) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return dia
  const fecha = new Date(`${dia}T${final ? '23:59:59.999' : '00:00:00.000'}`)
  return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString()
}

/** El registro entero para el superadministrador: el del VPS (todas las computadoras) o, sin VPS, el de esta. */
export async function leerRegistroDeIa(actor: SesionUsuario, filtros: FiltrosDelRegistroDeIa): Promise<RegistroDeIa> {
  if (actor.rol !== 'SUPER_ADMIN') throw new ErrorDeNegocio('El registro de la IA es sólo del superadministrador.')
  const pagina = Math.max(1, Math.trunc(Number(filtros?.pagina)) || 1)
  const limpios: FiltrosDelRegistroDeIa = {
    usuario: typeof filtros?.usuario === 'string' ? filtros.usuario.trim().slice(0, 120) : '',
    texto: typeof filtros?.texto === 'string' ? filtros.texto.trim().slice(0, 200) : '',
    desde: instanteDelDia(filtros?.desde, false),
    hasta: instanteDelDia(filtros?.hasta, true),
    tipo: filtros?.tipo === 'pregunta' || filtros?.tipo === 'accion' ? filtros.tipo : '',
    pagina,
  }
  const vps = crearFuenteVps()
  if (!vps) return localSegunFiltros(limpios, pagina)
  await subirPendientesDelRegistroDeIa()
  try {
    const respuesta = await vps.leerRegistroDeIa(actor.rol, {
      usuario: limpios.usuario.toLowerCase(),
      texto: limpios.texto,
      desde: limpios.desde ?? undefined,
      hasta: limpios.hasta ?? undefined,
      tipo: limpios.tipo,
      pagina,
      porPagina: POR_PAGINA,
    })
    return { total: respuesta.total, pagina: respuesta.pagina, porPagina: respuesta.porPagina, renglones: respuesta.renglones, personas: respuesta.personas }
  } catch (error) {
    // Un servidor que todavía no tiene el registro (sin desplegar) o sin conexión: se muestra lo de esta computadora.
    console.warn('[ia] El VPS no dio el registro de la IA:', error instanceof Error ? error.message : error)
    return localSegunFiltros(limpios, pagina)
  }
}
