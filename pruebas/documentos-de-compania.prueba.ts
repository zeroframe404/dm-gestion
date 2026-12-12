// Documentos de la compañía: bajar la póliza y la cuponera de pago de ATM y de La Equidad.
//
// Nada sale a internet: el cliente de cada compañía es un reemplazo que contesta lo que contestan sus APIs
// según los manuales (docs/Documentacion ATM.pdf, «Documentos de póliza»; APIGLM - ImprimirCuponeraPoliza).
// Lo que importa: que el pedido salga como lo documenta la compañía, que un rechazo vuelva con su motivo,
// que lo que no es un PDF no se abra como si lo fuera, y que ATM pruebe la sección de motos si la póliza no
// está en la de autos.
import assert from 'node:assert/strict'
import test from 'node:test'
import { ErrorDeAtm, type ClienteAtm } from '../src/main/aseguradoras/atm/cliente'
import {
  armarPedidoDeReporte,
  descargarDocumentoAtm,
  fechaDeVencimientoParaAtm,
  leerRespuestaDeReporte,
  pdfEnBlanco,
  METODO_REPORTES,
} from '../src/main/aseguradoras/atm/documentos'
import { leerXml } from '../src/main/aseguradoras/atm/xml'
import { ErrorDeEquidad, type ClienteEquidad, type ServicioEquidad } from '../src/main/aseguradoras/equidad/cliente'
import { bajarCuponeraDeEquidad, leerCuponeraDeEquidad, polizaVigenteDeEquidad } from '../src/main/aseguradoras/equidad/documentos'
import { DOCUMENTOS_POR_COMPANIA } from '../src/shared/tipos'

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF')
const CUENTA = { ambiente: 'produccion' as const, usuario: 'agencia', clave: 'secreta' }

function respuestaAtm(cuerpo: string) {
  return leerXml(`<auto_imp>${cuerpo}</auto_imp>`)
}

const ACEPTADA = respuestaAtm(
  `<statusSuccess>TRUE</statusSuccess><statusText/><seccion>3</seccion><poliza>2547</poliza><reporte>POL</reporte>` +
    `<nombre>poliza_2547.pdf</nombre><archivo>${PDF.toString('base64')}</archivo>`,
)

test('ATM: el pedido de la póliza lleva usuario, sección, póliza y reporte, y no manda fecha', () => {
  const xml = armarPedidoDeReporte(CUENTA, { seccion: '3', poliza: '2547', reporte: 'POL', hasta: '2026-12-31' })
  assert.equal(
    xml,
    '<auto_imp><usuario><usa>agencia</usa><pass>secreta</pass></usuario>' +
      '<pdf><seccion>3</seccion><poliza>2547</poliza><reporte>POL</reporte></pdf></auto_imp>',
  )
})

test('ATM: la cuponera pide los cupones hasta la fecha elegida, en AAAAmmdd', () => {
  const xml = armarPedidoDeReporte(CUENTA, { seccion: '4', poliza: '88', reporte: 'CUPONERA', hasta: '2026-12-31' })
  assert.match(xml, /<reporte>CUPONERA<\/reporte><fecha_vencimiento>20261231<\/fecha_vencimiento>/)
  assert.doesNotMatch(armarPedidoDeReporte(CUENTA, { seccion: '4', poliza: '88', reporte: 'CUPONERA' }), /fecha_vencimiento/)
  assert.equal(fechaDeVencimientoParaAtm('31/12/2026'), null)
  assert.equal(fechaDeVencimientoParaAtm(null), null)
})

test('ATM: escapa lo que viene de la base antes de meterlo en el XML', () => {
  const xml = armarPedidoDeReporte({ usuario: 'a<b', clave: 'c&d' }, { seccion: '3', poliza: '1</poliza>', reporte: 'POL' })
  assert.match(xml, /<usa>a&lt;b<\/usa><pass>c&amp;d<\/pass>/)
  assert.match(xml, /<poliza>1&lt;\/poliza&gt;<\/poliza>/)
})

test('ATM: la respuesta aceptada trae el PDF decodificado y su nombre', () => {
  const reporte = leerRespuestaDeReporte(ACEPTADA)
  assert.equal(reporte.nombre, 'poliza_2547.pdf')
  assert.deepEqual(reporte.pdf, PDF)
})

test('ATM: un rechazo vuelve con el motivo que dio ATM', () => {
  const rechazo = respuestaAtm('<operacion>0</operacion><statusSuccess>FALSE</statusSuccess><statusText><msg>Sección inválida</msg></statusText>')
  assert.throws(() => leerRespuestaDeReporte(rechazo), (e: unknown) => e instanceof ErrorDeAtm && /Sección inválida/.test(e.message))
})

test('ATM: si dice que sí pero no manda un PDF, no se da por bajado', () => {
  const sinArchivo = respuestaAtm('<statusSuccess>TRUE</statusSuccess><nombre>x.pdf</nombre><archivo/>')
  assert.throws(() => leerRespuestaDeReporte(sinArchivo), /no mandó el archivo/)
  const noEsPdf = respuestaAtm(`<statusSuccess>TRUE</statusSuccess><archivo>${Buffer.from('<html>error</html>').toString('base64')}</archivo>`)
  assert.throws(() => leerRespuestaDeReporte(noEsPdf), /no es un PDF/)
})

function clienteAtm(contestar: (docIn: string) => Promise<ReturnType<typeof leerXml>>): ClienteAtm & { pedidos: string[] } {
  const pedidos: string[] = []
  return {
    cuenta: CUENTA,
    pedidos,
    async soap(metodo, docIn) {
      assert.equal(metodo, METODO_REPORTES)
      pedidos.push(docIn)
      return contestar(docIn)
    },
    async get() {
      throw new Error('no se usa')
    },
    async post() {
      throw new Error('no se usa')
    },
  }
}

test('ATM: si la póliza no está en autos, prueba con la sección de motos', async () => {
  const cliente = clienteAtm(async (docIn) =>
    docIn.includes('<seccion>3</seccion>')
      ? respuestaAtm('<statusSuccess>FALSE</statusSuccess><statusText><msg>Póliza inexistente</msg></statusText>')
      : ACEPTADA,
  )
  const reporte = await descargarDocumentoAtm(cliente, { poliza: '2547', reporte: 'POL' })
  assert.deepEqual(reporte.pdf, PDF)
  assert.equal(cliente.pedidos.length, 2)
  assert.match(cliente.pedidos[1]!, /<seccion>4<\/seccion>/)
})

test('ATM: si ninguna sección la tiene, el error es el de autos (el caso común)', async () => {
  const cliente = clienteAtm(async (docIn) =>
    respuestaAtm(
      `<statusSuccess>FALSE</statusSuccess><statusText><msg>${docIn.includes('<seccion>3</seccion>') ? 'Póliza inexistente' : 'Otra cosa'}</msg></statusText>`,
    ),
  )
  await assert.rejects(descargarDocumentoAtm(cliente, { poliza: '1', reporte: 'CUPONERA' }), /Póliza inexistente/)
  assert.equal(cliente.pedidos.length, 2)
})

test('ATM: sin internet no prueba la otra sección: no la arregla', async () => {
  const cliente = clienteAtm(async () => {
    throw new ErrorDeAtm('No se pudo conectar con ATM. Fijate si hay internet.', true)
  })
  await assert.rejects(descargarDocumentoAtm(cliente, { poliza: '1', reporte: 'POL' }), /No se pudo conectar/)
  assert.equal(cliente.pedidos.length, 1)
})

// --- La Equidad --------------------------------------------------------------

const VIGENTE = { Vigente: true, Asegurado: { Nombre: 'PEREZ JUAN' }, Vehiculo: { Rama: 4, Poliza: 12345678, Patente: 'AB123CD' } }

test('Equidad: de la patente vigente salen la rama y la póliza con las que se pide la cuponera', () => {
  assert.deepEqual(polizaVigenteDeEquidad(VIGENTE), { rama: '4', poliza: '12345678' })
  assert.deepEqual(polizaVigenteDeEquidad([VIGENTE]), { rama: '4', poliza: '12345678' })
  assert.equal(polizaVigenteDeEquidad({ ...VIGENTE, Vigente: false }), null)
  assert.equal(polizaVigenteDeEquidad({ Vigente: true, Vehiculo: {} }), null)
  assert.equal(polizaVigenteDeEquidad(null), null)
})

test('Equidad: lo que no es un PDF no se abre, y el motivo del JSON de error se muestra', () => {
  assert.deepEqual(leerCuponeraDeEquidad(PDF), PDF)
  assert.throws(() => leerCuponeraDeEquidad(Buffer.from(JSON.stringify({ Mensaje: 'Póliza sin deuda' }))), /Póliza sin deuda/)
  assert.throws(() => leerCuponeraDeEquidad(Buffer.from('<html>')), /no mandó un PDF/)
})

function clienteEquidad(opciones: { vigente?: unknown; vigenteFalla?: ErrorDeEquidad; archivo?: Buffer }): ClienteEquidad & {
  archivos: Array<{ servicio: ServicioEquidad; parametros: Array<[string, string | number | boolean]> }>
} {
  const archivos: Array<{ servicio: ServicioEquidad; parametros: Array<[string, string | number | boolean]> }> = []
  return {
    archivos,
    cuenta: { urlBase: 'https://equidad.test/servlet/', usuario: 'u', clave: 'c', usuarioDeServicio: '', claveDeServicio: '' },
    async sesion() {
      return { usuarioCodigo: 'AGENCIA', usuarioNombre: '', usuarioDeServicio: '', token: 't', venceEn: Date.now() + 60_000, venceSegunEquidad: null }
    },
    async get() {
      throw new Error('no se usa')
    },
    async getArchivo(servicio, parametros) {
      archivos.push({ servicio, parametros })
      return opciones.archivo ?? PDF
    },
    async post(servicio) {
      assert.equal(servicio, 'vehiculoVigente')
      if (opciones.vigenteFalla) throw opciones.vigenteFalla
      return opciones.vigente as never
    },
  }
}

test('Equidad: la cuponera se pide con UsuCod, RamPol, PolNro y la fecha (vacía si no se eligió)', async () => {
  const cliente = clienteEquidad({ vigente: VIGENTE })
  const sinFecha = await bajarCuponeraDeEquidad(cliente, 'AB123CD', null)
  assert.deepEqual(sinFecha.pdf, PDF)
  assert.equal(sinFecha.poliza, '12345678')
  assert.deepEqual(cliente.archivos[0], {
    servicio: 'imprimirCuponeraPoliza',
    parametros: [['UsuCod', 'AGENCIA'], ['RamPol', '4'], ['PolNro', '12345678'], ['FechaVencimientoHasta', '']],
  })
  await bajarCuponeraDeEquidad(cliente, 'AB123CD', '2026-12-31')
  assert.deepEqual(cliente.archivos[1]!.parametros.at(-1), ['FechaVencimientoHasta', '20261231'])
})

test('Equidad: sin póliza vigente para la patente (o patente desconocida) dice por qué y no pide la cuponera', async () => {
  const noVigente = clienteEquidad({ vigente: { ...VIGENTE, Vigente: false } })
  await assert.rejects(bajarCuponeraDeEquidad(noVigente, 'AB123CD', null), /no tiene una póliza vigente para la patente AB123CD/)
  assert.equal(noVigente.archivos.length, 0)
  const desconocida = clienteEquidad({ vigenteFalla: new ErrorDeEquidad('404', false, 404) })
  await assert.rejects(bajarCuponeraDeEquidad(desconocida, 'ZZ999ZZ', null), /no tiene una póliza vigente/)
  const caida = clienteEquidad({ vigenteFalla: new ErrorDeEquidad('sin internet', true) })
  await assert.rejects(bajarCuponeraDeEquidad(caida, 'AB123CD', null), /sin internet/)
})

// --- Qué ofrece cada compañía ------------------------------------------------

test('Qué se ofrece sale de lo que cada API documenta: Mercantil y Rus no tienen nada', () => {
  assert.deepEqual(DOCUMENTOS_POR_COMPANIA.ATM, ['POLIZA', 'CUPONERA'])
  assert.deepEqual(DOCUMENTOS_POR_COMPANIA.EQUIDAD, ['CUPONERA'])
  assert.deepEqual(DOCUMENTOS_POR_COMPANIA.GALENO, ['POLIZA'])
  assert.equal(DOCUMENTOS_POR_COMPANIA.MERCANTIL, undefined)
})

test('ATM: un PDF de una página vacía no se da por bueno', () => {
  const blanco = Buffer.from('%PDF-1.4\n3 0 obj\n<</Contents 1 0 R/Type/Page/Resources<</ProcSet [/PDF /Text]>>>>\nendobj\n%%EOF')
  assert.equal(pdfEnBlanco(blanco), true)
  assert.equal(pdfEnBlanco(Buffer.from('%PDF-1.4 /Font ' + 'x'.repeat(100))), false)
  const respuesta = respuestaAtm(`<statusSuccess>TRUE</statusSuccess><archivo>${blanco.toString('base64')}</archivo>`)
  assert.throws(() => leerRespuestaDeReporte(respuesta), /en blanco/)
})
