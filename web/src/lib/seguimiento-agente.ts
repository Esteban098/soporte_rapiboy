import "server-only";
import { TABLA_SEGUIMIENTO } from "./config";
import { notificarMenciones } from "./notificaciones";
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

export async function asegurarSeguimientoAgente(casoId: string, autor: string, comentario: string) {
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
    comentario_original: comentario,
    archivos: [],
  });
  if (!error) {
    if (comentario.includes("@")) await notificarMenciones({ autor, seguimientoId: id, casoId, texto: comentario });
    return "creado";
  }
  if (await existeCaso(casoId)) return "existente";
  throw new Error("No se pudo registrar el caso en Seguimiento.");
}

const accion = /(?:carg(?:ar|a|á|alo|álo|ue)|cre(?:ar|a|á|alo|álo)|agreg(?:ar|a|á|alo|álo)|registr(?:ar|a|á|alo|álo))/.source;
const caso = /(?:\s+como)?(?:\s+(?:un|el))?(?:\s+caso)?/.source;
const destino = /\s+(?:en\s+|a\s+|de\s+)?seguimiento/.source;
const viaje = /(?:id\s*[:#]?\s*|#)?([1-9]\d{6,8})\b/.source;
const separador = /[\s,:.\-–—]+/.source;
const orden = accion + caso + destino;
const formatos = [
  // Cargar en Seguimiento 33916761: comentario
  new RegExp(`^${orden}${separador}${viaje}${separador}([\\s\\S]+)$`, "iu"),
  // Cargá el caso 33916761 en Seguimiento: comentario
  new RegExp(`^${accion}${caso}\\s+${viaje}${destino}${separador}([\\s\\S]+)$`, "iu"),
  // 33916761 cargar en Seguimiento: comentario
  new RegExp(`^${viaje}${separador}${orden}${separador}([\\s\\S]+)$`, "iu"),
  // 33916761 comentario. Cargar como caso en Seguimiento
  new RegExp(`^${viaje}${separador}([\\s\\S]+?)\\s+${orden}[.!]?$`, "iu"),
];

export function ordenSeguimiento(texto: string) {
  const entrada = texto.trim();
  if (/^#?\d[\s\S]*\bno\s+(?:carg|cre|registr|agreg)/i.test(entrada)) return null;
  for (const formato of formatos) {
    const m = formato.exec(entrada);
    if (!m) continue;
    const comentario = m[2].replace(/^(?:con\s+(?:el\s+)?)?(?:comentario|descripci[oó]n)\b\s*[:\-]?\s*/iu, "").trim();
    if (!/[\p{L}\p{N}]/u.test(comentario) || /\b\d{7,9}\b/.test(comentario) || /^(?:y\s+)?cargar en seguimiento$/i.test(comentario)) return null;
    return { id: m[1], comentario };
  }
  return null;
}

export const pareceAlta = new RegExp(`^(?:${viaje}${separador})?${accion}\\b[^\\n]*\\bseguimiento\\b`, "iu");
