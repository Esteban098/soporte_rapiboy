import Link from "next/link";
import { redirect } from "next/navigation";
import { sesionBodega } from "@/lib/sesion";
import { leerBodega } from "@/lib/bodega-datos";
import { claveTomTom } from "@/lib/config";
import { ventanaProyeccion } from "@/lib/cobertura";
import { PanelBodega } from "@/components/PanelBodega";
import { FondoCobertura } from "@/components/FondoCobertura";
import { SelectorTema } from "@/components/SelectorTema";
import { SignOutButton } from "@/components/SignOutButton";
import estilos from "@/components/bodega.module.css";
import { Callout } from "@/components/Card";
import { slaBodegaPausado, AVISO_BODEGA_PAUSADA } from "@/lib/pausas-operativas";

export const metadata = { title: "SLA de Bodega" };
export const dynamic = "force-dynamic";
export default async function BodegaPage() {
  const sesion = await sesionBodega();
  if (!sesion) redirect("/acceso");
  const pausado = slaBodegaPausado();
  let datos = null;
  if (!pausado) {
    try { datos = await leerBodega(); } catch { /* El panel permite reintentar sin perder la pantalla. */ }
  }
  return <main className={estilos.pantalla}>
    <header className={estilos.cabecera}><div><small>OPERACIÓN MÉXICO</small><h1>SLA de Bodega</h1></div><div className={estilos.controles}>
      {sesion.rol !== "bodeguero" ? <Link href="/live-tracker">Live tracker</Link> : null}
      <SelectorTema /><SignOutButton nombre={sesion.email} />
    </div></header>
    {pausado ? <Callout tono="warning" titulo="SLA de Bodega pausado">{AVISO_BODEGA_PAUSADA}</Callout> : <PanelBodega inicial={datos} ventana={ventanaProyeccion()} claveTomTom={claveTomTom()}><FondoCobertura /></PanelBodega>}
  </main>;
}
