import assert from "node:assert/strict";
import test from "node:test";
import { responder } from "../src/lib/asistente-chat";
import { asistenteConfig } from "../src/lib/config";

async function aislado(fn: () => Promise<void>) {
  const fetchOriginal = globalThis.fetch, errorOriginal = console.error, infoOriginal = console.info;
  const key = process.env.OPENAI_API_KEY, model = process.env.OPENAI_MODELO_ASISTENTE;
  process.env.OPENAI_API_KEY = "clave-de-prueba"; process.env.OPENAI_MODELO_ASISTENTE = "gpt-6.1-terra";
  console.info = () => {};
  try { await fn(); } finally {
    globalThis.fetch = fetchOriginal; console.error = errorOriginal; console.info = infoOriginal;
    if (key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = key;
    if (model === undefined) delete process.env.OPENAI_MODELO_ASISTENTE; else process.env.OPENAI_MODELO_ASISTENTE = model;
  }
}
const pregunta = [{ rol: "usuario" as const, texto: "¿Qué podés consultar del tablero?" }];
const respuesta = (texto: string) => ({ status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: texto }] }], usage: { input_tokens: 100, input_tokens_details: { cached_tokens: 20 }, output_tokens: 30 } });

test("Terra usa Responses, conserva el modelo configurado y no manda parámetros heredados", async () => aislado(async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://api.openai.com/v1/responses");
    const body = JSON.parse(String(options?.body));
    assert.equal(body.model, "gpt-6.1-terra"); assert.equal(body.store, false);
    assert.deepEqual(body.reasoning, { effort: "low" });
    assert.deepEqual(body.include, ["reasoning.encrypted_content"]);
    assert.equal(body.tools[0].type, "function"); assert.equal(body.tools[0].name, "buscar_paquete");
    assert.ok(body.tools.every((t: { strict: boolean }) => t.strict === false));
    for (const key of ["messages", "max_tokens", "max_completion_tokens", "reasoning_effort", "temperature"]) assert.ok(!(key in body));
    return Response.json(respuesta("Puedo consultar la operación."));
  };
  const r = await responder(pregunta, "prueba@example.test");
  assert.ok(r.ok); assert.equal(r.texto, "Puedo consultar la operación.");
  assert.deepEqual(r.uso.tokens, { entrada: 100, cache: 20, salida: 30 });
  delete process.env.OPENAI_MODELO_ASISTENTE; assert.equal(asistenteConfig()?.modelo, "gpt-6.1-terra");
}));

test("continúa llamadas a herramientas con call_id y razonamiento cifrado sin ejecutarlas fuera de la lista", async () => aislado(async () => {
  let vuelta = 0;
  const razonamiento = { id: "rs_prueba", type: "reasoning", encrypted_content: "cifrado_de_prueba", summary: [] };
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body)); vuelta++;
    if (vuelta === 1) return Response.json({ status: "completed", output: [razonamiento, { type: "function_call", call_id: "call_prueba", name: "fuera_de_lista", arguments: "{}" }], usage: { input_tokens: 30, output_tokens: 10 } });
    assert.deepEqual(body.input[1], razonamiento);
    assert.equal(body.input[2].type, "function_call");
    assert.equal(body.input[3].type, "function_call_output"); assert.equal(body.input[3].call_id, "call_prueba");
    assert.match(body.input[3].output, /No existe la herramienta/);
    return Response.json(respuesta("No ejecuté la herramienta desconocida."));
  };
  const r = await responder(pregunta, "prueba@example.test");assert.ok(r.ok);
  assert.equal(vuelta, 2);assert.equal(r.uso.llamadas, 2);
  assert.deepEqual(r.uso.tokens, { entrada: 130, cache: 20, salida: 40 });
}));

test("los errores diferencian acceso, modelo, cuota y configuración sin registrar el cuerpo del proveedor", async () => aislado(async () => {
  const logs: unknown[][] = []; console.error = (...args) => { logs.push(args); };
  for (const [status, code, esperado] of [[401,"invalid_api_key",/acceso/],[404,"model_not_found",/modelo configurado/],[429,"insufficient_quota",/crédito/],[429,"rate_limit_exceeded",/temporalmente/],[400,"unsupported_parameter",/incompatible/]] as const) {
    globalThis.fetch = async () => Response.json({ error: { code, param: "max_tokens", message: "dato-privado-del-proveedor" } }, { status, headers: { "x-request-id": "req_prueba" } });
    const r = await responder(pregunta, "prueba@example.test"); assert.ok(!r.ok);assert.match(r.error, esperado);
  }
  assert.doesNotMatch(JSON.stringify(logs), /dato-privado-del-proveedor|clave-de-prueba|texto/);
  assert.match(JSON.stringify(logs), /req_prueba/);
}));

test("no ejecuta llamadas incompletas y contabiliza su consumo", async () => aislado(async () => {
  let veces = 0;
  globalThis.fetch = async () => { veces++; return Response.json({ status: "incomplete", output: [{ type: "function_call", call_id: "call_prueba", name: "buscar_paquete", arguments: "{}" }], usage: { input_tokens: 10, output_tokens: 4000 } }); };
  const r = await responder(pregunta, "prueba@example.test");assert.ok(!r.ok);assert.match(r.error, /límite/);assert.equal(veces, 1);assert.equal(r.uso?.tokens.salida, 4000);
}));

test("una respuesta no JSON se presenta como fallo controlado", async () => aislado(async () => {
  globalThis.fetch = async () => new Response("no es JSON", { status: 200 });
  const r = await responder(pregunta, "prueba@example.test");assert.ok(!r.ok);assert.match(r.error, /inválida/);
}));

test("la sexta llamada fuerza una respuesta sin ejecutar más herramientas", async () => aislado(async () => {
  let veces = 0;
  globalThis.fetch = async (_url, options) => {
    veces++;const body = JSON.parse(String(options?.body));
    if (veces <= 5) return Response.json({ status: "completed", output: [{ type: "function_call", call_id: `call_${veces}`, name: "fuera_de_lista", arguments: "{}" }] });
    assert.equal(body.tool_choice, "none");return Response.json(respuesta("Hasta aquí llega la consulta."));
  };
  const r = await responder(pregunta, "prueba@example.test");assert.ok(r.ok);assert.equal(veces, 6);assert.equal(r.herramientas.length, 5);
}));
