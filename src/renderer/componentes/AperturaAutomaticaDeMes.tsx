// Abre el mes nuevo solo, sin botón: sólo si quien está ingresando es administrador con permiso de
// Cartera. Lo intenta al montarse y cada 30 minutos; la base frena el doble cierre. Si abrió un mes,
// avisa a la planilla con el evento «dm:mes-abierto». Los errores (p. ej. sin conexión) se ignoran.
import { useEffect } from 'react'
import { usePuedeEditar } from '../contexto/Permisos'
import { useUsuarioActual } from '../contexto/Sesion'

const CADA_MS = 30 * 60 * 1000

export function AperturaAutomaticaDeMes() {
  const usuario = useUsuarioActual()
  const puedeEditarCartera = usePuedeEditar('cartera')
  const abre = usuario.rol !== 'EMPLEADO' && puedeEditarCartera

  useEffect(() => {
    if (!abre) return
    let vivo = true
    const intentar = async () => {
      try {
        const resultado = await window.dm.cartera.abrirMesAutomatico()
        if (vivo && resultado.ok && resultado.datos) {
          window.dispatchEvent(new CustomEvent('dm:mes-abierto', { detail: resultado.datos }))
        }
      } catch {
        // Sin conexión o error del canal: no se muestra nada, se reintenta en el próximo turno.
      }
    }
    void intentar()
    const timer = setInterval(() => void intentar(), CADA_MS)
    return () => {
      vivo = false
      clearInterval(timer)
    }
  }, [abre])

  return null
}
