import assert from "node:assert/strict";
import test from "node:test";
import { ordenReclamo, reclamarEntrega, viajeDePosibleReclamo } from "../src/lib/reclamo-driver";

process.env.SUPABASE_URL = "https://db.example.org";
process.env.SUPABASE_SERVICE_KEY = "test";
process.env.SUPABASE_TABLA_SEGUIMIENTO = "seguimiento";
process.env.N8N_WEBHOOK_HISTORIAL_VIAJE = "https://example.org/webhook/historial";
process.env.N8N_TOKEN_HISTORIAL_VIAJE = "prueba";

test("solo una orden explícita y un único ID", () => {
  assert.equal(ordenReclamo("33916761 reclamo no recibido preguntar driver"), "33916761");
  assert.equal(ordenReclamo("[33863372 reclamo de no recibido preguntar a driver]"), "33863372");
  const orden = "Reclamo de no recibido preguntar a driver";
  assert.equal(ordenReclamo(orden + " '34000000'"), "34000000");
  assert.equal(ordenReclamo("Reclamo de no recibido, preguntarle al repartidor ID: 34000000"), "34000000");
  for (const texto of ["34000000", "No " + orden + " 34000000", orden + " 34000000 34000001", orden + " 34000000?", orden + " 34000000-2000020200769000"]) {
    assert.equal(ordenReclamo(texto), null);
  }
});

test("comercial no puede disparar el flujo", async () => {
  assert.match(await reclamarEntrega("34000000", { rol:"comercial", email:"test@example.org" }), /no permite/);
});

test("el comando solo envía el ID y el operador, exige confirmación de WhatsApp", async t => {
  const operador = { rol:"operador", email:"test@example.org" } as const;
  const id = "34000000";
  let mensajeId = "";
  t.mock.method(globalThis, "fetch", async (url: URL, opciones: RequestInit) => {
    if (String(url).startsWith("https://db.example.org/rest/v1/seguimiento?")) {
      assert.equal(new URL(url).searchParams.get("caso_id"), "eq." + id);
      assert.equal(opciones.method, undefined);
      return Response.json([{id:"previo",estado:"cerrado"}]);
    }
    assert.equal(url.pathname, "/webhook/reclamo-no-recibido-driver");
    assert.deepEqual(JSON.parse(String(opciones.body)), {id,accion:"enviar",operador:operador.email});
    return Response.json({id,codigo:"aceptado",mensajeId,driver:"Driver",fecha:"01/12/2026"});
  });
  assert.match(await reclamarEntrega(id, operador), /No pude confirmar/);
  mensajeId = "msg";
  assert.match(await reclamarEntrega(id, operador), /ya estaba en Seguimiento[\s\S]*WhatsApp aceptó/);
});

test("crea un único seguimiento antes del envío aunque se repita la orden", async t => {
  const operador = {rol:"operador",email:"soporte@example.org"} as const;
  const id = "33916761";
  const filas: Record<string,string>[] = [];
  let invalidaciones = 0;
  t.mock.method(globalThis, "fetch", async (url: URL|string, opciones: RequestInit) => {
    const ruta = new URL(url).pathname;
    if (ruta === "/rest/v1/seguimiento") {
      if (opciones.method !== "POST") return Response.json(filas);
      const [fila] = JSON.parse(String(opciones.body));
      if (filas.some(f => f.id === fila.id)) return new Response("23505", {status:409});
      filas.push(fila);
      return new Response(null, {status:201});
    }
    if (ruta === "/webhook/historial") return Response.json({
      id, encontrado:true, viaje:{id_modalidad:5,id_localidad:9,tienda:"Tienda"},
      historial:[{repartidor:"Driver"}],
    });
    assert.equal(ruta,"/webhook/reclamo-no-recibido-driver");
    assert.equal(filas.length,1);
    return Response.json({id,codigo:"grupo"});
  });
  const ejecutar = () => reclamarEntrega(id,operador,()=>invalidaciones++);
  const resultados = await Promise.all([ejecutar(),ejecutar()]);
  assert.equal(invalidaciones,1);
  assert.equal(filas.length,1);
  assert.equal(filas[0].caso_id,id);
  assert.equal(filas[0].creado_por,operador.email);
  assert.equal(filas[0].estado,"abierto");
  assert.equal(filas[0].driver,"Driver");
  assert.equal(filas[0].seller,"Tienda");
  assert.match(filas[0].comentario_original,/33916761.*no recibido.*driver/);
  assert.ok(resultados.some(r=>r.includes("Creé el caso")));
  assert.ok(resultados.some(r=>r.includes("ya estaba")));
  assert.ok(resultados.every(r=>r.includes("grupo operativo")));
});

test("sin viaje válido o sin acceso a Seguimiento no manda mensajes", async t => {
  let pedidos = 0;
  t.mock.method(globalThis, "fetch", async () => {
    pedidos++;
    if (pedidos === 1) return Response.json([]);
    if (pedidos === 2) return Response.json({encontrado:false});
    return new Response(null,{status:503});
  });
  const ejecutar = () => reclamarEntrega("33916761",{rol:"admin",email:"test@example.org"});
  assert.match(await ejecutar(), /No pude verificar/);
  assert.match(await ejecutar(), /No pude confirmar el caso/);
  assert.equal(pedidos,3);
});


test("reconoce un viaje en frases naturales y descarta IDs ambiguos y negaciones", () => {
  assert.equal(viajeDePosibleReclamo("¿Podés preguntarle al chofer qué pasó con el 33863372? El cliente dice que nunca recibió el paquete."), "33863372");
  assert.equal(viajeDePosibleReclamo("No le preguntes al driver por el reclamo 33863372"), null);
  assert.equal(viajeDePosibleReclamo("Consultar al driver por el reclamo del 33863372 y 33863373"), null);
  assert.equal(viajeDePosibleReclamo("reclamo al driver 33863372-123"), null);
});

test("el Agente clasifica la intención y usa el ID original en el flujo", async t => {
  const { responderPedidoAsistente } = await import("../src/lib/asistente-endpoint");
  process.env.OPENAI_API_KEY = "test";
  process.env.SUPABASE_URL = "https://db.example.org";
  process.env.SUPABASE_SERVICE_KEY = "test";
  let envios = 0;
  let intencion = "CONTACTAR";
  t.mock.method(globalThis, "fetch", async (url: URL | string, opciones: RequestInit) => {
    const ruta = new URL(url).pathname;
    if (ruta === "/rest/v1/seguimiento") return Response.json([{ id: "previo" }]);
    if (ruta === "/rest/v1/asistente_uso") return Response.json([]);
    if (ruta === "/v1/responses") {
      const cuerpo = JSON.parse(String(opciones.body));
      if (cuerpo.instructions.startsWith("Clasificá")) assert.deepEqual(cuerpo.tools, []);
      return Response.json({
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: intencion }] }],
      });
    }
    if (intencion === "OMITIR" && ruta.startsWith("/rest/v1/")) return Response.json([]);
    if (intencion === "OMITIR" && ruta === "/webhook/historial") return Response.json({ encontrado: false });
    assert.equal(ruta, "/webhook/reclamo-no-recibido-driver");
    const cuerpo = JSON.parse(String(opciones.body));
    assert.equal(cuerpo.id, "33863372");
    envios++;
    return Response.json({ id: cuerpo.id, codigo: "aceptado", mensajeId: "simulado", driver: "Driver", fecha: "28/12/2026" });
  });
  const consultar = (texto: string) => responderPedidoAsistente(
    new Request("https://example.org/api/asistente", { method: "POST", body: JSON.stringify({ mensajes: [{ rol: "usuario", texto }] }) }),
    { email: "test@example.org", rol: "operador" },
  );
  const resultado = await consultar("La tienda reportó que el cliente nunca recibió el paquete 33863372. ¿Podés averiguar con el chofer?");
  assert.match((await resultado.json()).texto, /WhatsApp aceptó/);
  intencion = "OMITIR";
  await consultar("¿Ya hay un reclamo de no recibido del paquete 33863372? Quiero ver el historial antes de hablar con el driver.");
  assert.equal(envios, 1);
});
