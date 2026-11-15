import "server-only";
import { consultarFresco, ejecutarRpc, TablaFaltante } from "./supabase";
import type { ConfigTurnos, HorarioSeguimiento } from "./seguimiento-turnos";

export type ContextoTurnos = { disponible: boolean; equipo: HorarioSeguimiento[]; config: ConfigTurnos };
export async function contextoTurnos(): Promise<ContextoTurnos> {
  const config = { sabado_ancla: "2026-11-14", aviso_minutos: 30 };
  try {
    const configuracion = await consultarFresco<ConfigTurnos>("seguimiento_turnos_config", { select: "sabado_ancla,aviso_minutos", id: "eq.true" });
    const equipo = await consultarFresco<HorarioSeguimiento>("perfiles", { select: "id,email,nombre,seguimiento_turno_semana,seguimiento_sabado,seguimiento_rotacion_orden", activo: "is.true", rol: "in.(admin,operador)", order: "nombre.asc" });
    return { disponible: true, equipo, config: configuracion[0] ?? config };
  } catch (e) {
    if (e instanceof TablaFaltante) return { disponible: false, equipo: [], config };
    throw e;
  }
}
export type ResumenActividad = { seguimiento_id: string; nuevas: number; ultima_en: string };
export async function resumenActividad(ids: string[], usuario: string): Promise<ResumenActividad[]> {
  const resultado: ResumenActividad[] = [];
  for (let i = 0; i < ids.length; i += 100) resultado.push(...await ejecutarRpc<ResumenActividad[]>("seguimiento_resumen_actividad", { p_ids: ids.slice(i,i+100), p_usuario: usuario }));
  return resultado;
}
