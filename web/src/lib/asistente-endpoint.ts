import "server-only";

import { revalidateTag } from "next/cache";
import { fichaInicialPaquete, idDePrimeraConsulta, preguntaOperativaEnContexto, validarHistorial } from "./asistente";
import { responder } from "./asistente-chat";
import { ejecutarHerramienta } from "./asistente-datos";
import { llegoAlTope, registrarUso } from "./asistente-uso";
import { TOPE_DIARIO_ASISTENTE } from "./config";
import { enviarGrupo, ordenGrupo } from "./mensaje-grupo";
import { ordenReclamo, reclamarEntrega, viajeDePosibleReclamo } from "./reclamo-driver";
import { asegurarSeguimientoAgente, ordenSeguimiento, pareceAlta } from "./seguimiento-agente";
import { LOTE_DESPACHAR, ordenDespachar } from "./despachar";
import { cargarDespachar } from "./despachar-datos";
import type { Operador } from "./sesion";

/** Respuesta común para el chat web y la extensión vinculada. */
export async function responderPedidoAsistente(pedido: Request, operador: Operador) {
  const cuerpo = (await pedido.json().catch(() => null)) as { mensajes?: unknown } | null;
  const final = Array.isArray(cuerpo?.mensajes) ? cuerpo.mensajes.at(-1) : null;
  if (typeof final?.texto === "string" && final.texto.trim().length > 2000) {
    return Response.json({ok:false,error:"El mensaje supera los 2000 caracteres. No envié nada."},{status:400});
  }
  const historial = validarHistorial(cuerpo?.mensajes);
  if (!historial) return Response.json({ ok: false, error: "Falta la pregunta." }, { status: 400 });

  const ultimo = historial.at(-1)!.texto;
  const alta = ordenSeguimiento(ultimo);
  if (alta) {
    if (!["admin", "operador"].includes(operador.rol)) {
      return Response.json({ ok: false, error: "Sin permiso." }, { status: 403 });
    }
    try {
      const estado = await asegurarSeguimientoAgente(alta.id, operador.email, alta.comentario);
      if (estado === "creado") revalidateTag("seguimiento", { expire: 0 });
      const texto = {
        creado: `Abrí el caso #${alta.id} en [Seguimiento](/seguimiento?vista=tablero) con tu comentario. No envié mensajes por WhatsApp.`,
        existente: `El caso #${alta.id} ya está en [Seguimiento](/seguimiento?vista=tablero). No agregué el comentario ni modifiqué el caso.`,
        invalido: `No pude verificar el viaje #${alta.id} en RapiboyData. No creé el caso.`,
      }[estado];
      return Response.json({ ok: true, texto, herramientas: ["alta_seguimiento"] });
    } catch {
      return Response.json({ ok: false, error: `No pude confirmar el alta de #${alta.id}. Revisá Seguimiento antes de reintentar.` }, { status: 502 });
    }
  }
  if (pareceAlta.test(ultimo)) {
    return Response.json({ ok: true, texto: "No creé ningún caso. Usá un solo ID y un comentario. Ejemplo: Cargar en Seguimiento 33916761: verificar la entrega.", herramientas: [] });
  }
  const despacho = ordenDespachar(ultimo);
  if (despacho) {
    if (!["admin", "operador"].includes(operador.rol)) return Response.json({ ok: false, error: "Sin permiso." }, { status: 403 });
    if (despacho.ids.length > LOTE_DESPACHAR) {
      return Response.json({ ok: false, error: `Cargá hasta ${LOTE_DESPACHAR} IDs por mensaje.` }, { status: 400 });
    }
    const resultado = await cargarDespachar(despacho.ids, despacho.comentario, operador.email);
    const texto = resultado.map(r => r.guardado
      ? `- #${r.id} guardado · ${r.estado}`
      : r.estado ? `- #${r.entrada} omitido · ${r.estado}` : `- #${r.entrada} no se pudo cargar.`).join("\n");
    return Response.json({ ok: true, texto: `[Despachar](/reclamos#despachar)\n\n${texto}`, herramientas: ["cargar_despachar"] });
  }
  let idReclamo = ordenReclamo(ultimo);
  const posible = !idReclamo && viajeDePosibleReclamo(ultimo);
  if (posible && ["admin", "operador"].includes(operador.rol)) {
    if (await llegoAlTope(operador.email)) {
      return Response.json({ ok: false, error: "Llegaste al límite diario de IA." }, { status: 429 });
    }
    const intencion = await responder([{ rol: "usuario", texto: ultimo }], operador.email, "intencion_reclamo");
    if (intencion.uso) await registrarUso({ email: operador.email, ok: intencion.ok, ...intencion.uso });
    if (!intencion.ok) return Response.json({ ok: false, error: intencion.error }, { status: intencion.status });
    if (intencion.texto === "CONTACTAR") idReclamo = posible;
  }
  if (idReclamo) {
    const texto = await reclamarEntrega(idReclamo, operador, () => revalidateTag("seguimiento", { expire: 0 }));
    return Response.json({ ok: true, texto, herramientas: ["reclamo_driver"] });
  }
  const orden = ordenGrupo(ultimo);
  if (orden && !posible) {
    if (await llegoAlTope(operador.email)) return Response.json({ok:false,error:"Llegaste al límite diario. No envié nada."},{status:429});
    const texto = await enviarGrupo(orden, operador);
    return Response.json({ok:true,texto,herramientas:["mensaje_grupo"]});
  }
  if (!preguntaOperativaEnContexto(historial)) {
    return Response.json(
      { ok: false, error: "Solo puedo ayudar con la operación interna de Rapiboy y los datos de la plataforma." },
      { status: 422 },
    );
  }

  // La plataforma y la extensión terminan en este mismo punto. Ante el primer
  // mensaje con un solo ID, el servidor arma la ficha mínima sin delegar al
  // modelo qué campos conservar. Las preguntas posteriores siguen el chat
  // normal y pueden profundizar sobre el mismo viaje.
  const idInicial = historial.length === 1 ? idDePrimeraConsulta(historial[0].texto) : null;
  if (idInicial) {
    const datos = await ejecutarHerramienta("buscar_paquete", { id: idInicial });
    return Response.json({
      ok: true,
      texto: fichaInicialPaquete(datos, idInicial),
      herramientas: ["buscar_paquete"],
    });
  }

  if (await llegoAlTope(operador.email)) {
    return Response.json(
      {
        ok: false,
        error:
          "Llegaste al tope de " +
          TOPE_DIARIO_ASISTENTE +
          " preguntas por hoy. Se reinicia a medianoche de México.",
      },
      { status: 429 },
    );
  }

  const resultado = await responder(historial, operador.email);
  if (resultado.uso) {
    await registrarUso({ email: operador.email, ok: resultado.ok, ...resultado.uso });
  }
  if (!resultado.ok) {
    return Response.json({ ok: false, error: resultado.error }, { status: resultado.status });
  }
  return Response.json({
    ok: true,
    texto: resultado.texto,
    herramientas: resultado.herramientas,
  });
}
