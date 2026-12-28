"use client";

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ReporteChats } from "@/lib/chat-sellers";
import estilos from "./chat-admin.module.css";
import { PuntoDetalle } from "./charts/PuntoDetalle";
import { Pista } from "./charts/Tooltip";
import type { SerieChat } from "@/lib/detalle-reporte-chats";
import { Kpi } from "./Card";

function duracion(segundos: number | null): string {
  if (segundos == null || !Number.isFinite(segundos)) return "—";
  if (segundos < 60) return `${Math.round(segundos)} s`;
  if (segundos < 3600) return `${Math.floor(segundos / 60)} min ${Math.round(segundos % 60)} s`;
  const horas = Math.floor(segundos / 3600);
  return `${horas} h ${Math.round((segundos % 3600) / 60)} min`;
}

export function ReportesChatSellers({ reporte, desde, hasta, usuario }: { reporte: ReporteChats; desde: string; hasta: string; usuario: string | null }) {
  function abrir(serie: SerieChat, hora: number) {
    const params = new URLSearchParams({ desde, hasta, serie, hora: String(hora) });
    if (usuario) params.set("usuario", usuario);
    window.open(`/chats-sellers/reportes?${params}`, "_blank", "noopener,noreferrer");
  }
  const horas = reporte.horas.map((fila) => ({ ...fila, etiqueta: `${String(fila.hora).padStart(2, "0")}:00` }));
  const kpis = [
    ["Chats creados", reporte.creados],
    ["Chats cerrados", reporte.cerrados],
    ["Asignados", reporte.asignados],
    ["Con respuesta", reporte.conRespuesta],
    ["Sin respuesta", reporte.sinRespuesta],
  ] as const;
  const tiempos = [
    ["Primera respuesta", reporte.primeraRespuestaSegundos],
    ["Resolución", reporte.resolucionSegundos],
    ["Respuesta del bot", reporte.botSegundos],
    ["Atención humana", reporte.atencionHumanaSegundos],
  ] as const;
  return <>
    <div className={estilos.reporteAcciones}>
      <button type="button" onClick={() => {
        const filas = ["hora,chats_creados,chats_cerrados,contactos_nuevos", ...horas.map((fila) => `${fila.etiqueta},${fila.creados},${fila.cerrados},${fila.contactos}`)];
        const url = URL.createObjectURL(new Blob([filas.join("\n")], { type: "text/csv;charset=utf-8" }));
        const enlace = document.createElement("a");
        enlace.href = url;
        enlace.download = "reporte-chat-sellers.csv";
        enlace.click();
        URL.revokeObjectURL(url);
      }}>Exportar CSV</button>
    </div>
    <section className={estilos.kpis} aria-label="Resumen del período">
      {kpis.map(([etiqueta, valor]) => <Kpi key={etiqueta} etiqueta={etiqueta} valor={valor.toLocaleString("es-AR")} />)}
    </section>
    <section className={estilos.tiempos} aria-label="Tiempos promedio">
      {tiempos.map(([etiqueta, valor]) => <article className={estilos.tiempo} key={etiqueta}><span>{etiqueta}</span><strong>{duracion(valor)}</strong></article>)}
    </section>
    <section className={estilos.graficos}>
      <Grafico abrir={abrir} titulo="Chats creados y contactos nuevos" datos={horas} lineas={[{ clave: "creados", nombre: "Chats", color: "var(--chart-primary)" }, { clave: "contactos", nombre: "Contactos", color: "var(--chart-secondary)" }]} />
      <Grafico abrir={abrir} titulo="Chats cerrados" datos={horas} lineas={[{ clave: "cerrados", nombre: "Cerrados", color: "var(--chart-tertiary)" }]} />
    </section>
  </>;
}

function Grafico({ titulo, datos, lineas, abrir }: {
  titulo: string;
  datos: (ReporteChats["horas"][number] & { etiqueta: string })[];
  abrir: (serie: SerieChat, hora: number) => void;
  lineas: { clave: SerieChat; nombre: string; color: string }[];
}) {
  return <article className={estilos.grafico}>
    <h2>{titulo}</h2>
    <Pista que="un punto" />
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={datos} margin={{ top: 8, right: 12, bottom: 4, left: -18 }}>
        <CartesianGrid stroke="var(--grid)" vertical={false} />
        <XAxis dataKey="etiqueta" interval={3} tick={{ fill: "var(--ink-2)", fontSize: 10 }} tickLine={false} axisLine={false} />
        <YAxis allowDecimals={false} tick={{ fill: "var(--ink-2)", fontSize: 10 }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--rule)", borderRadius: 10 }} />
        <Legend />
        {lineas.map((linea) => (
          <Line key={linea.clave} type="monotone" dataKey={linea.clave} name={linea.nombre}
            stroke={linea.color} strokeWidth={2.5} activeDot={false}
            dot={({ cx, cy, payload, index }) => (
              <PuntoDetalle key={index} cx={cx} cy={cy} color={linea.color}
                etiqueta={`${linea.nombre} · ${payload.etiqueta} · ${payload[linea.clave]}`}
                abrir={() => abrir(linea.clave, payload.hora)} />
            )} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  </article>;
}
