import { LOTE_DESPACHAR } from "@/lib/despachar";
import { refrescarDespachar } from "@/lib/despachar-datos";
import { operadorActual } from "@/lib/sesion";

export const maxDuration = 60;

export async function POST(pedido: Request) {
  if (!await operadorActual()) return Response.json({ ok: false }, { status: 403 });
  const cuerpo = await pedido.json().catch(() => null);
  const ids = cuerpo?.ids;
  if (!Array.isArray(ids) || ids.length > LOTE_DESPACHAR ||
    ids.some(id => !Number.isSafeInteger(id) || id <= 0 || id > 2147483647)) {
    return Response.json({ ok: false }, { status: 400 });
  }
  try {
    return Response.json({ ok: true, ...await refrescarDespachar([...new Set<number>(ids)]) });
  } catch {
    return Response.json({ ok: false }, { status: 502 });
  }
}
