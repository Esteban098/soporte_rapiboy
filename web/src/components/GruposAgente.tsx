"use client";

import { useEffect, useState } from "react";
import type { Grupo } from "@/lib/mensaje-grupo";
import s from "./asistente.module.css";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();

export function GruposAgente({ elegir, ocupado }: { elegir: (grupo: Grupo)=>void; ocupado:boolean }) {
  const [tipo,setTipo] = useState<Grupo["tipo"]>("tienda");
  const [consulta,setConsulta] = useState("");
  const [grupos,setGrupos] = useState<Grupo[] | null>(null);
  const [error,setError] = useState(false);
  useEffect(()=>{
    const controlador = new AbortController();
    fetch("/api/asistente/grupos",{signal:controlador.signal}).then(async r=>{
      if (!r.ok) throw Error();
      setGrupos(await r.json());
    }).catch(()=>{if (!controlador.signal.aborted) setError(true);});
    return ()=>controlador.abort();
  },[]);
  const visibles = grupos?.filter(g=>g.tipo===tipo && normalizar(g.nombre+" #"+g.id).includes(normalizar(consulta)));
  return <aside className={s.grupos}>
    <h2>Grupos de WhatsApp</h2>
    <p>Elegí un grupo y escribí el mensaje en el chat.</p>
    <div className={s.tipos}>
      {(["tienda","driver"] as const).map(t=><button key={t} type="button" aria-pressed={tipo===t}
        onClick={()=>{setTipo(t);setConsulta("");}}>{t==="tienda"?"Tiendas":"Drivers"}</button>)}
    </div>
    <input type="search" className={s.entrada} aria-label="Buscar por nombre o ID" placeholder="Buscar por nombre o ID" value={consulta} onChange={e=>setConsulta(e.target.value)} />
    <div className={s.contactos} key={tipo+consulta}>
      {error ? "No se pudo cargar el directorio." : !visibles ? "Buscando grupos…" : !visibles.length ? "Sin coincidencias." :
        visibles.map(g=><button type="button" key={g.id} onClick={()=>elegir(g)} disabled={ocupado}>
          <span aria-hidden>{g.nombre.trim().slice(0,2).toUpperCase()}</span>
          <strong>{g.nombre}</strong><small>#{g.id}</small>
        </button>)}
    </div>
  </aside>;
}
