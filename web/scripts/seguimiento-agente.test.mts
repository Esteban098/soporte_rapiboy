import assert from "node:assert/strict";
import test from "node:test";
import { ordenSeguimiento, asegurarSeguimientoAgente } from "../src/lib/seguimiento-agente";
import { responderPedidoAsistente } from "../src/lib/asistente-endpoint";

const id = "33916761";
const comentario = "Verificar entrega con el cliente.";
const autor = "test@example.org";
const comando = `Cargar en Seguimiento ${id}: ${comentario}`;

test("órdenes explícitas con ID y comentario", () => {
  for (const s of [
    comando, `Cargá el caso #${id} en Seguimiento con el comentario: ${comentario}`,
    `${id} cargar como caso en seguimiento: ${comentario}`,
    `${id} ${comentario}\nCargar en Seguimiento`,
    `Crear un caso de seguimiento ID ${id} - ${comentario}`,
  ]) assert.deepEqual(ordenSeguimiento(s), {id, comentario}, s);
});

test("no confunde preguntas, reclamos, órdenes incompletas o varios IDs", () => {
  for (const s of [id, "¿Cómo "+comando+"?", "No "+comando, "Cargar en Seguimiento "+id,
    `${id} reclamo no recibido preguntar driver`, `${id} cliente ausente, no cargar en seguimiento`,
    `Enviar a tienda #55: ${comando}`, comando+" 33916762", `Cargar en Seguimiento ${id}: comentario`])
    assert.equal(ordenSeguimiento(s),null,s);
});

test("valida y registra el comentario original, evita duplicados y no usa IA ni WhatsApp",async t=>{
  process.env.SUPABASE_URL="https://db.example.org";
  process.env.SUPABASE_SERVICE_KEY="test";
  process.env.N8N_WEBHOOK_HISTORIAL_VIAJE="https://example.org/webhook/historial";
  const filas: Record<string,string>[]=[];
  const rutas:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    const ruta=new URL(url).pathname;
    rutas.push(ruta);
    if (ruta==="/webhook/historial") return Response.json({encontrado:true,id,viaje:{id_modalidad:5,id_localidad:9,tienda:"Tienda"},historial:[{repartidor:"Driver"}]});
    if (ruta==="/rest/v1/seguimiento" && init.method==="POST") {
      filas.push(JSON.parse(String(init.body))[0]);
      return new Response(null,{status:201});
    }
    return Response.json(filas);
  });
  const pedido=()=>new Request("https://example.org/api/asistente",{method:"POST",body:JSON.stringify({mensajes:[{rol:"usuario",texto:comando}]})});
  assert.equal((await responderPedidoAsistente(pedido(),{rol:"comercial",email:autor})).status,403);
  assert.equal(await asegurarSeguimientoAgente(id,autor,comentario),"creado");
  assert.equal(filas[0].caso_id,id);
  assert.equal(filas[0].comentario_original,comentario);
  assert.equal(filas[0].creado_por,autor);
  assert.equal(filas[0].estado,"abierto");
  assert.equal(filas[0].driver,"Driver");
  assert.equal(filas[0].seller,"Tienda");
  const respuesta=await responderPedidoAsistente(pedido(),{rol:"operador",email:autor});
  assert.match((await respuesta.json()).texto,/ya está/);
  assert.equal(filas.length,1);
  assert.deepEqual(rutas,["/rest/v1/seguimiento","/webhook/historial","/rest/v1/seguimiento","/rest/v1/seguimiento"]);
});
