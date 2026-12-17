# Cambio de mes automático y marca de deudores

## Intención
La agencia no quiere apretar «Cerrar mes» ni revisar a mano quién se atrasó. Quiere que el mes nuevo se abra solo y que, al abrirse, se vea quién no pagó el mes anterior, para marcarlo como deudor y darlo de baja (sacarlo del sistema). Pedido original: «una persona que no pagó en noviembre, cuando cambie el mes que aparezca esa lista… a partir de noviembre en adelante que los vaya marcando como deudores».

## Objetivos
- El mes nuevo se crea solo, sin botón.
- Al abrirse el mes, aparece una lista de quienes dejaron impaga la cuota del mes anterior.
- Las filas con deuda de meses anteriores llevan la etiqueta «DEUDOR» en la planilla.
- La baja siempre la decide una persona.

## No objetivos / anti-objetivos
- El sistema NO da de baja a nadie solo.
- No se marca nada anterior a noviembre 2026.
- No se rompe la convivencia beta / normal sobre el mismo VPS: nunca dos meses nuevos duplicados.
- No se toca la definición de «impaga» (sin pago, ya vencida, sin débito automático): es la de la Mora (`deudasAnteriores`).

## Restricciones
- Varias computadoras comparten una base: el cambio automático puede dispararse en dos a la vez. Se reutilizan los frenos de `periodoACerrar` / `cerrarMesConLaBase` (sincronizacion.ts).
- La versión normal conserva su botón «Cerrar mes»; sus cierres y los automáticos de la beta no deben pisarse.
- Cartel «Cambios recientes» obligatorio (`src/shared/cambios.ts`, entrada del próximo parche).
- El trabajo va a la rama `beta` (PR con base `beta`); no se sube la versión del `package.json`.

## Enfoques considerados
1. **Cierre automático al abrir el programa + lista al ingresar (elegido).** El primer arranque del mes, en cualquier computadora, dispara `cerrarMesConLaBase`; el chequeo existente frena al segundo. Reutiliza todo lo que ya existe y no necesita servidor nuevo.
2. Tarea programada en el VPS que abre el mes a las 00:00 del día 1. Más puntual, pero obliga a tocar el servidor y el protocolo compartido con la versión normal: riesgo alto para este cambio.
3. Dejar el botón pero recordarlo con un aviso. No cumple con «que sea todo automático».

## Diseño
- **Cambio automático:** al iniciar (y al volver a la planilla), si el mes de hoy no existe y el usuario puede cerrar el mes, se llama `cerrarMesConLaBase`. Si falla por «ya existe», se ignora y se recarga. Se quita el botón «Cerrar mes» de `PlanillaDelMes.tsx`. «Deshacer cierre» (super administrador) queda.
- **Lista de deudores:** tras abrirse un mes, la primera vez que alguien ingresa aparece un cartel con las cuotas impagas de los meses anteriores desde noviembre 2026 (una fila por póliza, con meses que debe). Cada nombre: «Dar de baja» (usa la baja existente) y «Decidir después». El cartel se muestra una vez por mes y usuario.
- **Marca «DEUDOR»:** etiqueta en la fila de la planilla para toda póliza con `deudaAnterior` desde noviembre 2026, hasta que pague o se dé de baja.
- **Cartel «Cambios recientes»:** renglón `agregado` (lista y marca de deudores) y `modificado` (el mes se abre solo).

## Preguntas abiertas / decisión del constructor
- Si hace falta poder abrir el mes que viene antes de que llegue (hoy se permite). La agencia no contestó; se asume que no, y se avisa en el plan que el freno actual de `periodoACerrar` se mantiene.
- Quién ve el cartel de deudores: se asume administradores y super administrador (los que pueden dar de baja).
