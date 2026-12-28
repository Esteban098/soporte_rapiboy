import "server-only";
import { TABLA_TRACKER_PAQUETES, TABLA_TRACKER_SYNC, VISTA_TRACKER_DRIVERS, TABLA_EVIDENCIAS_REVISION, BUCKET_EVIDENCIAS } from "./config";
import { consultarTodo, consultarFresco, firmarArchivos, TablaFaltante } from "./supabase";
import { coordenadaValida, desenlaceDe, diaDeOperacion } from "./tracker";
import { armarBodega, grupoEntregaBodega, paquetesActivosBodega, type PaqueteBodega, type PosicionBodega, type SyncBodega, type DetalleDriverBodega, type DetallePaqueteBodega } from "./bodega";

export async function sincronizacionesBodega(dia: string) {
  const tipos = ["drivers", "paquetes"] as const;
  return (await Promise.all(tipos.map((tipo) => consultarFresco<SyncBodega>(TABLA_TRACKER_SYNC, {
    select: "tipo,estado,fecha_inicio,fecha_fin", fecha_operacion: `eq.${dia}`, tipo: `eq.${tipo}`,
    order: "fecha_inicio.desc", limit: "1",
  })))).flat();
}

type FilaDetalle = {
  id_viaje: number; nombre_estado: string | null; tienda: string | null; direccion: string | null; orden: number | null;
  latitud_destino: number | null; longitud_destino: number | null;
  evidencia_foto: string | null; fecha_evidencia: string | null;
};
type FotoRevision = { id: string; id_viaje: number; foto_ruta: string | null; evidencia_en: string };

function urlFoto(valor: string | null): string | null {
  if (!valor) return null;
  try {
    const url = new URL(valor.replace(/\\/g, "/"));
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** Se pide solo al abrir un driver. No entrega teléfonos ni datos del comprador. */
export async function leerPaquetesBodega(idDriver: number, momento = new Date()): Promise<DetalleDriverBodega> {
  const dia = diaDeOperacion(momento);
  const filas = (await consultarTodo<FilaDetalle>(TABLA_TRACKER_PAQUETES, {
    select: "id_viaje,nombre_estado,tienda,direccion,orden,latitud_destino,longitud_destino,evidencia_foto,fecha_evidencia",
    fecha_ruta: `eq.${dia}`, id_motoboy: `eq.${idDriver}`, activo_en_ruta: "is.true",
  }, "orden.asc.nullslast,id_viaje.asc")).filter((p) => desenlaceDe(p.nombre_estado) !== "CANCELADO");
  const fotos: FotoRevision[] = [];
  let aviso: string | null = null;
  // Incluye todas las calidades/decisiones: el visor no es una bandeja de alertas.
  try {
    for (let i = 0; i < filas.length; i += 100) {
      fotos.push(...await consultarTodo<FotoRevision>(TABLA_EVIDENCIAS_REVISION, {
        select: "id,id_viaje,foto_ruta,evidencia_en", id_viaje: `in.(${filas.slice(i, i + 100).map((p) => p.id_viaje).join(",")})`,
        foto_ruta: "not.is.null", vence_en: `gt.${momento.toISOString()}`,
      }, "evidencia_en.desc,id.desc"));
    }
  } catch (e) {
    if (!(e instanceof TablaFaltante)) throw e;
    aviso = "La copia de análisis no está disponible. Se muestra la evidencia del viaje cuando está cargada.";
  }
  const urls = await firmarArchivos(BUCKET_EVIDENCIAS, [...new Set(fotos.flatMap((f) => f.foto_ruta ? [f.foto_ruta] : []))], 900);
  if (fotos.some((f) => f.foto_ruta && !urls.has(f.foto_ruta))) aviso = "Algunas copias de análisis no se pudieron abrir. Podés volver a intentar.";
  const porViaje = new Map<number, FotoRevision[]>();
  for (const foto of fotos) { const lista = porViaje.get(foto.id_viaje) ?? []; lista.push(foto); porViaje.set(foto.id_viaje, lista); }
  const paquetes = filas.map((p): DetallePaqueteBodega => {
    const evidencias: DetallePaqueteBodega["evidencias"] = (porViaje.get(p.id_viaje) ?? []).flatMap((f) => {
      const url = f.foto_ruta ? urls.get(f.foto_ruta) : null;
      return url ? [{ id: f.id, url, fecha: f.evidencia_en, origen: "analisis" as const }] : [];
    });
    const original = urlFoto(p.evidencia_foto);
    if (!evidencias.length && original) evidencias.push({ id: `viaje-${p.id_viaje}`, url: original, fecha: p.fecha_evidencia, origen: "viaje" });
    return { id: p.id_viaje, estado: p.nombre_estado || "No informado", tienda: p.tienda, domicilio: p.direccion?.trim() || null, orden: p.orden,
      posicion: coordenadaValida(p.latitud_destino, p.longitud_destino) ? { lat: p.latitud_destino!, lon: p.longitud_destino! } : null, evidencias };
  });
  return { idDriver, dia, paquetes, aviso };
}

export async function leerBodega(momento = new Date()) {
  // Bodega siempre muestra hoy en México, incluso antes de las 15:00.
  const dia = diaDeOperacion(momento);
  const [paquetes, posiciones, sincronizaciones] = await Promise.all([
    leerPaquetesJornada(dia),
    consultarTodo<PosicionBodega>(VISTA_TRACKER_DRIVERS, {
      select: "id_motoboy,nombre,apellido,latitud,longitud,fecha_ultima_posicion",
      activo: "is.true", fecha_operacion: `eq.${dia}`,
    }, "id_motoboy.asc"),
    sincronizacionesBodega(dia),
  ]);
  return armarBodega(paquetes, posiciones, sincronizaciones, dia, momento);
}


function leerPaquetesJornada(dia: string) {
  return consultarTodo<PaqueteBodega>(TABLA_TRACKER_PAQUETES, {
      select: "id_viaje,id_motoboy,id_ruta,id_flex,nombre_estado,activo_en_ruta,visitado,fecha_visita,fecha_retirado,sincronizado_en",
      fecha_ruta: `eq.${dia}`,
    }, "id_viaje.asc");
}

export async function leerDetalleSlaBodega(grupo: string, momento = new Date()) {
  const dia = diaDeOperacion(momento);
  const paquetes = await leerPaquetesJornada(dia);
  const unicos = [...new Map(paquetes.map(p => [p.id_viaje, p])).values()];
  return paquetesActivosBodega(unicos).filter(p => grupoEntregaBodega(p) === grupo).map(p => ({
    viaje: p.id_viaje, driver: p.id_motoboy, ruta: p.id_ruta, estado: p.nombre_estado,
  }));
}
