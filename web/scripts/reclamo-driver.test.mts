import assert from "node:assert/strict";
import test from "node:test";
import { ordenReclamo, reclamarEntrega } from "../src/lib/reclamo-driver";

process.env.SUPABASE_URL = "https://db.example.org";
process.env.SUPABASE_SERVICE_KEY = "test";
process.env.SUPABASE_TABLA_SEGUIMIENTO = "seguimiento";
process.env.N8N_WEBHOOK_HISTORIAL_VIAJE = "https://example.org/webhook/historial";
process.env.N8N_TOKEN_HISTORIAL_VIAJE = "prueba";

test("solo una orden explícita y un único ID", () => {
  assert.equal(ordenReclamo("33916761 reclamo no recibido preguntar driver"), "33916761");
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
