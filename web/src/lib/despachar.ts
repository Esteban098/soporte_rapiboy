import type { Fila } from "@/components/Tabla";
import { identificadoresEnTexto } from "./identificadores-viaje";

export const TABLA_DESPACHAR = "paquetes_despachar";
export const LOTE_DESPACHAR = 8;

export function ordenDespachar(texto: string) {
  const normal = texto.normalize("NFD").replace(/\p{M}/gu, "").trim();
  if (/^[¿?]|\bno\s+(?:(?:lo|los|la|las|se|debe(?:n)?|hay que)\s+)*(?:despach\w*|sal\w*)/i.test(normal)) return null;
  if (!/\b(?:despachar(?:se)?|despach(?:a|alos?|en|ar(?:los?)?)\s+hoy|despacho\s+(?:de\s+)?hoy|salir\s+(?:a|en)\s+(?:la\s+)?ruta\s+hoy|salga(?:n)?\s+(?:a|en)\s+(?:la\s+)?ruta\s+hoy)\b/i.test(normal)) return null;
  // Las preguntas y órdenes de comunicación siguen sus propios caminos.
  if (/\?|^(?:envi[aá]|manda|avis[aá]|decile|dile|pregunt|mostr|list|consult)/i.test(normal)) return null;
  const ids = identificadoresEnTexto(texto);
  return ids.length ? { ids, comentario: texto.trim() } : null;
}

export function saleDeDespachar(estado: string) {
  return /^(?:entregado|devuelto)$/i.test(estado.trim());
}

export function textoParaCopiarPaquetes(filas: Fila[], conComentario = false): string {
  return filas.map(fila => {
    const campos = [
      ["Domicilio", fila.destino],
      ["Polígono", fila.zona],
      ["Ubicación", fila.ubicacion],
      ["Teléfono", fila.telefono],
      ...(conComentario ? [["Nota", fila.comentario]] : []),
    ];
    const datos = campos.flatMap(([etiqueta, valor]) => {
      const texto = String(valor ?? "").trim();
      return texto && texto !== "—" ? [`${etiqueta}: ${texto}`] : [];
    });
    return [`Paquete #${fila.id}`, ...datos].join("\n");
  }).join("\n\n");
}
