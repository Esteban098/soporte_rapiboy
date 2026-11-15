"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { leerActividadTurno, marcarActividadLeida, operarTurno, type ActividadTurno, type AccionTurno } from "@/app/seguimiento-turnos";
import { equipoDelTurno, ETIQUETA_TURNO, siguienteTurno, turnoActual, turnosCercanos, type VentanaTurno } from "@/lib/seguimiento-turnos";
import type { ContextoTurnos, ResumenActividad } from "@/lib/seguimiento-turnos-datos";
import type { Seguimiento } from "@/lib/seguimiento";
import { nombreDePersona } from "@/lib/seguimiento";
import { fechaHoraArgentina } from "@/lib/formato";
import { ZONA_PLATAFORMA } from "@/lib/zona-horaria";
import { enlaceViaje } from "@/lib/enlaces";
import estilos from "./pases-seguimiento.module.css";

function localArgentina(iso: string) {
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:ZONA_PLATAFORMA,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(iso)).map((v)=>[v.type,v.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function PasesSeguimiento({ reportes, contexto, actividad, yo, admin, foco, momento, urls }: {
  reportes: Seguimiento[]; contexto: ContextoTurnos; actividad: ResumenActividad[]; yo: string | null; admin: boolean; foco: string | null; momento: string; urls: Record<string,string>;
}) {
  const [ahora,setAhora]=useState(new Date(momento));
  const [seleccion,setSeleccion]=useState<string[]>([]);
  const [detalle,setDetalle]=useState<string | null>(foco);
  const [pase,setPase]=useState(false);
  const [mensaje,setMensaje]=useState("");
  const [pendiente,iniciar]=useTransition();
  const router=useRouter();
  useEffect(()=>{const reloj=setInterval(()=>{setAhora(new Date());if(document.visibilityState==="visible")router.refresh();},60000);return ()=>clearInterval(reloj);},[router]);
  const actual=turnoActual(ahora);
  const siguiente=siguienteTurno(ahora);
  const equipoActual=actual ? equipoDelTurno(actual,contexto.equipo,contexto.config) : [];
  const entrantes=equipoDelTurno(siguiente,contexto.equipo,contexto.config);
  const preparar=actual && equipoActual.some((p)=>p.email===yo) && Date.parse(actual.fin)-ahora.getTime() <= contexto.config.aviso_minutos*60000;
  const novedades=new Map(actividad.map((a)=>[a.seguimiento_id,Number(a.nuevas)]));
  const reporte=reportes.find((r)=>r.id===detalle);
  const grupos=[{clave:"por_retomar",titulo:"Por retomar"},{clave:"en_atencion",titulo:"En atención"},{clave:"en_espera",titulo:"En espera"}];
  const etapa=(r: Seguimiento)=>r.turno?.etapa==="en_espera" && r.turno.revisarEn && Date.parse(r.turno.revisarEn)<=ahora.getTime()?"por_retomar":r.turno?.etapa??(r.tomadoPor?"en_atencion":"por_retomar");
  function ejecutar(r: Seguimiento,accion: AccionTurno){iniciar(async()=>{try{const result=await operarTurno({id:r.id,version:r.turno?.version??0,accion});setMensaje(result.ok?"Gestión guardada.":result.error??"No se pudo guardar.");router.refresh();}catch{setMensaje("No se pudo completar. Actualizá antes de reintentar.");}});}
  if(!contexto.disponible)return <p role="status">Falta instalar la migración 54 para habilitar los pases de turno. Las vistas anteriores siguen disponibles.</p>;
  return <section className={estilos.panel}>
    <header className={estilos.cabecera}><div><h2>Pase de turno</h2><p>{actual?`${ETIQUETA_TURNO[actual.turno]} · ${equipoActual.map((p)=>p.nombre||nombreDePersona(p.email)).join(", ")||"Sin cobertura asignada"}`:"Fuera de horario operativo"} · hora argentina</p><p>Próximo turno: {siguiente.fecha} · {ETIQUETA_TURNO[siguiente.turno]} · {entrantes.map((p)=>p.nombre||nombreDePersona(p.email)).join(", ")||"Sin cobertura asignada"}</p></div><a href="/perfiles">Mi horario</a></header>
    {preparar?<div className={estilos.aviso}>Tu turno está por terminar. Revisá los casos que quedan pendientes.<button onClick={()=>{setSeleccion(reportes.filter((r)=>r.estado==="abierto"&&r.tomadoPor===yo).map((r)=>r.id));setPase(true);}}>Preparar mi pase</button></div>:null}
    <div className={estilos.barra}><label><input type="checkbox" checked={reportes.some((r)=>r.estado==="abierto")&&reportes.filter((r)=>r.estado==="abierto").every((r)=>seleccion.includes(r.id))} disabled={pendiente} onChange={(e)=>setSeleccion(e.target.checked?reportes.filter((r)=>r.estado==="abierto").map((r)=>r.id):[])} />Seleccionar abiertos filtrados</label><span>{seleccion.filter((id)=>reportes.some((r)=>r.id===id&&r.estado==="abierto")).length} seleccionados</span><button disabled={pendiente||!seleccion.length} onClick={()=>setPase(true)}>Pasar al siguiente turno</button></div>
    {mensaje?<p role="status">{mensaje}</p>:null}
    <div className={estilos.columnas}>{grupos.map((g)=><section key={g.clave} className={estilos.columna}><h3>{g.titulo}<span>{reportes.filter((r)=>r.estado==="abierto"&&etapa(r)===g.clave).length}</span></h3>{reportes.filter((r)=>r.estado==="abierto"&&etapa(r)===g.clave).map((r)=><article key={r.id} className={estilos.tarjeta}>
      <div className={estilos.fila}><label><input type="checkbox" aria-label={`Seleccionar caso ${r.casoId}`} checked={seleccion.includes(r.id)} onChange={(e)=>setSeleccion((previo)=>e.target.checked?[...previo,r.id]:previo.filter((id)=>id!==r.id))}/><a href={enlaceViaje(r.casoId)} target="_blank" rel="noreferrer">#{r.casoId}</a></label><small>Creó {nombreDePersona(r.creadoPor)}</small></div>
      <p className={estilos.comentario}>{r.comentario}</p>{(novedades.get(r.id)??0)>0?<button className={estilos.novedad} onClick={()=>setDetalle(r.id)}>{novedades.get(r.id)} novedades sin leer</button>:null}
      {r.turno?.proximo?<div className={estilos.proximo}><small>Próximo paso</small><p>{r.turno.proximo}</p></div>:null}
      {r.turno?.revisarEn?<p className={Date.parse(r.turno.revisarEn)<=ahora.getTime()?estilos.vencido:estilos.fecha}>Revisar: {fechaHoraArgentina(new Date(r.turno.revisarEn))}</p>:null}
      <small>{r.tomadoPor?`En atención: ${nombreDePersona(r.tomadoPor)}`:r.turno?.destinoTurno?`Pase para ${r.turno.destinoFecha} · ${ETIQUETA_TURNO[r.turno.destinoTurno]}${r.turno.destinoPersona?` · ${nombreDePersona(r.turno.destinoPersona)}`:""}`:"Sin responsable actual"}</small>
      <div className={estilos.acciones}><button disabled={pendiente} onClick={()=>setDetalle(r.id)}>Ver actividad</button>{r.tomadoPor!==yo||etapa(r)!=="en_atencion"?<button disabled={pendiente} onClick={()=>ejecutar(r,"CONTINUAR")}>Continuar</button>:null}{r.tomadoPor===yo||admin?<button disabled={pendiente} onClick={()=>{setSeleccion([r.id]);setPase(true);}}>Dejar pase</button>:null}</div>
    </article>)}</section>)}</div>
    {reportes.some((r)=>r.estado==="cerrado")?<details><summary>Cerrados del período ({reportes.filter((r)=>r.estado==="cerrado").length})</summary>{reportes.filter((r)=>r.estado==="cerrado").map((r)=><button key={r.id} onClick={()=>setDetalle(r.id)}>#{r.casoId} · Ver historial</button>)}</details>:null}
    {reporte?<ActividadCaso key={reporte.id} reporte={reporte} yo={yo} admin={admin} urls={urls} cerrar={()=>{setDetalle(null);router.refresh();}} esperar={()=>{setSeleccion([reporte.id]);setDetalle(null);setPase(true);}} />:null}
    {pase?<FormularioPase key={seleccion.join(",")} reportes={reportes.filter((r)=>seleccion.includes(r.id)&&r.estado==="abierto")} contexto={contexto} siguiente={siguiente} cerrar={()=>setPase(false)} terminado={(texto)=>{setMensaje(texto);setSeleccion([]);setPase(false);router.refresh();}} />:null}
  </section>;
}

function Ventana({titulo,cerrar,children}:{titulo:string;cerrar:()=>void;children:React.ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} className={estilos.modal} onCancel={cerrar} onClick={(e)=>{if(e.target===e.currentTarget)cerrar();}}><header className={estilos.cabecera}><h2>{titulo}</h2><button onClick={cerrar} aria-label="Cerrar ventana">×</button></header>{children}</dialog>;
}
function ActividadCaso({reporte,yo,admin,urls,cerrar,esperar}:{reporte:Seguimiento;yo:string|null;admin:boolean;urls:Record<string,string>;cerrar:()=>void;esperar:()=>void}){
  const [items,setItems]=useState<ActividadTurno[]>([]);
  const [cargando,setCargando]=useState(true);
  const [hayMas,setHayMas]=useState(false);
  const [texto,setTexto]=useState("");
  const [mensaje,setMensaje]=useState("");
  const [pendiente,iniciar]=useTransition();
  const router=useRouter();
  useEffect(()=>{let vivo=true;leerActividadTurno(reporte.id).then(async(r)=>{if(!vivo)return;setItems(r.items);setHayMas(r.items.length===50);setMensaje(r.error??"");setCargando(false);if(r.items[0])await marcarActividadLeida(reporte.id,r.items[0].creada_en);}).catch(()=>{if(vivo){setMensaje("No se pudo cargar la actividad.");setCargando(false);}});return()=>{vivo=false;};},[reporte.id,reporte.turno?.version]);
  function guardar(accion:AccionTurno){iniciar(async()=>{try{const r=await operarTurno({id:reporte.id,version:reporte.turno?.version??0,accion,texto:accion==="COMENTARIO"?texto:undefined});setMensaje(r.ok?"Guardado.":r.error??"No se pudo guardar.");if(r.ok){setTexto("");const nuevos=await leerActividadTurno(reporte.id);setItems(nuevos.items);setHayMas(nuevos.items.length===50);if(nuevos.items[0])await marcarActividadLeida(reporte.id,nuevos.items[0].creada_en);}router.refresh();}catch{setMensaje("No se pudo guardar. Actualizá el caso antes de reintentar.");}});}
  return <Ventana titulo={`Caso #${reporte.casoId}`} cerrar={cerrar}><p>Creó {nombreDePersona(reporte.creadoPor)} · {reporte.tomadoPor?`En atención: ${nombreDePersona(reporte.tomadoPor)}`:"Por retomar"}</p>
    <div className={estilos.acciones}>{reporte.estado==="cerrado"?<button disabled={pendiente} onClick={()=>guardar("REAPERTURA")}>Reabrir</button>:<><button disabled={pendiente} onClick={()=>guardar("CONTINUAR")}>Continuar yo</button>{reporte.tomadoPor===yo||admin?<button disabled={pendiente} onClick={esperar}>Dejar pase / En espera</button>:null}<button disabled={pendiente} onClick={()=>guardar("CIERRE")}>Cerrar caso</button></>}</div>
    {reporte.turno?.proximo?<div className={estilos.proximo}><strong>Próximo paso</strong><p>{reporte.turno.proximo}</p></div>:null}
    {reporte.archivos.length?<p>Adjuntos: {reporte.archivos.map((ruta,i)=>urls[ruta]?<a key={ruta} href={urls[ruta]} target="_blank" rel="noreferrer">Archivo {i+1} </a>:null)}</p>:null}
    <h3>Agregar comentario</h3><textarea className={estilos.entrada} value={texto} maxLength={4000} onChange={(e)=>setTexto(e.target.value)} placeholder="Escribí tu novedad. Se guardará con tu usuario y la hora."/><button disabled={pendiente||!texto.trim()} onClick={()=>guardar("COMENTARIO")}>Publicar comentario</button>
    {mensaje?<p role="status">{mensaje}</p>:null}<h3>Actividad</h3>{cargando?<p>Cargando…</p>:items.map((a)=><article key={a.id} className={estilos.evento}><small>{nombreDePersona(a.actor)} · {fechaHoraArgentina(new Date(a.creada_en))} · {a.tipo}</small><p>{a.texto||a.tipo}</p></article>)}
    {hayMas?<button disabled={pendiente} onClick={()=>iniciar(async()=>{const ultimo=items.at(-1);if(!ultimo)return;try{const r=await leerActividadTurno(reporte.id,{fecha:ultimo.creada_en,id:ultimo.id});setItems((previas)=>[...previas,...r.items]);setHayMas(r.items.length===50);}catch{setMensaje("No se pudo cargar el historial anterior.");}})}>Ver actividad anterior</button>:null}
  </Ventana>;
}
function FormularioPase({reportes,contexto,siguiente,cerrar,terminado}:{reportes:Seguimiento[];contexto:ContextoTurnos;siguiente:VentanaTurno;cerrar:()=>void;terminado:(texto:string)=>void}){
  const opciones=turnosCercanos(new Date());
  const [destino,setDestino]=useState(`${siguiente.fecha}:${siguiente.turno}`);
  const [persona,setPersona]=useState("");
  const [revision,setRevision]=useState(localArgentina(siguiente.inicio));
  const [proximo,setProximo]=useState(reportes.length===1?reportes[0].turno?.proximo??"":"");
  const [texto,setTexto]=useState("");
  const [modo,setModo]=useState<"PASE"|"ESPERA">("PASE");
  const [mensaje,setMensaje]=useState("");
  const [pendiente,iniciar]=useTransition();
  const objetivo=opciones.find((v)=>`${v.fecha}:${v.turno}`===destino)??siguiente;
  const equipo=equipoDelTurno(objetivo,contexto.equipo,contexto.config);
  return <Ventana titulo={`Preparar pase · ${reportes.length} casos`} cerrar={cerrar}>
    <p>La próxima acción y la revisión se aplican a todos los casos seleccionados. Los que no puedas gestionar se informarán por separado.</p>
    <label className={estilos.campo}>Acción<select value={modo} onChange={(e)=>setModo(e.target.value as typeof modo)}><option value="PASE">Dejar pase al siguiente turno</option><option value="ESPERA">Dejar en espera con próxima revisión</option></select></label>
    {modo==="PASE"?<><label className={estilos.campo}>Turno destinatario<select value={destino} onChange={(e)=>{setDestino(e.target.value);setPersona("");const v=opciones.find((v)=>`${v.fecha}:${v.turno}`===e.target.value);if(v)setRevision(localArgentina(v.inicio));}}>{opciones.map((v)=><option key={`${v.fecha}:${v.turno}`} value={`${v.fecha}:${v.turno}`}>{v.fecha} · {ETIQUETA_TURNO[v.turno]}</option>)}</select></label><label className={estilos.campo}>Persona<select value={persona} onChange={(e)=>setPersona(e.target.value)}><option value="">Bandeja del turno completo</option>{equipo.map((p)=><option value={p.email} key={p.id}>{p.nombre||p.email}</option>)}</select></label>{!equipo.length?<p role="alert">No hay cobertura configurada para ese turno. Revisá los horarios en Perfiles.</p>:null}</>:null}
    <label className={estilos.campo}>Próximo paso<textarea className={estilos.entrada} value={proximo} maxLength={1000} onChange={(e)=>setProximo(e.target.value)} /></label><label className={estilos.campo}>Próxima revisión · hora argentina<input type="datetime-local" value={revision} onChange={(e)=>setRevision(e.target.value)} /></label><label className={estilos.campo}>Novedad adicional<textarea className={estilos.entrada} value={texto} maxLength={2000} onChange={(e)=>setTexto(e.target.value)} /></label>
    <button disabled={pendiente||!reportes.length||!proximo.trim()||!revision||(modo==="PASE"&&!equipo.length)} onClick={()=>iniciar(async()=>{let ok=0;const fallas:string[]=[];for(const r of reportes){try{const resultado=await operarTurno({id:r.id,version:r.turno?.version??0,accion:modo,proximo,revision,texto,turno:modo==="PASE"?objetivo.turno:undefined,fecha:modo==="PASE"?objetivo.fecha:undefined,persona:modo==="PASE"?persona:undefined});if(resultado.ok)ok++;else fallas.push(`#${r.casoId}: ${resultado.error}`);}catch{fallas.push(`#${r.casoId}: no se pudo guardar`);}}if(fallas.length){setMensaje(`${ok} guardados. ${fallas.join(" · ")}. Cerrá y actualizá para revisar los restantes.`);}else terminado(`${ok} casos ${modo==="PASE"?"pasados al próximo turno":"en espera"}.`);})}>{pendiente?"Guardando…":modo==="PASE"?"Dejar pase":"Guardar espera"}</button>{mensaje?<p role="status">{mensaje}</p>:null}
  </Ventana>;
}
