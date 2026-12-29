import test from "node:test";
import assert from "node:assert/strict";
import { ordenDespachar, saleDeDespachar, textoParaCopiarPaquetes } from "../src/lib/despachar";
import { cargarDespachar, refrescarDespachar } from "../src/lib/despachar-datos";

test("copia paquetes omitiendo campos vacíos", () => {
  assert.equal(textoParaCopiarPaquetes([
    { id: 33863372, destino: "Calle 12", zona: "Centro", ubicacion: " ", telefono: null },
    { id: 33863373, destino: null, zona: "", ubicacion: "https://maps.example.org/?q=1", telefono: "5512345678" },
  ]), "Paquete #33863372\nDomicilio: Calle 12\nPolígono: Centro\n\nPaquete #33863373\nUbicación: https://maps.example.org/?q=1\nTeléfono: 5512345678");
});

test("interpreta pedidos de despacho sin confundir consultas o avisos", () => {
  assert.deepEqual(ordenDespachar("33863372 y 33863373 deben salir a ruta hoy")?.ids, ["33863372","33863373"]);
  assert.deepEqual(ordenDespachar("33863372 paquete para despachar hoy")?.ids, ["33863372"]);
  assert.equal(ordenDespachar("¿Debe salir a ruta hoy el 33863372?"), null);
  assert.equal(ordenDespachar("33863372 no debe salir a ruta hoy"), null);
  assert.equal(ordenDespachar("Enviar a tienda 55: 33863372 debe salir a ruta hoy"), null);
  assert.equal(ordenDespachar("33863372"), null);
  assert.equal(saleDeDespachar("Entregado"), true);
  assert.equal(saleDeDespachar(" devuelto "), true);
  assert.equal(saleDeDespachar("Pedido no entregado"), false);
  assert.equal(saleDeDespachar("En proceso de devolución"), false);
});

test("alta y actualización toman el estado del sistema y conservan los errores", async t => {
  process.env.SUPABASE_URL = "https://db.example.org";
  process.env.SUPABASE_SERVICE_KEY = "prueba";
  process.env.N8N_WEBHOOK_HISTORIAL_VIAJE = "https://n8n.example.org/webhook/historial";
  const cambios: { metodo: string; id: string | null; cuerpo?: Record<string, unknown> }[] = [];
  const vigente = "33863372", terminal = "33863373", caido = "33863374";
  t.mock.method(globalThis, "fetch", async (entrada: URL | string, req: RequestInit) => {
    const url = new URL(entrada);
    if (url.hostname === "n8n.example.org") {
      const { id } = JSON.parse(String(req.body));
      if (id === caido) return new Response(null, { status: 503 });
      return Response.json({ id, encontrado: true, viaje: {
        id_modalidad: 5, id_localidad: 9, estado_actual: id === terminal ? "Devuelto" : "Para retirar",
        tienda: "Tienda", direccion: "Calle", poligono: "Centro", telefono: "del sistema",
      }, historial: [{ repartidor: "Driver" }] });
    }
    if (url.pathname.endsWith("/mensual")) return Response.json([{ telefono: "5512345678", ubicacion: "Mapa" }]);
    assert.ok(url.pathname.endsWith("/paquetes_despachar"));
    if (!req.method) return Response.json([vigente, terminal, caido].map(id => ({ id: Number(id), actualizado_en: "2026-12-29T13:00:00Z" })));
    cambios.push({ metodo: req.method, id: url.searchParams.get("id"), cuerpo: req.body ? JSON.parse(String(req.body)) : undefined });
    if (req.method !== "POST") assert.ok(url.searchParams.get("actualizado_en")?.startsWith("eq."));
    return req.method === "POST" ? new Response(null, { status: 201 }) : Response.json([{ id: 1 }]);
  });
  const alta = await cargarDespachar([vigente, terminal, caido], "Paquetes para despachar hoy", "soporte@example.org");
  assert.deepEqual(alta.map(a => [a.guardado, a.estado]), [[true,"Para retirar"],[false,"Devuelto"],[false,null]]);
  assert.equal(cambios.filter(c => c.metodo === "POST").length, 1);
  assert.equal(cambios[0].cuerpo?.telefono, "5512345678");
  assert.equal(cambios[0].cuerpo?.comentario, "Paquetes para despachar hoy");
  const actualizacion = await refrescarDespachar([vigente, terminal, caido].map(Number));
  assert.deepEqual(actualizacion, { actualizados: 1, retirados: 1, fallidos: [Number(caido)] });
  assert.equal(cambios.find(c => c.metodo === "DELETE")?.id, "eq." + terminal);
  assert.equal(cambios.find(c => c.metodo === "PATCH")?.cuerpo?.comentario, undefined);
});
