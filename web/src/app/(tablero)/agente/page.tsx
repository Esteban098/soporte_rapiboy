import { redirect } from "next/navigation";
import { operadorActual } from "@/lib/sesion";
import { modoDatos } from "@/lib/config";
import estilos from "@/components/asistente.module.css";

export default async function AgentePage() {
  if (modoDatos() !== "supabase" || !await operadorActual()) redirect("/");
  return <h1 className={estilos.nombreAgente}>Agente de soporte</h1>;
}
