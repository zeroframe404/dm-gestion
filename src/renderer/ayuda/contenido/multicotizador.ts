import type { ContenidoDeAyuda } from '../tipos'

export const AYUDA_MULTICOTIZADOR: Record<string, ContenidoDeAyuda> = {
  multicotizador: {
    clave: 'multicotizador',
    titulo: 'Multicotizador',
    resumen: 'Un auto o una moto cotizados en todas las compañías con API al mismo tiempo, comparados por lo que cubre cada cobertura.',
    secciones: [
      {
        titulo: 'Qué hace',
        parrafos: [
          'Se cargan los datos del vehículo, la zona y el pago una sola vez, y el programa le pide precio a cada compañía que tenga API cargada en API Aseguradoras, todas a la vez. Cada compañía tiene su tarjeta: se llena apenas contesta, sin esperar a la más lenta, y si una está caída las demás cotizan igual.',
          'Hoy cotizan Galeno, ATM, Mercantil Andina (autos), Equidad (autos), Río Uruguay (autos y motos) y Rivadavia (autos y motos), cada una con la cuenta cargada en API Aseguradoras. Cada compañía que se sume aparece sola en la lista de «Compañías» y en los resultados, sin cambiar nada de cómo se usa esta pantalla.',
        ],
      },
      {
        titulo: 'La sublista de la barra lateral',
        parrafos: [
          'El Multicotizador se abre en la barra lateral en cinco renglones. «Cotizar Vehículo» y «Cotizar Moto» son el mismo cotizador con el tipo ya elegido: cada uno guarda lo suyo, así que se puede ir a mirar otra sección y volver sin perder lo cargado.',
          '«Cotizaciones», «Planes de Cotización» y «Emisiones» no salen de la base del VPS sino de la API de cada compañía: es lo que la compañía tiene registrado. Hoy Equidad lista sus cotizaciones; Galeno, ATM y Equidad, sus planes comerciales; y Galeno, sus pólizas emitidas.',
          'Cuando una compañía no tiene API, o la tiene pero no está configurada en API Aseguradoras, o su API no da ese listado, o falló al pedirlo, lo que haya de ella en la base del VPS se muestra igual (las cotizaciones salen de los presupuestos; las emisiones, de las pólizas), pero con la etiqueta «Base VPS» y un ícono de advertencia. Al pasar el mouse por el ícono se lee por qué ese dato no vino de la API. Es lo que se cargó en el programa, no lo que tiene la compañía: puede estar incompleto o desactualizado.',
          'Los planes no tienen respaldo: la base no los guarda, así que una compañía sin API muestra el motivo en lugar de planes.',
        ],
      },
      {
        titulo: 'Los datos que se piden',
        parrafos: [
          'El formulario son cuatro tarjetas: en una pantalla ancha van de a dos (una grilla de 2 × 2) y en una chica, una debajo de la otra. Lo marcado con * es obligatorio; si falta algo, «Cotizar» lo dice y marca el campo en rojo.',
        ],
        lista: [
          'Asegurado: se puede buscar uno que ya esté en la cartera por nombre, DNI o CUIT, y trae sus datos. Apellido (o razón social), provincia, código postal y localidad son obligatorios; la localidad se elige recién con la provincia y el código postal, de la lista que conocen las compañías. También el tipo de persona, el IVA y los ingresos brutos, que cada compañía traduce a los suyos. Nombre, DNI, CUIT, sexo y fecha de nacimiento son opcionales.',
          'Vehículo: se completa en orden. Primero la marca, después el año (los de esa marca), si es 0 km, el modelo y la versión (los que se ofrecen ese año). Si se cambia el año, el modelo y la versión quedan mientras se sigan ofreciendo. Si el vehículo no está en el catálogo, «¿No está en la lista?» deja escribirlo a mano. Después, el uso (particular, comercial, taxi, remís, plataforma tipo Uber…; la compañía que no tiene ese uso lo cotiza como comercial), el rastreador y el scoring (grúa, alarma, garaje).',
          'Cotización: el plan, la tarifa, la comisión, la facturación deseada, la forma de pago, la cláusula de ajuste, la vigencia y las cuotas. Con un plan elegido, la tarifa y la comisión las fija el plan. Con facturación «Mejor costo» las cuotas son la cantidad máxima posible; con otra, de 1 a 12. Se recuerdan en esta computadora para la próxima vez. Abajo, las compañías: con «Todas» se cotiza en cada una que tenga API; si no, se eligen tocando sus etiquetas.',
          'Accesorios: se agregan los que tenga, cada uno con su valor en pesos; la lista se busca escribiendo. El equipo de GNC es el que le dice a cada compañía que el vehículo tiene GNC.',
        ],
      },
      {
        titulo: 'Qué usa cada compañía del formulario',
        parrafos: [
          'Cada compañía arranca de lo que dice el formulario: la facturación, las cuotas, la forma de pago y la cláusula de ajuste eligen sus modos y condiciones de pago; el IVA, los ingresos brutos y el tipo de persona, sus categorías; el uso, el rastreador y la alarma, los suyos. Si una compañía no tiene exactamente lo pedido (por ejemplo, ATM no tiene cláusula de 15 %), usa la más parecida que tenga y se ve en su tarjeta.',
          'Lo que se cambia en la tarjeta de una compañía vale mientras el formulario siga diciendo lo mismo: si en el formulario se elige otra facturación, otras cuotas u otra forma de pago, la compañía vuelve a arrancar de lo del formulario.',
          'El plan, la tarifa y la comisión quedan anotados en el presupuesto. La bonificación de cada compañía, por ahora, se sigue eligiendo en su tarjeta.',
        ],
      },
      {
        titulo: 'La tarjeta de cada compañía y sus ajustes',
        parrafos: [
          'Cada compañía pide cosas que sólo existen en su sistema: su plan comercial, su modo de facturación, su código de localidad, la versión del vehículo en su catálogo. No se preguntan así en el formulario: cada una las elige sola a partir de lo que dice el formulario (la forma de pago que coincide, el modo con la facturación pedida, la localidad con ese nombre).',
          'Los ajustes comerciales —el modo de facturación, las cuotas, la forma de pago, la bonificación, el recargo administrativo (RA) y la cláusula de ajuste— están siempre a la vista en la tarjeta de la compañía: son lo que define el precio y lo mismo que su web pide arriba de la grilla. Al cambiar cualquiera se vuelve a cotizar sólo en esa compañía.',
          'Con «Más ajustes de …» se ve el resto, lo técnico: el plan comercial, el tipo de persona, el IVA, el uso, la localidad y la versión del vehículo en su catálogo. Si una compañía no puede decidir algo sola —por ejemplo, hay dos versiones parecidas y no sabe cuál es—, la tarjeta se pone amarilla y pide elegirlo; no adivina, porque cotizar otra versión es cotizar otro vehículo.',
          'Lo que se elige a mano se recuerda en esta computadora: la próxima vez que se entre al Multicotizador, aunque se haya cerrado el programa, cada compañía arranca con lo mismo. Se olvida lo que dependía del vehículo o de la zona (la versión, la localidad) al cotizar otro vehículo, y lo que tiene su par en el formulario cuando el formulario dice otra cosa.',
          'En Galeno, cada plan comercial es de un legajo, y la bonificación del productor va atada a esa combinación: se cotiza siempre con el legajo del plan elegido, que se ve debajo del plan. Si la cuenta tiene planes de más de un legajo, la lista los muestra con su legajo al lado.',
          'Para que Galeno dé igual que en su web hay que usar lo mismo que ahí: el «Modo de facturación» (la web arranca en «Anual c/ refacturación trimestral»; el Multicotizador, en mensual), las cuotas, la forma de pago («Pago manual» en la web), la cláusula de ajuste, y los dos números de arriba de la grilla, «% Bonificación Prima» y «% RA». Si no se eligen la bonificación y el RA, Galeno aplica los suyos por defecto para ese legajo y plan, que pueden ser distintos por cobertura: la tarjeta dice cuáles aplicó y cada fila del comparativo muestra los suyos.',
          'El premio y las cuotas de Galeno son del período que factura el modo elegido: con mensual es lo que se paga por mes; con «Anual c/ refacturación trimestral» es el trimestre en tres cuotas. Con modos distintos los premios no se pueden comparar aunque todo lo demás coincida.',
          'En ATM, el «Plan» junta tres cosas: la vigencia, cada cuánto se factura y la forma de pago (por ejemplo, «ANUAL/MENSUAL · tarjeta de crédito»). Si no se elige, toma el de la forma de pago y la facturación del formulario (con «Mejor costo», el que factura más seguido). Igual que en Galeno, el premio y la cuota son los del período que factura el plan: con «ANUAL/MENSUAL», lo de cada mes. Para que dé igual que en la web de ATM hay que usar el mismo plan.',
          'Los otros ajustes de ATM a la vista: la bonificación (hasta 50 %; si no se elige, ATM aplica la que tiene por defecto para el vendedor) y la cláusula de ajuste de los autos (sin cláusula, 10 % o 20 %; arranca en la del formulario y, si ATM no la tiene, en 10 %, como dice su manual). En «Más ajustes de ATM» están la condición de IVA y, para inscriptos, monotributistas y exentos, los ingresos brutos (salen del formulario; cambiarlos ahí vale sólo para esta cotización), la versión en ATM (su código del vehículo), el uso en ATM, la localidad, el rastreo y la alarma.',
          'ATM busca el vehículo en sus propias tablas, que publica todas las noches por FTP y que cada computadora baja sola una vez por día: de ahí salen la marca, el modelo y el código de InfoAuto con que se lo identifica en el pedido. Si faltan o no se pudieron bajar, la tarjeta de ATM lo dice: se resuelven en API Aseguradoras → ATM, con «Actualizar tablas (FTP)» o importándolas de archivos.',
          'El catálogo del formulario es el de Galeno; ATM identifica cada vehículo por su código de InfoAuto. La primera vez la versión de ATM se busca por el nombre: si hay varias parecidas, se cotiza con la más parecida y la tarjeta lo avisa. Lo que se elige a mano en «Versión en ATM» (o lo que se eligió sin dudas y ATM cotizó) queda recordado en esta computadora para ese vehículo del catálogo: la próxima vez va directo.',
          'Si ATM no tiene dada de alta la versión que se eligió sola, prueba con las más parecidas del mismo modelo que sí tiene y, si una cotiza, la tarjeta avisa con cuál se cotizó: si no es la misma, se elige otra en «Versión en ATM». Las que ATM rechazó quedan marcadas «ATM no la tiene» y no se vuelven a elegir solas. Una versión elegida a mano nunca se cambia.',
          'En Mercantil Andina, a la vista están las cuotas (las del formulario; si Mercantil no tiene esa cantidad, con tarjeta o débito 12, como su web, y en efectivo 1 pago) y la forma de pago. En «Más ajustes» están la condición de IVA, el uso y la versión en Mercantil: su catálogo viene por la API (marca, modelos del año y versiones con su código de InfoAuto) y se busca por el nombre, igual que en Galeno. Lo elegido a mano queda recordado para ese vehículo del catálogo. Mercantil no se emite desde la app: «Copiar datos para Mercantil Andina» trae el número de cotización que quedó en su sistema.',
          'En Equidad, a la vista están los mismos combos que su web de productores pide arriba de la grilla: el plan comercial, la vigencia (modo de facturación), la forma de pago, las cuotas (condición de pago), la bonificación, el recargo administrativo y la cláusula de ajuste; cada lista depende de la anterior, así que cambiar una vuelve a elegir las de abajo. En «Más ajustes» están el tipo de póliza, el productor, la moneda, el IVA, los ingresos brutos, la localidad y el vehículo: su catálogo viene por la API (marca y versión por año, más el tipo/uso) y se busca por el nombre. Lo elegido a mano queda recordado para ese vehículo del catálogo. Por ahora Equidad no se emite desde la app: «Copiar datos para Equidad» trae el número de solicitud que quedó en su sistema.',
          'En Río Uruguay (RUS), a la vista están la vigencia (trimestral, semestral, anual…, las que da su API), las cuotas (de 1 a una por mes de vigencia; arrancan en las del formulario o en la mayor cantidad) y el ajuste automático (20, 30 o 40 %; arranca en la cláusula del formulario si RUS la tiene). En «Más ajustes» están la condición fiscal, el uso (la lista de RUS para ese tipo de vehículo), la RC en países limítrofes y el vehículo: tipo de unidad, marca, modelo del año y versión, que se buscan por el nombre. Las pick-ups RUS las tiene como otro tipo de unidad: si el modelo no aparece entre los autos, se busca ahí solo. Lo elegido a mano queda recordado para ese vehículo del catálogo. RUS no se emite desde la app: se emite desde su web.',
          'En Rivadavia, a la vista están la facturación (mensual, trimestral, semestral…), las cuotas, el ajuste automático y la forma de pago. En «Más ajustes» están la condición frente al IVA e Ingresos Brutos, la provincia, el tipo de vehículo, el uso, la tarifa del productor, la alarma, la suma asegurada y el vehículo en InfoAuto (marca y versión). Rivadavia cotiza por el código de InfoAuto: lo busca en la tabla que baja ATM o usa el que ya se eligió en ATM o Mercantil; lo elegido a mano queda recordado. El precio de cada plan es la cuota mensual; el de contado figura en el detalle. Rivadavia no se emite desde la app: se emite desde su portal.',
          'Si un precio no coincide con el de la web de la compañía, «Copiar datos para …» copia el pedido exacto que recibió su sistema y lo que contestó. Eso es lo que hay que pegarle a la compañía para que lo revise: ahí ven el legajo, el plan y cada dato con que se cotizó.',
        ],
      },
      {
        titulo: 'El comparativo',
        parrafos: [
          'Todas las coberturas de todas las compañías van juntas, agrupadas por lo que cubren y de la más barata a la más cara. Cada compañía llama distinto a lo mismo («C1», «Terceros Completo Plus»…), así que el programa las ordena en las categorías de siempre: responsabilidad civil, terceros con pérdida total, terceros completo, terceros completo premium y todo riesgo. La más barata de cada categoría va marcada, y arriba hay un resumen con el mejor precio de cada una.',
          'La categoría la decide el programa leyendo el nombre de la cobertura. Si alguna cae en «Otras», es que la compañía la nombra de una forma que no se reconoce: se compara igual, pero conviene mirarla.',
        ],
      },
      {
        titulo: 'Armar el presupuesto o emitir',
        parrafos: [
          'Tildando las coberturas que se le quieren ofrecer al cliente (hasta doce) aparece abajo «Armar presupuesto»: crea el presupuesto de siempre, con esas opciones y los datos del vehículo, y lo abre en Presupuestos, donde salen el mensaje de WhatsApp y el PDF como con cualquier otro.',
          'En las compañías que lo permiten (Galeno y ATM) cada cobertura tiene «Emitir…»: emite la póliza en la compañía sin salir de la pantalla. En Galeno es el mismo formulario que se usa desde Presupuestos; en ATM se completan titular, vehículo y forma de pago, y si hace falta inspección ATM devuelve el enlace para hacerla. Una cotización de ATM se emite una sola vez: para emitir otra cobertura, volvé a cotizar. Armar el presupuesto y emitir piden permiso para editar Presupuestos; cotizar, sólo para ver el Multicotizador.',
        ],
      },
    ],
    conceptos: [
      {
        termino: 'Categoría de cobertura',
        explicacion:
          'El escalón de lo que cubre, igual para todas las compañías: responsabilidad civil, terceros con pérdida total, terceros completo, terceros completo premium (con granizo u otros adicionales) y todo riesgo.',
      },
      {
        termino: 'Premio',
        explicacion: 'Lo que paga el cliente por toda la vigencia, con impuestos. Es el número que se compara entre compañías.',
      },
      {
        termino: 'Ajustes de la compañía',
        explicacion: 'Lo que sólo existe en el sistema de cada compañía (su plan comercial, su código de localidad, su versión del vehículo). Lo elige sola y se puede cambiar desde su tarjeta.',
      },
    ],
  },
}
