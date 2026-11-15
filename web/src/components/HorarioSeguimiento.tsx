"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { guardarMiHorario, configurarRotacion } from "@/app/seguimiento-turnos";
import { ETIQUETA_TURNO, type ConfigTurnos, type HorarioSeguimiento as Horario } from "@/lib/seguimiento-turnos";
import { Card } from "./Card";
import tabla from "./tabla.module.css";

export function HorarioSeguimiento({ propio, equipo, config, admin, disponible }: { propio: Horario | null; equipo: Horario[]; config: ConfigTurnos; admin: boolean; disponible: boolean }) {
  const [semana, setSemana] = useState(propio?.seguimiento_turno_semana ?? "libre");
  const [sabado, setSabado] = useState(propio?.seguimiento_sabado ?? "libre");
  const [ancla, setAncla] = useState(config.sabado_ancla);
  const [aviso, setAviso] = useState(config.aviso_minutos);
  const [orden, setOrden] = useState(equipo.filter((p) => p.seguimiento_sabado === "rotativo").sort((a,b) => a.seguimiento_rotacion_orden-b.seguimiento_rotacion_orden || a.email.localeCompare(b.email)).map((p) => p.id));
  const [mensaje, setMensaje] = useState("");
  const [pendiente, iniciar] = useTransition();
  const router = useRouter();
  return <Card titulo="Mi horario de Seguimiento" nota="Hora argentina. Organiza los pases y avisos; no impide trabajar fuera de tu turno.">
    {!disponible ? <p>Falta instalar la migración 54 de Seguimiento.</p> : !propio ? <p>Necesitás un perfil activo para elegir tu horario.</p> : <>
      <div className={tabla.filtros}>
        <label className={tabla.filtro}>Lunes a viernes<select className={tabla.select} value={semana} onChange={(e) => setSemana(e.target.value as typeof semana)}><option value="manana">{ETIQUETA_TURNO.manana}</option><option value="tarde">{ETIQUETA_TURNO.tarde}</option><option value="libre">Sin turno fijo</option></select></label>
        <label className={tabla.filtro}>Sábados<select className={tabla.select} value={sabado} onChange={(e) => setSabado(e.target.value as typeof sabado)}><option value="manana">Mañana fija · 10:00–17:30</option><option value="rotativo">Tarde rotativa · 17:30–02:00</option><option value="libre">Sin turno</option></select></label>
        <button className={tabla.masFilas} disabled={pendiente} onClick={() => iniciar(async () => { const r = await guardarMiHorario(semana,sabado); setMensaje(r.ok ? "Horario guardado." : r.error ?? "No se pudo guardar."); if(r.ok) router.refresh(); })}>Guardar mi horario</button>
      </div>
      <p>Domingos sin operación. La tarde del sábado termina el domingo a las 02:00.</p>
      {admin ? <details><summary>Equipo y rotación de sábados</summary>
        <ul>{equipo.map((p) => <li key={p.id}>{p.nombre || p.email}: {p.seguimiento_turno_semana === "libre" ? "Sin turno fijo" : ETIQUETA_TURNO[p.seguimiento_turno_semana]} · sábado: {p.seguimiento_sabado}</li>)}</ul>
        <p>El primer integrante del orden cubre el sábado base. Cambiar miembros u orden modifica los próximos sábados.</p>
        <ol>{orden.map((id,indice) => <li key={id}>{equipo.find((p) => p.id === id)?.nombre}<button type="button" disabled={indice === 0 || pendiente} onClick={() => setOrden((previo) => { const siguiente=[...previo]; [siguiente[indice-1],siguiente[indice]]=[siguiente[indice],siguiente[indice-1]]; return siguiente; })} aria-label="Subir en la rotación">↑</button></li>)}</ol>
        <div className={tabla.filtros}><label className={tabla.filtro}>Sábado base<input className={tabla.select} type="date" value={ancla} onChange={(e) => setAncla(e.target.value)} /></label><label className={tabla.filtro}>Aviso previo (minutos)<input className={tabla.select} type="number" min={5} max={120} value={aviso} onChange={(e) => setAviso(Number(e.target.value))} /></label><button className={tabla.masFilas} disabled={pendiente} onClick={() => iniciar(async () => { const r=await configurarRotacion(ancla,aviso,orden);setMensaje(r.ok?"Rotación guardada.":r.error??"No se pudo guardar.");if(r.ok)router.refresh(); })}>Guardar rotación</button></div>
      </details> : null}
    </>}
    {mensaje ? <p role="status">{mensaje}</p> : null}
  </Card>;
}
