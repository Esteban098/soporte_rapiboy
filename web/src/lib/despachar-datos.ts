import "server-only";
import { actualizarFilaSi, borrarFilaSi, consultarFresco, consultarTodo, TablaFaltante, upsertFila } from "./supabase";
import { resolverViaje } from "./rapiboy-data";
import { TABLA_MENSUAL } from "./config";
import { saleDeDespachar, TABLA_DESPACHAR } from "./despachar";
import { responsablesDesdeRapiboyData } from "./seguimiento";

type FichaDespachar = {
  estado: string;
  tienda: string | null;
  repartidor: string | null;
  domicilio: string | null;
  poligono: string | null;
  ubicacion: string | null;
  telefono: string | null;
};

export type PaqueteDespachar = FichaDespachar & {
  id: number;
  comentario: string;
  cargado_por: string;
  actualizado_en: string;
};

const texto = (valor: unknown) => typeof valor === "string" ? valor.trim() || null : null;

async function fichaDespachar(entrada: string) {
  const resuelto = await resolverViaje(entrada, "despachar");
  if (!resuelto.ok) throw new Error(resuelto.error);
  const id = Number(resuelto.id);
  const viaje = (resuelto.datos as { viaje: Record<string, unknown> }).viaje;
  const estado = texto(viaje.estado_actual);
  if (!estado) throw new Error("RapiboyData no devolvió el estado.");
  const { driver, seller } = responsablesDesdeRapiboyData(resuelto.datos);
  const lat = viaje.latitud_destino;
  const lon = viaje.longitud_destino;
  const coordenadas = typeof lat === "number" && typeof lon === "number" &&
    Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)
    ? `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`
    : null;
  const manuales = saleDeDespachar(estado) ? [] : await consultarFresco<{ ubicacion: string | null; telefono: string | null }>(
    TABLA_MENSUAL, { select: "ubicacion,telefono", id: `eq.${id}`, limit: "1" },
  ).catch(() => []);
  const ficha: FichaDespachar = {
    estado, tienda: seller, repartidor: driver,
    domicilio: texto(viaje.direccion), poligono: texto(viaje.poligono),
    ubicacion: texto(manuales[0]?.ubicacion) ?? coordenadas,
    telefono: texto(manuales[0]?.telefono) ?? texto(viaje.telefono),
  };
  return { id, ficha };
}

export async function leerDespachar() {
  try {
    const filas = await consultarTodo<PaqueteDespachar>(TABLA_DESPACHAR, {}, "actualizado_en.desc,id.asc");
    return { filas, sinTabla: false };
  } catch (error) {
    if (error instanceof TablaFaltante) return { filas: [], sinTabla: true };
    throw error;
  }
}

export async function cargarDespachar(ids: string[], comentario: string, autor: string) {
  return Promise.all(ids.map(async entrada => {
    try {
      const { id, ficha } = await fichaDespachar(entrada);
      if (saleDeDespachar(ficha.estado)) return { entrada, estado: ficha.estado, guardado: false };
      const error = await upsertFila(TABLA_DESPACHAR, {
        ...ficha, id, comentario, cargado_por: autor, actualizado_en: new Date().toISOString(),
      }, "id");
      if (error) throw new Error(error);
      return { entrada, id, estado: ficha.estado, guardado: true };
    } catch {
      return { entrada, estado: null, guardado: false };
    }
  }));
}

export async function refrescarDespachar(ids: number[]) {
  if (!ids.length) return { actualizados: 0, retirados: 0, fallidos: [] as number[] };
  const filas = await consultarFresco<PaqueteDespachar>(TABLA_DESPACHAR, {
    select: "id,actualizado_en", id: `in.(${ids.join(",")})`,
  });
  const resultados = await Promise.all(filas.map(async fila => {
    try {
      const { id, ficha } = await fichaDespachar(String(fila.id));
      if (id !== fila.id) throw new Error("El ID de la respuesta no coincide.");
      const prev = { actualizado_en: `eq.${fila.actualizado_en}` };
      const terminal = saleDeDespachar(ficha.estado);
      const cambio = terminal
        ? await borrarFilaSi(TABLA_DESPACHAR, fila.id, prev)
        : await actualizarFilaSi(TABLA_DESPACHAR, fila.id, prev, { ...ficha, actualizado_en: new Date().toISOString() });
      if ("error" in cambio || !cambio.filas) return { fallo: fila.id };
      return { retirado: terminal };
    } catch {
      return { fallo: fila.id };
    }
  }));
  return {
    actualizados: resultados.filter(r => r.retirado === false).length,
    retirados: resultados.filter(r => r.retirado === true).length,
    fallidos: resultados.flatMap(r => r.fallo ? [r.fallo] : []),
  };
}
