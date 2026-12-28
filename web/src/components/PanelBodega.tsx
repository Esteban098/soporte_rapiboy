"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ordenDeParadas, ordenarDriversBodega, type OrdenBodega, type CifraBodega, type DatosBodega, type DetalleDriverBodega, type DetallePaqueteBodega, type DriverBodega, type EvidenciaBodega, type SlaBodega } from "@/lib/bodega";
import { colorEstado } from "@/lib/estados";
import { normalizarBusqueda, proyectarEn, type Ventana } from "@/lib/tracker";
import { ZONA_PLATAFORMA } from "@/lib/zona-horaria";
import { encuadreDe, LienzoMapa } from "./LienzoMapa";
import { AtribucionTomTom, CapaTomTom } from "./Trafico";
import estilos from "./bodega.module.css";

const porcentaje = (v: number | null) => v === null ? "—" : `${v.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;
const hora = (v: string | null) => v ? new Date(v).toLocaleTimeString("es-AR", { timeZone: ZONA_PLATAFORMA, hour: "2-digit", minute: "2-digit" }) : "—";
type Aviso = { texto: string; error: boolean };
type Vista = { tipo: "salidas" } | { tipo: "driver"; id: number; tab: "mapa" | "paquetes" };

export function PanelBodega({ inicial, ventana, claveTomTom, children }: {
  inicial: DatosBodega | null; ventana: Ventana; claveTomTom: string | null; children: React.ReactNode;
}) {
  const [datos, setDatos] = useState(inicial);
  const [aviso, setAviso] = useState<Aviso | null>(inicial ? null : { texto: "No se pudo leer la jornada. Tocá Actualizar todo para reintentar.", error: true });
  const [manual, setManual] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [orden, setOrden] = useState<OrdenBodega>("salida");
  const [vista, setVista] = useState<Vista | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  const trabajo = useRef<Promise<{ enCurso: boolean }> | null>(null);
  const lectura = useRef<Promise<void> | null>(null);
  const montado = useRef(true);

  const leer = useCallback(() => {
    if (lectura.current) return lectura.current;
    const promesa = (async () => {
      try {
        const r = await fetch("/api/bodega/datos", { cache: "no-store", signal: AbortSignal.timeout(12000) });
        const cuerpo = await r.json();
        if (!r.ok || !cuerpo.ok) throw Error();
        if (montado.current) { setDatos(cuerpo.datos); setAhora(Date.now()); }
      } catch { if (montado.current) setAviso({ texto: "Sin conexión. Se conserva la última lectura.", error: true }); }
    })().finally(() => { lectura.current = null; });
    lectura.current = promesa;
    return promesa;
  }, []);

  const actualizar = useCallback(async (esManual = false) => {
    if (esManual && montado.current) { setManual(true); setAviso(null); }
    try {
      // Una pulsación manual puede esperar la ronda automática en curso.
      // Nunca inicia otra consulta ni hereda su spinner durante el resto del día.
      if (!trabajo.current) {
        trabajo.current = (async () => {
          const r = await fetch("/api/bodega/actualizar", { method: "POST", signal: AbortSignal.timeout(130000) });
          const c = await r.json();
          if (!r.ok || !c.ok) throw Error(c.error ?? c.resultados?.filter((v: { ok: boolean }) => !v.ok).map((v: { tipo: string; mensaje: string }) => `${v.tipo === "drivers" ? "Posiciones" : "Paquetes"}: ${v.mensaje}`).join(" · ") ?? "La actualización quedó incompleta.");
          await leer();
          return { enCurso: c.resultados?.some((v: { enCurso: boolean }) => v.enCurso) === true };
        })().finally(() => { trabajo.current = null; });
      }
      const resultado = await trabajo.current;
      if (montado.current) setAviso((previo) => esManual ? { texto: resultado.enCurso ? "La consulta sigue en curso. Los datos aparecerán al terminar." : "Paquetes y posiciones actualizados.", error: false } : previo?.error ? null : previo);
    } catch (e) {
      if (montado.current) setAviso({ texto: e instanceof Error && e.name !== "TimeoutError" ? e.message : "La consulta está demorando. Se conserva la última información.", error: true });
      await leer();
    } finally { if (esManual && montado.current) setManual(false); }
  }, [leer]);

  useEffect(() => {
    montado.current = true;
    // Una consulta al abrir/recargar. Sin polling, foco ni reconexión automática.
    void actualizar();
    return () => { montado.current = false; };
  }, [leer, actualizar]);
  useEffect(() => {
    if (!aviso || aviso.error) return;
    const reloj = setTimeout(() => setAviso(null), 5000);
    return () => clearTimeout(reloj);
  }, [aviso]);

  const visibles = ordenarDriversBodega((datos?.drivers ?? []).filter((d) => normalizarBusqueda(`${d.nombre} ${d.id}`).includes(normalizarBusqueda(busqueda)) && (filtro === "todos" || (filtro === "pendientes" ? !d.sla.salidaCompleta : d.sla.salidaCompleta))), orden);
  const elegido = vista?.tipo === "driver" ? datos?.drivers.find((d) => d.id === vista.id) : undefined;
  const abrir = (id: number, tab: "mapa" | "paquetes" = "paquetes") => setVista({ tipo: "driver", id, tab });
  const todosEnRuta = Boolean(datos && datos.salidos.total > 0 && datos.salidos.cantidad === datos.salidos.total && datos.sinDriver === 0);

  return <>
    <div className={estilos.barra}><div><strong>{datos ? `Jornada ${datos.dia}` : "Jornada de hoy"}</strong><span className={estilos.enVivo}><i />Al recargar o actualizar</span></div><button type="button" className={`${estilos.boton} ${estilos.primario}`} disabled={manual} aria-busy={manual} onClick={() => void actualizar(true)}><Icono tipo="actualizar" girando={manual} />{manual ? "Actualizando…" : "Actualizar todo"}</button></div>
    {aviso ? <p role="status" className={`${estilos.aviso} ${aviso.error ? estilos.avisoError : estilos.avisoOk}`}>{aviso.texto}</p> : null}
    {datos ? <>
      <section className={estilos.hero} aria-label="SLA global"><div className={estilos.principal}><div><small>SLA GLOBAL · ENTREGADOS</small><strong>{porcentaje(datos.global.entregados.porcentaje)}</strong><span>{datos.global.entregados.cantidad} de {datos.global.viajes} paquetes</span></div><div className={estilos.totales}><span><b>{datos.global.viajes}</b>Paquetes</span><span><b>{datos.drivers.length}</b>Repartidores</span></div></div>
        <div className={estilos.progreso} aria-label="Paquetes por resultado">
          {([
            ["entregados", "Entregados", estilos.segmentoBien],
            ["noEntregados", "No entregados", estilos.segmentoMal],
            ["pendientes", "Pendientes", estilos.segmentoPendiente],
          ] as const).filter(([grupo]) => datos.global[grupo].cantidad > 0).map(([grupo, nombre, clase]) => (
            <a key={grupo} className={clase} style={{ flexGrow: datos.global[grupo].cantidad }}
              href={`/bodega?detalle=${grupo}`} target="_blank" rel="noreferrer"
              aria-label={`${nombre}: ${datos.global[grupo].cantidad}`} title={`${nombre} · Ver paquetes`} />
          ))}
        </div>
        <Resumen sla={datos.global} />
      </section>

      <button type="button" className={`${estilos.salida} ${todosEnRuta ? estilos.salidaCompleta : ""}`} onClick={() => setVista({ tipo: "salidas" })} aria-label="Ver estado de salida de todos los repartidores">
        <span className={estilos.salidaIcono}><Icono tipo={todosEnRuta ? "check" : "ruta"} /></span><span className={estilos.salidaTexto}><small>SALIDA DE BODEGA</small><strong>{todosEnRuta ? "Todos en ruta" : datos.salidos.total ? `${datos.salidos.cantidad} de ${datos.salidos.total} en ruta` : "Sin rutas asignadas"}</strong><span>{todosEnRuta ? "Todos sus paquetes están retirados" : `${datos.global.retirados.cantidad}/${datos.global.retirados.total} paquetes retirados`}</span></span><span className={estilos.salidaAccion}>Ver salidas<Icono tipo="flecha" /></span>
      </button>
      <a className={estilos.progresoSalidas} href="/bodega?detalle=salidas" target="_blank" rel="noreferrer"
        aria-label={`Abrir detalle de salidas · ${datos.salidos.cantidad} de ${datos.salidos.total} repartidores en ruta`}>
        <progress value={datos.salidos.cantidad} max={datos.salidos.total || 1} aria-label="Repartidores en ruta" />
      </a>
      {datos.sinDriver > 0 ? <p className={estilos.aviso}>{datos.sinDriver} paquetes sin repartidor. Cuentan en el SLA global.</p> : null}

      <div className={estilos.tituloLista}><h2>Repartidores</h2><span>{visibles.length} visibles</span></div>
      <div className={estilos.filtros}><label><span className={estilos.soloLector}>Buscar repartidor</span><Icono tipo="buscar" /><input type="search" placeholder="Nombre o ID del repartidor" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} /></label><label><span className={estilos.soloLector}>Estado de salida</span><select value={filtro} onChange={(e) => setFiltro(e.target.value)}><option value="todos">Todos</option><option value="pendientes">Por salir</option><option value="salidos">En ruta</option></select></label><label><span className={estilos.soloLector}>Ordenar repartidores</span><select value={orden} onChange={(e) => setOrden(e.target.value as OrdenBodega)}><option value="salida">Por salir primero</option><option value="nombre">Nombre A–Z</option><option value="sla_desc">Mayor SLA</option><option value="sla_asc">Menor SLA</option><option value="pendientes">Más pendientes</option><option value="paquetes">Más paquetes</option></select></label></div>
      <section className={estilos.repartidores} aria-label="SLA por repartidor">{visibles.map((d) => <details className={estilos.driver} key={d.id}><summary><span className={estilos.avatar}><Icono tipo="ruta" /></span><span className={estilos.identidad}><strong>{d.nombre}</strong><small>{d.sla.viajes} paquetes asignados</small></span><span className={estilos.resultado}><b>{porcentaje(d.sla.entregados.porcentaje)}</b><span>SLA entregado</span><button type="button" className={`${estilos.miniEstado} ${d.sla.salidaCompleta ? estilos.enRuta : estilos.porSalir}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); abrir(d.id); }}>{d.sla.salidaCompleta ? "En ruta" : "Por salir"}</button></span><Icono tipo="abajo" /></summary>
        <div className={estilos.filaEstado}><button type="button" className={`${estilos.estadoRuta} ${d.sla.salidaCompleta ? estilos.enRuta : estilos.porSalir}`} onClick={() => abrir(d.id)}><Icono tipo={d.sla.salidaCompleta ? "check" : "paquetes"} />{d.sla.salidaCompleta ? "En ruta" : "Por salir"}<span>{d.sla.retirados.cantidad}/{d.sla.retirados.total} retirados</span></button><button type="button" className={estilos.enlaceBoton} onClick={() => abrir(d.id, "mapa")}><Icono tipo="mapa" />Ver ruta</button></div>
        <div className={estilos.detalle}><Resumen sla={d.sla} /><div className={estilos.estados}>{d.estados.map((e) => <span key={e.estado} style={estiloEstado(e.estado)}>{e.estado}<b>{e.cantidad}</b></span>)}</div><button type="button" className={`${estilos.boton} ${estilos.anchoCompleto}`} onClick={() => abrir(d.id)}><Icono tipo="paquetes" />Paquetes y evidencias<Icono tipo="flecha" /></button><small className={estilos.fecha}>Última ubicación: {antiguedad(d.fechaPosicion, ahora)}</small></div>
      </details>)}{!visibles.length ? <p className={estilos.vacio}>{datos.drivers.length ? "No hay repartidores con ese filtro." : "Aún no hay rutas cargadas para hoy."}</p> : null}</section>
      <footer className={estilos.pie}><span>Paquetes: {marcaSync(datos, "paquetes", ahora)}</span><span>Posiciones: {marcaSync(datos, "drivers", ahora)}</span><details><summary>Cómo se calcula</summary><p>SLA = entregados / viajes activos. Cancelados y retirados de la ruta se excluyen. La salida se completa cuando todos sus paquetes tienen retiro observado, visita o entrega. No se inventa su hora de retiro. El corte de visitas es a las 21:00 de México, 00:00 ARG del día siguiente. Flex usa su propio total.</p><p>{datos.global.cancelados} cancelados · {datos.global.fueraDeRuta} fuera de ruta · {datos.global.sinRuta} sin ruta. {datos.global.sinHoraVisita ? `${datos.global.sinHoraVisita} visitas sin hora no cuentan antes de las 21 h.` : ""}</p></details></footer>
    </> : null}

    {vista?.tipo === "salidas" && datos ? <Ventana titulo="Salida de repartidores" subtitulo={`${datos.salidos.cantidad} de ${datos.salidos.total} en ruta`} cerrar={() => setVista(null)}><div className={estilos.listaSalidas}>{ordenarDriversBodega(datos.drivers, orden).map((d) => <button type="button" key={d.id} className={estilos.filaSalida} onClick={() => abrir(d.id)}><span><strong>{d.nombre}</strong><small>{d.sla.retirados.cantidad}/{d.sla.retirados.total} paquetes retirados</small></span><span className={`${estilos.estadoRuta} ${d.sla.salidaCompleta ? estilos.enRuta : estilos.porSalir}`}>{d.sla.salidaCompleta ? "En ruta" : "Por salir"}</span><Icono tipo="flecha" /></button>)}</div></Ventana> : null}
    {elegido && vista?.tipo === "driver" ? <DetalleRepartidor key={elegido.id} driver={elegido} tabInicial={vista.tab} ventana={ventana} claveTomTom={claveTomTom} ahora={ahora} actualizadoEn={datos!.leidoEn} cerrar={() => setVista(null)}>{children}</DetalleRepartidor> : null}
  </>;
}

function Resumen({ sla }: { sla: SlaBodega }) {
  const grupos: { nombre: string; cifras: [string, CifraBodega, string][] }[] = [
    { nombre: "Rutas", cifras: [["Abiertas", sla.abiertas, "tonoAzul"], ["Finalizadas", sla.finalizadas, "tonoVerde"], ["Sin iniciar", sla.noIniciadas, "tonoVioleta"]] },
    { nombre: "Paquetes", cifras: [["Pendientes", sla.pendientes, "tonoAmbar"], ["Entregados", sla.entregados, "tonoVerde"], ["No entregados", sla.noEntregados, "tonoRojo"]] },
    { nombre: "Visitas", cifras: [["Antes de 21 h MX", sla.antes21, "tonoAzul"], ["Visitados", sla.visitados, "tonoVerde"], ["Visitados Flex", sla.visitadosFlex, "tonoVioleta"]] },
  ];
  return <div className={estilos.resumen}>{grupos.map((grupo) => <div key={grupo.nombre}><h3>{grupo.nombre}</h3><dl className={estilos.metricas}>{grupo.cifras.map(([nombre, cifra, tono]) => <div key={nombre} className={estilos[tono]}><dt>{nombre}</dt><dd>{porcentaje(cifra.porcentaje)}<span>{cifra.cantidad} de {cifra.total}</span></dd></div>)}</dl></div>)}</div>;
}

function Ventana({ titulo, subtitulo, cerrar, children }: { titulo: string; subtitulo: string; cerrar: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label={titulo} className={estilos.modal} onCancel={cerrar} onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}><header className={estilos.modalCabecera}><div><h2>{titulo}</h2><small>{subtitulo}</small></div><button type="button" className={`${estilos.boton} ${estilos.botonIcono}`} onClick={cerrar} aria-label="Cerrar ventana"><Icono tipo="cerrar" /></button></header><div className={estilos.modalCuerpo}>{children}</div></dialog>;
}

function DetalleRepartidor({ driver, tabInicial, ventana, claveTomTom, ahora, actualizadoEn, cerrar, children }: {
  driver: DriverBodega; tabInicial: "mapa" | "paquetes"; ventana: Ventana; claveTomTom: string | null; ahora: number; actualizadoEn: string; cerrar: () => void; children: React.ReactNode;
}) {
  const [tab, setTab] = useState(tabInicial);
  const [datos, setDatos] = useState<DetalleDriverBodega | null>(null);
  const [error, setError] = useState("");
  const [intento, setIntento] = useState(0);
  const [seleccion, setSeleccion] = useState<number | null>(null);
  useEffect(() => {
    let activo = true, enCurso = false;
    const controller = new AbortController();
    const cargar = async () => {
      if (enCurso) return;
      enCurso = true;
      try {
        const r = await fetch(`/api/bodega/paquetes?driver=${driver.id}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
        const c = await r.json();
        if (!r.ok || !c.ok) throw Error(c.error);
        if (activo) { setDatos(c.datos); setError(""); }
      } catch { if (activo) setError("No se pudieron cargar los paquetes. Se conserva el último detalle disponible."); }
      finally { enCurso = false; }
    };
    void cargar();
    return () => { activo = false; controller.abort(); };
  }, [driver.id, intento, actualizadoEn]);
  const paquetes = datos?.paquetes ?? [];
  const seleccionado = paquetes.find((p) => p.id === seleccion);
  return <Ventana titulo={driver.nombre} subtitulo={`${driver.sla.viajes} paquetes asignados · ${driver.sla.salidaCompleta ? "En ruta" : "Por salir"}`} cerrar={cerrar}>
    <div className={estilos.tabs} role="tablist" aria-label="Detalle del repartidor"><button type="button" role="tab" aria-selected={tab === "paquetes"} aria-controls="bodega-panel-paquetes" id="bodega-tab-paquetes" onClick={() => setTab("paquetes")}><Icono tipo="paquetes" />Paquetes y evidencias</button><button type="button" role="tab" aria-selected={tab === "mapa"} aria-controls="bodega-panel-mapa" id="bodega-tab-mapa" onClick={() => setTab("mapa")}><Icono tipo="mapa" />Mapa de ruta</button></div>
    {error ? <div role="status" className={estilos.avisoError}>{error}<button type="button" className={estilos.enlaceBoton} onClick={() => setIntento((v) => v + 1)}>Reintentar</button></div> : null}
    {!datos && !error ? <p role="status" className={estilos.vacio}>Cargando paquetes y evidencias…</p> : null}
    {datos?.aviso ? <p className={estilos.aviso}>{datos.aviso}</p> : null}
    {tab === "mapa" ? <section role="tabpanel" id="bodega-panel-mapa" aria-labelledby="bodega-tab-mapa"><MapaRuta driver={driver} paquetes={paquetes} seleccionado={seleccion} seleccionar={setSeleccion} ventana={ventana} claveTomTom={claveTomTom} ahora={ahora}>{children}</MapaRuta>{seleccionado ? <div className={estilos.preview}><CabeceraPaquete paquete={seleccionado} /><FotosPaquete paquete={seleccionado} /></div> : <p className={estilos.fecha}>Tocá un paquete en el mapa para ver su evidencia.</p>}</section> : <section role="tabpanel" id="bodega-panel-paquetes" aria-labelledby="bodega-tab-paquetes"><p className={estilos.fecha}>Paquetes asignados · abrí uno para ver sus fotografías.</p><div className={estilos.listaPaquetes}>{paquetes.map((p) => <details key={p.id} open={seleccion === p.id} className={estilos.paquete}><summary onClick={(e) => { e.preventDefault(); setSeleccion(seleccion === p.id ? null : p.id); }}><CabeceraPaquete paquete={p} /><span className={estilos.cantidadFotos}><Icono tipo="foto" />{p.evidencias.length}</span><Icono tipo="abajo" /></summary>{seleccion === p.id ? <FotosPaquete paquete={p} /> : null}</details>)}</div>{datos && !paquetes.length ? <p className={estilos.vacio}>Este repartidor ya no tiene paquetes asignados en la jornada.</p> : null}</section>}
  </Ventana>;
}

function CabeceraPaquete({ paquete: p }: { paquete: DetallePaqueteBodega }) {
  return <span className={estilos.cabeceraPaquete}><strong>#{p.id}<span style={estiloEstado(p.estado)} className={estilos.chipEstado}>{p.estado}</span></strong><small>{p.domicilio || "Domicilio no informado"}</small><small>{p.tienda || "Tienda no informada"}</small></span>;
}
function FotosPaquete({ paquete }: { paquete: DetallePaqueteBodega }) {
  return <div className={estilos.fotos}>{paquete.evidencias.length ? paquete.evidencias.map((e) => <Foto key={e.id} evidencia={e} idViaje={paquete.id} />) : <p className={estilos.sinFoto}><Icono tipo="foto" />Todavía no hay evidencia disponible para este paquete.</p>}</div>;
}
function Foto({ evidencia: e, idViaje }: { evidencia: EvidenciaBodega; idViaje: number }) {
  const [fallo, setFallo] = useState(false);
  return <figure>
    <figcaption><span>{e.origen === "analisis" ? "Misma fotografía del análisis" : "Evidencia del viaje"}</span><span>{e.fecha ? `${new Date(e.fecha).toLocaleDateString("es-AR", { timeZone: ZONA_PLATAFORMA })} · ${hora(e.fecha)} ARG` : "Sin hora informada"}</span></figcaption>
    <a href={e.url} target="_blank" rel="noopener noreferrer">{fallo ? <span className={estilos.sinFoto}>No se pudo cargar la vista previa. Abrir evidencia.</span> : (
      // URLs firmadas de vida corta: cargar el original sin persistir otra copia.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={e.url} alt={`Evidencia del paquete ${idViaje}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFallo(true)} />
    )}</a>
    <a className={estilos.enlaceFoto} href={e.url} target="_blank" rel="noopener noreferrer">Abrir fotografía completa ↗</a>
  </figure>;
}

function MapaRuta({ driver, paquetes, seleccionado, seleccionar, ventana, claveTomTom, ahora, children }: {
  driver: DriverBodega; paquetes: DetallePaqueteBodega[]; seleccionado: number | null; seleccionar: (id: number) => void; ventana: Ventana; claveTomTom: string | null; ahora: number; children: React.ReactNode;
}) {
  const [calles, setCalles] = useState(false);
  const ubicados = paquetes.filter((p) => p.posicion);
  const puntos = ubicados.map((p) => proyectarEn(p.posicion!, ventana));
  const driverPunto = driver.posicion ? proyectarEn(driver.posicion, ventana) : null;
  const encuadre = () => encuadreDe([...puntos, ...(driverPunto ? [driverPunto] : [])], ventana);
  const ordenados = ordenDeParadas(paquetes);
  const destinoSeleccionado = paquetes.find((p) => p.id === seleccionado)?.domicilio;
  return <>
    <div className={estilos.barraMapa}><span><b>{ubicados.length}/{paquetes.length}</b> paquetes en el mapa</span>{claveTomTom ? <label><input type="checkbox" checked={calles} onChange={(e) => setCalles(e.target.checked)} />Calles</label> : null}</div>
    <p className={estilos.fecha}>Última ubicación del repartidor: {antiguedad(driver.fechaPosicion, ahora)}.</p>
    {destinoSeleccionado ? <p className={estilos.destinoSeleccionado}><Icono tipo="mapa" />{destinoSeleccionado}</p> : null}
    {driverPunto || puntos.length ? <div className={estilos.mapa}><LienzoMapa ventana={ventana} clave={`${driver.id}:${ubicados.length}`} vistaInicial={encuadre()} encuadrar={encuadre} etiqueta={`Ruta de ${driver.nombre} con ${ubicados.length} paquetes`} fondo={children} fondoSobreMapa={calles} debajo={calles && claveTomTom ? (lienzo) => <CapaTomTom capa="calles" clave={claveTomTom} ventana={ventana} lienzo={lienzo} /> : undefined}>
      {(k) => <>
        {ordenados.length > 1 ? <polyline points={ordenados.map((p) => { const punto = proyectarEn(p.posicion!, ventana); return `${punto.x},${punto.y}`; }).join(" ")} fill="none" stroke="var(--muted)" strokeWidth={1.5 * k} strokeDasharray={`${4 * k} ${4 * k}`} opacity={0.65} /> : null}
        {ubicados.map((p) => { const punto = proyectarEn(p.posicion!, ventana); const tono = `var(--estado-${colorEstado(p.estado)}, var(--ink))`; return <g key={p.id} role="button" tabIndex={0} aria-label={`Paquete ${p.id}: ${p.domicilio || "domicilio no informado"} · ${p.estado}`} onClick={() => seleccionar(p.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); seleccionar(p.id); } }} style={{ cursor: "pointer" }}><circle cx={punto.x} cy={punto.y} r={16 * k} fill="transparent" /><circle cx={punto.x} cy={punto.y} r={(seleccionado === p.id ? 11 : 8) * k} fill={tono} stroke="var(--surface)" strokeWidth={2 * k} /><text x={punto.x} y={punto.y + 3 * k} fontSize={8 * k} textAnchor="middle" fill="var(--surface)" fontWeight="700" pointerEvents="none">{"•"}</text><title>#{p.id} · {p.domicilio || "Domicilio no informado"} · {p.estado}</title></g>; })}
        {driverPunto ? <g aria-label="Última ubicación del repartidor"><circle cx={driverPunto.x} cy={driverPunto.y} r={14 * k} fill="var(--surface)" stroke="var(--primary)" strokeWidth={3 * k} /><circle cx={driverPunto.x} cy={driverPunto.y} r={7 * k} fill="var(--ink)" /><title>{driver.nombre}</title></g> : null}
      </>}
    </LienzoMapa></div> : <p className={estilos.vacio}>Todavía no hay posiciones válidas para dibujar esta ruta.</p>}
    <div className={estilos.leyenda}><span><i className={estilos.pinDriver} />Repartidor</span><span><i style={{ background: "var(--estado-entregado)" }} />Entregado</span><span><i style={{ background: "var(--estado-noentregado)" }} />No entregado</span><span><i style={{ background: "var(--estado-retirado)" }} />Retirado</span></div>
    {!driver.posicion ? <p className={estilos.fecha}>El repartidor no tiene una ubicación válida; se muestran sus paquetes.</p> : null}
    {paquetes.length > ubicados.length ? <p className={estilos.fecha}>{paquetes.length - ubicados.length} paquetes sin coordenadas. Siguen disponibles en la lista.</p> : null}
    {ordenados.length > 1 ? <p className={estilos.fecha}>Línea punteada: recorrido según el orden informado por Rapiboy.</p> : null}
    {calles ? <AtribucionTomTom trafico={false} /> : null}
  </>;
}

function estiloEstado(estado: string): CSSProperties {
  const tono = colorEstado(estado);
  return { "--tono": `var(--estado-${tono}, var(--ink))`, "--fondo": `var(--estado-${tono}-fondo, var(--surface-2))` } as CSSProperties;
}
function marcaSync(datos: DatosBodega, tipo: "drivers" | "paquetes", ahora: number) {
  const s = datos.sincronizaciones.find((s) => s.tipo === tipo);
  if (!s) return "sin actualizar hoy";
  if (s.estado === "running") return "en segundo plano";
  if (s.estado === "failed") return "último intento fallido";
  return antiguedad(s.fecha_fin ?? s.fecha_inicio, ahora);
}
function antiguedad(fecha: string | null, ahora: number) {
  if (!fecha || !Number.isFinite(Date.parse(fecha))) return "sin fecha";
  const minutos = Math.max(0, Math.floor((ahora - Date.parse(fecha)) / 60000));
  return minutos < 1 ? "hace menos de 1 min" : minutos < 60 ? `hace ${minutos} min` : `hace ${Math.floor(minutos / 60)} h ${minutos % 60} min`;
}
function Icono({ tipo, girando = false }: { tipo: string; girando?: boolean }) {
  const trazos: Record<string, string> = { actualizar: "M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-2l2 2M4 17l2 2a7 7 0 0 0 12-2", mapa: "m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15", ruta: "M4 17h9a4 4 0 0 0 0-8H9m0 0 3-3M9 9l3 3M5 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM22 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z", paquetes: "m3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5M12 12v10M7.5 4.5l9 5", check: "m5 12 4 4L19 6", flecha: "M5 12h14m-6-6 6 6-6 6", abajo: "m6 9 6 6 6-6", cerrar: "m6 6 12 12M6 18 18 6", buscar: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z", foto: "M3 5h18v14H3V5Zm0 10 5-5 5 5 3-3 5 5M15 8h.01" };
  return <svg className={girando ? estilos.girando : undefined} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={trazos[tipo] ?? trazos.paquetes} /></svg>;
}
