import { ZONA_PLATAFORMA } from "./zona-horaria";

export type Turno = "manana" | "tarde";
export type HorarioSeguimiento = {
  id: string; email: string; nombre: string | null;
  seguimiento_turno_semana: Turno | "libre";
  seguimiento_sabado: "manana" | "rotativo" | "libre";
  seguimiento_rotacion_orden: number;
};
export type ConfigTurnos = { sabado_ancla: string; aviso_minutos: number };
export type VentanaTurno = { fecha: string; turno: Turno; inicio: string; fin: string };
export const ETIQUETA_TURNO = { manana: "Mañana · 10:00–17:30", tarde: "Tarde · 17:30–02:00" };

const formato = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_PLATAFORMA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function fechaArgentina(fecha: Date) {
  const p = Object.fromEntries(formato.formatToParts(fecha).map((v) => [v.type, v.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function sumarDia(fecha: string, dias: number) { return new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * 86400000).toISOString().slice(0, 10); }
export const diaSemanaTurno = (fecha: string) => new Date(`${fecha}T12:00:00Z`).getUTCDay();

/** Convierte un reloj local de Argentina a instante usando la zona compartida. */
export function instanteArgentina(local: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new Error("Fecha de revisión inválida.");
  const [dia, hora] = local.split("T");
  const objetivo = Date.parse(`${dia}T${hora}:00Z`);
  if (!Number.isFinite(objetivo) || new Date(objetivo).toISOString().slice(0, 16) !== local) throw new Error("Fecha inválida.");
  let t = objetivo;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(formato.formatToParts(t).map((v) => [v.type, v.value]));
    const representado = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    t += objetivo - representado;
  }
  return new Date(t).toISOString();
}
export function ventanaTurno(fecha: string, turno: Turno): VentanaTurno | null {
  const calendario = Date.parse(`${fecha}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(calendario) || new Date(calendario).toISOString().slice(0,10) !== fecha || diaSemanaTurno(fecha) === 0) return null;
  return { fecha, turno, inicio: instanteArgentina(`${fecha}T${turno === "manana" ? "10:00" : "17:30"}`),
    fin: instanteArgentina(`${turno === "manana" ? fecha : sumarDia(fecha, 1)}T${turno === "manana" ? "17:30" : "02:00"}`) };
}
export function turnosCercanos(ahora = new Date()): VentanaTurno[] {
  const dia = fechaArgentina(ahora);
  const ventanas: VentanaTurno[] = [];
  for (let n = -1; n <= 8; n++) for (const turno of ["manana", "tarde"] as const) {
    const v = ventanaTurno(sumarDia(dia, n), turno);
    if (v && Date.parse(v.fin) > ahora.getTime()) ventanas.push(v);
  }
  return ventanas;
}
export function turnoActual(ahora = new Date()) { return turnosCercanos(ahora).find((v) => Date.parse(v.inicio) <= ahora.getTime()) ?? null; }
export function siguienteTurno(ahora = new Date()) { return turnosCercanos(ahora).find((v) => Date.parse(v.inicio) > ahora.getTime())!; }
export function equipoDelTurno(ventana: VentanaTurno, equipo: HorarioSeguimiento[], config: ConfigTurnos) {
  if (diaSemanaTurno(ventana.fecha) !== 6) return equipo.filter((p) => p.seguimiento_turno_semana === ventana.turno);
  if (ventana.turno === "manana") return equipo.filter((p) => p.seguimiento_sabado === "manana");
  const rotativos = equipo.filter((p) => p.seguimiento_sabado === "rotativo")
    .sort((a, b) => a.seguimiento_rotacion_orden - b.seguimiento_rotacion_orden || a.email.localeCompare(b.email));
  if (!rotativos.length) return [];
  const semanas = Math.floor((Date.parse(`${ventana.fecha}T12:00:00Z`) - Date.parse(`${config.sabado_ancla}T12:00:00Z`)) / (7 * 86400000));
  return [rotativos[((semanas % rotativos.length) + rotativos.length) % rotativos.length]];
}
