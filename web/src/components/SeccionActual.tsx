"use client";

import { usePathname } from "next/navigation";
import { familiaDeRuta } from "@/lib/navegacion";
import { IconoSeccion } from "./IconoSeccion";
import s from "./ui.module.css";

export function SeccionActual() {
  const ruta = usePathname();
  const familia = familiaDeRuta(ruta);
  const etiqueta = familia?.etiqueta ?? (ruta === "/agente" ? "Agente" : "Perfil");
  return <div className={s.contexto}>
    <IconoSeccion ruta={familia?.principal.href ?? ruta} />
    <span>Rapiboy México</span>
    <strong>{etiqueta}</strong>
  </div>;
}
