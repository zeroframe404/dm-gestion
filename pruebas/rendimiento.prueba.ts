// Que buscar «la cuota de esta póliza en este mes» no vuelva a recorrer el mes entero.
//
// Nace de un reclamo real (18.1.8): la aplicación se congelaba unos segundos mientras se cargaba un
// seguro. Cada alta que llegaba de otra sucursal disparaba la importación de la planilla y, detrás, la
// reparación de cuotas repetidas; esa reparación pregunta por cada cuota si hay otra de la misma póliza
// en el mismo mes, y SQLite contestaba con `idx_cuotas_mes_periodo_baja`: las ~3.000 cuotas del mes
// por cada una de las cuotas de la base. Varios segundos con la ventana tildada para no encontrar nada.
//
// Los tiempos no se prueban (dependen de la máquina): se prueba el plan, que es lo que los decide.
import assert from 'node:assert/strict'
import test from 'node:test'
import { baseDePrueba } from './ayuda'

function plan(sql: string): string {
  const db = baseDePrueba()
  try {
    return (db.prepare('EXPLAIN QUERY PLAN ' + sql).all() as Array<{ detail: string }>).map((paso) => paso.detail).join(' | ')
  } finally {
    db.close()
  }
}

test('la cuota de una póliza en un mes se busca por póliza, no recorriendo el mes', () => {
  // La forma que comparten el listado de Pólizas, la reparación de cuotas repetidas y el completado
  // de coberturas: una subconsulta por póliza.
  const detalle = plan(
    `SELECT p.id FROM polizas p
      WHERE EXISTS (SELECT 1 FROM cuotas_mes c WHERE c.poliza_id = p.id AND c.periodo = '2026-08' AND c.dada_de_baja = 0)`,
  )
  assert.match(detalle, /idx_cuotas_mes_poliza_periodo/, detalle)
})

test('la reparación de cuotas repetidas no compara cada cuota contra todo su mes', () => {
  const detalle = plan(
    `SELECT c.id FROM cuotas_mes c
      WHERE c.dada_de_baja = 0 AND c.poliza_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM cuotas_mes o
                     WHERE o.poliza_id = c.poliza_id AND o.periodo = c.periodo AND o.dada_de_baja = 0 AND o.id <> c.id)`,
  )
  assert.doesNotMatch(detalle, /idx_cuotas_mes_periodo_baja/, detalle)
  assert.match(detalle, /idx_cuotas_mes_poliza_periodo/, detalle)
})

test('saber si una cuota tiene una baja o un rechazo colgando no recorre esas tablas enteras', () => {
  assert.match(plan(`SELECT 1 FROM bajas WHERE cuota_fila_id = 'x'`), /idx_bajas_cuota_fila/)
  assert.match(plan(`SELECT 1 FROM rechazos_debito WHERE cuota_fila_id = 'x'`), /idx_rechazos_cuota_fila/)
  assert.match(plan(`SELECT COUNT(*) FROM filas_crudas WHERE pestana = 'AGOSTO' AND en_la_hoja = 1`), /idx_filas_crudas_pestana_hoja/)
})
