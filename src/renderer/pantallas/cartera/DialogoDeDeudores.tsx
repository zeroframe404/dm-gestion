// Cartel de deudores del mes: al abrirse un mes nuevo lista las pólizas que siguen debiendo cuotas de meses
// anteriores (desde noviembre 2026). Sólo informa y ofrece «Dar de baja»: el sistema nunca da de baja solo.
import { nombreDePeriodo } from "../../../shared/semaforo";
import type { DeudorDelMes } from "../../../shared/tipos";
import { Boton, Dialogo } from "../../componentes/ui";

interface Props {
  abierto: boolean;
  deudores: DeudorDelMes[];
  /** Pide dar de baja la fila (abre el diálogo de baja de siempre). */
  alDarDeBaja: (filaId: string) => void;
  /** «Decidir después» o cerrar: la lista queda vista por este mes. */
  alCerrar: () => void;
}

export function DialogoDeDeudores({
  abierto,
  deudores,
  alDarDeBaja,
  alCerrar,
}: Props) {
  return (
    <Dialogo
      abierto={abierto}
      titulo="Deudores del mes"
      alCerrar={alCerrar}
      ancho="xl"
      pie={<Boton onClick={alCerrar}>Decidir después</Boton>}
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-700">
          Estas pólizas siguen debiendo cuotas de meses anteriores. Podés darlas
          de baja ahora o dejarlo para después: no se da de baja a nadie solo.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th className="px-2 py-1.5 font-semibold">Nombre</th>
                <th className="px-2 py-1.5 font-semibold">Compañía</th>
                <th className="px-2 py-1.5 font-semibold">Póliza</th>
                <th className="px-2 py-1.5 font-semibold">Debe</th>
                <th className="px-2 py-1.5 text-right font-semibold">
                  Importe
                </th>
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deudores.map((d) => (
                <tr key={d.filaId}>
                  <td className="px-2 py-1.5 font-medium text-slate-800">
                    {d.nombre ?? "—"}
                  </td>
                  <td className="px-2 py-1.5 text-slate-700">
                    {d.compania ?? "—"}
                  </td>
                  <td className="px-2 py-1.5 text-slate-700">
                    {d.numeroPoliza ?? "—"}
                  </td>
                  <td className="px-2 py-1.5 text-slate-700">
                    {d.cuotas.map((c) => nombreDePeriodo(c.periodo)).join(", ")}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-slate-700">
                    {d.total === null
                      ? "—"
                      : `$ ${d.total.toLocaleString("es-AR")}`}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <Boton
                      variante="peligro"
                      onClick={() => alDarDeBaja(d.filaId)}
                    >
                      Dar de baja
                    </Boton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Dialogo>
  );
}
