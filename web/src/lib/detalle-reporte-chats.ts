import "server-only";
import { consultarTodo } from "./supabase";

export const SERIES_CHAT = ["creados", "cerrados", "contactos"] as const;
export type SerieChat = typeof SERIES_CHAT[number];
export const TITULOS_CHAT: Record<SerieChat, string> = {
  creados: "Chats creados",
  cerrados: "Chats cerrados",
  contactos: "Contactos nuevos",
};

const horaArgentina = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", hourCycle: "h23",
});

export async function detalleReporteChats(desde: string, hasta: string, usuario: string | null, serie: SerieChat, hora: number) {
  const contacto = serie === "contactos";
  const fecha = contacto ? "created_at" : serie === "cerrados" ? "cerrado_en" : "abierto_en";
  // Los reportes de la operación usan el calendario actual de Argentina (UTC−3).
  const inicio = `${desde}T00:00:00-03:00`;
  const fin = new Date(Date.parse(`${hasta}T00:00:00-03:00`) + 86400000).toISOString();
  const rango = `${fecha}.gte.${inicio},${fecha}.lt.${fin}`;
  const repetirUsuario = usuario ? JSON.stringify(usuario) : null;
  const alcance = repetirUsuario ? `(tomado_por.eq.${repetirUsuario},cerrado_por.eq.${repetirUsuario})` : undefined;
  const filtros: Record<string, string> = { and: `(${rango})` };
  if (alcance) filtros[contacto ? "seller_chat_ciclos.or" : "or"] = alcance;
  filtros.select = contacto
    ? `id,seller_id,fecha:${fecha}${alcance ? ",seller_chat_ciclos!inner()" : ""}`
    : `id,conversacion_id,seller_id,fecha:${fecha},tomado_por,cerrado_por`;
  const filas = await consultarTodo<{
    id: string; seller_id: number | null; conversacion_id?: string;
    fecha: string; tomado_por?: string; cerrado_por?: string;
  }>(contacto ? "seller_chat_conversaciones" : "seller_chat_ciclos", filtros, `${fecha}.asc,id.asc`);
  const formato = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short",
  });
  return filas.filter(f => Number(horaArgentina.format(new Date(f.fecha))) === hora).map(f => ({
    id: f.id, conversacion: f.conversacion_id ?? f.id, tienda: f.seller_id,
    fecha: formato.format(new Date(f.fecha)), tomado: f.tomado_por ?? null, cerrado: f.cerrado_por ?? null,
  }));
}
