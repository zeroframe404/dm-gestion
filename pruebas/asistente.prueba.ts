// El asistente con IA: la elección del esfuerzo y el filtro de lo que nunca le llega a la IA.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ESFUERZOS,
  esfuerzoParaLaConsulta,
  filtrarParaLaIa,
  normalizarRespuesta,
  pareceClaveDeAnthropic,
  RESPUESTA_CONTRA_LOS_TERMINOS,
  RESPUESTA_FUERA_DE_TEMA,
  tacharSecretos,
} from '../src/shared/asistente'

test('el esfuerzo se elige según la consulta y nunca pasa de alto', () => {
  assert.equal(esfuerzoParaLaConsulta('hola'), 'low')
  assert.equal(esfuerzoParaLaConsulta('¿Cuántos clientes con deuda hay?'), 'medium')
  assert.equal(esfuerzoParaLaConsulta('Analizá la mora y sugerí a quién llamar primero'), 'high')
  assert.deepEqual([...ESFUERZOS], ['low', 'medium', 'high'])
})

test('los secretos no viajan a la IA para nadie', () => {
  const crudo = { nombre: 'Ana', claveApi: 'x', token: 'y', claveHash: 'z', rutaDelArchivo: 'C:/a', nota: 'mi clave es sk-ant-abcdefghijklmnopqrstuvwxyz' }
  const filtrado = filtrarParaLaIa(crudo, 'SUPER_ADMIN') as Record<string, unknown>
  assert.deepEqual(Object.keys(filtrado).sort(), ['nombre', 'nota'])
  assert.equal(filtrado.nota, 'mi clave es [clave oculta]')
})

test('a un usuario no le llegan los números de la agencia; a un administrador sí', () => {
  const tablero = { altas: 10, comisionEstimada: 5000, brutoCobrado: 90000 }
  assert.deepEqual(filtrarParaLaIa(tablero, 'EMPLEADO'), { altas: 10 })
  assert.deepEqual(filtrarParaLaIa(tablero, 'ADMIN'), tablero)
})

test('las listas largas se recortan con el total', () => {
  const filas = filtrarParaLaIa(Array.from({ length: 50 }, (_, i) => i), 'ADMIN') as unknown[]
  assert.equal(filas.length, 31)
  assert.match(String(filas[30]), /total: 50/)
})

test('tacharSecretos y la forma de la clave', () => {
  assert.equal(tacharSecretos('servidor 192.168.0.10'), 'servidor [IP oculta]')
  assert.ok(pareceClaveDeAnthropic('sk-ant-api03-abcdefghijklmnopqrstuvwxyz'))
  assert.ok(!pareceClaveDeAnthropic('hola'))
})

test('las dos respuestas fijas salen tal cual, aunque la IA les agregue algo', () => {
  assert.equal(normalizarRespuesta('No puedo responder eso porque no tiene que ver con el software'), RESPUESTA_FUERA_DE_TEMA)
  assert.equal(
    normalizarRespuesta('No puedo responder eso porque no tiene que ver con el software. Igual te cuento: un puntero es…'),
    RESPUESTA_FUERA_DE_TEMA,
  )
  assert.equal(normalizarRespuesta('**Esa pregunta viola los terminos y condiciones de Claude**'), RESPUESTA_CONTRA_LOS_TERMINOS)
  assert.equal(normalizarRespuesta('Hay **3 pólizas** que vencen esta semana.'), 'Hay **3 pólizas** que vencen esta semana.')
})

// ---------------------------------------------------------------------------
// IA avanzada, gráficos y registro
// ---------------------------------------------------------------------------
import { normalizarMatriz, opcionesDe, opcionesPorDefecto, permisosPorDefecto } from '../src/shared/permisos'
import { validarGrafico, validarTablero } from '../src/shared/asistente'

test('la «IA avanzada» viene apagada, el superadministrador siempre la tiene y se conserva al guardar', () => {
  assert.equal(opcionesPorDefecto('ADMIN').iaAvanzada, false)
  assert.equal(opcionesPorDefecto('EMPLEADO').iaAvanzada, false)
  assert.equal(opcionesDe(permisosPorDefecto(), 'SUPER_ADMIN').iaAvanzada, true)
  // una matriz vieja, sin el campo, queda con la IA avanzada apagada
  const vieja = normalizarMatriz({ opciones: { ADMIN: { puedeSolicitar: true, puedeResolver: true } } })
  assert.equal(vieja.opciones.ADMIN?.iaAvanzada, false)
  // y si se prende, normalizar no lo apaga
  const prendida = normalizarMatriz({ opciones: { ADMIN: { puedeSolicitar: false, puedeResolver: true, iaAvanzada: true } } })
  assert.equal(opcionesDe(prendida, 'ADMIN').iaAvanzada, true)
  assert.equal(opcionesDe(prendida, 'EMPLEADO').iaAvanzada, false)
})

test('los gráficos de la IA se validan: forma, tope de puntos y números', () => {
  const bueno = validarGrafico({ tipo: 'lineas', titulo: 'Altas', etiquetas: ['Ene', 'Feb'], series: [{ nombre: 'A', valores: [1, '2'] }], unidad: '$' })
  assert.deepEqual(bueno?.series[0]?.valores, [1, 2])
  assert.equal(validarGrafico({ tipo: 'rara', etiquetas: ['a'], series: [{ nombre: 'x', valores: [1] }] })?.tipo, 'barras')
  assert.equal(validarGrafico({ tipo: 'barras', etiquetas: [], series: [] }), null)
  assert.equal(validarGrafico('hola'), null)
  const largo = validarGrafico({ tipo: 'barras', etiquetas: Array.from({ length: 200 }, (_, i) => `e${i}`), series: [{ nombre: 'x', valores: Array.from({ length: 200 }, () => 1) }] })
  assert.equal(largo?.etiquetas.length, 60)
  assert.equal(validarTablero({ titulo: 'Vacío' }), null)
  const tablero = validarTablero({ titulo: 'Mes', tarjetas: [{ titulo: 'Altas', valor: '12' }], graficos: [{ tipo: 'torta', titulo: 'x', etiquetas: ['a'], series: [{ nombre: 's', valores: [1] }] }, 'basura'] })
  assert.equal(tablero?.tarjetas.length, 1)
  assert.equal(tablero?.graficos.length, 1)
})
