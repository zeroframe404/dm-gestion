// Ciberseguridad: las reglas de contraseña, la configuración que llega del servidor y lo que se anota. Las reglas del
// registro, las alertas y las sesiones viven en el servidor (`server/src/modules/dmg/seguridad.test.ts` del repo web).
import assert from 'node:assert/strict'
import test from 'node:test'
import { motivoDeClaveFloja } from '../src/shared/seguridad'
import { validarClave } from '../src/main/servicios/claves'
import { fijarLargoMinimo } from '../src/main/servicios/politicaDeClaves'
import { alertasDeSeguridad, anotarAccion, configDeSeguridad, guardarConfigDeSeguridad, usarFuenteDeSeguridad } from '../src/main/servicios/seguridad'
import type { FuenteVps } from '../src/main/vps/fuenteVps'
import type { SesionUsuario } from '../src/shared/tipos'

const SUPER = { id: 1, nombre: 'Daniel', usuario: 'daniel', rol: 'SUPER_ADMIN', sucursal: { id: 1, nombre: 'Lanús' }, debeCambiarClave: false } as SesionUsuario
const EMPLEADO = { ...SUPER, id: 2, usuario: 'ana', rol: 'EMPLEADO' } as SesionUsuario

test('una contraseña floja se rechaza: corta, de las comunes, repetida o con el usuario adentro', () => {
  assert.match(motivoDeClaveFloja('corta1', 8) ?? '', /al menos 8/)
  assert.match(motivoDeClaveFloja('Contraseña', 12) ?? '', /al menos 12/)
  assert.match(motivoDeClaveFloja('12345678', 8) ?? '', /primeras que prueba/)
  assert.match(motivoDeClaveFloja('Contrasena123', 8) ?? '', /primeras que prueba/)
  assert.match(motivoDeClaveFloja('abababab', 8) ?? '', /repite/)
  assert.match(motivoDeClaveFloja('daniel-2026-x', 8, 'daniel') ?? '', /nombre de usuario/)
  assert.equal(motivoDeClaveFloja('Caballo-Azul-77', 8, 'daniel'), null)
})

test('validarClave usa el largo que configuró la agencia', () => {
  fijarLargoMinimo(12)
  try {
    assert.throws(() => validarClave('Caballo-77', 'La contraseña'), /al menos 12/)
    assert.equal(validarClave('Caballo-Azul-77', 'La contraseña'), 'Caballo-Azul-77')
    assert.throws(() => validarClave('contrasena123', 'La contraseña'), /primeras que prueba/)
  } finally {
    fijarLargoMinimo(8)
  }
})

test('la configuración viene del servidor, se guarda sólo siendo superadministrador y anotar nunca tira', async (t) => {
  const guardadas: unknown[] = []
  const anotadas: string[][] = []
  const fuente = {
    seguridadConfig: async () => ({ inactividadMin: 20, claveLargoMin: 10, umbralExportaciones: 5, actualizadoPor: null, actualizadoEn: null }),
    seguridadGuardarConfig: async (c: unknown) => {
      guardadas.push(c)
      return { ...(c as object), actualizadoPor: 'daniel', actualizadoEn: null }
    },
    seguridadAnotar: async (...datos: string[]) => {
      anotadas.push(datos)
      throw new Error('sin red')
    },
    seguridadAlertas: async () => [],
  } as unknown as FuenteVps
  usarFuenteDeSeguridad(() => fuente)
  t.after(() => {
    usarFuenteDeSeguridad(null)
    fijarLargoMinimo(8)
  })

  assert.equal((await configDeSeguridad()).inactividadMin, 20)
  assert.throws(() => validarClave('Caballo-9', 'La contraseña'), /al menos 10/)

  await assert.rejects(guardarConfigDeSeguridad(EMPLEADO, { inactividadMin: 5, claveLargoMin: 8, umbralExportaciones: 0 }), /superadministrador/)
  await assert.rejects(alertasDeSeguridad(EMPLEADO), /superadministrador/)
  const guardada = await guardarConfigDeSeguridad(SUPER, { inactividadMin: 30, claveLargoMin: 9, umbralExportaciones: 0 })
  assert.equal(guardada.inactividadMin, 30)
  assert.equal(guardadas.length, 1)

  anotarAccion('usuario-creado', 'ana', 'rol EMPLEADO')
  await new Promise((resolver) => setImmediate(resolver))
  assert.deepEqual(anotadas, [['usuario-creado', 'ana', 'rol EMPLEADO']])

  usarFuenteDeSeguridad(() => null)
  assert.doesNotThrow(() => anotarAccion('exportacion'))
})
