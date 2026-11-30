import "server-only";
import { consultarFresco, ejecutarRpc, TablaFaltante } from "./supabase";
import { esIdRapiboy, type ReferenciasViaje } from "./identificadores-viaje";

const TABLA = "viajes_identificadores";
type Fila = { id: number; id_flex: string | null; referencia_externa: string | null };

export async function referenciasDeViajes(ids: Array<string | number>): Promise<Map<string, ReferenciasViaje>> {
  const validos = [...new Set(ids.map(String).filter(esIdRapiboy))];
  const referencias = new Map<string, ReferenciasViaje>();
  try {
    for (let i = 0; i < validos.length; i += 150) {
      const lote = validos.slice(i, i + 150);
      const filas = await consultarFresco<Fila>(TABLA, {
        id: `in.(${lote.join(",")})`,
        limit: String(lote.length),
      });
      for (const fila of filas) {
        referencias.set(String(fila.id), { idFlex: fila.id_flex, referenciaExterna: fila.referencia_externa });
      }
    }
  } catch (error) {
    if (!(error instanceof TablaFaltante)) throw error;
  }
  return referencias;
}

export async function registrarReferenciasViaje(id: string | number, referencias: ReferenciasViaje) {
  if (!referencias.idFlex && !referencias.referenciaExterna) return;
  await ejecutarRpc("registrar_identificadores_viaje", {
    p_id: Number(id),
    p_flex: referencias.idFlex ?? null,
    p_referencia: referencias.referenciaExterna ?? null,
  });
}

export async function viajesConReferencia(referencia: string): Promise<string[]> {
  if (!/^\d{1,19}$/.test(referencia)) return [];
  try {
    const filas = await consultarFresco<Pick<Fila, "id">>(TABLA, {
      select: "id",
      or: `(id_flex.eq.${referencia},referencia_externa.eq.${referencia})`,
      limit: "2",
    });
    return filas.map((fila) => String(fila.id));
  } catch (error) {
    if (error instanceof TablaFaltante) return [];
    throw error;
  }
}
