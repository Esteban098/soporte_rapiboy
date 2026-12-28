import "server-only";
import { TABLA_SEGUIMIENTO } from "./config";
import { resolverViaje } from "./rapiboy-data";
import { registrarReferenciasViaje } from "./referencias-viaje-datos";
import { responsablesDesdeRapiboyData } from "./seguimiento";
import { consultarFresco, insertarFila } from "./supabase";

async function existeCaso(casoId: string) {
  const filas = await consultarFresco<{ id: string }>(TABLA_SEGUIMIENTO, {
    select: "id", caso_id: `eq.${casoId}`, limit: "1",
  });
  return filas.length > 0;
}

export async function asegurarSeguimientoReclamo(casoId: string, autor: string) {
  if (await existeCaso(casoId)) return "existente";
  const viaje = await resolverViaje(casoId, "seguimiento");
  if (!viaje.ok || viaje.id !== casoId) return "invalido";
  await registrarReferenciasViaje(casoId, viaje.referencias);
  const { driver, seller } = responsablesDesdeRapiboyData(viaje.datos);

  // UUID estable por viaje para que dos órdenes simultáneas compitan por la
  // misma clave primaria, sin limitar los reportes manuales de Seguimiento.
  const id = `abe5fbba-eac0-86de-9759-${casoId.padStart(12, "0")}`;
  const error = await insertarFila(TABLA_SEGUIMIENTO, {
    id, caso_id: casoId, creado_por: autor, estado: "abierto", driver, seller,
    comentario_original: `#${casoId} · Reclamo de no recibido. Consultar al driver por la entrega.`,
    archivos: [],
  });
  if (!error) return "creado";
  if (await existeCaso(casoId)) return "existente";
  throw new Error("No se pudo registrar el reclamo en Seguimiento.");
}
