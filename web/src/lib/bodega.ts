import { coordenadaValida, desenlaceDe, normalizarBusqueda } from "./tracker";
import { ZONA_OPERACION_LOGISTICA } from "./zona-horaria";

/** Contrato mínimo de consulta. No contiene teléfonos, fotos ni domicilios. */
export type PaqueteBodega = {
  id_viaje: number; id_motoboy: number | null; id_ruta: number | null;
  id_flex: string | number | null; nombre_estado: string | null;
  activo_en_ruta: boolean; visitado: boolean; fecha_visita: string | null;
  fecha_retirado: string | null; sincronizado_en: string;
};
export type PosicionBodega = {
  id_motoboy: number; nombre: string | null; apellido: string | null;
  latitud: number | null; longitud: number | null; fecha_ultima_posicion: string | null;
};
export type CifraBodega = { cantidad: number; total: number; porcentaje: number | null };
export type SlaBodega = {
  viajes: number; rutas: number; entregados: CifraBodega; noEntregados: CifraBodega;
  pendientes: CifraBodega; visitados: CifraBodega; antes21: CifraBodega;
  visitadosFlex: CifraBodega; abiertas: CifraBodega; finalizadas: CifraBodega;
  noIniciadas: CifraBodega; retirados: CifraBodega; salidaCompleta: boolean;
  salidaEn: string | null; sinHoraVisita: number; cancelados: number; fueraDeRuta: number;
  sinRuta: number;
};
export type DriverBodega = {
  id: number; nombre: string; sla: SlaBodega; posicion: { lat: number; lon: number } | null;
  fechaPosicion: string | null; estados: { estado: string; cantidad: number }[];
};
export type SyncBodega = { tipo: "drivers" | "paquetes"; estado: string; fecha_inicio: string; fecha_fin: string | null };
export type DatosBodega = {
  dia: string; leidoEn: string; global: SlaBodega; drivers: DriverBodega[];
  salidos: CifraBodega; sinDriver: number; sincronizaciones: SyncBodega[];
};
export type EvidenciaBodega = { id: string; url: string; fecha: string | null; origen: "analisis" | "viaje" };
export type DetallePaqueteBodega = {
  id: number; estado: string; tienda: string | null; domicilio: string | null; orden: number | null;
  posicion: { lat: number; lon: number } | null; evidencias: EvidenciaBodega[];
};
export type OrdenBodega = "salida" | "nombre" | "sla_desc" | "sla_asc" | "pendientes" | "paquetes";
export function ordenarDriversBodega(drivers: DriverBodega[], orden: OrdenBodega) {
  return [...drivers].sort((a, b) => {
    let diferencia = 0;
    if (orden === "salida") diferencia = Number(a.sla.salidaCompleta) - Number(b.sla.salidaCompleta);
    if (orden === "paquetes") diferencia = b.sla.viajes - a.sla.viajes;
    if (orden === "pendientes") diferencia = b.sla.pendientes.cantidad - a.sla.pendientes.cantidad;
    if (orden === "sla_desc" || orden === "sla_asc") {
      const x = a.sla.entregados.porcentaje, y = b.sla.entregados.porcentaje;
      diferencia = x === null ? (y === null ? 0 : 1) : y === null ? -1 : orden === "sla_desc" ? y - x : x - y;
    }
    return diferencia || a.nombre.localeCompare(b.nombre, "es") || a.id - b.id;
  });
}
export type DetalleDriverBodega = { idDriver: number; dia: string; paquetes: DetallePaqueteBodega[]; aviso: string | null };

export function ordenDeParadas(paquetes: DetallePaqueteBodega[]) {
  const ubicados = paquetes.filter((p) => p.posicion);
  if (ubicados.length < 2 || ubicados.some((p) => p.orden == null) || new Set(ubicados.map((p) => p.orden)).size !== ubicados.length) return [];
  return [...ubicados].sort((a, b) => a.orden! - b.orden!);
}

const relojMx = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_OPERACION_LOGISTICA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
export function cifra(cantidad: number, total: number): CifraBodega {
  return { cantidad, total, porcentaje: total > 0 ? cantidad / total * 100 : null };
}
function fechaValida(fecha: string | null, ahora: number) {
  if (!fecha) return false;
  const instante = Date.parse(fecha);
  return Number.isFinite(instante) && instante <= ahora;
}
export function fueVisitado(p: PaqueteBodega) {
  return p.visitado || Boolean(p.fecha_visita) || desenlaceDe(p.nombre_estado) === "ENTREGADO";
}
function fueRetirado(p: PaqueteBodega, ahora: number) {
  // Una visita/entrega acredita salida física, aunque la pantalla se haya
  // abierto después del retiro. No permite deducir su hora de salida.
  return fechaValida(p.fecha_retirado, ahora) || fueVisitado(p) || ["retirado", "retirado en camino a destino"].includes(normalizarBusqueda(p.nombre_estado ?? ""));
}
function visitaAntes21(fecha: string | null, dia: string, ahora: number) {
  if (!fechaValida(fecha, ahora)) return false;
  const p = Object.fromEntries(relojMx.formatToParts(new Date(fecha!)).map((v) => [v.type, v.value]));
  return `${p.year}-${p.month}-${p.day}` === dia && Number(p.hour) < 21;
}
export function paquetesActivosBodega(paquetes: PaqueteBodega[]) {
  return paquetes.filter((p) => p.activo_en_ruta && desenlaceDe(p.nombre_estado) !== "CANCELADO");
}

export function grupoEntregaBodega(paquete: PaqueteBodega) {
  const estado = desenlaceDe(paquete.nombre_estado);
  if (estado === "ENTREGADO") return "entregados";
  if (estado === "NO_ENTREGADO") return "noEntregados";
  return "pendientes";
}

export function calcularSlaBodega(paquetes: PaqueteBodega[], dia: string, ahora = Date.now()): SlaBodega {
  const cancelados = paquetes.filter((p) => desenlaceDe(p.nombre_estado) === "CANCELADO").length;
  const fueraDeRuta = paquetes.filter((p) => !p.activo_en_ruta && desenlaceDe(p.nombre_estado) !== "CANCELADO").length;
  const activos = paquetesActivosBodega(paquetes);
  const total = activos.length;
  const entregados = activos.filter((p) => grupoEntregaBodega(p) === "entregados").length;
  const noEntregados = activos.filter((p) => grupoEntregaBodega(p) === "noEntregados").length;
  const visitados = activos.filter(fueVisitado);
  const flex = activos.filter((p) => p.id_flex != null && String(p.id_flex).trim() !== "" && String(p.id_flex) !== "0");
  const retirados = activos.filter((p) => fueRetirado(p, ahora));
  const porRuta = new Map<number, PaqueteBodega[]>();
  for (const p of activos) if (p.id_ruta != null) {
    const lista = porRuta.get(p.id_ruta) ?? []; lista.push(p); porRuta.set(p.id_ruta, lista);
  }
  let finalizadas = 0, noIniciadas = 0;
  for (const ruta of porRuta.values()) {
    if (ruta.every((p) => ["ENTREGADO", "NO_ENTREGADO"].includes(desenlaceDe(p.nombre_estado)))) finalizadas++;
    else if (!ruta.some((p) => fueVisitado(p) || fueRetirado(p, ahora))) noIniciadas++;
  }
  const rutas = porRuta.size;
  const salidaCompleta = total > 0 && retirados.length === total;
  const conHoraRetiro = salidaCompleta && activos.every((p) => fechaValida(p.fecha_retirado, ahora));
  return {
    viajes: total, rutas, entregados: cifra(entregados, total), noEntregados: cifra(noEntregados, total),
    pendientes: cifra(total - entregados - noEntregados, total), visitados: cifra(visitados.length, total),
    antes21: cifra(visitados.filter((p) => visitaAntes21(p.fecha_visita, dia, ahora)).length, total),
    visitadosFlex: cifra(flex.filter(fueVisitado).length, flex.length),
    abiertas: cifra(rutas - finalizadas - noIniciadas, rutas), finalizadas: cifra(finalizadas, rutas),
    noIniciadas: cifra(noIniciadas, rutas), retirados: cifra(retirados.length, total), salidaCompleta,
    salidaEn: conHoraRetiro ? new Date(Math.max(...activos.map((p) => Date.parse(p.fecha_retirado!)))).toISOString() : null,
    sinHoraVisita: visitados.filter((p) => !fechaValida(p.fecha_visita, ahora)).length,
    cancelados, fueraDeRuta, sinRuta: activos.filter((p) => p.id_ruta == null).length,
  };
}
export function armarBodega(paquetes: PaqueteBodega[], posiciones: PosicionBodega[], sincronizaciones: SyncBodega[], dia: string, momento = new Date()): DatosBodega {
  // La clave real es id_viaje: una reasignación no duplica paquetes.
  const unicos = [...new Map(paquetes.map((p) => [p.id_viaje, p])).values()];
  const porDriver = new Map<number, PaqueteBodega[]>();
  for (const p of unicos) if (p.id_motoboy != null) {
    const lista = porDriver.get(p.id_motoboy) ?? []; lista.push(p); porDriver.set(p.id_motoboy, lista);
  }
  const ubicaciones = new Map(posiciones.map((p) => [p.id_motoboy, p]));
  const drivers = [...porDriver].map(([id, lista]): DriverBodega => {
    const d = ubicaciones.get(id);
    const estados = new Map<string, number>();
    for (const p of lista.filter((p) => p.activo_en_ruta)) {
      const estado = p.nombre_estado?.trim() || "No informado"; estados.set(estado, (estados.get(estado) ?? 0) + 1);
    }
    return { id, nombre: [d?.nombre, d?.apellido].filter(Boolean).join(" ") || `Repartidor #${id}`,
      sla: calcularSlaBodega(lista, dia, momento.getTime()),
      posicion: d && coordenadaValida(d.latitud, d.longitud) ? { lat: d.latitud!, lon: d.longitud! } : null,
      fechaPosicion: d?.fecha_ultima_posicion ?? null,
      estados: [...estados].map(([estado, cantidad]) => ({ estado, cantidad })).sort((a, b) => b.cantidad - a.cantidad),
    };
  }).filter((d) => d.sla.viajes > 0).sort((a, b) => Number(a.sla.salidaCompleta) - Number(b.sla.salidaCompleta) || a.nombre.localeCompare(b.nombre, "es"));
  return { dia, leidoEn: momento.toISOString(), global: calcularSlaBodega(unicos, dia, momento.getTime()), drivers,
    salidos: cifra(drivers.filter((d) => d.sla.salidaCompleta).length, drivers.length),
    sinDriver: unicos.filter((p) => p.id_motoboy == null && p.activo_en_ruta && desenlaceDe(p.nombre_estado) !== "CANCELADO").length,
    sincronizaciones,
  };
}
