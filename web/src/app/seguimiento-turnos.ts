"use server";
import { updateTag, revalidatePath } from "next/cache";
import { operadorActual } from "@/lib/sesion";
import { actualizarFilas, consultarFresco, ejecutarRpc } from "@/lib/supabase";
import { contextoTurnos } from "@/lib/seguimiento-turnos-datos";
import { equipoDelTurno, instanteArgentina, ventanaTurno, type Turno } from "@/lib/seguimiento-turnos";
import { notificarMenciones } from "@/lib/notificaciones";

export type AccionTurno = "COMENTARIO" | "PASE" | "ESPERA" | "CONTINUAR" | "CIERRE" | "REAPERTURA";
export type DatosAccionTurno = { id: string; version: number; accion: AccionTurno; texto?: string; proximo?: string; revision?: string; turno?: Turno; fecha?: string; persona?: string };
const uuid = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
// Conservar microsegundos de PostgreSQL: Date.toISOString() los truncaría y
// dejaría la última actividad permanentemente sin leer.
const instanteSql = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
export async function operarTurno(datos: DatosAccionTurno) {
  const operador = await operadorActual();
  if (!operador) return { ok: false, error: "No tenés permiso." };
  if (!uuid(datos.id) || !Number.isSafeInteger(datos.version) || datos.version < 0 || !["COMENTARIO","PASE","ESPERA","CONTINUAR","CIERRE","REAPERTURA"].includes(datos.accion) || typeof (datos.texto ?? "") !== "string" || typeof (datos.proximo ?? "") !== "string" || (datos.texto?.length ?? 0) > 4000 || (datos.proximo?.length ?? 0) > 1000) return { ok: false, error: "Datos inválidos." };
  const contexto = await contextoTurnos();
  if (!contexto.disponible) return { ok: false, error: "Falta instalar la migración 54." };
  let revision: string | null = null;
  let destinatarios: string[] = [];
  try {
    if (datos.revision) revision = instanteArgentina(datos.revision);
    if (datos.accion === "PASE") {
      if (!datos.fecha || !["manana","tarde"].includes(datos.turno ?? "")) return { ok: false, error: "Elegí un turno de destino." };
      const v = ventanaTurno(datos.fecha, datos.turno!);
      if (!v || Date.parse(v.fin) <= Date.now()) return { ok: false, error: "El turno de destino ya terminó o no hay operación ese día." };
      destinatarios = equipoDelTurno(v, contexto.equipo, contexto.config).map((p) => p.email);
      if (datos.persona && !destinatarios.includes(datos.persona)) return { ok: false, error: "La persona no está asignada al turno elegido." };
      if (!destinatarios.length) return { ok: false, error: "No hay personas asignadas a ese turno. Revisá los horarios en Perfiles." };
      if (datos.persona) destinatarios = [datos.persona];
    }
    const resultado = await ejecutarRpc<{ ok: boolean; error?: string }>("seguimiento_operar_turno", {
      p_id: datos.id, p_actor: operador.email, p_accion: datos.accion, p_version: datos.version,
      p_texto: datos.texto ?? "", p_proximo: datos.proximo ?? null, p_revision: revision,
      p_turno: datos.turno ?? null, p_fecha: datos.fecha ?? null, p_persona: datos.persona || null, p_destinatarios: destinatarios,
    });
    if (resultado.ok && datos.texto) {
      const filas = await consultarFresco<{ caso_id: string }>("seguimiento", { select: "caso_id", id: `eq.${datos.id}`, limit: "1" });
      if (filas[0]) await notificarMenciones({ autor: operador.email, seguimientoId: datos.id, casoId: filas[0].caso_id, texto: datos.texto });
    }
    updateTag("seguimiento");
    return resultado;
  } catch {
    return { ok: false, error: "No se pudo guardar la gestión. Actualizá el caso para comprobar su estado antes de reintentar." };
  }
}

export type ActividadTurno = { id: string; tipo: string; texto: string; actor: string; creada_en: string };
export async function leerActividadTurno(id: string, cursor?: { fecha: string; id: string }) {
  if (!await operadorActual() || !uuid(id)) return { items: [] as ActividadTurno[], error: "Sin permiso." };
  if (cursor && (!uuid(cursor.id) || !instanteSql(cursor.fecha))) return { items: [] as ActividadTurno[], error: "Cursor inválido." };
  const filtros: Record<string,string> = { seguimiento_id: `eq.${id}`, select: "id,tipo,texto,actor,creada_en", order: "creada_en.desc,id.desc", limit: "50" };
  if (cursor) filtros.or = `(creada_en.lt.${cursor.fecha},and(creada_en.eq.${cursor.fecha},id.lt.${cursor.id}))`;
  return { items: await consultarFresco<ActividadTurno>("seguimiento_actividad", filtros), error: null };
}
export async function marcarActividadLeida(id: string, hasta: string) {
  const operador = await operadorActual();
  if (!operador || !uuid(id) || !instanteSql(hasta)) return;
  await ejecutarRpc("seguimiento_marcar_leido", { p_id: id, p_usuario: operador.email, p_hasta: hasta });
}
export async function guardarMiHorario(semana: string, sabado: string) {
  const operador = await operadorActual();
  if (!operador || !["manana","tarde","libre"].includes(semana) || !["manana","rotativo","libre"].includes(sabado)) return { ok: false, error: "Horario inválido." };
  const contexto = await contextoTurnos();
  if (!contexto.disponible || !contexto.equipo.some((p) => p.email === operador.email)) return { ok: false, error: "No hay un perfil activo habilitado para guardar el horario." };
  const error = await actualizarFilas("perfiles", { email: `eq.${operador.email}`, activo: "is.true" }, { seguimiento_turno_semana: semana, seguimiento_sabado: sabado });
  revalidatePath("/perfiles"); revalidatePath("/seguimiento");
  return error ? { ok: false, error } : { ok: true };
}
export async function configurarRotacion(ancla: string, aviso: number, orden: string[]) {
  const operador = await operadorActual();
  if (operador?.rol !== "admin" || !Number.isInteger(aviso) || aviso < 5 || aviso > 120 || !Array.isArray(orden) || orden.length > 100 || orden.some((id) => !uuid(id))) return { ok: false, error: "Configuración inválida." };
  const v = ventanaTurno(ancla, "tarde");
  if (!v || new Date(`${ancla}T12:00:00Z`).getUTCDay() !== 6) return { ok: false, error: "La fecha base debe ser sábado." };
  try { await ejecutarRpc("seguimiento_configurar_turnos", { p_actor: operador.email, p_ancla: ancla, p_aviso: aviso, p_orden: orden }); }
  catch { return { ok: false, error: "No se pudo guardar la rotación. Actualizá Perfiles antes de reintentar." }; }
  revalidatePath("/perfiles"); revalidatePath("/seguimiento");
  return { ok: true };
}
