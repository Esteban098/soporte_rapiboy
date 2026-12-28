import test from "node:test";
import assert from "node:assert/strict";
import { ordenGrupo, buscarGrupo, datosIntactos, enviarGrupo } from "../src/lib/mensaje-grupo";

const operador={rol:"operador",email:"prueba@example.org"} as const;
const orden=ordenGrupo("Enviar a tienda #55: ya estan los 15 paquetes?")!;

test("requiere una orden directa con destinatario y contenido",()=>{
  assert.equal(orden.destino,"#55");
  assert.equal(ordenGrupo("Mandale al driver José Pérez que llegue a las 15:30")?.texto,"llegue a las 15:30");
  assert.equal(ordenGrupo("Envía un mensaje al grupo de la tienda Norte: Buen día")?.destino,"Norte");
  for(const s of ["No enviar a tienda #55: hola","¿Cómo envío al driver 12: hola?","Enviar a tienda #55: ","Enviar a todos: hola","33916761 reclamo no recibido preguntar driver"]) assert.equal(ordenGrupo(s),null);
  const f={id:55,tipo:"tienda",nombre:"México",grupo:"111@g.us"} as const;
  assert.equal(buscarGrupo({...orden,destino:"mexico"},[f,{...f,id:3}]).length,2);
  assert.equal(buscarGrupo({...orden,destino:"mex"},[f]).length,0);
  assert.equal(datosIntactos("15 a las 16:30","15 a las 16:00"),false);
});

test("corrige antes del envío, sin compartir el grupo con IA ni confiar en el cliente",async t=>{
  process.env.SUPABASE_URL="https://db.example.org";
  process.env.SUPABASE_SERVICE_KEY="prueba";
  process.env.N8N_WEBHOOK_HISTORIAL_VIAJE="https://example.org/webhook/historial";
  process.env.N8N_TOKEN_HISTORIAL_VIAJE="test";
  process.env.OPENAI_API_KEY="prueba";
  let salida="¿Ya están los 15 paquetes?";
  let envios=0;
  t.mock.method(globalThis,"fetch",async(url:URL|string,opciones:RequestInit)=>{
    const ruta=new URL(url).pathname;
    if(ruta==="/rest/v1/sellers_activos")return Response.json([{id:55,nombre:"Tienda",grupo_jid:"111@g.us"}]);
    if(ruta==="/rest/v1/asistente_uso")return Response.json({});
    const b=JSON.parse(String(opciones.body));
    if(ruta==="/v1/responses"){
      assert.deepEqual(b.tools,[]);
      assert.deepEqual(b.input,[{role:"user",content:orden.texto}]);
      if(!salida)return Response.json({error:{code:"credit_balance_exhausted"}},{status:429});
      return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:salida}]}]});
    }
    if(ruta==="/webhook/asistente-redaccion-grupo")return Response.json({codigo:"sin_redaccion"});
    assert.equal(ruta,"/webhook/asistente-mensaje-grupo");
    assert.equal(b.texto,salida);
    assert.equal(b.grupo,"111@g.us");
    envios++;
    return Response.json({solicitud:b.solicitud,codigo:"aceptado",mensajeId:"test"});
  });
  assert.match(await enviarGrupo(orden,operador),/WhatsApp aceptó/);
  salida="¿Ya están los 17 paquetes?";
  assert.match(await enviarGrupo(orden,operador),/cambió datos/);
  salida="";
  assert.match(await enviarGrupo(orden,operador),/crédito/);
  assert.match(await enviarGrupo(orden,{...operador,rol:"comercial"}),/no permite/);
  assert.equal(envios,1);
});
