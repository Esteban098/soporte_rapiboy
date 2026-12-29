import type { MouseEvent } from "react";
import { Rectangle, type BarShapeProps } from "recharts";
import { abrirDetalle, guardarDetalle, type PayloadDetalle } from "@/lib/detalle";
import estilos from "./chart.module.css";

/** La barra es un enlace SVG. El recorte se guarda durante la activación. */
export function BarraDetalle({ x, y, width, height, radius, fill, etiqueta, detalle }: BarShapeProps & {
  etiqueta: string;
  detalle: () => PayloadDetalle;
}) {
  if (width <= 0 || height <= 0) return null;

  function activar(evento: MouseEvent<Element>) {
    evento.stopPropagation();
    const payload = detalle();
    const url = guardarDetalle(payload);
    if (url) {
      evento.currentTarget.setAttribute("href", url);
      return;
    }
    evento.preventDefault();
    abrirDetalle(payload);
  }

  return (
    <a className={estilos.barraDetalle} href="/detalle" target="_blank" rel="noopener noreferrer"
      aria-label={etiqueta} onClick={activar}
      onAuxClick={(evento) => { if (evento.button === 1) activar(evento); }}
      onContextMenu={(evento) => {
        const url = guardarDetalle(detalle());
        if (url) evento.currentTarget.setAttribute("href", url);
      }}>
      <Rectangle x={x} y={y} width={width} height={height} radius={radius} fill={fill} />
      {width < 16 ? <rect x={x} y={y} width={16} height={height} fill="transparent" /> : null}
    </a>
  );
}
