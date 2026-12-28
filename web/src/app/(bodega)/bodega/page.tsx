import Link from "next/link";
import { redirect } from "next/navigation";
import { sesionBodega } from "@/lib/sesion";
import { leerBodega, leerDetalleSlaBodega } from "@/lib/bodega-datos";
import { claveTomTom } from "@/lib/config";
import { ventanaProyeccion } from "@/lib/cobertura";
import { PanelBodega } from "@/components/PanelBodega";
import { FondoCobertura } from "@/components/FondoCobertura";
import { SelectorTema } from "@/components/SelectorTema";
import { SignOutButton } from "@/components/SignOutButton";
import estilos from "@/components/bodega.module.css";
import { Tabla } from "@/components/Tabla";
import { Card, Callout } from "@/components/Card";
import { slaBodegaPausado, AVISO_BODEGA_PAUSADA } from "@/lib/pausas-operativas";

export const metadata = { title: "SLA de Bodega" };
export const dynamic = "force-dynamic";
export default async function BodegaPage({ searchParams }: { searchParams: Promise<{ detalle?: string }> }) {
  const sesion = await sesionBodega();
  if (!sesion) redirect("/acceso");
  const pausado = slaBodegaPausado();
  const { detalle } = await searchParams;
  if (!pausado && detalle === "salidas") {
    const datos = await leerBodega();
    return <main className={estilos.pantalla}>
      <h1>Salida de repartidores</h1>
      <Card>
        <Tabla id="bodega-detalle-salidas" titulo="Salida de repartidores"
          columnas={[{ clave: "nombre", titulo: "Repartidor" }, { clave: "estado", titulo: "Estado" }, { clave: "retirados", titulo: "Retirados" }]}
          filas={datos.drivers.map(d => ({
            id: d.id, nombre: d.nombre, estado: d.sla.salidaCompleta ? "En ruta" : "Por salir",
            retirados: `${d.sla.retirados.cantidad}/${d.sla.retirados.total}`,
          }))} limite={50} vacio="No hay repartidores." />
      </Card>
    </main>;
  }
  const grupos = { entregados: "Entregados", noEntregados: "No entregados", pendientes: "Pendientes" };
  if (!pausado && (detalle === "entregados" || detalle === "noEntregados" || detalle === "pendientes")) {
    const filas = await leerDetalleSlaBodega(detalle);
    return <main className={estilos.pantalla}>
      <h1>{grupos[detalle]} · Bodega</h1>
      <Card>
        <Tabla id={`bodega-detalle-${detalle}`} titulo={grupos[detalle]}
          columnas={[{ clave: "viaje", titulo: "Viaje", tipo: "viaje" }, { clave: "driver", titulo: "ID de driver" }, { clave: "ruta", titulo: "Ruta" }, { clave: "estado", titulo: "Estado" }]}
          filas={filas} limite={50} vacio="No hay paquetes de este grupo." />
      </Card>
    </main>;
  }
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
