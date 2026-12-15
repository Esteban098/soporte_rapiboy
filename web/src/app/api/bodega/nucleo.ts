import "server-only";
import { NextResponse } from "next/server";
import { puedeVerBodega } from "@/lib/permisos";
import type { Operador } from "@/lib/sesion";
import { leerBodega, leerPaquetesBodega, sincronizacionesBodega } from "@/lib/bodega-datos";
import { diaDeOperacion } from "@/lib/tracker";
import { ejecutarSync } from "../live-tracker/nucleo";
import { flujosDe } from "@/lib/config";
import { slaBodegaPausado, AVISO_BODEGA_PAUSADA } from "@/lib/pausas-operativas";

const headers = { "Cache-Control": "private, no-store" };
const permitido = (sesion: Operador | null) => sesion && puedeVerBodega(sesion.rol);
const respuestaPausa = () => NextResponse.json({ ok: false, pausado: true, error: AVISO_BODEGA_PAUSADA }, { status: 503, headers });

export async function responderPaquetesBodega(sesion: Operador | null, id: string | null) {
  if (!permitido(sesion)) return NextResponse.json({ ok: false, error: "Sin permiso." }, { status: 403, headers });
  if (slaBodegaPausado()) return respuestaPausa();
  if (!id || !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) return NextResponse.json({ ok: false, error: "Repartidor inválido." }, { status: 400, headers });
  try { return NextResponse.json({ ok: true, datos: await leerPaquetesBodega(Number(id)) }, { headers }); }
  catch { return NextResponse.json({ ok: false, error: "No se pudieron cargar los paquetes y sus evidencias." }, { status: 503, headers }); }
}

export async function responderBodega(sesion: Operador | null) {
  if (!permitido(sesion)) return NextResponse.json({ ok: false, error: "Sin permiso." }, { status: 403, headers });
  if (slaBodegaPausado()) return respuestaPausa();
  try { return NextResponse.json({ ok: true, datos: await leerBodega() }, { headers }); }
  catch { return NextResponse.json({ ok: false, error: "No se pudo leer la jornada. Revisá la conexión y la migración 55." }, { status: 503, headers }); }
}

export async function actualizarBodega(sesion: Operador | null) {
  if (!permitido(sesion)) return NextResponse.json({ ok: false, error: "Sin permiso." }, { status: 403, headers });
  if (slaBodegaPausado()) return respuestaPausa();
  const dia = diaDeOperacion();
  try {
    const ultimas = await sincronizacionesBodega(dia);
    // Compartido entre celulares. Las funciones tracker_abrir_* de Postgres
    // resuelven además la carrera entre dos peticiones simultáneas.
    const resultados = await Promise.all((["drivers", "paquetes"] as const).map(async (tipo) => {
      const ultima = ultimas.find((s) => s.tipo === tipo);
      const edad = ultima ? Date.now() - Date.parse(ultima.fecha_inicio) : Infinity;
      if (ultima?.estado === "running" && edad >= 0 && edad < 10 * 60000) return { tipo, ok: true, enCurso: true, mensaje: "Actualización en curso." };
      // Cada recarga/pulsación consulta el origen. Solo se comparte una
      // sincronización que ya está corriendo; no hay rondas automáticas.
      const base = flujosDe("trackerPaquetes")[0] ?? flujosDe("trackerPosiciones")[0];
      const token = process.env.N8N_TOKEN_DEVOLUCIONES?.trim();
      if (!base || !token) return { tipo, ok: false, enCurso: false, mensaje: "Falta configurar la conexión de Bodega en el servidor." };
      const url = new URL(`/webhook/bodega-${tipo === "drivers" ? "posiciones" : "paquetes"}`, base).href;
      const respuesta = await ejecutarSync(tipo === "drivers" ? "trackerPosiciones" : "trackerPaquetes", tipo, sesion, dia, { url, token });
      const cuerpo = await respuesta.json();
      return { tipo, ok: respuesta.ok && cuerpo.ok !== false, enCurso: cuerpo.enCurso === true || respuesta.status === 409,
        mensaje: cuerpo.error ?? cuerpo.mensaje ?? null };
    }));
    return NextResponse.json({ ok: resultados.every((r) => r.ok || r.enCurso), resultados }, { headers });
  } catch { return NextResponse.json({ ok: false, error: "No se pudo actualizar. Se conservan los últimos datos." }, { status: 502, headers }); }
}
