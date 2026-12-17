// Historial de cambios de DM Gestión: lo que muestra el cartel «Cambios recientes» al ingresar después de
// una actualización y la ventana «Históricos» de Acerca de. Al sacar una versión nueva se AGREGA una entrada
// arriba de todo (la más nueva primero). Las versiones beta (17.7.5-beta.3) usan la entrada de su número base.
//
// REGLA DEL PROYECTO (ver CLAUDE.md): todo cambio que llega a la gente suma su renglón ACÁ, en el mismo PR.
// Va en la entrada de la versión que va a salir: en `beta`, el próximo parche del package.json (con 17.9.0
// en el package.json, la beta es 17.9.1-beta.N y su entrada es '17.9.1'). Escrito para la agencia, no para
// programadores. pruebas/cambios.prueba.ts falla si la entrada de la versión del package.json no existe.

export type TipoDeCambio = 'agregado' | 'modificado' | 'corregido' | 'eliminado'

export interface Cambio {
  tipo: TipoDeCambio
  texto: string
}

export interface VersionConCambios {
  version: string
  /** AAAA-MM-DD */
  fecha: string
  cambios: Cambio[]
}

export const ETIQUETA_DE_TIPO: Record<TipoDeCambio, string> = {
  agregado: 'Agregado',
  modificado: 'Modificado',
  corregido: 'Corregido',
  eliminado: 'Eliminado',
}

export const HISTORIAL_DE_CAMBIOS: VersionConCambios[] = [
  {
    version: '18.1.25',
    fecha: '2026-12-17',
    cambios: [
      { tipo: 'agregado', texto: 'Mi tienda → Denuncias: al abrir una denuncia hay un botón «Eliminar denuncia». Pide confirmación y la borra para todas las sucursales, junto con sus fotos y PDF. No se puede deshacer. Requiere que el servidor esté actualizado.' },
    ],
  },
  {
    version: '18.1.24',
    fecha: '2026-12-16',
    cambios: [
      { tipo: 'agregado', texto: 'Asistente con IA: nuevo permiso «IA avanzada» (Administración → Permisos, en los roles de administrador). Con él la IA puede proponer agregar, modificar y eliminar datos (tareas, notas, leads, contactos de clientes, siniestros) y armar PDF y Excel descargables. Nada se hace solo: aparece una tarjeta con el detalle y hay que apretar «Confirmar». El superadministrador la tiene siempre; un usuario, nunca.' },
      { tipo: 'agregado', texto: 'Asistente con IA: ahora cualquier usuario puede pedirle que consulte la API de Galeno (traer una póliza o un listado) y que arme gráficos y tableros interactivos en el chat. Esos gráficos no se pueden descargar.' },
      { tipo: 'agregado', texto: 'Administración → Registro de la IA (sólo superadministrador): queda todo lo que cada persona le preguntó a la IA, lo que contestó y los cambios que propuso, con lo que se decidió. Se puede filtrar por persona, texto, fechas y tipo.' },
    ],
  },
  {
    version: '18.1.22',
    fecha: '2026-12-16',
    cambios: [
      { tipo: 'modificado', texto: 'Cartera → Listado de pólizas y Cartera → Siniestros: los «Filtros de Búsqueda» ahora aparecen desplegados cada vez que entrás. Si los ocultás con «Ocultar filtros» se esconden, y con «Mostrar filtros» se vuelven a abrir.' },
      { tipo: 'agregado', texto: 'Clientes: en «Activos con deuda», debajo de «Con deuda», ahora dice desde cuándo debe («Debe hace 3 días», «Debe hace 2 meses»), contado desde el vencimiento de la cuota más vieja que no pagó. Si la cuota todavía no venció, dice cuándo vence. Lo mismo se ve en la ficha del cliente.' },
      { tipo: 'modificado', texto: 'Cartera: el cartel de deudores ya no sale una sola vez por mes. Mientras queden pólizas con cuotas impagas de meses anteriores, vuelve a aparecer cada 7 días cuando el administrador entra a la planilla, y además llega una notificación de Windows. Antes, tocar «Decidir después» lo dejaba callado hasta el mes siguiente.' },
    ],
  },
  {
    version: '18.1.21',
    fecha: '2026-12-16',
    cambios: [
      { tipo: 'agregado', texto: 'Administración → Ciberseguridad: arriba hay un resumen con semáforos (control de IP, horarios, cierre por inactividad, último respaldo, sesiones abiertas, usuarios sin ingresar, versiones) y las alertas de las últimas 24 horas: varios ingresos fallidos, ingreso desde una IP nueva, un superadministrador nuevo o demasiadas exportaciones.' },
      { tipo: 'agregado', texto: 'Ciberseguridad → Registro y sesiones: el registro de quién ingresó, quién falló y qué se hizo de sensible (crear, archivar o desactivar usuarios, cambiar permisos, restaurar respaldos, exportar y eliminar), con filtros por persona, fecha y tipo; y la lista de sesiones abiertas con un botón para cerrar la de cualquiera.' },
      { tipo: 'agregado', texto: 'Ciberseguridad → Reglas de seguridad: se puede elegir que el programa cierre la sesión tras unos minutos sin usarlo, subir el largo mínimo de las contraseñas nuevas y fijar desde cuántas exportaciones por hora salta una alerta. Las contraseñas demasiado comunes (como «12345678») ya no se aceptan.' },
      { tipo: 'agregado', texto: 'Ciberseguridad → Revisión de usuarios: lista a los usuarios que hace más de 60 días que no ingresan, con un botón para archivarlos.' },
    ],
  },
  {
    version: '18.1.20',
    fecha: '2026-12-16',
    cambios: [
      { tipo: 'agregado', texto: 'Administración → Registro de mensajes: los botones «Imprimir mensajes» (las charlas leídas de corrido, por conversación) e «Imprimir registro» (la tabla completa) mandan a la impresora de hojas A4 todo lo que muestra la búsqueda, no sólo la página que se ve.' },
      { tipo: 'agregado', texto: 'Administración → Registro de mensajes: ahora se puede elegir la persona de una lista y filtrar por horario («Desde las» / «Hasta las»), por ejemplo para ver lo que se escribió fuera del horario de la agencia.' },
      { tipo: 'eliminado', texto: 'Administración → Registro de mensajes: se sacó el cartel de arriba que explicaba qué contiene el registro.' },
    ],
  },
  {
    version: '18.1.19',
    fecha: '2026-12-16',
    cambios: [
      { tipo: 'agregado', texto: 'Administración → Usuarios: ahora se pueden archivar usuarios (botón de la bandeja en cada fila). Un usuario archivado sale de la lista, no puede ingresar y conserva todo su historial; se lo restaura desde el botón «Archivados» (vuelve desactivado, hasta que se lo active).' },
    ],
  },
  {
    version: '18.1.16',
    fecha: '2026-12-16',
    cambios: [
      { tipo: 'modificado', texto: 'Cartera → Flotas: el aviso de cómo se arman las flotas pasó a un ícono de ayuda (?) a la izquierda del buscador; al pasar el mouse por encima muestra el mismo mensaje. Así ya no ocupa lugar en la pantalla.' },
      { tipo: 'modificado', texto: 'Cartera → Planilla del mes: el mes nuevo se abre solo cuando entra un administrador, ya no hace falta apretar «Cerrar mes» (el botón se sacó). Un mes nunca se abre antes de tiempo: recién se arma cuando llega su día.' },
      { tipo: 'agregado', texto: 'Cartera → Planilla del mes: al abrirse un mes, el administrador ve la lista de quienes dejaron impaga una cuota de meses anteriores (desde noviembre de 2026), un renglón por póliza, con el botón «Dar de baja» en cada uno y, abajo, «Decidir después» para dejarlo para más tarde. Mientras no pagan ni se les da de baja, esas pólizas llevan la etiqueta «DEUDOR» en la planilla. El programa nunca da de baja a nadie por su cuenta.' },
      { tipo: 'modificado', texto: 'Cartera: mientras un administrador no abra el mes de hoy, los empleados no pueden cargar nada y ven el aviso «Todavía no se abrió el mes». Apenas el administrador ingresa, el mes se abre solo y pueden trabajar sin reiniciar.' },
      { tipo: 'modificado', texto: 'Cartera → Planilla del mes: después de «Deshacer cierre» el mes se vuelve a abrir solo cuando entra un administrador, ya no hace falta cerrarlo de nuevo a mano.' },
    ],
  },
  {
    version: '18.1.15',
    fecha: '2026-12-16',
    cambios: [
      { tipo: 'corregido', texto: 'Clientes: un cliente que pagó el mes actual pero debe un mes anterior ya no figura «Al día». Ahora dice «Con deuda», igual que la planilla del mes, que lo muestra como «Debe desde …». Antes Clientes miraba sólo el mes abierto y las dos pantallas se contradecían.' },
    ],
  },
  {
    version: '18.1.14',
    fecha: '2026-12-15',
    cambios: [
      { tipo: 'corregido', texto: 'Los datos ya no quedan distintos entre computadoras. Pasaba cuando otra sucursal cambiaba un mes anterior con esta computadora apagada, cuando dos personas tocaban la misma fila casi a la vez, o cuando un cambio propio había quedado sin poder subir. Al ingresar, el programa ahora compara todas las planillas con el servidor.' },
      { tipo: 'corregido', texto: 'La primera vez que se abre esta versión, la computadora revisa su copia completa y trae lo que le haya quedado viejo. Ese primer ingreso puede tardar un poco más.' },
      { tipo: 'agregado', texto: 'Cartera → Planilla del mes: si el mes se cerró por error, el super administrador tiene el botón «Deshacer cierre». Saca el mes que se acababa de abrir y la planilla vuelve al mes anterior, en todas las computadoras. Sólo se puede mientras en el mes nuevo no se haya cargado nada (pagos, avisos, bajas o cambios): si ya hay algo, el programa lo dice y no deja, para no perder trabajo. Se hace desde la computadora donde se cerró, con conexión, y después el mes se puede volver a cerrar.' },
    ],
  },
  {
    version: '18.1.13',
    fecha: '2026-12-09',
    cambios: [
      { tipo: 'corregido', texto: 'Al ingresar ya no aparece «Sin conexión» los primeros segundos: el programa se conecta con el servidor mientras carga, después de poner el usuario, y recién ahí muestra si hay conexión o no. Mientras se conecta dice «Conectando…».' },
      { tipo: 'agregado', texto: 'Pólizas ahora tiene dos opciones en el menú: «Ver pólizas» (el listado de siempre) y «Obtener pólizas», que busca a un asegurado por nombre, DNI/CUIT, patente o número de póliza y trae el PDF de su póliza directo de la compañía (ATM, Galeno y Rivadavia). Si la compañía no lo permite, avisa «Sin API para obtener la póliza» para buscarla en su web.' },
      { tipo: 'agregado', texto: 'Con la póliza obtenida se puede descargar el PDF, imprimirlo en la impresora A4, mandarlo por WhatsApp (botón verde) o por mail. Si el asegurado no tiene celular o mail cargado, el botón queda gris y lo dice al pasar el mouse.' },
      { tipo: 'agregado', texto: 'Administración → Correo: la cuenta de mail de cada computadora para mandar las pólizas por mail, con un botón para mandar un mail de prueba.' },
      { tipo: 'corregido', texto: 'Pólizas → «De la compañía»: a veces ATM mandaba la póliza como una hoja en blanco y se guardaba igual. Ahora se detecta, se prueba con la otra sección (autos/motos) y, si sigue vacía, avisa que ATM la devolvió en blanco en vez de guardar un PDF vacío.' },
      { tipo: 'agregado', texto: 'Cartera → Planilla del mes: los meses ahora están encadenados. Si un cliente no pagó noviembre, en diciembre su alerta dice «Debe desde nov» (en rojo cuando ya se le terminó la cobertura) en vez de sólo «Vence en 5 d». Al pasar el mouse dice qué meses debe, y en el detalle de la fila aparecen con su importe. Aunque pague el mes nuevo, la alerta sigue hasta que se cobre lo de antes.' },
      { tipo: 'agregado', texto: 'Planilla del mes: nuevo contador «Deben meses anteriores», para ver de un toque a todos los que arrastran cuotas sin pagar de otros meses. Usa la misma regla que la Mora: no cuentan los de débito automático.' },
    ],
  },
  {
    version: '18.1.12',
    fecha: '2026-12-04',
    cambios: [
      { tipo: 'corregido', texto: 'Multicotizador → Cotizaciones: en las compañías cuya API no da el listado (Galeno, ATM, Mercantil Andina, Río Uruguay, Rivadavia) sólo aparecía lo que se había guardado como presupuesto. Ahora cada cotización que se hace queda anotada en el VPS y el listado las trae todas, las de todas las sucursales. Vale para lo que se cotice desde esta versión: lo cotizado antes no había quedado guardado en ningún lado.' },
    ],
  },
  {
    version: '18.1.11',
    fecha: '2026-12-04',
    cambios: [
      { tipo: 'agregado', texto: 'Multicotizador: ahora también cotiza en Seguros Rivadavia (autos y motos), junto con las demás compañías. Se elige la facturación, las cuotas, el ajuste automático y la forma de pago, y sus planes entran al comparativo y al presupuesto. La póliza se sigue emitiendo desde el portal de Rivadavia.' },
      { tipo: 'agregado', texto: 'API Aseguradoras: nueva pestaña «Rivadavia» para cargar la cuenta de su API (usuario, contraseña, client_id y client_secret) y el número de productor con su clave. Se carga una vez y pasa sola al resto de las computadoras. «Probar conexión» avisa si algo no anda.' },
      { tipo: 'agregado', texto: 'Pólizas → «De la compañía»: también baja la póliza y los recibos de pago (Pago Fácil / Bapro) de Seguros Rivadavia.' },
    ],
  },
  {
    version: '18.1.10',
    fecha: '2026-12-03',
    cambios: [
      { tipo: 'agregado', texto: 'Pólizas: nuevo botón «De la compañía» dentro de la póliza para bajar el PDF de la póliza y la cuponera de pago directo de la compañía, sin entrar a su portal. Anda con ATM (póliza y cuponera), La Equidad (cuponera) y Galeno (póliza). Con la cuponera se puede elegir hasta qué fecha traer los cupones. Con Mercantil Andina y las demás compañías el botón avisa que todavía no se puede y hay que bajarlos de su portal.' },
      { tipo: 'corregido', texto: 'Multicotizador → Cotizaciones: ahora también aparecen las cotizaciones que ya estaban cargadas de antes en la base, junto a las que trae la API de la compañía (sin repetirlas), y si la API no trae el tomador se completa con el de la base.' },
      { tipo: 'modificado', texto: 'Clientes: al cargar una póliza desde el PDF, el email del cliente ya es opcional. Si el cliente no quiere darlo, se puede guardar igual sin completarlo.' },
      { tipo: 'corregido', texto: 'Marketing → Redes: «Vincular cuenta» ya trae las páginas de Facebook que están dentro del portafolio empresarial de Meta. Antes decía que la cuenta no administraba ninguna página aunque se hubieran marcado al ingresar.' },
    ],
  },
  {
    version: '18.1.9',
    fecha: '2026-12-03',
    cambios: [
      { tipo: 'corregido', texto: 'Marketing → Redes: «Vincular cuenta» ya abre el ingreso de Facebook. Antes la ventana mostraba de entrada una página en blanco que decía «4xx Client Error» y no se podía vincular ninguna página.' },
    ],
  },
  {
    version: '18.1.8',
    fecha: '2026-11-27',
    cambios: [
      { tipo: 'agregado', texto: 'Clientes: «Cargar desde la póliza (PDF)» ahora también lee pólizas de moto. Completa la moto igual que un auto (patente, marca, modelo, año, motor y chasis) y la guarda como moto. Entre lo leído aparece «Tipo» (Auto o Moto), para revisarlo y corregirlo si hiciera falta.' },
      { tipo: 'modificado', texto: 'Clientes: el PDF de la póliza ahora puede pesar hasta 90 MB (antes, 20 MB), así entran las pólizas escaneadas. Con un PDF pesado la pantalla avisa que subirlo y leerlo puede tardar unos minutos.' },
      { tipo: 'corregido', texto: 'El programa ya no se queda congelado unos segundos mientras se está cargando un seguro. Pasaba cada vez que otra sucursal cargaba una póliza o un cliente nuevo: la computadora revisaba la cartera entera y la pantalla quedaba tildada hasta que terminaba. Ahora esa revisión es prácticamente instantánea, y el listado de Pólizas también abre más rápido.' },
    ],
  },
  {
    version: '18.1.7',
    fecha: '2026-11-27',
    cambios: [
      { tipo: 'corregido', texto: 'Clientes: al subir el PDF de una póliza en «Nuevo cliente» salía siempre «La IA no pudo leer este PDF», con cualquier archivo. No era el PDF ni la cantidad de hojas: el pedido que el programa le hacía a la IA estaba mal armado y lo rechazaba sin llegar a leerlo. Ya está arreglado y las pólizas se leen.' },
    ],
  },
  {
    version: '18.1.6',
    fecha: '2026-11-26',
    cambios: [
      { tipo: 'agregado', texto: 'Clientes: en «Nuevo cliente» ahora podés subir el PDF de la póliza de un auto. La inteligencia artificial lo lee y completa solita el cliente (nombre, DNI y dirección), el auto (patente, marca, modelo, año, motor y chasis) y la póliza (compañía, número, cobertura y vigencia). Después te pide sólo lo que el PDF no trae: celular, email y forma de pago. Revisá los datos antes de crear: nada se guarda solo, y lo leído queda marcado como «Leído del PDF». Si el DNI ya es de un cliente cargado, te ofrece «Agregar esta póliza al cliente existente» sin tocar sus datos. El PDF queda adjunto en la póliza. Para usarlo el superadministrador tiene que haber cargado la clave de la IA, y el PDF se envía a Anthropic para leerlo. Cargar un cliente a mano sigue igual que siempre.' },
    ],
  },
  {
    version: '18.1.5',
    fecha: '2026-11-26',
    cambios: [
      { tipo: 'agregado', texto: 'Siniestros: nuevo «Croquis» en la ficha. Se arma el dibujo de cómo fue el choque (cruce en cruz, en T, rotonda, calle recta o en blanco), se suman autos, motos, bicis, camiones, colectivos y peatones, se arrastran y se giran, y se les pone nombre a las calles. Cuando el cliente confirma que está bien, queda guardado en la ficha como documento (imagen), y también se puede descargar para mandárselo.' },
      { tipo: 'agregado', texto: 'Flotas: si cargás (en Pólizas o en la planilla del mes) un número de póliza que ya tiene otro vehículo del mismo cliente y la misma compañía, el cartel ahora te deja confirmar «Es una flota, cargar igual». Con otro cliente el número repetido sigue bloqueado. Al importar la hoja, las filas de una flota ya no se juntan en una sola póliza.' },
      { tipo: 'modificado', texto: 'Multicotizador: el comparativo ahora se ve con un bloque por compañía, sin mezclar. Cada tarjeta muestra la suma asegurada y, debajo, el monto de la cuota. Con «Ver por: Tipo de cobertura» se vuelve a la comparación de antes.' },
    ],
  },
  {
    version: '18.1.4',
    fecha: '2026-11-16',
    cambios: [
      { tipo: 'modificado', texto: 'Cartera: ahora se puede dar de baja una póliza aunque figure en la planilla de un mes anterior (por ejemplo un deudor que pasó de mes), igual que ya se podía cobrar. Antes sólo lo podía hacer un administrador.' },
    ],
  },
  {
    version: '18.1.3',
    fecha: '2026-11-13',
    cambios: [
      { tipo: 'agregado', texto: 'Multicotizador: ahora también cotiza autos y motos en Río Uruguay Seguros (RUS), junto con las demás compañías. Se puede cambiar la vigencia, las cuotas, el ajuste automático y la versión del vehículo desde su tarjeta. La póliza se sigue emitiendo desde la web de RUS.' },
      { tipo: 'agregado', texto: 'API Aseguradoras → RUS: donde un administrador carga una sola vez la cuenta de la API de Río Uruguay (la API-Key, el usuario y la contraseña del productor y su código), con «Probar conexión». Llega sola a las demás computadoras.' },
      { tipo: 'agregado', texto: 'Administración → Alta desde Excel (sólo superadministrador): una agencia que empieza puede subir su propio Excel o CSV, elegir qué es cada hoja (cartera, bajas, siniestros, pagos o riesgos varios, cada una opcional) y qué dato es cada columna, ver un ensayo de cómo quedaría y cargarlo en su base vacía. En nuestra agencia no cambia nada.' },
      { tipo: 'agregado', texto: 'Administración → Licencia (sólo superadministrador): muestra hasta cuándo vale la licencia del programa, en cuántas computadoras se puede usar a la vez y cuáles la están usando, con «Liberar» para dejar libre el lugar de una computadora. Ahí mismo se pega la licencia nueva al renovar. En nuestra agencia no cambia nada: no tiene límite ni vencimiento.' },
      { tipo: 'agregado', texto: 'Licencia: desde 15 días antes del vencimiento, los administradores ven un cartel de aviso; vencida, hay unos días de gracia con un cartel para todos, y después la pantalla de ingreso pide la licencia nueva.' },
      { tipo: 'agregado', texto: 'Administración → Sucursales y ramas (sólo superadministrador): ahora se pueden agregar sucursales y ramas de vehículo, cambiarles el nombre, ordenarlas y sacarlas de la lista. Si se cambia un nombre, lo ya cargado con el anterior se sigue leyendo bien. El cambio llega a las otras computadoras al abrir el programa.' },
      { tipo: 'agregado', texto: 'Administración → Marca (sólo superadministrador): se puede cambiar el nombre del programa, el nombre de la agencia que firma los mensajes, presupuestos y reportes, el color principal y el logo. El cambio llega a las otras computadoras al abrir el programa.' },
      { tipo: 'modificado', texto: 'Seguridad: al ingresar con internet, el usuario y la contraseña ahora los comprueba el servidor de la agencia, y cada persona queda identificada ante él. Para ingresar no cambia nada: mismo usuario y misma contraseña, y sin internet se sigue entrando como siempre.' },
      { tipo: 'modificado', texto: 'Seguridad: si a alguien lo desactivan o le cambian la contraseña desde otra computadora, su sesión se cierra en menos de un minuto (antes podía tardar hasta quince).' },
      { tipo: 'modificado', texto: 'Ticketeadora: el comprobante ahora se manda en el formato propio de la impresora (ESC/POS), con su letra interna, en vez de dibujarlo como una página por el driver de Windows. Así se terminan las letras con huecos, los textos corridos o cortados y los problemas de tipografía. El contenido y el orden del ticket son los mismos.' },
      { tipo: 'modificado', texto: 'Administración → Impresora: con ticketeadora ya no se elige la tipografía (la pone la impresora) y «Intensidad» pasa a poner el ticket en negrita. El ajuste horizontal y la tipografía siguen valiendo para la impresora común A4.' },
      { tipo: 'modificado', texto: 'Actualizaciones: ahora se bajan del servidor de la agencia. Si el servidor no responde, se siguen bajando de GitHub como siempre. En Administración → Acerca de dice de dónde vino la última.' },
      { tipo: 'modificado', texto: 'El instalador quedó preparado para salir firmado (así Windows deja de mostrar el aviso «Windows protegió su PC» al instalar). Empieza a firmarse cuando la agencia tenga su certificado.' },
    ],
  },
  {
    version: '18.1.2',
    fecha: '2026-11-12',
    cambios: [
      { tipo: 'agregado', texto: 'Permisos: ahora se pueden crear roles propios además de Administrador y Usuario (por ejemplo «Caja» o «Siniestros»). Se elige el rol en una lista, se le pone nombre y se define módulo por módulo: «Permitido» (lectura y escritura), «Solo lectura» o «Sin permiso» (el módulo no se muestra). El rol se asigna a cada persona en Administración → Usuarios.' },
      { tipo: 'agregado', texto: 'Autorizaciones puntuales: cada rol puede tener tildado «Puede solicitar autorizaciones puntuales». Esa persona ve en la barra superior una llave para pedir acceso a un módulo que no tiene (sólo lectura, o lectura y escritura) y explicar para qué. Quien puede resolver (el superadministrador o un rol con «Puede resolver») autoriza, deja solo lectura o deniega, elige cuánto dura el acceso y puede escribir un mensaje, que le llega a quien pidió en su campana.' },
      { tipo: 'modificado', texto: 'Permisos: los niveles ahora se llaman «Permitido», «Solo lectura» y «Sin permiso». La barra superior muestra el nombre del rol de cada persona.' },
    ],
  },
  {
    version: '18.1.1',
    fecha: '2026-11-11',
    cambios: [
      { tipo: 'modificado', texto: 'Asistente con IA: si se le pregunta algo que no tiene que ver con el programa, contesta «No puedo responder eso porque no tiene que ver con el software.» y no lo responde.' },
      { tipo: 'modificado', texto: 'Asistente con IA: si se le pide algo que va contra las reglas de uso de Claude, contesta «Esa pregunta viola los términos y condiciones de Claude.»' },
      { tipo: 'agregado', texto: 'Reportar error y Sugerir mejora: al apretar «Enviar», la IA lee el reporte y las capturas y agrega al pedido qué puede estar pasando y qué conviene revisar, para que se resuelva más rápido. Tarda unos segundos más; si la IA no está disponible, el reporte sale igual.' },
      { tipo: 'corregido', texto: 'Cartera: ATM volvía a fallar al confirmar cliente por cliente («ATM respondió 401 a policiesByDni»). Ya se conecta con la cuenta de ATM cargada y confirma las pólizas.' },
    ],
  },
  {
    version: '18.1.0',
    fecha: '2026-11-11',
    cambios: [
      { tipo: 'modificado', texto: 'En el menú, «Mi link» ahora se llama «Mi tienda», y sus renglones pasaron a «Presentación», «Pedidos», «Denuncias» e «Indicadores». Funciona igual.' },
      { tipo: 'agregado', texto: 'Asistente con IA: el círculo de abajo a la derecha, en cualquier pantalla. Se le pregunta en palabras comunes («¿qué pólizas vencen esta semana?», «¿cómo viene la mora?») y contesta con los datos del programa y sugerencias. Sólo consulta: no puede cargar, cambiar ni borrar nada.' },
      { tipo: 'agregado', texto: 'El asistente ve lo mismo que la persona que pregunta, según su rol y sus permisos: nunca muestra claves, usuarios ni configuración, y a los usuarios no les muestra la plata de la agencia (sólo la caja, la mora y las métricas de su sucursal).' },
      { tipo: 'agregado', texto: 'Lo activa el superadministrador cargando la clave de Anthropic desde el mismo asistente (botón de la llave). Se carga una sola vez y llega a todas las computadoras. El esfuerzo (bajo, medio o alto) se elige solo según la consulta.' },
    ],
  },
  {
    version: '18.0.0',
    fecha: '2026-11-10',
    cambios: [
      { tipo: 'agregado', texto: 'Cartera → Flotas: las empresas con 6 o más pólizas de autos con el mismo nombre aparecen solas como flota. Se busca por nombre y, al desplegar, se ven todos los autos. No hay nada que cargar.' },
      { tipo: 'agregado', texto: 'Administración → Ciberseguridad → Control de horarios (sólo superadministrador, opcional): se define en qué horario puede trabajar cada rol (Administradores y Usuarios por separado), sucursal por sucursal. Fuera de horario no se puede ingresar y aparece «Pedir excepción al super-administrador».' },
      { tipo: 'agregado', texto: 'Control de horarios: además de la hora, se eligen los días de trabajo de cada rol (por ejemplo, lunes a sábado) y se cargan los feriados de cada sucursal; en un feriado o en un día sin trabajo tampoco se puede ingresar, salvo con una excepción. «Copiar a todas las sucursales» repite un horario en las demás.' },
      { tipo: 'agregado', texto: 'Aviso de fin de turno: 30 minutos antes de que termine el horario, el programa hace un zumbido y muestra una ventana amarilla con «Aceptar» o «Pedir excepción al super-administrador». Al llegar la hora, la sesión se cierra sola y se corta la conexión con el servidor.' },
      { tipo: 'agregado', texto: 'El superadministrador recibe cada pedido de excepción con la persona, la hora, la dirección IP y la localidad, y decide si aprobar (30 minutos, 1, 2 o 4 horas) o rechazar. Todos los pedidos quedan en un registro, se aprueben o no.' },
      { tipo: 'modificado', texto: 'El rol «Empleado» pasó a llamarse «Usuario» en todo el programa (permisos, ayuda y listas). Sus permisos y las cuentas existentes no cambian.' },
      { tipo: 'agregado', texto: 'Administración → Ciberseguridad → Autorizaciones de IP (sólo superadministrador, opcional): se elige qué computadoras pueden usar el programa. Con el control activado, una computadora que no está en la lista no puede ingresar ni conectarse al servidor, aunque tenga usuario y contraseña. Viene apagado y con las computadoras de la agencia ya cargadas.' },
      { tipo: 'agregado', texto: 'Autorizaciones de IP: lista de IP autorizadas con buscador, botón «Desautorizar» y un formulario para autorizar una IP nueva con un nombre para reconocerla. Muestra también las IP de la computadora en la que estás, para autorizarla con un clic.' },
    ],
  },
  {
    version: '17.11.0',
    fecha: '2026-11-06',
    cambios: [
      { tipo: 'modificado', texto: 'Inicio → Podio de altas: ahora se elige el año y el mes en dos listas separadas (primero Año y después Mes), en vez de una sola lista con todos los meses juntos.' },
      { tipo: 'corregido', texto: 'Ticketeadora: el ticket ya no se parte en dos hojas, así que la guillotina no corta más en el medio del pie («…CON LOS DE LA / PÓLIZA.»). Además queda más papel al final para que el corte caiga después de la última línea.' },
      { tipo: 'agregado', texto: 'Administración → Impresora: «Tipografía del ticket» (Courier New, Lucida Console o Consolas) e «Intensidad del texto» (Normal a Máxima), para que las letras chicas del ticket salgan más oscuras y parejas sin tocar el driver de Windows. Se prueba con «Imprimir una prueba».' },
      { tipo: 'agregado', texto: 'Clientes → Pagos: cada pago tiene su botón «Imprimir», que saca en la ticketeadora el comprobante de ese pago con el mismo número de ticket que ya tenía (no gasta uno nuevo).' },
      { tipo: 'corregido', texto: 'Ticketeadora: el ticket ya no sale corrido hacia la derecha ni se cortan los nombres. Si en tu impresora todavía queda movido, en Administración → Impresora hay un «Ajuste horizontal del texto (mm)» para centrarlo.' },
      { tipo: 'corregido', texto: 'Ticketeadora: el texto del ticket ocupa un poco menos de ancho, para que no se corten las palabras en el borde derecho del papel.' },
      { tipo: 'agregado', texto: 'Clientes → Pagos: botón «Imprimir pagos (ticketeadora)». Saca en la ticketeadora el resumen de los pagos del cliente con todos sus datos: fecha, importe, medio, período, compañía, póliza, patente, sucursal, quién cobró, número de ticket y observaciones. No gasta número de ticket ni es un comprobante de pago.' },
      { tipo: 'agregado', texto: 'Pólizas: al abrir una póliza hay dos botones nuevos, «Imprimir» y «PDF». Sacan una hoja A4 prolija con todos los datos: el asegurado, la póliza, la vigencia, el riesgo (vehículo, motor, chasis…), observaciones, pagos y siniestros. Imprime en la impresora de documentos elegida en Administración → Impresora, nunca en la ticketeadora. Sale lo que está guardado: si cambiaste algo, guardá antes.' },
      { tipo: 'agregado', texto: 'Planilla del mes: en el detalle de cada fila (el panel de la derecha) hay un botón «Ver ficha del cliente» que abre directo la ficha con sus pólizas, pagos, siniestros y demás.' },
      { tipo: 'modificado', texto: 'Planilla del mes: en un mes ya cerrado ahora también los empleados pueden usar «Registrar pago», para cobrar la cuota atrasada de ese mes (por ejemplo, la de octubre ya cerrado). El resto del mes cerrado sigue siendo sólo para consultar.' },
      { tipo: 'corregido', texto: 'Registrar pago: al elegir «Sólo la de (mes anterior)» (cuota vencida) ya no aparece el recuadro del pago adelantado del mes que viene, que no tenía nada que ver.' },
      { tipo: 'agregado', texto: 'Podio de altas (Inicio): cada sucursal tiene ahora el botón «Ver gráficos» con los de su propia cartera: evolución de seguros activos, altas y bajas mes a mes, seguros por compañía, bajas por motivo, morosidad de las cuotas y siniestros abiertos. Lo ve cualquiera que ve el podio.' },
      { tipo: 'corregido', texto: 'Galeno (imprimir un documento): el campo «Riesgo» sólo acepta el número del vehículo en la póliza. Si se escribía texto (como «todo riesgo») salía el error «For input string»; ahora no deja escribirlo y, si llega igual, avisa qué poner.' },
      { tipo: 'corregido', texto: 'ATM (motos): si la versión de la moto existe igual en ATM (por ejemplo TNT 752S de Benelli) se elige sola, aunque el modelo del catálogo sea una categoría como «CALLE MAS DE 600 CC». Antes había que cargarla a mano.' },
      { tipo: 'corregido', texto: 'Equidad y Mercantil Andina: si la versión del vehículo existe tal cual en la compañía (por ejemplo TIGGO 2 1.5 4X2 PRO CONFORT) se elige sola, aunque haya otra parecida con una palabra más (CVT). Antes pedía elegirla a mano.' },
      { tipo: 'corregido', texto: 'Mercantil Andina: ahora reconoce solo el modelo cuando se llama igual en su lista (por ejemplo SPIN), en vez de pedir que se lo elija a mano.' },
      { tipo: 'corregido', texto: 'Multicotizador: si el asegurado es persona jurídica, ya no se piden Sexo ni Fecha de nacimiento.' },
    ],
  },
  {
    version: '17.10.0',
    fecha: '2026-11-06',
    cambios: [
      { tipo: 'corregido', texto: 'Equidad: la compañía devuelve su moneda con el código vacío y ahora se le manda así, tal cual, con lo que vuelven a aparecer la vigencia, la forma de pago y las cuotas. Si igual no contesta, el campo dice con qué códigos se probó.' },
      { tipo: 'corregido', texto: 'Equidad: si la compañía no informa el código de la moneda, el cotizador prueba los códigos corrientes hasta que le devuelva los modos de facturación (vigencia), formas de pago y cuotas, y lo avisa en la tarjeta.' },
      { tipo: 'agregado', texto: 'Impresora: ahora se puede configurar una impresora común (hojas A4) para los documentos grandes, como los presupuestos, a la vez que la ticketeadora de los comprobantes. Se elige en Administración → Impresora; sin elegirla, imprimir sigue abriendo el diálogo de Windows.' },
      { tipo: 'corregido', texto: 'Equidad: si una lista de la compañía (moneda, vigencia, forma de pago o cuotas) llega vacía, el formulario ya no queda trabado: prueba con la otra moneda y, si igual no hay opciones, dice qué contestó Equidad.' },
      { tipo: 'modificado', texto: 'Multicotizador: el comparativo ahora muestra una tarjeta por cotización, separadas por tipo de cobertura y ordenadas de la más barata (a la izquierda) a la más cara, con desplazamiento horizontal.' },
      { tipo: 'agregado', texto: 'Asegurados: filtro por aseguradora y por origen del dato. Cada aseguradora dice si la confirmó su API (Galeno, ATM, Equidad) o si sale de la cartera (VPS).' },
      { tipo: 'modificado', texto: 'Asegurados: diseño nuevo con tarjetas de resumen, estado de cada API, barra rápida de aseguradoras y una tabla más clara.' },
      { tipo: 'corregido', texto: 'Equidad: el ingreso a la API prueba también el usuario de servicio (Basic) con el usuario de la API, y el error dice qué revisar.' },
      { tipo: 'modificado', texto: 'Equidad: la cotización se manda con la forma del ejemplo que dio la compañía.' },
      { tipo: 'modificado', texto: 'Equidad: la cotización va con el usuario de la API como sistema de origen, como indicó la compañía.' },
      { tipo: 'corregido', texto: 'Equidad: cuando el usuario de servicio pasa y la que falla es la contraseña de aplicación, el error lo dice así, con el código de Equidad.' },
      { tipo: 'corregido', texto: 'Equidad: se leen bien los productores, las monedas y las categorías de IVA (tenían mal la dirección del servicio), y la rama de autos por defecto pasa a ser la 1.' },
      { tipo: 'corregido', texto: 'El cartel «Cambios recientes» vuelve a aparecer después de cada actualización, también en la beta.' },
    ],
  },
  {
    version: '17.9.0',
    fecha: '2026-11-04',
    cambios: [
      { tipo: 'agregado', texto: 'Marketing → Redes: pestaña TikTok por sucursal para vincular la cuenta y publicar videos ahora o programados.' },
      { tipo: 'agregado', texto: 'Administración → Redes sociales: la app de TikTok de cada sucursal, guardada cifrada sólo en el servidor.' },
    ],
  },
  {
    version: '17.8.0',
    fecha: '2026-11-03',
    cambios: [
      { tipo: 'modificado', texto: 'Mi link: una página por sucursal. El superadministrador ve la lista de sucursales y configura cada una.' },
      { tipo: 'corregido', texto: 'Tema oscuro: se leen bien las etiquetas de la lista de cambios.' },
    ],
  },
  {
    version: '17.7.5',
    fecha: '2026-10-31',
    cambios: [
      { tipo: 'agregado', texto: 'Cartel «Cambios recientes» al ingresar después de cada actualización y botón «Históricos» en Acerca de.' },
      { tipo: 'agregado', texto: 'Mi link: sección nueva con Mi página, Solicitudes, Siniestros y Métricas.' },
      { tipo: 'modificado', texto: 'Cartera: Grupos pasa a llamarse Flotas, con indicador y pestaña de almacenamiento en la nube.' },
      { tipo: 'modificado', texto: 'Cartera y Cobranzas: grupos de menú con sus listados (Asegurados, Pólizas, Siniestros, Vencimientos, Rechazos y Comisiones).' },
      { tipo: 'agregado', texto: 'Multicotizador: opción «Otro» (no binario / X) en Sexo, y DNI y CUIT con formato mientras se escriben.' },
      { tipo: 'corregido', texto: 'IMPUTADOS sin encabezados: la sincronización vuelve a subir y bajar los pagos.' },
    ],
  },
  {
    version: '17.7.3',
    fecha: '2026-10-31',
    cambios: [
      { tipo: 'agregado', texto: 'Impresora común (hoja A4) como alternativa a la ticketeadora térmica.' },
      { tipo: 'modificado', texto: 'Multicotizador: el modelo espera al año; se agregan «Otros usos» y la marca «Otro rastreador».' },
      { tipo: 'corregido', texto: 'Redes sociales: el ejemplo de la dirección de vuelta ya no lleva el dominio de la agencia.' },
      { tipo: 'corregido', texto: 'Equidad: la URL base se corta en /servlet/ y se limpian los espacios invisibles al pegar.' },
    ],
  },
  {
    version: '17.7.2',
    fecha: '2026-10-22',
    cambios: [
      { tipo: 'agregado', texto: 'Multicotizador con sublista: cotizar auto y moto, cotizaciones, planes y emisiones.' },
      { tipo: 'modificado', texto: 'Multicotizador: formulario en grilla 2×2 (asegurado, vehículo, cotización y accesorios).' },
      { tipo: 'corregido', texto: 'Mercantil: si con débito contesta MCA500, se cotiza con cupón y se explica el error sin el JSON crudo.' },
    ],
  },
  {
    version: '17.7.1',
    fecha: '2026-10-20',
    cambios: [{ tipo: 'modificado', texto: 'Mercantil: se cotiza con la forma real de su API.' }],
  },
]

/** `17.7.5-beta.41` → `[17, 7, 5]` */
function partes(version: string): number[] {
  return version
    .split('-')[0]!
    .split('.')
    .map((parte) => Number.parseInt(parte, 10) || 0)
}

export function compararVersiones(a: string, b: string): number {
  const x = partes(a)
  const y = partes(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diferencia = (x[i] ?? 0) - (y[i] ?? 0)
    if (diferencia !== 0) return diferencia
  }
  return 0
}

/**
 * Las versiones que hay que mostrar al ingresar: las posteriores a la última que esa persona vio y hasta la
 * instalada. Si nunca vio ninguna, sólo la actual (no se vuelca todo el historial de golpe).
 *
 * Cada actualización muestra el cartel: si la versión instalada cambió pero no hay una entrada más nueva que
 * la vista (una beta nueva del mismo número, 17.9.1-beta.5 → 17.9.1-beta.6), se vuelve a mostrar la entrada
 * de la versión instalada, que en la beta va sumando renglones con cada cambio.
 */
export function cambiosPendientes(versionActual: string, ultimaVista: string | null, historial = HISTORIAL_DE_CAMBIOS): VersionConCambios[] {
  const hastaActual = historial.filter((entrada) => compararVersiones(entrada.version, versionActual) <= 0)
  if (!ultimaVista) return hastaActual.slice(0, 1)
  if (ultimaVista === versionActual) return []
  const nuevas = hastaActual.filter((entrada) => compararVersiones(entrada.version, ultimaVista) > 0)
  if (nuevas.length > 0) return nuevas
  return hastaActual.filter((entrada) => compararVersiones(entrada.version, versionActual) === 0).slice(0, 1)
}
