import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { analisisEvidenciasPausado, slaBodegaPausado } from "../src/lib/pausas-operativas";
import { procesarEvidencia, alertasEmergentes, type EvidenciaEntrada } from "../src/lib/evidencias";
import { POST } from "../src/app/api/evidencias/procesar/route";
import { actualizarBodega, responderBodega, responderPaquetesBodega } from "../src/app/api/bodega/nucleo";

test("n8n conserva limpieza y cron sin una ruta activa al análisis", () => {
  const flujo = JSON.parse(readFileSync(new URL("../../n8n/19-revision-evidencias-entrega.json", import.meta.url), "utf8"));
  for (const nodo of flujo.nodes) {
    if (nodo.type === "n8n-nodes-base.manualTrigger" || nodo.name.startsWith("Cada 10")) {
      assert.equal(nodo.disabled, true);
      assert.equal(flujo.connections[nodo.name], undefined);
    }
    if (nodo.name.startsWith("Limpieza diaria")) {
      assert.notEqual(nodo.disabled, true);
      assert.equal(flujo.connections[nodo.name].main[0][0].node, "Eliminar copias vencidas");
    }
  }
  assert.equal(JSON.parse(readFileSync(new URL("../../n8n/22-bodega-sla.json", import.meta.url), "utf8")).active, false);
});

test("pausa por defecto bloquea accesos al origen y al modelo, conservando permisos", async (t) => {
  const claves = ["EVIDENCIAS_ANALISIS_PAUSADO", "BODEGA_SLA_PAUSADO", "EVIDENCIAS_WEBHOOK_SECRET"];
  const previos = claves.map(k => process.env[k]);
  t.after(() => claves.forEach((k, i) => { if (previos[i] === undefined) delete process.env[k]; else process.env[k] = previos[i]; }));
  delete process.env.EVIDENCIAS_ANALISIS_PAUSADO;
  delete process.env.BODEGA_SLA_PAUSADO;
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw Error("No debe acceder al origen durante la pausa"); });
  assert.equal(analisisEvidenciasPausado(), true);
  assert.equal(slaBodegaPausado(), true);
  assert.deepEqual(await procesarEvidencia({} as EvidenciaEntrada), { estado: "pausado" });
  assert.deepEqual(await alertasEmergentes(), []);
  process.env.EVIDENCIAS_WEBHOOK_SECRET = "secreto-sintetico-de-prueba";
  assert.equal((await POST(new Request("https://plataforma.invalid/api/evidencias/procesar", { method: "POST" }))).status, 401);
  const respuesta = await POST(new Request("https://plataforma.invalid/api/evidencias/procesar", {
    method: "POST", headers: { authorization: "Bearer secreto-sintetico-de-prueba" }, body: "no es JSON",
  }));
  assert.deepEqual(await respuesta.json(), { estado: "pausado" });
  const sesion = { email: "prueba@example.test", rol: "bodeguero" } as const;
  for (const respuesta of [await actualizarBodega(sesion), await responderBodega(sesion), await responderPaquetesBodega(sesion, "123")]) {
    assert.equal(respuesta.status, 503);
    assert.equal((await respuesta.json()).pausado, true);
  }
  assert.equal((await actualizarBodega(null)).status, 403);
  assert.equal((await responderBodega({ ...sesion, rol: "comercial" })).status, 403);
  assert.equal(fetch.mock.callCount(), 0);
  process.env.EVIDENCIAS_ANALISIS_PAUSADO = "false";
  process.env.BODEGA_SLA_PAUSADO = "false";
  assert.equal(analisisEvidenciasPausado(), false);
  assert.equal(slaBodegaPausado(), false);
});
