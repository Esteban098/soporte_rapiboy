import "server-only";
import { createHmac } from "node:crypto";
import { historialViajeConfig } from "./config";
import { asegurarSeguimientoAgente } from "./seguimiento-agente";
import type { Operador } from "./sesion";

// Solo una orden completa del último mensaje. El modelo nunca elige el destino.
export function ordenReclamo(texto: string) {
  const orden = texto.trim().replace(/^\[([^\[\]]+)\]$/, "$1").trim().toLowerCase().replace(/\s+/g, " ");
  const accion = /reclamo (?:de )?no recibido[,:. -]+preguntar(?:le)? (?:a |al )?(?:driver|repartidor)/.source;
  const id = /(?:id\s*[:#]?\s*)?['"#“‘]?([1-9]\d{6,8})['"”’]?/.source;
  const separador = /[\s:,-]+/.source;
  const patron = new RegExp(`^(?:${accion}${separador}${id}|${id}${separador}${accion})[.!]?$`);
  const match = patron.exec(orden);
  return match?.[1] ?? match?.[2] ?? null;
}

/** Solo considera IDs explícitos del mensaje actual, nunca IDs inferidos por IA. */
export function viajeDePosibleReclamo(texto: string): string | null {
  const normal = texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (!/\b(?:driver|repartidor|chofer|motoboy)\b/.test(normal)) return null;
  if (!/\b(?:reclamo|no\s+(?:ha\s+)?recibi\w*|nunca\s+recibi\w*|no\s+(?:le\s+)?llego|no\s+(?:se\s+)?entrego|sin\s+recibir|entrega\s+desconocida)\b/.test(normal)) return null;
  if (/\bno\s+(?:le\s+)?(?:pregunt\w*|contact\w*|envi\w*|avis\w*|mand\w*|escrib\w*)\b/.test(normal)) return null;
  const ids = normal.match(/\b[1-9]\d{6,8}\b/g) ?? [];
  const unicos = [...new Set(ids)];
  if (unicos.length !== 1 || /\d[-–—]\d/.test(normal)) return null;
  return unicos[0];
}

export async function reclamarEntrega(id: string, operador: Operador, alCrear?: () => void) {
  if (!["admin", "operador"].includes(operador.rol)) return "Tu perfil no permite enviar reclamos.";
  let estado;
  try {
    estado = await asegurarSeguimientoAgente(id, operador.email, `#${id} · Reclamo de no recibido. Consultar al driver por la entrega.`);
  } catch {
    return `No pude confirmar el caso #${id} en Seguimiento. No envié el reclamo.`;
  }
  if (estado === "invalido") return `No pude verificar el viaje #${id}. No creé el caso ni envié el reclamo.`;
  if (estado === "creado") alCrear?.();
  const seguimiento = estado === "creado"
    ? `Creé el caso #${id} en Seguimiento.`
    : `El caso #${id} ya estaba en Seguimiento. Conservé su estado y comentarios.`;
  const envio = await enviarReclamo(id, operador);
  return `${seguimiento}\n${envio}`;
}

async function enviarReclamo(id: string, operador: Operador) {
  const config = historialViajeConfig();
  if (!config?.token) return "Falta configurar el acceso a n8n. No se envió el reclamo.";
  const incierto = "No pude confirmar el envío. Revisá el grupo antes de reintentar.";
  try {
    const url = new URL("reclamo-no-recibido-driver", config.url.replace(/\/$/, ""));
    if (url.protocol !== "https:") return "Revisá la configuración de n8n. No se envió el reclamo.";
    const token = createHmac("sha256", config.token).update("reclamo-driver-v1").digest("hex");
    const respuesta = await fetch(url, {
      method: "POST", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-Reclamo-Token": token },
      body: JSON.stringify({ id, accion: "enviar", operador: operador.email }),
      signal: AbortSignal.timeout(45000),
    });
    if (!respuesta.ok) return incierto;
    const datos = await respuesta.json();
    if (String(datos.id) !== id) return incierto;
    console.info("[reclamo-driver]", operador.email, id, datos.codigo, datos.mensajeId ?? "");
    if (datos.codigo === "aceptado" && datos.mensajeId) {
      return `WhatsApp aceptó el reclamo del paquete #${id} para el grupo de ${datos.driver}, con la foto y la entrega del ${datos.fecha} (México).`;
    }
    const motivos: Record<string, string> = {
      entrega: "No encontré una entrega registrada en México para ese ID.",
      reserva: "No pude identificar al driver de esa entrega.",
      datos: "Falta el domicilio o el polígono.",
      foto: "La entrega no tiene una foto válida.",
      grupo: "No hay un grupo operativo único y activo para el driver.",
      repetido: "Ya se envió un reclamo para esta entrega en las últimas 24 horas.",
    };
    return motivos[datos.codigo] ? `No envié el reclamo #${id}. ${motivos[datos.codigo]}` : incierto;
  } catch {
    return incierto;
  }
}
