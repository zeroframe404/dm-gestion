// El largo mínimo de las contraseñas nuevas que configuró la agencia (Ciberseguridad), a mano para `claves.ts` sin
// que éste tenga que importar al servicio de seguridad (que importa usuarios, que importa claves: sería un ciclo).
import { CONFIG_DE_SEGURIDAD_POR_DEFECTO } from '../../shared/seguridad'

let largoMinimo = CONFIG_DE_SEGURIDAD_POR_DEFECTO.claveLargoMin

export function largoMinimoVigente(): number {
  return largoMinimo
}

export function fijarLargoMinimo(largo: number): void {
  largoMinimo = Number.isInteger(largo) && largo >= 8 && largo <= 32 ? largo : CONFIG_DE_SEGURIDAD_POR_DEFECTO.claveLargoMin
}
