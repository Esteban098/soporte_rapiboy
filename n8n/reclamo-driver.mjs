import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function preparar(solicitud, viaje, destino, enviados, ahora) {
  const { id, accion } = solicitud;
  const parar = codigo => ({ id, codigo, enviar: false });
  if (String(viaje.id) !== id || !viaje.evento || !viaje.fecha) return parar("entrega");
  if (!viaje.driverId) return parar("reserva");
  const limpiar = valor => String(valor ?? "").replace(/\s+/g, " ").trim();
  const domicilio = limpiar(viaje.domicilio), poligono = limpiar(viaje.poligono);
  if (!domicilio || !poligono) return parar("datos");
  const foto = limpiar(viaje.foto).replaceAll("\\", "/");
  if (!/^https:\/\/files\.rapiboy\.com\/[^\s?#]+\.(jpe?g|png|webp)(\?[^\s]*)?$/i.test(foto)) return parar("foto");
  if (!destino.driver || !/^\d+(-\d+)?@g\.us$/.test(destino.grupo)) return parar("grupo");
  const clave = id + "-" + viaje.evento;
  if (enviados[clave] > ahora - 86400000) return parar("repetido");
  const caption = [
    "*Reclamo por paquete no recibido · #" + id + "*",
    "Domicilio: " + domicilio,
    "Polígono: " + poligono,
    "Entrega registrada: " + viaje.fecha + " (hora de México)",
    "",
    "Hola, nos informan que no recibieron este paquete. Te compartimos la foto de tu entrega. ¿Qué sucedió? ¿Podés confirmar a quién y dónde lo entregaste?",
  ].join("\n");
  if (caption.length > 1024) return parar("datos");
  const resumen = { id, driver: destino.driver, fecha: viaje.fecha };
  if (accion !== "enviar") return { ...resumen, codigo: "simulado", enviar: false };
  return { ...resumen, clave, enviar: true, payload: {
    session: "Esteban_Larcher", chatId: destino.grupo, caption,
    file: { url: foto, filename: "entrega-" + id + "." + foto.split("?")[0].split(".").pop() },
  }};
}

export function confirmar(preparado, respuesta, enviados, ahora) {
  const { id, driver, fecha, clave } = preparado;
  const mensajeId = respuesta.id?._serialized ?? respuesta.id;
  if (typeof mensajeId !== "string" || !mensajeId.trim() || respuesta.error) return { id, codigo: "incierto" };
  for (const k of Object.keys(enviados)) if (enviados[k] <= ahora - 86400000) delete enviados[k];
  enviados[clave] = ahora;
  return { id, driver, fecha, codigo: "aceptado", mensajeId };
}

const sql = nombre => "=" + readFileSync(new URL("./sql/reclamo-" + nombre + ".sql", import.meta.url), "utf8");
const code = jsCode => ({ jsCode });
const nodes = [];
function node(name, tipo, typeVersion, parameters, opciones = {}) {
  nodes.push({ name, type: "n8n-nodes-base." + tipo, typeVersion, position: [nodes.length * 240, 0], parameters, ...opciones });
}
node("Reclamo", "webhook", 2.1, { httpMethod: "POST", path: "reclamo-no-recibido-driver", authentication: "headerAuth", responseMode: "lastNode", responseData: "firstEntryJson", options: {} });
node("Validar", "code", 2, code(`
const {id, accion, operador} = $json.body ?? {};
if (typeof id !== "string" || !/^[1-9]\\d{6,8}$/.test(id) || !["enviar","simular"].includes(accion) || !operador) throw Error("Solicitud inválida");
return [{json:{id,accion,operador}}];`));
node("Entrega", "microsoftSql", 1.1, {operation:"executeQuery",query:sql("entrega")}, {alwaysOutputData:true});
node("Directorio", "postgres", 2.6, {operation:"executeQuery",query:sql("grupo"),options:{}}, {alwaysOutputData:true});
node("Preparar", "code", 2, code(`${preparar}
return [{json:preparar($('Validar').first().json,$('Entrega').first().json,$json,$getWorkflowStaticData('global'),Date.now())}];`));
node("Enviar foto", "if", 2.2, {conditions:{options:{caseSensitive:true,leftValue:"",typeValidation:"strict",version:2},conditions:[{id:"enviar",leftValue:"={{ $json.enviar }}",rightValue:"",operator:{type:"boolean",operation:"true",singleValue:true}}],combinator:"and"},options:{}});
node("WhatsApp", "httpRequest", 4.3, {
  method:"POST",url:"http://waha:3000/api/sendImage",authentication:"genericCredentialType",genericAuthType:"httpHeaderAuth",
  sendBody:true,specifyBody:"json",jsonBody:"={{ $json.payload }}",options:{timeout:25000,redirect:{redirect:{followRedirects:false}}}
}, {onError:"continueRegularOutput", retryOnFail:false});
node("Confirmar", "code", 2, code(`${confirmar}
return [{json:confirmar($('Preparar').first().json,$json,$getWorkflowStaticData('global'),Date.now())}];`));
node("Sin envío","code",2,code("return $input.all();"),{position:[1440,240]});
const link = node => [{node,type:"main",index:0}];
const connections = Object.fromEntries(nodes.slice(0,7).map(({name},i)=>[name,{main:[link(nodes[i+1].name)]}]));
connections["Enviar foto"].main.push(link("Sin envío"));
export const flujo = { name:"[MX] Asistente · Reclamo de no recibido a driver", nodes, connections,
  settings:{executionOrder:"v1",saveDataSuccessExecution:"none",saveDataErrorExecution:"none",saveManualExecutions:false} };
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  writeFileSync(new URL("./23-reclamo-driver.json",import.meta.url), JSON.stringify({...flujo,active:false},null,2)+"\n");
