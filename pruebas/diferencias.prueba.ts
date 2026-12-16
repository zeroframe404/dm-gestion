// Auditoría: ¿puede una computadora quedar distinta de la base sin que nada lo corrija?
// «La otra computadora» es el simulador editado directo, igual que en sincronizacion-en-vivo.
import assert from 'node:assert/strict'
import test from 'node:test'
import { VpsSimulado } from '../scripts/vps-simulado.mjs'
import { usarBaseDeDatos, type BaseDeDatos } from '../src/main/db/base'
import { ejecutarImportacion } from '../src/main/importacion/importador'
import { ahoraIso } from '../src/main/importacion/normalizar'
import { editarCelda, planillaDelMes } from '../src/main/servicios/cartera'
import { cuantasPendientes, marcarSinArreglo, pendientes, reintentarFallidas } from '../src/main/sincronizacion/cola'
import { MotorDeSincronizacion } from '../src/main/sincronizacion/motor'
import { aplicarFotoDeLaGrilla, reiniciarLaGrilla } from '../src/main/vivo/grilla'
import { olvidarHuellasDudosas } from '../src/main/servicios/reparaciones'
import { FuenteVps } from '../src/main/vps/fuenteVps'
import type { SesionUsuario } from '../src/shared/tipos'
import { baseDePrueba, importar } from './ayuda'

const DANIEL: SesionUsuario = { id: 1, nombre: 'Daniel', usuario: 'daniel', rol: 'SUPER_ADMIN', sucursal: { id: 4, nombre: 'Daniel' }, debeCambiarClave: false }
const ENC = ['LOCAL', 'NOMBRE', 'COMPANIA', 'PATENTE', 'CUOTA', 'OBS', '_ID']
const CUOTA = 4, OBS = 5
const hoja = () => [
  { titulo: 'AGOSTO 2026', valores: [ENC, ['DOCK SUD', 'PEREZ JUAN', 'RIVADAVIA', 'AA123BB', '15300', '', 'ago-perez'], ['LANUS', 'GOMEZ ANA', 'RIVADAVIA', 'AC456DD', '12000', '', 'ago-gomez']] },
  { titulo: 'JULIO 2026', valores: [ENC, ['DOCK SUD', 'PEREZ JUAN', 'RIVADAVIA', 'AA123BB', '14000', '', 'jul-perez'], ['LANUS', 'GOMEZ ANA', 'RIVADAVIA', 'AC456DD', '11000', '', 'jul-gomez']] },
  { titulo: 'BAJAS AGOSTO 2026', valores: [['NOMBRE', 'COMPANIA', 'PATENTE', 'MOTIVO', '_ID']] },
]
interface PC { db: BaseDeDatos; motor: MotorDeSincronizacion; sim: VpsSimulado }

async function preparar(): Promise<PC> {
  const sim = new VpsSimulado({ pestanas: hoja() })
  await sim.escuchar()
  process.env.DM_GESTION_VPS_URL = sim.url
  process.env.DM_GESTION_VPS_TOKEN = 'prueba'
  const db = baseDePrueba()
  usarBaseDeDatos(db)
  const fuente = new FuenteVps({ urlBase: sim.url, token: 'prueba' })
  await importar(db, fuente)
  const motor = new MotorDeSincronizacion({
    crearFuente: () => fuente,
    importar: async (pestanas?: string[]) => {
      const { id } = db.prepare(`INSERT INTO importaciones (iniciada_en, estado) VALUES (?, 'EN_CURSO') RETURNING id`).get(ahoraIso()) as { id: number }
      await ejecutarImportacion({ db, fuente, importacionId: id, soloPestanas: pestanas })
    },
  })
  motor.encender()
  reiniciarLaGrilla()
  return { db, motor, sim }
}
async function cerrar(pc: PC): Promise<void> {
  pc.motor.apagar(); reiniciarLaGrilla(); pc.db.close(); await pc.sim.cerrar()
  delete process.env.DM_GESTION_VPS_URL; delete process.env.DM_GESTION_VPS_TOKEN
}
const foto = (pc: PC) => aplicarFotoDeLaGrilla(pc.sim.fotoDeLaGrilla(), pc.motor)
const local = (filaId: string, periodo = '2026-08') => planillaDelMes(periodo).filas.find((f) => f.filaId === filaId)!
const enLaBase = (pc: PC, titulo: string, filaId: string, col: number) => (pc.sim.valoresDe(titulo) as string[][]).find((f) => f[6] === filaId)![col]
function otraPcEscribe(pc: PC, titulo: string, fila: number, col: number, valor: string): void {
  pc.sim.editarDirecto(titulo, fila, col, valor); pc.sim.marcarCambiada(titulo)
}

test('CONTROL: un cambio de otra PC con esta abierta y sin nada pendiente llega bien', async () => {
  const pc = await preparar()
  try {
    await foto(pc)
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    otraPcEscribe(pc, 'JULIO 2026', 2, CUOTA, '17000')
    await foto(pc)
    assert.equal(local('ago-perez').cuota, '18000')
    assert.equal(local('jul-perez', '2026-07').cuota, '17000')
  } finally { await cerrar(pc) }
})

test('A1: un mes anterior que cambió con esta PC apagada llega al abrir', async () => {
  const pc = await preparar()
  try {
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    otraPcEscribe(pc, 'JULIO 2026', 2, CUOTA, '17000')
    await pc.motor.sincronizarAhora(false) // lo que hace arrancarSincronizacion()
    await foto(pc) // la bienvenida del canal
    await foto(pc) // y cualquier aviso posterior
    assert.equal(local('ago-perez').cuota, '18000', 'el mes en curso sí tiene que estar')
    assert.equal(local('jul-perez', '2026-07').cuota, enLaBase(pc, 'JULIO 2026', 'jul-perez', CUOTA), 'JULIO quedó viejo')
  } finally { await cerrar(pc) }
})

test('A2: si la sincronización del arranque no pudo correr, el canal igual trae lo que falta', async () => {
  const pc = await preparar()
  try {
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    pc.motor.apagar()
    assert.equal(await pc.motor.sincronizarAhora(false), null)
    pc.motor.encender()
    await foto(pc); await foto(pc)
    assert.equal(local('ago-perez').cuota, enLaBase(pc, 'AGOSTO 2026', 'ago-perez', CUOTA), 'AGOSTO quedó viejo')
  } finally { await cerrar(pc) }
})

test('C: dos PC tocan campos DISTINTOS de la misma fila casi a la vez', async () => {
  const pc = await preparar()
  try {
    await foto(pc)
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    editarCelda('ago-perez', 'observaciones', 'LLAMAR', DANIEL)
    await foto(pc); await foto(pc)
    await pc.motor.ciclarBajada(true) // ni siquiera una bajada COMPLETA
    assert.equal(cuantasPendientes(), 0)
    assert.equal(enLaBase(pc, 'AGOSTO 2026', 'ago-perez', OBS), 'LLAMAR', 'lo de esta PC subió')
    assert.equal(local('ago-perez').cuota, enLaBase(pc, 'AGOSTO 2026', 'ago-perez', CUOTA), 'la cuota quedó vieja')
  } finally { await cerrar(pc) }
})

test('B: una fila con un envío fallido recibe el cambio ajeno cuando el envío se destraba', async () => {
  const pc = await preparar()
  try {
    await foto(pc)
    editarCelda('ago-perez', 'observaciones', 'LLAMAR', DANIEL)
    marcarSinArreglo(pendientes().map((e) => e.id), 'prueba')
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    await foto(pc)
    reintentarFallidas()
    await pc.motor.ciclarSubida(); await foto(pc); await pc.motor.ciclarBajada(true)
    assert.equal(local('ago-perez').cuota, enLaBase(pc, 'AGOSTO 2026', 'ago-perez', CUOTA), 'la cuota quedó vieja')
  } finally { await cerrar(pc) }
})

test('B2: lo mismo, si el envío fallido se descarta y nadie vuelve a tocar la pestaña', async () => {
  const pc = await preparar()
  try {
    await foto(pc)
    editarCelda('ago-perez', 'observaciones', 'LLAMAR', DANIEL)
    marcarSinArreglo(pendientes().map((e) => e.id), 'prueba')
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    await foto(pc)
    pc.db.prepare(`DELETE FROM cola_sync WHERE estado = 'fallido'`).run()
    await foto(pc)
    assert.equal(local('ago-perez').cuota, enLaBase(pc, 'AGOSTO 2026', 'ago-perez', CUOTA), 'la cuota quedó vieja')
  } finally { await cerrar(pc) }
})

test('REPARACION: una fila que ya había quedado desfasada se corrige sola al actualizar', async () => {
  const pc = await preparar()
  try {
    // Así la dejaba la 18.1.13: huella de la base, dato viejo en la pantalla y en los datos crudos.
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    pc.db.prepare(`UPDATE filas_crudas SET huella = replace(huella, '15300', '18000') WHERE fila_id = 'ago-perez'`).run()
    await foto(pc)
    assert.equal(local('ago-perez').cuota, '15300', 'sin la reparación sigue vieja aunque se baje todo')
    assert.ok(olvidarHuellasDudosas() > 0)
    await pc.motor.ciclarBajada(true)
    assert.equal(local('ago-perez').cuota, '18000')
    assert.equal(olvidarHuellasDudosas(), 0, 'corre una sola vez')
  } finally { await cerrar(pc) }
})

test('TITULO REPETIDO: la segunda columna COMPANIA vacía no borra la copia de la primera', async () => {
  const pc = await preparar()
  try {
    await foto(pc)
    otraPcEscribe(pc, 'AGOSTO 2026', 1, 7, 'COMPANIA')
    otraPcEscribe(pc, 'AGOSTO 2026', 2, CUOTA, '18000')
    await foto(pc)
    const { datos_json } = pc.db.prepare(`SELECT datos_json FROM filas_crudas WHERE fila_id = 'ago-perez'`).get() as { datos_json: string }
    assert.equal((JSON.parse(datos_json) as Record<string, string>).COMPANIA, 'RIVADAVIA')
  } finally { await cerrar(pc) }
})
