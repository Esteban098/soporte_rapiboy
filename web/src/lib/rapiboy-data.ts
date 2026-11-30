import "server-only";

import { historialViajeConfig } from "./config";
import { esIdRapiboy, identificadorViaje, type ReferenciasViaje } from "./identificadores-viaje";
import { viajesConReferencia } from "./referencias-viaje-datos";

/** Una única puerta de solo lectura hacia RapiboyData, a través de n8n. */
const TIMEOUT_MS = 30_000;
const ENCABEZADO_TOKEN = "ChatBot-Rapiboy-Token";

export type ErrorRapiboyData =
  | "sin_configuracion"
  | "flujo_inactivo"
  | "token_rechazado"
  | "respuesta_invalida"
  | "sin_respuesta";

export type ResultadoRapiboyData =
  | { ok: true; datos: unknown }
  | { ok: false; codigo: ErrorRapiboyData; estado?: number; detalle?: string };

export async function resolverViaje(entrada: string, origen: string): Promise<
  { ok: true; id: string; datos: unknown; referencias: ReferenciasViaje } |
  { ok: false; error: string; permiteIdInterno?: boolean }
> {
  const id = identificadorViaje(entrada);
  if (!id) return { ok: false, error: "Ingresá un ID de Rapiboy, Flex o referencia externa válido." };
  const consulta = await consultarRapiboyData({ id, origen });
  if (!consulta.ok) return { ok: false, permiteIdInterno: true, error: "No se pudo verificar el identificador en RapiboyData." };
  const respuesta = consulta.datos as {
    encontrado?: boolean;
    ambiguo?: boolean;
    id?: string;
    viaje?: { id_modalidad?: number; id_localidad?: number; id_flex?: string; referencia_externa?: string };
  } | null;
  if (respuesta?.ambiguo) return { ok: false, error: "El identificador corresponde a varios viajes. Usá el ID de Rapiboy." };
  if (respuesta?.encontrado === false) {
    return { ok: false, permiteIdInterno: true, error: "No se encontró un paquete con ese identificador." };
  }
  const viaje = respuesta?.viaje;
  if (!respuesta?.encontrado || !respuesta.id || !esIdRapiboy(respuesta.id) || viaje?.id_modalidad !== 5 || viaje.id_localidad !== 9) {
    return { ok: false, error: "No se encontró un paquete de esta operación con ese identificador." };
  }
  return {
    ok: true,
    id: respuesta.id,
    datos: respuesta,
    referencias: { idFlex: viaje.id_flex, referenciaExterna: viaje.referencia_externa },
  };
}

/** Los flujos de alta existentes permiten cargar primero un ID interno y completarlo al refrescar. */
export async function resolverViajeParaEdicion(entrada: string, origen: string) {
  const resultado = await resolverViaje(entrada, origen);
  if (resultado.ok || !resultado.permiteIdInterno || !esIdRapiboy(entrada)) return resultado;
  return { ok: true as const, id: entrada, datos: null, referencias: {} as ReferenciasViaje };
}

/**
 * Ejecuta el webhook autenticado que consulta RapiboyData.
 *
 * El navegador nunca recibe la URL ni el token. Los consumidores deciden cómo
 * presentar un error, pero comparten validación, timeout y credenciales.
 */
export async function consultarRapiboyData({
  id,
  entidad = "viaje",
  fecha = null,
  origen,
}: {
  id: string;
  entidad?: "viaje" | "colectas" | "motoboy";
  fecha?: string | null;
  origen: string;
}): Promise<ResultadoRapiboyData> {
  const config = historialViajeConfig();
  if (!config) return { ok: false, codigo: "sin_configuracion" };

  try {
    const llamar = (idBuscado: string) => fetch(config.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.token ? { [ENCABEZADO_TOKEN]: config.token } : {}),
      },
      body: JSON.stringify({ origen, id: idBuscado, entidad, fecha }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const candidatos = entidad === "viaje" && !esIdRapiboy(id)
      ? await viajesConReferencia(id).catch(() => [])
      : [];
    if (candidatos.length > 1) return { ok: true, datos: { encontrado: false, ambiguo: true, id } };
    let respuesta = await llamar(candidatos[0] ?? id);
    if (candidatos.length === 1 && respuesta.ok) {
      const datos = await respuesta.json() as { encontrado?: boolean; viaje?: { id_flex?: string; referencia_externa?: string } };
      if (datos.encontrado && [datos.viaje?.id_flex, datos.viaje?.referencia_externa].includes(id)) return { ok: true, datos };
      respuesta = await llamar(id);
    }

    if (!respuesta.ok) {
      const detalle = (await respuesta.text().catch(() => "")).slice(0, 300);
      const codigo = respuesta.status === 404
        ? "flujo_inactivo"
        : respuesta.status === 401 || respuesta.status === 403
          ? "token_rechazado"
          : "respuesta_invalida";
      return { ok: false, codigo, estado: respuesta.status, detalle };
    }

    return { ok: true, datos: await respuesta.json() };
  } catch {
    return { ok: false, codigo: "sin_respuesta" };
  }
}
