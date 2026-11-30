import { enlaceViaje } from "@/lib/enlaces";
import type { ReferenciasViaje } from "@/lib/identificadores-viaje";
import estilos from "./tabla.module.css";

export function IdPaquete({ id, idFlex, referenciaExterna, prefijo = "" }: ReferenciasViaje & { id: string | number; prefijo?: string }) {
  const flex = idFlex && idFlex !== String(id) ? idFlex : null;
  const referencia = referenciaExterna && referenciaExterna !== String(id) && referenciaExterna !== flex
    ? referenciaExterna : null;
  return (
    <span className={estilos.idsPaquete}>
      <a className={estilos.enlaceViaje} href={enlaceViaje(id)} target="_blank" rel="noopener noreferrer" title="Abrir viaje en Rapiboy">
        {prefijo}{id}
      </a>
      {flex && <span title="ID Flex">{flex}</span>}
      {referencia && (
        <strong title="Referencia externa" data-id-numerico={/^\d+$/.test(referencia) ? "" : undefined}>
          {referencia}
        </strong>
      )}
    </span>
  );
}
