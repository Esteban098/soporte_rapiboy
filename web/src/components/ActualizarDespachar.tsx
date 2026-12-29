"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LOTE_DESPACHAR } from "@/lib/despachar";
import tabla from "./tabla.module.css";

export function ActualizarDespachar({ ids }: { ids: number[] }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");

  async function actualizar() {
    if (ocupado || !ids.length) return;
    setOcupado(true);
    setMensaje("Consultando los estados en RapiboyData…");
    let actualizados = 0;
    let retirados = 0;
    const fallidos: number[] = [];
    for (let i = 0; i < ids.length; i += LOTE_DESPACHAR) {
      const lote = ids.slice(i, i + LOTE_DESPACHAR);
      try {
        const resp = await fetch("/api/despachar/actualizar", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: lote }), signal: AbortSignal.timeout(55000),
        });
        if (!resp.ok) throw new Error();
        const resultado = await resp.json();
        actualizados += resultado.actualizados;
        retirados += resultado.retirados;
        fallidos.push(...resultado.fallidos);
      } catch {
        fallidos.push(...lote);
      }
    }
    router.refresh();
    setMensaje(`${actualizados} actualizados. ${retirados} retirados por Entregado o Devuelto.${fallidos.length ? ` No se pudieron revisar: ${fallidos.join(", ")}.` : ""}`);
    setOcupado(false);
  }

  return <div className={tabla.filtros}>
    <button type="button" className={tabla.agregar} disabled={ocupado || !ids.length} onClick={actualizar}>Actualizar Despachar</button>
    <span role="status">{mensaje}</span>
  </div>;
}
