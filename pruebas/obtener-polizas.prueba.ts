// Pólizas → Obtener pólizas: buscar al asegurado por el criterio elegido, saber de cada póliza si la
// compañía la entrega por API, y si hay celular o mail para mandársela.
//
// Nada sale a internet: sólo se mira la búsqueda y la decisión «con API / sin API».
import assert from 'node:assert/strict'
import test from 'node:test'
import { abrirBaseDeDatos, cerrarBaseDeDatos } from '../src/main/db/base'
import { buscarParaObtener, mailDelCliente, whatsappDelCliente } from '../src/main/servicios/obtenerPolizas'
import { CLIENTES, construirHojaDePrueba } from './hoja-de-prueba'
import { HojaSimulada } from './hoja-simulada'
import { importar } from './ayuda'

async function cartera(): Promise<void> {
  cerrarBaseDeDatos()
  const registrar = console.log
  console.log = () => undefined
  const db = abrirBaseDeDatos(':memory:')
  console.log = registrar
  await importar(db, new HojaSimulada(construirHojaDePrueba()))
}

test('obtener pólizas: por patente encuentra al asegurado y sólo esa póliza', async () => {
  await cartera()
  const resultado = buscarParaObtener({ criterio: 'patente', texto: 'ac 456 ef' })
  assert.equal(resultado.length, 1)
  assert.equal(resultado[0]?.nombre, CLIENTES.perezAuto.nombre)
  assert.deepEqual(
    resultado[0]?.polizas.map((item) => item.poliza.numero),
    ['998877'],
  )
})

test('obtener pólizas: por DNI trae todas las pólizas del asegurado, sin importar puntos ni guiones', async () => {
  await cartera()
  const resultado = buscarParaObtener({ criterio: 'documento', texto: '30.111.222' })
  const perez = resultado.find((asegurado) => asegurado.nombre === CLIENTES.perezAuto.nombre)
  assert.ok(perez)
  assert.deepEqual(perez.polizas.map((item) => item.poliza.numero).sort(), ['998877', '998878'])
})

test('obtener pólizas: el criterio manda (un número de póliza no se busca como DNI)', async () => {
  await cartera()
  assert.equal(buscarParaObtener({ criterio: 'documento', texto: '998877' }).length, 0)
  assert.equal(buscarParaObtener({ criterio: 'poliza', texto: '998877' })[0]?.nombre, CLIENTES.perezAuto.nombre)
})

test('obtener pólizas: una compañía sin API dice «Sin API para obtener la póliza» y que se busque en la web', async () => {
  await cartera()
  // Mercantil Andina: su API sólo cotiza.
  const [asegurado] = buscarParaObtener({ criterio: 'poliza', texto: CLIENTES.martinez.poliza })
  const item = asegurado?.polizas.find((p) => p.poliza.numero === CLIENTES.martinez.poliza)
  assert.ok(item)
  assert.equal(item.conApi, false)
  assert.match(item.motivoSinApi ?? '', /^Sin API para obtener la póliza/)
  assert.match(item.motivoSinApi ?? '', /web de la compañía/)
})

test('obtener pólizas: Rivadavia sin la cuenta cargada en esta computadora también es «Sin API»', async () => {
  await cartera()
  const [perez] = buscarParaObtener({ criterio: 'patente', texto: 'AC456EF' })
  const item = perez?.polizas[0]
  assert.ok(item)
  assert.equal(item.conApi, false)
  assert.match(item.motivoSinApi ?? '', /cuenta de Rivadavia/)
})

test('obtener pólizas: una búsqueda de una letra no recorre la cartera', async () => {
  await cartera()
  assert.throws(() => buscarParaObtener({ criterio: 'todos', texto: 'a' }), /al menos dos/)
})

test('obtener pólizas: el celular para WhatsApp y el mail se toman sólo si tienen forma de serlo', () => {
  assert.equal(whatsappDelCliente('11 5555-1234'), '5491155551234')
  assert.equal(whatsappDelCliente('011 15 5555 1234 / 4222-3333')?.startsWith('549'), true)
  assert.equal(whatsappDelCliente(''), null)
  assert.equal(whatsappDelCliente('123'), null)
  assert.equal(mailDelCliente('ana@gmail.com'), 'ana@gmail.com')
  assert.equal(mailDelCliente('no tiene, ana@gmail.com'), 'ana@gmail.com')
  assert.equal(mailDelCliente('sin mail'), null)
  assert.equal(mailDelCliente(null), null)
})
