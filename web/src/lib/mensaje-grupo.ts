import "server-only";
import { createHmac } from "node:crypto";
import { responder } from "./asistente-chat";
import { registrarUso } from "./asistente-uso";
import { TABLA_DRIVERS_ACTIVOS, TABLA_SELLERS_ACTIVOS, historialViajeConfig } from "./config";
import type { Operador } from "./sesion";
import { consultarTodo } from "./supabase";

export type Grupo = { tipo: "tienda" | "driver"; id: number; nombre: string };
type Destino = Grupo & { grupo: string };
type Orden = { tipo: Grupo["tipo"]; destino: string; texto: string };

export function ordenGrupo(entrada: string): Orden | null {
  const m = /^(?:env[ií][aá](?:r|le)?|mand[aá]r?|mandale|mandále|avis[aá](?:le|r)?|decile|dile)\s+(?:(?:un |el )?mensaje\s+)?(?:a |al )?(?:grupo (?:de |del ))?(?:la |el )?(tienda|seller|driver|repartidor)\s+([^:\n]{1,150}?)(?:\s*:\s*|\s+que\s+|\n+)([\s\S]+)$/iu.exec(entrada.trim());
  if (!m || !m[3].trim()) return null;
  return { tipo: /tienda|seller/i.test(m[1]) ? "tienda" : "driver", destino:m[2].trim(), texto:m[3].trim() };
}

const clave = (s: string) => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");

export async function directorioGrupos(tipo: Grupo["tipo"]): Promise<Destino[]> {
  const tienda = tipo === "tienda";
  const campo = tienda ? "id_usuario" : "id_motoboy";
  const filas = await consultarTodo<{ id:number; nombre:string; grupo_jid:string }>(
    tienda ? TABLA_SELLERS_ACTIVOS : TABLA_DRIVERS_ACTIVOS,
    { select:`id:${campo},nombre,grupo_jid`, activo:"eq.true", grupo_jid:"not.is.null" },
    "nombre.asc,"+campo+".asc",
  );
  return filas.filter(f=> f.nombre && /^\d+(-\d+)?@g\.us$/.test(f.grupo_jid))
    .map(f=>({ tipo, id:Number(f.id), nombre:f.nombre, grupo:f.grupo_jid }));
}

export function buscarGrupo(orden: Orden, filas: Destino[]) {
  const id = /^(?:id\s*|#)?(\d+)$/i.exec(orden.destino);
  return filas.filter(f=>f.tipo===orden.tipo && (id ? f.id===Number(id[1]) : clave(f.nombre)===clave(orden.destino)));
}

// El modelo puede corregir la prosa, pero no cambiar números o enlaces.
export function datosIntactos(original:string, corregido:string) {
  const datos = (texto:string) => JSON.stringify(texto.match(/https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+|\d+(?:[.,:/-]\d+)*/gi) ?? []);
  return !!corregido.trim() && corregido.length<=2500 && datos(original)===datos(corregido);
}

export async function enviarGrupo(orden: Orden, operador: Operador): Promise<string> {
  if (!["admin","operador"].includes(operador.rol)) return "Tu perfil no permite enviar mensajes.";
  const config = historialViajeConfig();
  if (!config?.token) return "Falta configurar n8n. No envié el mensaje.";
  const filas = await directorioGrupos(orden.tipo).catch(()=>null);
  if (!filas) return "No pude consultar los grupos. No envié nada.";
  const destinos = buscarGrupo(orden,filas);
  if (destinos.length!==1) return "No encontré un único grupo activo. Elegí el destinatario en Agente o usá su ID. No envié nada.";
  const d = destinos[0];
  const firma = (valor:string) => createHmac("sha256",config.token!).update(valor).digest("hex");
  const url = new URL("asistente-mensaje-grupo", config.url.replace(/\/$/,""));
  if (url.protocol !== "https:") return "La URL de n8n requiere HTTPS. No envié nada.";
  const headers = {"Content-Type":"application/json","X-Mensaje-Token":firma("mensaje-grupo-v1")};
  const resultado = await responder([{rol:"usuario",texto:orden.texto}],operador.email,"redaccion");
  if (resultado.uso) await registrarUso({email:operador.email,ok:resultado.ok,...resultado.uso});
  let texto = resultado.ok ? resultado.texto : "";
  if (!resultado.ok) {
    // La rama de respaldo solo corrige, no tiene conexión al nodo de WhatsApp.
    try {
      const r = await fetch(new URL("asistente-redaccion-grupo",url), {
        method:"POST",cache:"no-store",redirect:"error",headers,
        body:JSON.stringify({texto:orden.texto}),signal:AbortSignal.timeout(22000),
      });
      if (r.ok) texto = (await r.json()).texto;
    } catch { /* Se informa el error original si tampoco hay respaldo. */ }
    if (typeof texto !== "string" || !texto.trim()) return "No envié el mensaje. "+resultado.error;
  }
  if (!datosIntactos(orden.texto,texto)) return "La redacción cambió datos o excedió el límite. Revisá el texto. No envié nada.";
  const solicitud = firma(JSON.stringify([d.grupo, orden.texto]));
  const incierto = "No pude confirmar el envío a "+d.nombre+". Revisá el grupo antes de reintentar.";
  try {
    const r = await fetch(url,{method:"POST",cache:"no-store",redirect:"error",headers,
      body:JSON.stringify({accion:"enviar",tipo:d.tipo==="tienda"?1:2,id:d.id,grupo:d.grupo,texto,operador:operador.email,solicitud}),
      signal:AbortSignal.timeout(30000)});
    if (!r.ok) return incierto;
    const datos=await r.json();
    if (datos.solicitud!==solicitud) return incierto;
    console.info("[mensaje-grupo]",operador.email,d.tipo,d.id,datos.codigo,datos.mensajeId??"");
    if (datos.codigo==="grupo") return "El grupo cambió o tiene varias asignaciones. No envié nada.";
    if (datos.codigo==="repetido") return "Ese mensaje ya se envió a "+d.nombre+" hace menos de cinco minutos.";
    if (datos.codigo!=="aceptado" || !datos.mensajeId) return incierto;
    return `WhatsApp aceptó el mensaje para ${d.nombre} (${d.tipo} #${d.id}).\n\n${texto}`;
  } catch { return incierto; }
}
