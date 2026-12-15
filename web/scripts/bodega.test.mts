import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { armarBodega, calcularSlaBodega, ordenDeParadas, ordenarDriversBodega, type PaqueteBodega, type DetallePaqueteBodega } from "../src/lib/bodega";
import { leerBodega, leerPaquetesBodega } from "../src/lib/bodega-datos";
import { inicioDe, puedeVerRuta } from "../src/lib/permisos";
import { actualizarBodega, responderBodega, responderPaquetesBodega } from "../src/app/api/bodega/nucleo";
import { diaDeOperacion } from "../src/lib/tracker";

const DIA = "2026-12-01";
// Esta suite valida la operación activa; pausas-operativas.test valida la pausa.
process.env.BODEGA_SLA_PAUSADO = "false";
const AHORA = Date.parse("2026-12-02T04:00:00Z");
const paquete = (v: Partial<PaqueteBodega> = {}): PaqueteBodega => ({
  id_viaje: 1, id_motoboy: 7, id_ruta: 10, id_flex: null, nombre_estado: "Para retirar",
  activo_en_ruta: true, visitado: false, fecha_visita: null, fecha_retirado: null,
  sincronizado_en: "2026-12-01T17:00:00Z", ...v,
});

test("Bodeguero solo entra a su pantalla y sus endpoints específicos", () => {
  assert.equal(inicioDe("bodeguero"), "/bodega");
  for (const ruta of ["/bodega", "/bodega/", "/api/bodega/datos", "/api/bodega/actualizar", "/api/bodega/paquetes"]) assert.ok(puedeVerRuta("bodeguero", ruta));
  for (const ruta of ["/", "/perfiles", "/live-tracker", "/seguimiento", "/tiendas", "/sellers", "/bodegax", "/bodega/otra", "/api/live-tracker/datos", "/api/asistente"]) assert.equal(puedeVerRuta("bodeguero", ruta), false, ruta);
  assert.equal(puedeVerRuta("comercial", "/bodega"), false);
  const sesion = readFileSync(new URL("../src/lib/sesion.ts", import.meta.url), "utf8");
  assert.match(sesion, /esBodeguero\(rol\) && alcance !== "bodega"/);
});

test("SLA vacío no inventa 100% ni una salida completa", () => {
  const s = calcularSlaBodega([], DIA, AHORA);
  assert.equal(s.entregados.porcentaje, null); assert.equal(s.visitadosFlex.porcentaje, null);
  assert.equal(s.salidaCompleta, false); assert.equal(s.rutas, 0);
});

test("denominadores, estados desconocidos y cancelados quedan explícitos", () => {
  const s = calcularSlaBodega([
    paquete({ nombre_estado: "Entregado", visitado: true }),
    paquete({ id_viaje: 2, nombre_estado: "Pedido no entregado", visitado: true }),
    paquete({ id_viaje: 3, nombre_estado: "Nuevo estado" }),
    paquete({ id_viaje: 4, nombre_estado: "Cancelado" }),
    paquete({ id_viaje: 5, activo_en_ruta: false }),
  ], DIA, AHORA);
  assert.equal(s.viajes, 3); assert.equal(s.entregados.cantidad, 1);
  assert.equal(s.noEntregados.cantidad, 1); assert.equal(s.pendientes.cantidad, 1);
  assert.equal(s.cancelados, 1); assert.equal(s.fueraDeRuta, 1);
  assert.equal(s.sinHoraVisita, 2); assert.equal(s.antes21.cantidad, 0);
});

test("21 h México usa el día local; Flex tiene su propio denominador", () => {
  const s = calcularSlaBodega([
    paquete({ id_flex: "10", nombre_estado: "Entregado", fecha_visita: "2026-12-02T02:59:59Z" }),
    paquete({ id_viaje: 2, id_flex: "11", nombre_estado: "Entregado", fecha_visita: "2026-12-02T03:00:00Z" }),
    paquete({ id_viaje: 3, nombre_estado: "Entregado", fecha_visita: "2026-12-01T05:59:00Z" }),
    paquete({ id_viaje: 4, id_flex: "0" }),
  ], DIA, AHORA);
  assert.equal(s.antes21.cantidad, 1); assert.equal(s.antes21.porcentaje, 25);
  assert.equal(s.visitadosFlex.total, 2); assert.equal(s.visitadosFlex.cantidad, 2);
});

test("retiro persiste tras entrega y la salida exige todos los paquetes", () => {
  const p = paquete({ nombre_estado: "Entregado", fecha_retirado: "2026-12-01T18:00:00Z" });
  assert.equal(calcularSlaBodega([p, paquete({ id_viaje: 2 })], DIA, AHORA).salidaCompleta, false);
  const s = calcularSlaBodega([p, paquete({ id_viaje: 2, fecha_retirado: "2026-12-01T18:05:00Z" })], DIA, AHORA);
  assert.equal(s.salidaCompleta, true); assert.equal(s.salidaEn, "2026-12-01T18:05:00.000Z");
  assert.equal(calcularSlaBodega([paquete({ fecha_retirado: "2030-01-01T00:00:00Z" })], DIA, AHORA).salidaCompleta, false);
  const sinHora = calcularSlaBodega([paquete({ nombre_estado: "Retirado en camino a destino" })], DIA, AHORA);
  assert.equal(sinHora.salidaCompleta, true); assert.equal(sinHora.salidaEn, null);
});

test("cuenta rutas reales, no confunde rutas con drivers, no esconde huérfanos", () => {
  const d = armarBodega([
    paquete({ nombre_estado: "Entregado", fecha_retirado: "2026-12-01T18:00:00Z" }),
    paquete({ id_viaje: 2, id_ruta: 11 }),
    paquete({ id_viaje: 3, id_ruta: 12, id_motoboy: null }),
  ], [], [], DIA, new Date(AHORA));
  assert.equal(d.global.rutas, 3); assert.equal(d.drivers.length, 1); assert.equal(d.sinDriver, 1);
  assert.equal(d.global.finalizadas.cantidad, 1); assert.equal(d.global.noIniciadas.cantidad, 2);
  assert.equal(d.drivers[0].posicion, null); assert.equal(d.global.viajes, 3);
  assert.equal(armarBodega([paquete(), paquete()], [], [], DIA).global.viajes, 1);
});

test("sin sesión y Comercial no disparan lecturas ni workflows", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => { throw Error("No debe consultar"); });
  for (const s of [null, { email: "x@prueba.invalid", rol: "comercial" as const }]) {
    assert.equal((await responderBodega(s)).status, 403);
    assert.equal((await actualizarBodega(s)).status, 403);
    assert.equal((await responderPaquetesBodega(s, "7")).status, 403);
  }
  assert.equal(mock.mock.callCount(), 0);
});

test("lee hoy antes de las 15 h, pagina y no entrega datos personales", async (t) => {
  process.env.SUPABASE_URL = "https://base.invalid"; process.env.SUPABASE_SERVICE_KEY = "prueba";
  const pedidos: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const u = new URL(String(input)); pedidos.push(u);
    if (u.pathname.endsWith("tracker_paquetes")) {
      const n = Number(u.searchParams.get("limit")); const offset = Number(u.searchParams.get("offset"));
      return Response.json(offset === 0 ? Array.from({ length: n }, (_, i) => paquete({ id_viaje: i + 1 })) : [paquete({ id_viaje: 99999 })]);
    }
    return Response.json([]);
  });
  const d = await leerBodega(new Date("2026-12-01T16:00:00Z"));
  assert.equal(d.dia, DIA);
  assert.ok(d.global.viajes > 1000);
  for (const u of pedidos.filter((u) => u.pathname.endsWith("tracker_paquetes"))) {
    assert.equal(u.searchParams.get("fecha_ruta"), "eq." + DIA);
    assert.doesNotMatch(u.searchParams.get("select")!, /telefono|foto|direccion|comentario/);
  }
  assert.doesNotMatch(JSON.stringify(d), /telefono|evidencia_foto|password_hash/);
});

test("varios celulares comparten una sincronización en curso por tipo y día", async (t) => {
  process.env.SUPABASE_URL = "https://base.invalid"; process.env.SUPABASE_SERVICE_KEY = "prueba";
  const pedidos: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const u = new URL(String(input)); pedidos.push(u);
    return Response.json([{ tipo: u.searchParams.get("tipo")?.slice(3), estado: "running", fecha_inicio: new Date(Date.now() - 15000).toISOString(), fecha_fin: null }]);
  });
  const r = await actualizarBodega({ email: "bodega@prueba.invalid", rol: "bodeguero" });
  assert.equal((await r.json()).ok, true);
  assert.equal(pedidos.length, 2);
  assert.ok(pedidos.every((u) => u.searchParams.get("fecha_operacion") === "eq." + diaDeOperacion()));
});

test("consulta compacta usa estado de retiro verificado y fuente real de visita", () => {
  const sql = readFileSync(new URL("../../n8n/tracker-bodega-sla.sql", import.meta.url), "utf8");
  assert.match(sql, /V\.IdEstado = 12/);
  assert.match(sql, /V\.FechaUltimaVisita/);
  assert.match(sql, /U\.IdModalidad = 5 AND U\.IdLocalidad = 9/);
  assert.doesNotMatch(sql, /FotoViaje|\.Foto\b|\.Telefono\b/);
  assert.doesNotMatch(sql, /JOIN dbo\.HistorialViaje/);
});

test("n8n expande toda la jornada, conserva metadatos y solo actualiza columnas de SLA", () => {
  const w = JSON.parse(readFileSync(new URL("../../n8n/22-bodega-sla.json", import.meta.url), "utf8"));
  const nodo = w.nodes.find((n: { name: string }) => n.name === "A columnas · detalle del sistema");
  const filas = Array.from({ length: 2435 }, (_, i) => ({ IdViaje: i + 1, IdMotoboy: 7, NombreEstado: "Entregado", FechaVisita: "2026-12-01T22:00:00Z" }));
  const entrada = (Filas: string) => ({ $input: { all: () => [{ json: { SyncId: "sync-prueba", Dia: DIA, Filas } }] } });
  const salida = runInNewContext(`(function(){${nodo.parameters.jsCode}})()`, entrada(JSON.stringify(filas)));
  assert.equal(salida.length, 2435);
  assert.equal(salida[2434].json.id_viaje, 2435);
  assert.equal(salida[0].json.visitado, true);
  assert.equal(salida[0].json.sync_id, "sync-prueba");
  const conPunto = runInNewContext(`(function(){${nodo.parameters.jsCode}})()`, entrada(JSON.stringify([{ ...filas[0], LatitudDestino: 19.43, LongitudDestino: -99.13 }])));
  assert.equal(conPunto[0].json.latitud_destino, 19.43);
  assert.equal(conPunto[0].json.longitud_destino, -99.13);
  const vacio = runInNewContext(`(function(){${nodo.parameters.jsCode}})()`, entrada("[]"));
  assert.equal(vacio.length, 1); assert.equal(vacio[0].json.hay, false);
  const columnas = w.nodes.find((n: { name: string }) => n.name === "Guardar paquetes").parameters.columns.value;
  assert.doesNotMatch(Object.keys(columnas).join(","), /telefono|foto|estado_meli/);
  assert.ok(columnas.direccion);
  assert.ok(columnas.fecha_retirado);
  assert.ok(columnas.latitud_destino && columnas.longitud_destino);
  assert.equal(w.nodes.some((n: { type: string }) => n.type === "n8n-nodes-base.scheduleTrigger"), false);
  for (const n of w.nodes.filter((n: { type: string }) => n.type === "n8n-nodes-base.webhook")) assert.equal(n.parameters.authentication, "headerAuth");
});

test("detalle solo de la jornada/driver elegidos, con las mismas copias del análisis y enlaces firmados", async (t) => {
  process.env.SUPABASE_URL = "https://base.invalid"; process.env.SUPABASE_SERVICE_KEY = "prueba";
  const pedidos: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const u = new URL(String(input)); pedidos.push(u);
    if (u.pathname.includes("/storage/")) return Response.json([{ path: "foto-analizada.jpg", signedURL: "/object/sign/evidencias/foto.jpg?token=prueba" }]);
    if (u.pathname.endsWith("evidencias_entrega_revision")) return Response.json([{ id: "e1", id_viaje: 1, foto_ruta: "foto-analizada.jpg", evidencia_en: "2026-12-01T20:00:00Z" }]);
    return Response.json([
      { id_viaje: 1, nombre_estado: "Entregado", tienda: "Tienda", direccion: "Calle del Sol 25", orden: 1, latitud_destino: 19.43, longitud_destino: -99.13, evidencia_foto: "https://files.rapiboy.com/original.jpg" },
      { id_viaje: 2, nombre_estado: "Para retirar", orden: null, latitud_destino: null, longitud_destino: null, evidencia_foto: "javascript:alert(1)" },
      { id_viaje: 3, nombre_estado: "Cancelado", evidencia_foto: null },
    ]);
  });
  const d = await leerPaquetesBodega(7, new Date("2026-12-01T22:00:00Z"));
  assert.equal(d.dia, DIA); assert.equal(d.paquetes.length, 2);
  assert.equal(d.paquetes[0].evidencias[0].origen, "analisis");
  assert.match(d.paquetes[0].evidencias[0].url, /signed|sign/);
  assert.deepEqual(d.paquetes[0].posicion, { lat: 19.43, lon: -99.13 });
  assert.equal(d.paquetes[0].domicilio, "Calle del Sol 25");
  assert.equal(d.paquetes[1].posicion, null); assert.equal(d.paquetes[1].evidencias.length, 0);
  const paquetes = pedidos.find((p) => p.pathname.endsWith("tracker_paquetes"))!;
  assert.equal(paquetes.searchParams.get("id_motoboy"), "eq.7");
  assert.equal(paquetes.searchParams.get("fecha_ruta"), "eq." + DIA);
  assert.doesNotMatch(paquetes.searchParams.get("select")!, /telefono|nombre_recibe|comentario/);
  const evidencia = pedidos.find((p) => p.pathname.endsWith("evidencias_entrega_revision"))!;
  assert.ok(evidencia.searchParams.get("vence_en")?.startsWith("gt."));
  assert.equal(evidencia.searchParams.has("estado_proceso"), false);
});

test("orden de repartidores por nombre, SLA, pendientes y cantidad sin mutar la lista", () => {
  const d = armarBodega([
    ...Array.from({ length: 3 }, (_, i) => paquete({ id_viaje: i + 1, id_motoboy: 7, nombre_estado: i === 0 ? "Entregado" : "Para retirar" })),
    ...Array.from({ length: 4 }, (_, i) => paquete({ id_viaje: i + 4, id_motoboy: 8, nombre_estado: i < 3 ? "Entregado" : "Para retirar" })),
    paquete({ id_viaje: 8, id_motoboy: 9 }),
  ], [{ id_motoboy: 7, nombre: "Zeta", apellido: null, latitud: null, longitud: null, fecha_ultima_posicion: null }, { id_motoboy: 8, nombre: "Ana", apellido: null, latitud: null, longitud: null, fecha_ultima_posicion: null }, { id_motoboy: 9, nombre: "Beto", apellido: null, latitud: null, longitud: null, fecha_ultima_posicion: null }], [], DIA);
  const previo = d.drivers.map((p) => p.id);
  assert.deepEqual(ordenarDriversBodega(d.drivers, "nombre").map((d) => d.id), [8, 9, 7]);
  assert.deepEqual(ordenarDriversBodega(d.drivers, "sla_desc").map((d) => d.id), [8, 7, 9]);
  assert.deepEqual(ordenarDriversBodega(d.drivers, "sla_asc").map((d) => d.id), [9, 7, 8]);
  assert.deepEqual(ordenarDriversBodega(d.drivers, "paquetes").map((d) => d.id), [8, 7, 9]);
  assert.deepEqual(ordenarDriversBodega(d.drivers, "pendientes").map((d) => d.id), [7, 8, 9]);
  assert.deepEqual(d.drivers.map((p) => p.id), previo);
});

test("el botón consulta nuevamente el origen aunque haya una actualización reciente", async (t) => {
  process.env.SUPABASE_URL = "https://base.invalid"; process.env.SUPABASE_SERVICE_KEY = "prueba";
  process.env.N8N_WEBHOOKS_TRACKER_PAQUETES = "https://n8n.invalid/webhook/tracker-paquetes";
  process.env.N8N_TOKEN_DEVOLUCIONES = "token-de-prueba";
  let llamadas = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    if (u.hostname === "n8n.invalid") { llamadas++; return Response.json({ estado: "success" }); }
    return Response.json([{ tipo: u.searchParams.get("tipo")?.slice(3), estado: "success", fecha_inicio: new Date().toISOString(), fecha_fin: new Date().toISOString() }]);
  });
  assert.equal((await actualizarBodega({ email: "bodega@prueba.invalid", rol: "bodeguero" })).status, 200);
  assert.equal(llamadas, 2);
});

test("el visor rechaza IDs inválidos antes de acceder a la base", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => { throw Error("No debe consultar"); });
  for (const id of [null, "0", "-1", "7 OR 1=1", "1.5", "9007199254740999"]) assert.equal((await responderPaquetesBodega({ email: "bodega@prueba.invalid", rol: "bodeguero" }, id)).status, 400);
  assert.equal(mock.mock.callCount(), 0);
});

test("mapa conecta únicamente paradas con orden informado, sin inventar secuencias", () => {
  const p = (id: number, orden: number | null): DetallePaqueteBodega => ({ id, orden, tienda: null, domicilio: "Calle de prueba", estado: "Entregado", posicion: { lat: 19.4, lon: -99.1 }, evidencias: [] });
  assert.deepEqual(ordenDeParadas([p(1, 2), p(2, 1)]).map((p) => p.id), [2, 1]);
  assert.equal(ordenDeParadas([p(1, null), p(2, 1)]).length, 0);
  assert.equal(ordenDeParadas([p(1, 1), p(2, 1)]).length, 0);
});
