// Administración → Ciberseguridad: el resumen de arriba. Un semáforo con lo que ya hay configurado, las alertas de las
// últimas 24 horas y las reglas de seguridad de toda la agencia (cierre por inactividad, largo de contraseña y umbral
// de exportaciones). Sólo del superadministrador; los datos salen del servidor.
import { useCallback, useEffect, useState } from 'react'
import type { ConfigDeSeguridad, PanelDeSeguridad } from '../../../shared/seguridad'
import { Alerta, Boton, Campo, Cargando, Etiqueta, Tarjeta, cx, haceCuanto } from '../../componentes/ui'

type Estado = 'bien' | 'atencion' | 'sin-dato'

function Semaforo({ titulo, valor, estado, ayuda }: { titulo: string; valor: string; estado: Estado; ayuda?: string }) {
  const color = estado === 'bien' ? 'bg-green-500' : estado === 'atencion' ? 'bg-amber-500' : 'bg-slate-300'
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-slate-500">
        <span className={cx('h-2.5 w-2.5 rounded-full', color)} aria-hidden />
        {titulo}
      </p>
      <p className="mt-1 text-sm font-semibold text-slate-900">{valor}</p>
      {ayuda && <p className="mt-1 text-xs text-slate-500">{ayuda}</p>}
    </div>
  )
}

export function ResumenDeSeguridad() {
  const [panel, setPanel] = useState<PanelDeSeguridad | null>(null)
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    const resultado = await window.dm.seguridad.panel()
    if (resultado.ok) {
      setPanel(resultado.datos)
      setError(null)
    } else setError(resultado.error)
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  if (error) {
    return (
      <Alerta tono="aviso">
        No se pudo armar el resumen de seguridad: {error} Las herramientas de abajo siguen funcionando.
      </Alerta>
    )
  }
  if (!panel) return <Cargando texto="Armando el resumen de seguridad…" />

  const respaldo = panel.ultimoRespaldo
  const respaldoViejo = respaldo ? Date.now() - new Date(respaldo).getTime() > 3 * 24 * 3600 * 1000 : true

  return (
    <div className="flex flex-col gap-4">
      {panel.alertas.length > 0 && (
        <Tarjeta titulo={`Alertas de las últimas 24 horas (${panel.alertas.length})`} descripcion="Lo que conviene mirar hoy.">
          <ul className="divide-y divide-slate-100">
            {panel.alertas.map((alerta) => (
              <li key={alerta.id} className="flex items-start gap-3 px-6 py-3">
                <Etiqueta tono={alerta.gravedad === 'alta' ? 'peligro' : 'aviso'}>{alerta.gravedad === 'alta' ? 'Importante' : 'Atención'}</Etiqueta>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{alerta.titulo}</p>
                  <p className="text-xs text-slate-600">{alerta.detalle}</p>
                  <p className="mt-0.5 text-xs text-slate-400">{haceCuanto(alerta.desde)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Semaforo
          titulo="Control de IP"
          valor={panel.controlDeIp === null ? 'Sin datos' : panel.controlDeIp ? 'Activado' : 'Apagado'}
          estado={panel.controlDeIp === null ? 'sin-dato' : panel.controlDeIp ? 'bien' : 'atencion'}
          ayuda={panel.controlDeIp === false ? 'Cualquier computadora con usuario y contraseña puede entrar.' : undefined}
        />
        <Semaforo
          titulo="Control de horarios"
          valor={panel.controlDeHorarios === null ? 'Sin datos' : panel.controlDeHorarios ? 'Activado' : 'Apagado'}
          estado={panel.controlDeHorarios === null ? 'sin-dato' : panel.controlDeHorarios ? 'bien' : 'atencion'}
        />
        <Semaforo
          titulo="Cierre por inactividad"
          valor={panel.config.inactividadMin > 0 ? `A los ${panel.config.inactividadMin} min` : 'Apagado'}
          estado={panel.config.inactividadMin > 0 ? 'bien' : 'atencion'}
        />
        <Semaforo
          titulo="Último respaldo del servidor"
          valor={respaldo ? haceCuanto(respaldo) : 'Sin respaldos'}
          estado={respaldoViejo ? 'atencion' : 'bien'}
          ayuda={respaldoViejo ? 'Hace más de 3 días: revisalo en Respaldos del servidor.' : undefined}
        />
        <Semaforo titulo="Sesiones abiertas" valor={String(panel.sesionesAbiertas)} estado="sin-dato" />
        <Semaforo
          titulo={`Sin ingresar hace ${60}+ días`}
          valor={`${panel.usuariosSinIngresar} usuario${panel.usuariosSinIngresar === 1 ? '' : 's'}`}
          estado={panel.usuariosSinIngresar === 0 ? 'bien' : 'atencion'}
          ayuda={panel.usuariosSinIngresar > 0 ? 'Mirá «Revisión de usuarios» y archivá los que ya no trabajan.' : undefined}
        />
        <Semaforo titulo="Usuarios con rol de administrador" valor={String(panel.administradoresActivos)} estado="sin-dato" />
        <Semaforo
          titulo="Sucursales desactualizadas"
          valor={String(panel.sucursalesDesactualizadas)}
          estado={panel.sucursalesDesactualizadas === 0 ? 'bien' : 'atencion'}
          ayuda={panel.sucursalesDesactualizadas > 0 ? 'Tienen una versión anterior del programa.' : undefined}
        />
      </div>
      <ReglasDeSeguridad config={panel.config} alGuardar={() => void cargar()} />
    </div>
  )
}

function ReglasDeSeguridad({ config, alGuardar }: { config: ConfigDeSeguridad; alGuardar: () => void }) {
  const [inactividad, setInactividad] = useState(String(config.inactividadMin))
  const [largo, setLargo] = useState(String(config.claveLargoMin))
  const [umbral, setUmbral] = useState(String(config.umbralExportaciones))
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  async function guardar() {
    setGuardando(true)
    setError(null)
    setAviso(null)
    const resultado = await window.dm.seguridad.guardarConfig({
      inactividadMin: Number(inactividad),
      claveLargoMin: Number(largo),
      umbralExportaciones: Number(umbral),
    })
    setGuardando(false)
    if (resultado.ok) {
      setAviso('Se guardaron las reglas. Valen para todas las computadoras en unos minutos.')
      alGuardar()
    } else setError(resultado.error)
  }

  return (
    <Tarjeta
      titulo="Reglas de seguridad"
      descripcion="Valen para toda la agencia. Los cambios no afectan las contraseñas que ya existen: sólo las nuevas."
    >
      <div className="flex flex-col gap-4 px-6 pb-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Campo
            etiqueta="Cerrar la sesión tras (minutos sin usar)"
            type="number"
            min={0}
            max={480}
            value={inactividad}
            onChange={(e) => setInactividad(e.target.value)}
            ayuda="0 = apagado. Entre 5 y 480. Se pide la contraseña de nuevo."
          />
          <Campo
            etiqueta="Largo mínimo de la contraseña"
            type="number"
            min={8}
            max={32}
            value={largo}
            onChange={(e) => setLargo(e.target.value)}
            ayuda="Entre 8 y 32 caracteres. Además se rechazan las más comunes."
          />
          <Campo
            etiqueta="Alertar a las X exportaciones por hora"
            type="number"
            min={0}
            max={1000}
            value={umbral}
            onChange={(e) => setUmbral(e.target.value)}
            ayuda="0 = sin alerta. Cuenta cada Excel o PDF que baja la misma persona."
          />
        </div>
        {error && <Alerta tono="error">{error}</Alerta>}
        {aviso && <Alerta tono="exito">{aviso}</Alerta>}
        <div>
          <Boton variante="primario" cargando={guardando} onClick={() => void guardar()}>
            Guardar reglas
          </Boton>
        </div>
      </div>
    </Tarjeta>
  )
}
