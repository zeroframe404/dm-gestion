// Forma de la API que la precarga expone al renderer como `window.dm`.
import type { ArgumentosDe, DatosDeEvento, NombreCanal, NombreEvento, RespuestaDe } from './canales'

/** Convierte la firma síncrona de un canal en la función asíncrona que ve el renderer. */
type Remota<C extends NombreCanal> = (...args: ArgumentosDe<C>) => Promise<RespuestaDe<C>>

/** Suscripción a un evento del proceso principal. Devuelve la función para desuscribirse. */
type Suscripcion<E extends NombreEvento> = (escuchar: (datos: DatosDeEvento<E>) => void) => () => void

export interface ApiDm {
  auth: {
    ingresar: Remota<'auth:ingresar'>
    salir: Remota<'auth:salir'>
    sesion: Remota<'auth:sesion'>
    cambiarClave: Remota<'auth:cambiarClave'>
    estadoDeAcceso: Remota<'auth:estadoDeAcceso'>
    alCambiarAcceso: Suscripcion<'auth:estadoDeAcceso'>
    alCerrarSesion: Suscripcion<'auth:sesionCerrada'>
    alActualizarSesion: Suscripcion<'auth:sesionActualizada'>
  }
  sucursales: {
    listar: Remota<'sucursales:listar'>
  }
  usuarios: {
    listar: Remota<'usuarios:listar'>
    crear: Remota<'usuarios:crear'>
    editar: Remota<'usuarios:editar'>
    cambiarActivo: Remota<'usuarios:cambiarActivo'>
    archivar: Remota<'usuarios:archivar'>
    resetearClave: Remota<'usuarios:resetearClave'>
    estado: Remota<'usuarios:estado'>
    subirLocales: Remota<'usuarios:subirLocales'>
  }
  permisos: {
    mios: Remota<'permisos:mios'>
    matriz: Remota<'permisos:matriz'>
    guardar: Remota<'permisos:guardar'>
    alCambiar: Suscripcion<'permisos:cambiaron'>
  }
  autorizaciones: {
    estado: Remota<'autorizaciones:estado'>
    pedir: Remota<'autorizaciones:pedir'>
    resolver: Remota<'autorizaciones:resolver'>
    marcarVistas: Remota<'autorizaciones:marcarVistas'>
  }
  eliminacion: {
    vistaPrevia: Remota<'eliminacion:vistaPrevia'>
    borrar: Remota<'eliminacion:borrar'>
  }
  flotas: {
    listar: Remota<'flotas:listar'>
  }
  duplicados: {
    listar: Remota<'duplicados:listar'>
    fusionarClientes: Remota<'duplicados:fusionarClientes'>
    fusionarPolizas: Remota<'duplicados:fusionarPolizas'>
    vistaPreviaCuota: Remota<'duplicados:vistaPreviaCuota'>
    sacarCuota: Remota<'duplicados:sacarCuota'>
    vistaPreviaBaja: Remota<'duplicados:vistaPreviaBaja'>
    sacarBaja: Remota<'duplicados:sacarBaja'>
  }
  config: {
    estadoGoogle: Remota<'config:estadoGoogle'>
    guardarGoogle: Remota<'config:guardarGoogle'>
    googleEnLaAgencia: Remota<'config:googleEnLaAgencia'>
    traerGoogle: Remota<'config:traerGoogle'>
    plantillaAviso: Remota<'config:plantillaAviso'>
    guardarPlantillaAviso: Remota<'config:guardarPlantillaAviso'>
  }
  vps: {
    estado: Remota<'vps:estado'>
    migrar: Remota<'vps:migrar'>
  }
  cartera: {
    planilla: Remota<'cartera:planilla'>
    editarCelda: Remota<'cartera:editarCelda'>
    prepararAviso: Remota<'cartera:prepararAviso'>
    marcarAvisado: Remota<'cartera:marcarAvisado'>
    registrarPago: Remota<'cartera:registrarPago'>
    imputarAdelanto: Remota<'cartera:imputarAdelanto'>
    darDeBaja: Remota<'cartera:darDeBaja'>
    editarBaja: Remota<'cartera:editarBaja'>
    deshacerBaja: Remota<'cartera:deshacerBaja'>
    reactivarBaja: Remota<'cartera:reactivarBaja'>
    bajas: Remota<'cartera:bajas'>
    deudoresDelMes: Remota<'cartera:deudoresDelMes'>
    cerrarMes: Remota<'cartera:cerrarMes'>
    abrirMesAutomatico: Remota<'cartera:abrirMesAutomatico'>
    estadoDelCierre: Remota<'cartera:estadoDelCierre'>
    deshacerCierre: Remota<'cartera:deshacerCierre'>
    historialDeFila: Remota<'cartera:historialDeFila'>
    deshacerHistorial: Remota<'cartera:deshacerHistorial'>
  }
  rechazos: {
    avisar: Remota<'rechazos:avisar'>
    listar: Remota<'rechazos:listar'>
    cambiarEstado: Remota<'rechazos:cambiarEstado'>
    avisos: Remota<'rechazos:avisos'>
    marcarVistos: Remota<'rechazos:marcarVistos'>
    resolver: Remota<'rechazos:resolver'>
  }
  companias: {
    listar: Remota<'companias:listar'>
    editar: Remota<'companias:editar'>
  }
  cobranzas: {
    caja: Remota<'cobranzas:caja'>
    registrarPagoManual: Remota<'cobranzas:registrarPagoManual'>
    exportarCaja: Remota<'cobranzas:exportarCaja'>
    guardarMovimientoCaja: Remota<'cobranzas:guardarMovimientoCaja'>
    borrarMovimientoCaja: Remota<'cobranzas:borrarMovimientoCaja'>
    revisarPago: Remota<'cobranzas:revisarPago'>
    numeroDeTicket: Remota<'cobranzas:numeroDeTicket'>
    anularPago: Remota<'cobranzas:anularPago'>
    mora: Remota<'cobranzas:mora'>
    avisarMora: Remota<'cobranzas:avisarMora'>
    imputados: Remota<'cobranzas:imputados'>
    cambiarResultado: Remota<'cobranzas:cambiarResultado'>
    comisiones: Remota<'cobranzas:comisiones'>
  }
  almacenamiento: {
    estado: Remota<'almacenamiento:estado'>
    guardarTotal: Remota<'almacenamiento:guardarTotal'>
  }
  correo: {
    cuenta: Remota<'correo:cuenta'>
    guardar: Remota<'correo:guardar'>
    probar: Remota<'correo:probar'>
  }
  impresora: {
    estado: Remota<'impresora:estado'>
    guardar: Remota<'impresora:guardar'>
    prueba: Remota<'impresora:prueba'>
    guardarDocumentos: Remota<'impresora:guardarDocumentos'>
    imprimirPago: Remota<'impresora:imprimirPago'>
    imprimirPagosDeCliente: Remota<'impresora:imprimirPagosDeCliente'>
    establecerNumeroDeTicket: Remota<'impresora:establecerNumeroDeTicket'>
    direcciones: Remota<'impresora:direcciones'>
    guardarDirecciones: Remota<'impresora:guardarDirecciones'>
    /** El cartel de «¿imprimo el comprobante?» después de registrar un pago. */
    alPedirTicket: Suscripcion<'impresora:preguntar'>
  }
  clientes: {
    listar: Remota<'clientes:listar'>
    buscar: Remota<'clientes:buscar'>
    ficha: Remota<'clientes:ficha'>
    localidades: Remota<'clientes:localidades'>
    crear: Remota<'clientes:crear'>
    porDocumento: Remota<'clientes:porDocumento'>
    leerPoliza: Remota<'clientes:leerPoliza'>
    altaDesdePoliza: Remota<'clientes:altaDesdePoliza'>
    editar: Remota<'clientes:editar'>
    agregarNota: Remota<'clientes:agregarNota'>
    crearTarea: Remota<'clientes:crearTarea'>
    cambiarEstadoDeTarea: Remota<'clientes:cambiarEstadoDeTarea'>
    cuotasDelMes: Remota<'clientes:cuotasDelMes'>
    deudores: Remota<'clientes:deudores'>
    exportarDeudores: Remota<'clientes:exportarDeudores'>
  }
  siniestros: {
    crear: Remota<'siniestros:crear'>
    listar: Remota<'siniestros:listar'>
    ficha: Remota<'siniestros:ficha'>
    buscar: Remota<'siniestros:buscar'>
    alta: Remota<'siniestros:alta'>
    cambiarEstado: Remota<'siniestros:cambiarEstado'>
    editar: Remota<'siniestros:editar'>
    agregarObservacion: Remota<'siniestros:agregarObservacion'>
    adjuntar: Remota<'siniestros:adjuntar'>
    adjuntarArchivos: Remota<'siniestros:adjuntarArchivos'>
    abrirAdjunto: Remota<'siniestros:abrirAdjunto'>
    borrarAdjunto: Remota<'siniestros:borrarAdjunto'>
    crearTarea: Remota<'siniestros:crearTarea'>
    cambiarEstadoDeTarea: Remota<'siniestros:cambiarEstadoDeTarea'>
  }
  riesgos: {
    listar: Remota<'riesgos:listar'>
    editar: Remota<'riesgos:editar'>
    crear: Remota<'riesgos:crear'>
  }
  amp: {
    listar: Remota<'amp:listar'>
    cambiarResuelto: Remota<'amp:cambiarResuelto'>
  }
  polizas: {
    listar: Remota<'polizas:listar'>
    ver: Remota<'polizas:ver'>
    deCliente: Remota<'polizas:deCliente'>
    vehiculosDeCliente: Remota<'polizas:vehiculosDeCliente'>
    catalogos: Remota<'polizas:catalogos'>
    validarCobertura: Remota<'polizas:validarCobertura'>
    patenteDadaDeBaja: Remota<'polizas:patenteDadaDeBaja'>
    crear: Remota<'polizas:crear'>
    editar: Remota<'polizas:editar'>
    darDeBaja: Remota<'polizas:darDeBaja'>
    guardarPdf: Remota<'polizas:guardarPdf'>
    imprimir: Remota<'polizas:imprimir'>
    documentosDeCompania: Remota<'polizas:documentosDeCompania'>
    bajarDocumentoDeCompania: Remota<'polizas:bajarDocumentoDeCompania'>
    buscarParaObtener: Remota<'polizas:buscarParaObtener'>
    obtenerDeCompania: Remota<'polizas:obtenerDeCompania'>
    guardarObtenida: Remota<'polizas:guardarObtenida'>
    leerObtenida: Remota<'polizas:leerObtenida'>
    imprimirHojas: Remota<'polizas:imprimirHojas'>
    whatsappObtenida: Remota<'polizas:whatsappObtenida'>
    mailObtenida: Remota<'polizas:mailObtenida'>
    adjuntos: Remota<'polizas:adjuntos'>
    adjuntarArchivos: Remota<'polizas:adjuntarArchivos'>
    adjuntar: Remota<'polizas:adjuntar'>
    abrirAdjunto: Remota<'polizas:abrirAdjunto'>
    borrarAdjunto: Remota<'polizas:borrarAdjunto'>
  }
  reglas: {
    matriz: Remota<'reglas:matriz'>
    crear: Remota<'reglas:crear'>
    editar: Remota<'reglas:editar'>
    borrar: Remota<'reglas:borrar'>
    vigentes: Remota<'reglas:vigentes'>
  }
  /** Módulo Compañías: las listas de consulta del mostrador. */
  referencias: {
    listas: Remota<'referencias:listas'>
    antiguedad: Remota<'referencias:antiguedad'>
    guardarOrganizador: Remota<'referencias:guardarOrganizador'>
    borrarOrganizador: Remota<'referencias:borrarOrganizador'>
    moverOrganizador: Remota<'referencias:moverOrganizador'>
    guardarPrecio: Remota<'referencias:guardarPrecio'>
    borrarPrecio: Remota<'referencias:borrarPrecio'>
    guardarGrua: Remota<'referencias:guardarGrua'>
    borrarGrua: Remota<'referencias:borrarGrua'>
    guardarClausula: Remota<'referencias:guardarClausula'>
    borrarClausula: Remota<'referencias:borrarClausula'>
    estadoCompartido: Remota<'referencias:estadoCompartido'>
    publicar: Remota<'referencias:publicar'>
    adoptar: Remota<'referencias:adoptar'>
  }
  renovaciones: {
    bandeja: Remota<'renovaciones:bandeja'>
    sugerencia: Remota<'renovaciones:sugerencia'>
    actualizar: Remota<'renovaciones:actualizar'>
    renovar: Remota<'renovaciones:renovar'>
    noRenueva: Remota<'renovaciones:noRenueva'>
  }
  /**
   * El canal en vivo con la base de la agencia (14.0). Está aparte de `sincronizacion` porque son dos
   * cosas distintas: aquélla cuenta qué pasa con los datos (cuántos cambios esperan, cuándo fue la
   * última bajada) y ésta si HAY con quién hablar, que es lo que decide si los botones que escriben
   * están encendidos o apagados.
   */
  conexion: {
    estado: Remota<'conexion:estado'>
    alCambiar: Suscripcion<'conexion:estado'>
  }
  /**
   * La foto y el color de cada persona de la agencia (14.0): lo que dibuja el avatar de la barra, las
   * burbujas de la presencia y el anillo de color alrededor de la celda que alguien está editando.
   */
  perfiles: {
    listar: Remota<'perfiles:listar'>
    guardarMio: Remota<'perfiles:guardarMio'>
    /** Sólo administradores: la foto o el color de otra persona. */
    guardarDe: Remota<'perfiles:guardarDe'>
    alCambiar: Suscripcion<'perfiles:cambiaron'>
  }
  /**
   * Quién está trabajando en qué (14.0). `foco` es lo que esta computadora reporta —la celda, la ficha
   * o la pantalla donde está parada— y `presencia` es la foto de todas las demás.
   */
  vivo: {
    foco: Remota<'vivo:foco'>
    presencia: Remota<'vivo:presencia'>
    alCambiarLaPresencia: Suscripcion<'presencia:cambio'>
  }
  /**
   * Las llamadas de voz de a dos (14.0). El audio lo maneja el renderer con una `RTCPeerConnection`; por
   * acá pasa nada más la señalización, que es lo que el proceso principal sabe mandar por el canal.
   */
  llamadas: {
    invitar: Remota<'llamadas:invitar'>
    aceptar: Remota<'llamadas:aceptar'>
    rechazar: Remota<'llamadas:rechazar'>
    colgar: Remota<'llamadas:colgar'>
    senal: Remota<'llamadas:senal'>
    ice: Remota<'llamadas:ice'>
    estado: Remota<'llamadas:estado'>
    alPasarAlgo: Suscripcion<'llamadas:evento'>
  }
  sincronizacion: {
    estado: Remota<'sincronizacion:estado'>
    panel: Remota<'sincronizacion:panel'>
    ahora: Remota<'sincronizacion:ahora'>
    reintentar: Remota<'sincronizacion:reintentar'>
    respaldarAhora: Remota<'sincronizacion:respaldarAhora'>
    alCambiarEstado: Suscripcion<'sincronizacion:estado'>
    /** Bajaron datos de otra computadora: qué pestañas cambiaron, para que la pantalla se recargue. */
    alCambiarLosDatos: Suscripcion<'datos:cambiaron'>
    /**
     * Un cambio de esta computadora no entró porque la base ya decía otra cosa (14.0). Cuelga de
     * `sincronizacion` y no de `conexion` porque es una novedad DE LOS DATOS —qué pasó con lo que se
     * cargó acá—, no del estado del canal.
     */
    alPisarUnDato: Suscripcion<'datos:pisados'>
  }
  /** Los respaldos del SERVIDOR, no los .xlsx de esta computadora (ésos están en `sincronizacion`). */
  respaldos: {
    listar: Remota<'respaldos:listar'>
    crear: Remota<'respaldos:crear'>
    restaurar: Remota<'respaldos:restaurar'>
  }
  leads: {
    listar: Remota<'leads:listar'>
    ficha: Remota<'leads:ficha'>
    crear: Remota<'leads:crear'>
    editar: Remota<'leads:editar'>
    cambiarEstado: Remota<'leads:cambiarEstado'>
    agregarNota: Remota<'leads:agregarNota'>
    convertir: Remota<'leads:convertir'>
  }
  presupuestos: {
    listar: Remota<'presupuestos:listar'>
    ficha: Remota<'presupuestos:ficha'>
    crear: Remota<'presupuestos:crear'>
    guardar: Remota<'presupuestos:guardar'>
    enviar: Remota<'presupuestos:enviar'>
    aceptar: Remota<'presupuestos:aceptar'>
    rechazar: Remota<'presupuestos:rechazar'>
    guardarPdf: Remota<'presupuestos:guardarPdf'>
    imprimir: Remota<'presupuestos:imprimir'>
    adjuntos: Remota<'presupuestos:adjuntos'>
    adjuntarArchivos: Remota<'presupuestos:adjuntarArchivos'>
    adjuntar: Remota<'presupuestos:adjuntar'>
    abrirAdjunto: Remota<'presupuestos:abrirAdjunto'>
    borrarAdjunto: Remota<'presupuestos:borrarAdjunto'>
  }
  /** El chat interno de la agencia (12.8). */
  mensajes: {
    conversaciones: Remota<'mensajes:conversaciones'>
    contactos: Remota<'mensajes:contactos'>
    abrirCon: Remota<'mensajes:abrirCon'>
    crearGrupo: Remota<'mensajes:crearGrupo'>
    hilo: Remota<'mensajes:hilo'>
    enviar: Remota<'mensajes:enviar'>
    enviarConArchivos: Remota<'mensajes:enviarConArchivos'>
    /** El zumbido de Messenger: suena fuerte del otro lado y le sacude la ventana. Necesita conexión. */
    zumbar: Remota<'mensajes:zumbar'>
    /** La reacción de WhatsApp (14.0): con `null` —o con el mismo emoji— la saca. También necesita conexión. */
    reaccionar: Remota<'mensajes:reaccionar'>
    reintentar: Remota<'mensajes:reintentar'>
    marcarLeidos: Remota<'mensajes:marcarLeidos'>
    avisos: Remota<'mensajes:avisos'>
    borrar: Remota<'mensajes:borrar'>
    abrirAdjunto: Remota<'mensajes:abrirAdjunto'>
    contenidoDeAdjunto: Remota<'mensajes:contenidoDeAdjunto'>
    borrarAdjunto: Remota<'mensajes:borrarAdjunto'>
    estado: Remota<'mensajes:estado'>
    registro: Remota<'mensajes:registro'>
    imprimirRegistro: Remota<'mensajes:imprimirRegistro'>
    /** Llegó un mensaje nuevo de otra persona: acá es donde suena la campana. */
    alLlegarAlguno: Suscripcion<'mensajes:llegaron'>
    /** Se movió un tilde o salió algo de la cola: se redibuja y no suena nada. */
    alCambiarAlgo: Suscripcion<'mensajes:cambiaron'>
    /** Alguien zumbó: la ventana ya se sacude sola, esto es para el sonido y el cartelito. */
    alZumbar: Suscripcion<'mensajes:zumbido'>
  }
  tareas: {
    listar: Remota<'tareas:listar'>
    ficha: Remota<'tareas:ficha'>
    crear: Remota<'tareas:crear'>
    editar: Remota<'tareas:editar'>
    cambiarEstado: Remota<'tareas:cambiarEstado'>
    comentar: Remota<'tareas:comentar'>
    adjuntar: Remota<'tareas:adjuntar'>
    adjuntarArchivos: Remota<'tareas:adjuntarArchivos'>
    abrirAdjunto: Remota<'tareas:abrirAdjunto'>
    borrarAdjunto: Remota<'tareas:borrarAdjunto'>
    mias: Remota<'tareas:mias'>
    avisos: Remota<'tareas:avisos'>
    marcarVistos: Remota<'tareas:marcarVistos'>
    /** Alguien terminó una tarea: suena el aviso y las pantallas abiertas se refrescan. */
    alCompletarse: Suscripcion<'tareas:completada'>
    /** La sincronización trajo tareas de otra computadora: hay que volver a preguntar. */
    alCambiarDeAfuera: Suscripcion<'tareas:cambiaron'>
  }
  metricas: {
    tablero: Remota<'metricas:tablero'>
    estadisticas: Remota<'metricas:estadisticas'>
    podio: Remota<'metricas:podio'>
    podioHistorico: Remota<'metricas:podioHistorico'>
    panelDeSucursal: Remota<'metricas:panelDeSucursal'>
    altas: Remota<'metricas:altas'>
    /** El servidor recalculó una métrica y ya se guardó acá: qué claves cambiaron. */
    alActualizar: Suscripcion<'metricas:actualizaron'>
  }
  reportes: {
    catalogo: Remota<'reportes:catalogo'>
    vistaPrevia: Remota<'reportes:vistaPrevia'>
    exportar: Remota<'reportes:exportar'>
    planillaClasica: Remota<'reportes:planillaClasica'>
  }
  excel: {
    catalogo: Remota<'excel:catalogo'>
    filas: Remota<'excel:filas'>
    exportar: Remota<'excel:exportar'>
  }
  /** Los listados de Cartera y de Cobranzas (shared/listados/index.ts) y su exportación genérica a Excel. */
  listados: {
    asegurados: Remota<'listados:asegurados'>
    apisDeAsegurados: Remota<'listados:apisDeAsegurados'>
    consultarApisDeAsegurados: Remota<'listados:consultarApisDeAsegurados'>
    polizas: Remota<'listados:polizas'>
    siniestros: Remota<'listados:siniestros'>
    vencimientos: Remota<'listados:vencimientos'>
    cuotas: Remota<'listados:cuotas'>
    rechazos: Remota<'listados:rechazos'>
    comisiones: Remota<'listados:comisiones'>
    comisionesOpciones: Remota<'listados:comisionesOpciones'>
    exportarExcel: Remota<'listados:exportarExcel'>
  }
  marketing: {
    plantillas: Remota<'marketing:plantillas'>
    crearPlantilla: Remota<'marketing:crearPlantilla'>
    editarPlantilla: Remota<'marketing:editarPlantilla'>
    borrarPlantilla: Remota<'marketing:borrarPlantilla'>
    segmento: Remota<'marketing:segmento'>
    guardarSegmento: Remota<'marketing:guardarSegmento'>
    borrarSegmento: Remota<'marketing:borrarSegmento'>
    avisar: Remota<'marketing:avisar'>
  }
  vehiculos: {
    estado: Remota<'vehiculos:estado'>
    actualizar: Remota<'vehiculos:actualizar'>
    importaciones: Remota<'vehiculos:importaciones'>
    importarAhora: Remota<'vehiculos:importarAhora'>
    marcas: Remota<'vehiculos:marcas'>
    modelos: Remota<'vehiculos:modelos'>
    aniosDeMarca: Remota<'vehiculos:aniosDeMarca'>
    lineas: Remota<'vehiculos:lineas'>
    anios: Remota<'vehiculos:anios'>
    resolver: Remota<'vehiculos:resolver'>
    alProgresar: Suscripcion<'vehiculos:progreso'>
  }
  galeno: {
    estado: Remota<'galeno:estado'>
    guardarCredenciales: Remota<'galeno:guardarCredenciales'>
    borrarCredenciales: Remota<'galeno:borrarCredenciales'>
    probar: Remota<'galeno:probar'>
    planesComerciales: Remota<'galeno:planesComerciales'>
    marcas: Remota<'galeno:marcas'>
    modelos: Remota<'galeno:modelos'>
    anios: Remota<'galeno:anios'>
    subModelos: Remota<'galeno:subModelos'>
    tiposDePersona: Remota<'galeno:tiposDePersona'>
    codigoPostal: Remota<'galeno:codigoPostal'>
    modosDeFacturacion: Remota<'galeno:modosDeFacturacion'>
    condicionesDePago: Remota<'galeno:condicionesDePago'>
    formasDePago: Remota<'galeno:formasDePago'>
    equipoGnc: Remota<'galeno:equipoGnc'>
    equiposDeRastreo: Remota<'galeno:equiposDeRastreo'>
    clausulasDeAjuste: Remota<'galeno:clausulasDeAjuste'>
    accesorios: Remota<'galeno:accesorios'>
    categoriasIva: Remota<'galeno:categoriasIva'>
    codigosIIBB: Remota<'galeno:codigosIIBB'>
    tiposDeUso: Remota<'galeno:tiposDeUso'>
    tiposDeDocumento: Remota<'galeno:tiposDeDocumento'>
    nacionalidades: Remota<'galeno:nacionalidades'>
    sexos: Remota<'galeno:sexos'>
    estadosCiviles: Remota<'galeno:estadosCiviles'>
    bancos: Remota<'galeno:bancos'>
    tarjetasDeCredito: Remota<'galeno:tarjetasDeCredito'>
    cotizar: Remota<'galeno:cotizar'>
    emitir: Remota<'galeno:emitir'>
    emitirConInspeccion: Remota<'galeno:emitirConInspeccion'>
    reporte: Remota<'galeno:reporte'>
    detalleDePoliza: Remota<'galeno:detalleDePoliza'>
    detalleDeLiquidaciones: Remota<'galeno:detalleDeLiquidaciones'>
    imprimir: Remota<'galeno:imprimir'>
  },
  atm: {
    estado: Remota<'atm:estado'>
    guardarCredenciales: Remota<'atm:guardarCredenciales'>
    borrarCredenciales: Remota<'atm:borrarCredenciales'>
    traerDelServidor: Remota<'atm:traerDelServidor'>
    probar: Remota<'atm:probar'>
    actualizarTablas: Remota<'atm:actualizarTablas'>
    importarTablas: Remota<'atm:importarTablas'>
    opcionesDeEmision: Remota<'atm:opcionesDeEmision'>
    emitir: Remota<'atm:emitir'>
  }
  mercantil: {
    estado: Remota<'mercantil:estado'>
    guardarCredenciales: Remota<'mercantil:guardarCredenciales'>
    borrarCredenciales: Remota<'mercantil:borrarCredenciales'>
    traerDelServidor: Remota<'mercantil:traerDelServidor'>
    probar: Remota<'mercantil:probar'>
  }
  equidad: {
    estado: Remota<'equidad:estado'>
    guardarCredenciales: Remota<'equidad:guardarCredenciales'>
    borrarCredenciales: Remota<'equidad:borrarCredenciales'>
    traerDelServidor: Remota<'equidad:traerDelServidor'>
    probar: Remota<'equidad:probar'>
  }
  rus: {
    estado: Remota<'rus:estado'>
    guardarCredenciales: Remota<'rus:guardarCredenciales'>
    borrarCredenciales: Remota<'rus:borrarCredenciales'>
    traerDelServidor: Remota<'rus:traerDelServidor'>
    probar: Remota<'rus:probar'>
  }
  rivadavia: {
    estado: Remota<'rivadavia:estado'>
    guardarCredenciales: Remota<'rivadavia:guardarCredenciales'>
    borrarCredenciales: Remota<'rivadavia:borrarCredenciales'>
    traerDelServidor: Remota<'rivadavia:traerDelServidor'>
    probar: Remota<'rivadavia:probar'>
  }
  multicotizador: {
    aseguradoras: Remota<'multicotizador:aseguradoras'>
    localidades: Remota<'multicotizador:localidades'>
    cotizar: Remota<'multicotizador:cotizar'>
    cotizaciones: Remota<'multicotizador:cotizaciones'>
    planes: Remota<'multicotizador:planes'>
    emisiones: Remota<'multicotizador:emisiones'>
  },
  /** Mi link: la página pública de cada uno y lo que llega desde ella. Ver canales.ts. */
  miLink: {
    mia: Remota<'miLink:mia'>
    direccionLibre: Remota<'miLink:direccionLibre'>
    guardar: Remota<'miLink:guardar'>
    solicitudes: Remota<'miLink:solicitudes'>
    actualizarSolicitud: Remota<'miLink:actualizarSolicitud'>
    denuncias: Remota<'miLink:denuncias'>
    actualizarDenuncia: Remota<'miLink:actualizarDenuncia'>
    eliminarDenuncia: Remota<'miLink:eliminarDenuncia'>
    abrirArchivo: Remota<'miLink:abrirArchivo'>
    metricas: Remota<'miLink:metricas'>
    abrirPagina: Remota<'miLink:abrirPagina'>
    usuarios: Remota<'miLink:usuarios'>
    sucursales: Remota<'miLink:sucursales'>
    elegirSucursal: Remota<'miLink:elegirSucursal'>
  }
  /** Uso laboral: el horario de cada rol y los pedidos de excepción. Ver canales.ts. */
  horario: {
    estado: Remota<'horario:estado'>
    guardar: Remota<'horario:guardar'>
    registro: Remota<'horario:registro'>
    pendientes: Remota<'horario:pendientes'>
    resolver: Remota<'horario:resolver'>
    pedirEnSesion: Remota<'horario:pedirEnSesion'>
    pedirAlIngresar: Remota<'horario:pedirAlIngresar'>
    estadoDelPedidoAlIngresar: Remota<'horario:estadoDelPedidoAlIngresar'>
    alAvisarFinDeTurno: Suscripcion<'horario:aviso'>
    alResponderUnPedido: Suscripcion<'horario:respuesta'>
    alLlegarPedidos: Suscripcion<'horario:pedidos'>
  }
  /** La licencia de la agencia. Ver canales.ts. */
  licencia: {
    estado: Remota<'licencia:estado'>
    instalar: Remota<'licencia:instalar'>
    puestos: Remota<'licencia:puestos'>
    liberar: Remota<'licencia:liberar'>
    alCambiar: Suscripcion<'licencia:cambio'>
  }
  /** Ciberseguridad: registro, configuración, alertas y sesiones. Ver canales.ts. */
  seguridad: {
    config: Remota<'seguridad:config'>
    guardarConfig: Remota<'seguridad:guardarConfig'>
    panel: Remota<'seguridad:panel'>
    eventos: Remota<'seguridad:eventos'>
    alertas: Remota<'seguridad:alertas'>
    sesiones: Remota<'seguridad:sesiones'>
    cerrarSesion: Remota<'seguridad:cerrarSesion'>
    sinIngresar: Remota<'seguridad:sinIngresar'>
    cerrarPorInactividad: Remota<'seguridad:cerrarPorInactividad'>
  }
  /** Autorizaciones de IP (Ciberseguridad). Ver canales.ts. */
  ips: {
    estado: Remota<'ips:estado'>
    cambiarControl: Remota<'ips:cambiarControl'>
    autorizar: Remota<'ips:autorizar'>
    desautorizar: Remota<'ips:desautorizar'>
  }
  /** Cartera → Galeno: las novedades del portal (distinto de `galeno`, la API REST). Ver canales.ts. */
  galenoNovedades: {
    estado: Remota<'galenoNovedades:estado'>
    bandeja: Remota<'galenoNovedades:bandeja'>
    aplicar: Remota<'galenoNovedades:aplicar'>
    descartar: Remota<'galenoNovedades:descartar'>
    drenar: Remota<'galenoNovedades:drenar'>
    sincronizar: Remota<'galenoNovedades:sincronizar'>
    probar: Remota<'galenoNovedades:probar'>
    estadoCompartido: Remota<'galenoNovedades:estadoCompartido'>
    guardarCredenciales: Remota<'galenoNovedades:guardarCredenciales'>
  }
  redes: {
    panel: Remota<'redes:panel'>
    estadoMeta: Remota<'redes:estadoMeta'>
    guardarMeta: Remota<'redes:guardarMeta'>
    borrarMeta: Remota<'redes:borrarMeta'>
    vincular: Remota<'redes:vincular'>
    elegirPagina: Remota<'redes:elegirPagina'>
    desvincular: Remota<'redes:desvincular'>
    elegirArchivo: Remota<'redes:elegirArchivo'>
    publicar: Remota<'redes:publicar'>
    publicaciones: Remota<'redes:publicaciones'>
    cuotaInstagram: Remota<'redes:cuotaInstagram'>
    comentarios: Remota<'redes:comentarios'>
    comentarioResponder: Remota<'redes:comentarios:responder'>
    comentarioOcultar: Remota<'redes:comentarios:ocultar'>
    comentarioMostrar: Remota<'redes:comentarios:mostrar'>
    comentarioEliminar: Remota<'redes:comentarios:eliminar'>
    conversaciones: Remota<'redes:conversaciones'>
    conversacionMensajes: Remota<'redes:conversaciones:mensajes'>
    conversacionResponder: Remota<'redes:conversaciones:responder'>
  }
  tiktok: {
    panel: Remota<'tiktok:panel'>
    guardarApp: Remota<'tiktok:guardarApp'>
    borrarApp: Remota<'tiktok:borrarApp'>
    vincular: Remota<'tiktok:vincular'>
    desvincular: Remota<'tiktok:desvincular'>
    creador: Remota<'tiktok:creador'>
    elegirVideo: Remota<'tiktok:elegirVideo'>
    publicar: Remota<'tiktok:publicar'>
    publicaciones: Remota<'tiktok:publicaciones'>
  }
  sistema: {
    abrirEnlace: Remota<'sistema:abrirEnlace'>
  }
  /**
   * Lo único de `window.dm` que NO pasa por IPC: el zoom lo resuelve la precarga en el mismo proceso
   * del renderer, con `webFrame`. Mandarlo al proceso principal sería un viaje de ida y vuelta para
   * algo que se toca con la rueda del mouse y tiene que responder en el acto.
   */
  vista: {
    /** Escala de la ventana entera. 1 es el tamaño de siempre. */
    fijarZoom: (escala: number) => void
  }
  mesh: {
    estado: Remota<'mesh:estado'>
  }
  /** «Reportar error» de Inicio: el cuadro con el título, el texto y las capturas. */
  soporte: {
    elegirImagenes: Remota<'soporte:elegirImagenes'>
    pegarImagen: Remota<'soporte:pegarImagen'>
    reportar: Remota<'soporte:reportar'>
  }
  altaExcel: {
    estado: Remota<'altaExcel:estado'>
    elegirArchivo: Remota<'altaExcel:elegirArchivo'>
    sugerirColumnas: Remota<'altaExcel:sugerirColumnas'>
    ensayar: Remota<'altaExcel:ensayar'>
    publicar: Remota<'altaExcel:publicar'>
    olvidar: Remota<'altaExcel:olvidar'>
  }
  importacion: {
    vistaPrevia: Remota<'importacion:vistaPrevia'>
    iniciar: Remota<'importacion:iniciar'>
    cancelar: Remota<'importacion:cancelar'>
    estado: Remota<'importacion:estado'>
    guardarInforme: Remota<'importacion:guardarInforme'>
    abrirCarpetaInformes: Remota<'importacion:abrirCarpetaInformes'>
    alProgresar: Suscripcion<'importacion:progreso'>
    alTerminar: Suscripcion<'importacion:terminada'>
  }
  app: {
    info: Remota<'app:info'>
  }
  demo: {
    estado: Remota<'demo:estado'>
    probarVps: Remota<'demo:probarVps'>
  }
  actualizaciones: {
    estado: Remota<'actualizaciones:estado'>
    buscarAhora: Remota<'actualizaciones:buscarAhora'>
    actualizarAhora: Remota<'actualizaciones:actualizarAhora'>
    posponer: Remota<'actualizaciones:posponer'>
    instalarAhora: Remota<'actualizaciones:instalarAhora'>
    estadoDeSucursales: Remota<'actualizaciones:estadoDeSucursales'>
    alCambiarEstado: Suscripcion<'actualizaciones:estado'>
  }
  ayuda: {
    guardarPdf: Remota<'ayuda:guardarPdf'>
  }
  asistente: {
    estado: Remota<'asistente:estado'>
    preguntar: Remota<'asistente:preguntar'>
    resolverAccion: Remota<'asistente:resolverAccion'>
    registro: Remota<'asistente:registro'>
    guardarClave: Remota<'asistente:guardarClave'>
    borrarClave: Remota<'asistente:borrarClave'>
  }
  marca: {
    obtener: Remota<'marca:obtener'>
    guardar: Remota<'marca:guardar'>
    restaurar: Remota<'marca:restaurar'>
  }
  catalogos: {
    obtener: Remota<'catalogos:obtener'>
    guardar: Remota<'catalogos:guardar'>
    restaurar: Remota<'catalogos:restaurar'>
  }
}
