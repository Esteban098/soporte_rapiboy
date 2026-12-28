"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type CSSProperties } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cambiarEstado, tomarSeguimiento, type Resultado } from "@/app/seguimiento";
import { EditorReporte } from "./EditorReporte";
import { ComentariosSeguimiento } from "./ComentariosSeguimiento";
import { EventosDetalleSeguimiento } from "./EventosDetalleSeguimiento";
import { NombreTienda } from "./ColorTiendas";
import { abrirDetalleSeguimiento, GraficosSeguimiento } from "./GraficosSeguimiento";
import { PasesSeguimiento } from "./PasesSeguimiento";
import type { ContextoTurnos, ResumenActividad } from "@/lib/seguimiento-turnos-datos";
import { enlaceViaje } from "@/lib/enlaces";
import { IdPaquete } from "./IdPaquete";
import { duracion, fechaHoraArgentina, numero } from "@/lib/formato";
import { aliasDeCorreo, tramosConMenciones } from "@/lib/menciones";
import {
  ETAPAS,
  ETIQUETA_ETAPA,
  agruparPorResponsableSeguimiento,
  colorDePersona,
  etapaDe,
  esMiSeguimiento,
  responsablesSeguimiento,
  inicialesDePersona,
  minutosAbierto,
  necesitaAtencionSeguimiento,
  nombreDePersona,
  moverPeriodo,
  resumirSeguimientos,
  tiempoResolucionMinutos,
  type EstadoSeguimiento,
  type EtapaSeguimiento,
  type PeriodoSeguimiento,
  type Seguimiento,
} from "@/lib/seguimiento";
import tabla from "./tabla.module.css";
import estilos from "./seguimiento-tablero.module.css";

/**
 * Espacio de trabajo de reportes con resumen, lista y tablero.
 *
 * El período acota el histórico cerrado, pero los pendientes siguen visibles.
 * En el tablero las columnas son la etapa y no se arrastra entre ellas: tomar
 * es un checkbox y cerrar un botón, porque cada cambio escribe en la base y
 * deja firmado quién lo hizo, y un arrastre accidental no debería poder
 * hacerlo.
 */

const UN_DIA = 24 * 60;
type VistaSeguimiento = "resumen" | "lista" | "tablero" | "turnos";

type EstiloResponsable = CSSProperties & { "--responsable-color": string };

function tinteDeResponsable(correo: string | null): EstiloResponsable | undefined {
  return correo ? { "--responsable-color": colorDePersona(correo) } : undefined;
}

export function TableroSeguimiento({
  reportes,
  urls,
  yo,
  admin,
  foco = null,
  vistaInicial,
  agrupacion,
  clavePeriodo,
  etiquetaPeriodo,
  turnos,
  actividad = [],
  momento,
}: {
  reportes: Seguimiento[];
  /**
   * Ruta del adjunto -> URL firmada. Se firman en el servidor al pintar la
   * página porque el bucket es privado y las firmas vencen.
   */
  urls: Record<string, string>;
  /** Correo de quien mira, para marcar lo suyo. */
  yo: string | null;
  admin: boolean;
  /** Id del reporte a mostrar abierto y resaltado, al llegar desde una notificación. */
  foco?: string | null;
  vistaInicial: VistaSeguimiento;
  agrupacion: PeriodoSeguimiento;
  clavePeriodo: string;
  etiquetaPeriodo: string;
  turnos?: ContextoTurnos;
  actividad?: ResumenActividad[];
  momento?: string;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [responsable, setResponsable] = useState("todos");
  const [pendiente, setPendiente] = useState<string | null>(null);
  const [editando, setEditando] = useState<Seguimiento | null>(null);
  const [comentando, setComentando] = useState<Seguimiento | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ahora, setAhora] = useState<number | null>(null);
  const [, iniciar] = useTransition();
  const router = useRouter();
  const pathname = usePathname();
  const parametros = useSearchParams();
  const bandeja = parametros.get("bandeja") === "todos" || (foco && !parametros.has("bandeja")) ? "todos" : "mios";

  // La antigüedad se calcula recién en el navegador y se refresca cada minuto:
  // calcularla también en el servidor haría que los textos no coincidan al hidratar.
  useEffect(() => {
    const primero = setTimeout(() => setAhora(Date.now()), 0);
    const intervalo = setInterval(() => setAhora(Date.now()), 60_000);
    const refrescar = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 30_000);
    return () => {
      clearTimeout(primero);
      clearInterval(intervalo);
      clearInterval(refrescar);
    };
  }, [router]);

  const personas = useMemo(() => {
    const correos = new Set<string>();
    for (const reporte of reportes) {
      if (reporte.tomadoPor) correos.add(reporte.tomadoPor);
      if (reporte.tomadoPor2) correos.add(reporte.tomadoPor2);
      if (reporte.atendidoPor) correos.add(reporte.atendidoPor);
    }
    return [...correos].sort();
  }, [reportes]);

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return reportes.filter((reporte) => {
      if (bandeja === "mios" && !esMiSeguimiento(reporte, yo)) return false;
      if (responsable === "mios") {
        if (!esMiSeguimiento(reporte, yo)) return false;
      } else if (responsable === "sin-tomar") {
        if (etapaDe(reporte) !== "abierto") return false;
      } else if (responsable !== "todos") {
        if (!responsablesSeguimiento(reporte).includes(responsable) && reporte.atendidoPor !== responsable) return false;
      }
      if (!texto) return true;
      return [
        reporte.casoId,
        reporte.idFlex,
        reporte.referenciaExterna,
        reporte.driver,
        reporte.seller,
        reporte.comentario,
        reporte.creadoPor,
        reporte.tomadoPor,
        reporte.tomadoPor2,
        reporte.ultimoComentario,
      ].some((valor) => (valor ?? "").toLowerCase().includes(texto));
    });
  }, [reportes, responsable, busqueda, yo, bandeja]);
  const resumen = useMemo(() => resumirSeguimientos(visibles), [visibles]);
  const mios = useMemo(
    () => visibles.filter((r) => etapaDe(r) === "tomado" && esMiSeguimiento(r, yo)).length,
    [visibles, yo],
  );

  function ejecutar(id: string, accion: () => Promise<Resultado>) {
    setPendiente(id);
    iniciar(async () => {
      setError(null);
      let resultado: Resultado;
      try { resultado = await accion(); }
      catch { resultado = { ok: false, error: "No se pudo confirmar el cambio. Actualizá y reintentá." }; }
      setPendiente(null);
      if (!resultado.ok) {
        setError(resultado.error);
        return;
      }
      // Quién tomó o cerró y a qué hora lo sabe el servidor: la tarjeta se
      // repinta con lo que devuelve la base, no con lo que supone el navegador.
      router.refresh();
    });
  }

  function navegar(cambios: Record<string, string | null>) {
    const siguientes = new URLSearchParams(parametros.toString());
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor === null) siguientes.delete(clave);
      else siguientes.set(clave, valor);
    }
    router.replace(`${pathname}?${siguientes.toString()}`, { scroll: false });
  }

  return (
    <div className={estilos.tablero}>
      {editando ? <EditorReporte reporte={editando} alCerrar={() => setEditando(null)} /> : null}
      {comentando ? <ComentariosSeguimiento reporte={comentando} alCerrar={() => setComentando(null)} /> : null}

      <div className={estilos.bandejas} role="group" aria-label="Bandeja de seguimiento">
        <button type="button" className={bandeja === "mios" ? estilos.bandejaActiva : estilos.bandeja} aria-pressed={bandeja === "mios"} onClick={() => { setResponsable("todos"); navegar({ bandeja: "mios", reporte: null }); }}>Mis casos</button>
        <button type="button" className={bandeja === "todos" ? estilos.bandejaActiva : estilos.bandeja} aria-pressed={bandeja === "todos"} onClick={() => { setResponsable("todos"); navegar({ bandeja: "todos", reporte: null }); }}>Todos</button>
        <small>{bandeja === "mios" ? "Tus casos permanecen acá aunque cambies de turno." : "Podés sumarte a un caso: hasta dos responsables, sin desplazar a nadie."}</small>
      </div>

      <NavegacionVistas
        vista={vistaInicial}
        alCambiar={(vista) => navegar({
          vista,
          ...(vista !== "resumen" && agrupacion === "todos" ? { periodo: "semana", fecha: null } : {}),
        })}
      />

      <ControlesPeriodo
        agrupacion={agrupacion}
        clave={clavePeriodo}
        etiqueta={etiquetaPeriodo}
        permitirTodos={vistaInicial === "resumen"}
        alCambiarAgrupacion={(periodo) => navegar({ periodo, fecha: null })}
        alMover={(cantidad) => {
          if (agrupacion !== "todos") navegar({ fecha: moverPeriodo(agrupacion, clavePeriodo, cantidad) });
        }}
        alHoy={() => navegar({ fecha: null })}
      />

      <div className={estilos.herramientas} data-noimprimir>
        <input
          type="search"
          className={`${tabla.buscador} ${estilos.buscar}`}
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar caso, driver, seller, comentario…"
          aria-label="Buscar reportes"
        />

        <select
          className={`${tabla.buscador} ${estilos.selector}`}
          value={responsable}
          onChange={(e) => setResponsable(e.target.value)}
          aria-label="Filtrar por responsable"
        >
          <option value="todos">Todos</option>
          {bandeja === "todos" ? <option value="sin-tomar">Sin tomar</option> : null}
          {personas.length > 0 ? (
            <optgroup label="Tomado o cerrado por">
              {personas.map((correo) => (
                <option key={correo} value={correo}>
                  {nombreDePersona(correo)}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>

        <span className={estilos.total}>
          {numero(visibles.length)}
          {visibles.length === reportes.length ? " reportes" : ` de ${numero(reportes.length)}`}
        </span>
      </div>

      {error ? (
        <p className={estilos.error} role="alert">
          {error}
        </p>
      ) : null}

      {vistaInicial === "turnos" && turnos && momento ? <PasesSeguimiento reportes={visibles} contexto={turnos} actividad={actividad} yo={yo} admin={admin} foco={foco} momento={momento} urls={urls} /> : visibles.length === 0 ? (
        <p className={estilos.vacio}>
          {reportes.length === 0
            ? "Todavía no hay reportes. Se cargan desde la pestaña de abajo a la derecha."
            : bandeja === "mios" ? "No tenés casos con estos filtros. Entrá en Todos para tomar uno o sumarte a otro." : "Ningún reporte coincide con el filtro."}
        </p>
      ) : (
        vistaInicial === "resumen" ? (
          <VistaResumen reportes={visibles} resumen={resumen} mios={yo ? mios : null} ahora={ahora} />
        ) : vistaInicial === "lista" ? (
          <VistaLista
            reportes={visibles}
            yo={yo}
            admin={admin}
            ahora={ahora}
            pendiente={pendiente}
            alTomar={(reporte, tomar, objetivo) => ejecutar(reporte.id, () => tomarSeguimiento(reporte.id, tomar, objetivo))}
            alCambiarEstado={(reporte, estado) => ejecutar(reporte.id, () => cambiarEstado(reporte.id, estado, reporte.revision))}
            alComentar={setComentando}
            alEditar={setEditando}
          />
        ) : (
          <VistaTablero
            reportes={visibles}
            urls={urls}
            yo={yo}
            admin={admin}
            ahora={ahora}
            pendiente={pendiente}
            foco={foco}
            mios={bandeja === "mios"}
            alTomar={(reporte, tomar, objetivo) => ejecutar(reporte.id, () => tomarSeguimiento(reporte.id, tomar, objetivo))}
            alCambiarEstado={(reporte, estado) => ejecutar(reporte.id, () => cambiarEstado(reporte.id, estado, reporte.revision))}
            alComentar={setComentando}
            alEditar={setEditando}
          />
        )
      )}
    </div>
  );
}

function NavegacionVistas({
  vista,
  alCambiar,
}: {
  vista: VistaSeguimiento;
  alCambiar: (vista: VistaSeguimiento) => void;
}) {
  return (
    <nav className={estilos.vistas} aria-label="Vistas de seguimiento" data-noimprimir>
      {(["turnos", "resumen", "lista", "tablero"] as const).map((opcion) => (
        <button
          key={opcion}
          type="button"
          className={`${estilos.vista} ${vista === opcion ? estilos.vistaActiva : ""}`}
          onClick={() => alCambiar(opcion)}
          aria-current={vista === opcion ? "page" : undefined}
        >
          <IconoVista vista={opcion === "turnos" ? "tablero" : opcion} />
          {opcion[0].toUpperCase() + opcion.slice(1)}
        </button>
      ))}
    </nav>
  );
}

function ControlesPeriodo({
  agrupacion,
  clave,
  etiqueta,
  permitirTodos,
  alCambiarAgrupacion,
  alMover,
  alHoy,
}: {
  agrupacion: PeriodoSeguimiento;
  clave: string;
  etiqueta: string;
  permitirTodos: boolean;
  alCambiarAgrupacion: (agrupacion: PeriodoSeguimiento) => void;
  alMover: (cantidad: number) => void;
  alHoy: () => void;
}) {
  const opciones: PeriodoSeguimiento[] = permitirTodos
    ? ["semana", "mes", "todos"]
    : ["semana", "mes"];
  return (
    <section className={estilos.periodo} aria-label="Período del historial" data-noimprimir>
      <div className={estilos.segmentado} role="group" aria-label="Agrupar historial por">
        {opciones.map((opcion) => (
          <button
            key={opcion}
            type="button"
            className={`${estilos.segmento} ${agrupacion === opcion ? estilos.segmentoActivo : ""}`}
            onClick={() => alCambiarAgrupacion(opcion)}
            aria-pressed={agrupacion === opcion}
          >
            {opcion === "semana" ? "Semana" : opcion === "mes" ? "Mes" : "Todos"}
          </button>
        ))}
      </div>
      <div className={estilos.periodoNavegacion}>
        {agrupacion !== "todos" ? <button type="button" className={estilos.periodoFlecha} onClick={() => alMover(-1)} aria-label="Período anterior">←</button> : null}
        <strong title={clave}>{etiqueta}</strong>
        {agrupacion !== "todos" ? <button type="button" className={estilos.periodoFlecha} onClick={() => alMover(1)} aria-label="Período siguiente">→</button> : null}
      </div>
      {agrupacion !== "todos" ? <button type="button" className={estilos.periodoHoy} onClick={alHoy}>Actual</button> : null}
      <span className={estilos.periodoNota}>{agrupacion === "todos" ? "Métricas de todo el historial." : "Los pendientes antiguos permanecen visibles."}</span>
    </section>
  );
}

function VistaResumen({
  reportes,
  resumen,
  mios,
  ahora,
}: {
  reportes: Seguimiento[];
  resumen: ReturnType<typeof resumirSeguimientos>;
  mios: number | null;
  ahora: number | null;
}) {
  const tiempoActividad = (reporte: Seguimiento) =>
    (reporte.atendidoEn ?? reporte.tomadoEn ?? reporte.creado)?.getTime() ?? 0;
  const recientes = [...reportes]
    .sort((a, b) => tiempoActividad(b) - tiempoActividad(a))
    .slice(0, 6);
  return (
    <div className={estilos.resumenVista}>
      <Resumen resumen={resumen} mios={mios} reportes={reportes} />
      <div className={estilos.resumenColumnas}>
        <section className={estilos.actividadPanel}>
          <div className={estilos.panelCabeza}>
            <div><h2>Actividad reciente</h2><p>Últimos movimientos del período y pendientes visibles.</p></div>
          </div>
          <ol className={estilos.actividadLista}>
            {recientes.map((reporte) => {
              const etapa = etapaDe(reporte);
              const persona = etapa === "cerrado" ? reporte.atendidoPor : reporte.tomadoPor ?? reporte.creadoPor;
              const fecha = etapa === "cerrado" ? reporte.atendidoEn : reporte.tomadoEn ?? reporte.creado;
              return (
                <li key={reporte.id}>
                  <Avatar correo={persona || reporte.creadoPor} />
                  <span><strong>{nombreDePersona(persona)}</strong> {etapa === "cerrado" ? "cerró" : etapa === "tomado" ? "tomó" : "reportó"} <a href={enlaceViaje(reporte.casoId)} target="_blank" rel="noreferrer">#{reporte.casoId}</a><small>{cuando(fecha)}</small></span>
                </li>
              );
            })}
          </ol>
        </section>
        <CargaEquipo reportes={reportes} />
      </div>
      <GraficosSeguimiento reportes={reportes} />
      {ahora !== null ? <p className={estilos.actualizado}>Antigüedad actualizada automáticamente cada minuto.</p> : null}
    </div>
  );
}

function CargaEquipo({ reportes }: { reportes: Seguimiento[] }) {
  const tomados = reportes.filter((reporte) => etapaDe(reporte) === "tomado" && reporte.tomadoPor);
  const conteos = new Map<string, number>();
  for (const reporte of tomados) for (const persona of responsablesSeguimiento(reporte)) conteos.set(persona, (conteos.get(persona) ?? 0) + 1);
  const carga = [...conteos.entries()].sort((a, b) => b[1] - a[1]);
  const maximo = Math.max(1, ...carga.map(([, cantidad]) => cantidad));
  return (
    <section className={estilos.actividadPanel}>
      <div className={estilos.panelCabeza}><div><h2>Carga del equipo</h2><p>Seguimientos abiertos tomados por cada persona.</p></div></div>
      {carga.length ? (
        <ul className={estilos.cargaLista}>
          {carga.map(([correo, cantidad]) => (
            <li key={correo}>
              <span><Avatar correo={correo} /> {nombreDePersona(correo)}</span>
              <button type="button" className={estilos.cargaBarra}
                aria-label={`Abrir los ${cantidad} casos de ${nombreDePersona(correo)}`}
                onClick={() => abrirDetalleSeguimiento(`Tomados por ${nombreDePersona(correo)}`, tomados.filter(r => responsablesSeguimiento(r).includes(correo)), tomados.length)}>
                <i style={{ width: `${(cantidad / maximo) * 100}%` }} />
              </button>
              <strong>{numero(cantidad)}</strong>
            </li>
          ))}
        </ul>
      ) : <p className={estilos.vacioPanel}>No hay reportes tomados.</p>}
    </section>
  );
}

type AccionesVista = {
  reportes: Seguimiento[];
  yo: string | null;
  admin: boolean;
  ahora: number | null;
  pendiente: string | null;
  alTomar: (reporte: Seguimiento, tomar: boolean, objetivo?: string) => void;
  alCambiarEstado: (reporte: Seguimiento, estado: EstadoSeguimiento) => void;
  alEditar: (reporte: Seguimiento) => void;
  alComentar: (reporte: Seguimiento) => void;
};

function VistaLista({ reportes, yo, ahora, pendiente, alTomar, alCambiarEstado, alEditar, alComentar }: AccionesVista) {
  const [mostrarTodos, setMostrarTodos] = useState(false);
  const filas = mostrarTodos ? reportes : reportes.slice(0, 10);
  const grupos = agruparPorResponsableSeguimiento(filas);

  return (
    <div className={estilos.listaMarco}>
      <table className={estilos.lista}>
        <thead><tr><th>Caso</th><th>Comentario</th><th>Driver</th><th>Seller</th><th>Estado</th><th>Responsable</th><th>Creado</th><th>Tiempo</th><th aria-label="Acciones" /></tr></thead>
        {grupos.map((grupo) => (
          <tbody
            key={grupo.clave}
            className={grupo.responsable ? estilos.responsableTintado : undefined}
            style={tinteDeResponsable(grupo.responsable)}
          >
            <tr className={estilos.grupoLista}>
              <th colSpan={9} scope="rowgroup"><span>{grupo.etiqueta}</span></th>
            </tr>
            {grupo.reportes.map((reporte) => {
          const etapa = etapaDe(reporte);
          const responsables = responsablesSeguimiento(reporte);
          const mio = !!yo && responsables.includes(yo.trim().toLowerCase());
          const minutos = ahora === null ? null : minutosAbierto(reporte, ahora);
          return (
            <tr key={reporte.id} className={estilos[etapa]} aria-busy={pendiente === reporte.id}>
              <td><IdPaquete id={reporte.casoId} idFlex={reporte.idFlex} referenciaExterna={reporte.referenciaExterna} /></td>
              <td className={estilos.listaComentario}>
                {reporte.comentarioActualizadoEn ? (
                  <span
                    className={estilos.listaActualizada}
                    title={`Comentario actualizado por ${nombreDePersona(reporte.comentarioActualizadoPor)} · ${cuando(reporte.comentarioActualizadoEn)}`}
                    aria-label="Comentario actualizado"
                  />
                ) : null}
                {reporte.comentario}
              </td>
              <td>{reporte.driver ?? "—"}</td>
              <td>{reporte.seller ? <NombreTienda nombre={reporte.seller} /> : "—"}</td>
              <td><span className={`${estilos.estadoPill} ${estilos[etapa]}`}><i className={estilos.punto} />{ETIQUETA_ETAPA[etapa]}</span></td>
              <td>{responsables.length ? responsables.map(nombreDePersona).join(" + ") : reporte.atendidoPor ? nombreDePersona(reporte.atendidoPor) : "Sin asignar"}</td>
              <td>{cuando(reporte.creado)}</td>
              <td>{etapa === "cerrado" ? duracion(tiempoResolucionMinutos(reporte)) : minutos === null ? "—" : compacto(minutos)}</td>
              <td><div className={estilos.listaAcciones}>
                {etapa !== "cerrado" ? <button type="button" disabled={pendiente === reporte.id || !yo || (!mio && responsables.length >= 2)} onClick={() => alTomar(reporte, !mio)}>{mio ? "Soltar" : responsables.length ? "Sumarme" : "Tomar"}</button> : null}
                <button type="button" onClick={() => alComentar(reporte)}>Comentarios</button>
                <button type="button" onClick={() => alEditar(reporte)}>Editar</button>
                <button type="button" disabled={pendiente === reporte.id} onClick={() => alCambiarEstado(reporte, etapa === "cerrado" ? "abierto" : "cerrado")}>{etapa === "cerrado" ? "Reabrir" : "Cerrar"}</button>
              </div></td>
            </tr>
          );
            })}
          </tbody>
        ))}
      </table>
      {reportes.length > 10 ? (
        <button
          type="button"
          className={estilos.mostrarTodos}
          onClick={() => setMostrarTodos((valor) => !valor)}
        >
          {mostrarTodos ? "Mostrar menos" : `Mostrar todos (${numero(reportes.length)})`}
        </button>
      ) : null}
    </div>
  );
}

function VistaTablero({ reportes, urls, yo, admin, ahora, pendiente, foco, mios, alTomar, alCambiarEstado, alEditar, alComentar }: AccionesVista & { urls: Record<string, string>; foco: string | null; mios: boolean }) {
  return (
    <div className={`${estilos.columnas} ${mios ? estilos.columnasMias : ""}`}>
      {ETAPAS.filter((etapa) => !mios || etapa !== "abierto").map((etapa) => {
        const columna = ordenarColumna(reportes.filter((reporte) => etapaDe(reporte) === etapa), etapa);
        const grupos = agruparPorResponsableSeguimiento(columna);
        return (
          <section key={etapa} className={`${estilos.columna} ${estilos[etapa]}`}>
            <h2 className={estilos.columnaCabeza}><i className={estilos.punto} />{ETIQUETA_ETAPA[etapa]}<span className={estilos.columnaConteo}>{numero(columna.length)}</span></h2>
            {columna.length ? <div className={estilos.gruposTomador}>{grupos.map((grupo) => (
              <section
                key={grupo.clave}
                className={`${estilos.grupoTomador} ${grupo.responsable ? estilos.responsableTintado : ""}`}
                style={tinteDeResponsable(grupo.responsable)}
              >
                <h3 className={estilos.grupoTomadorTitulo}><span>{grupo.etiqueta}</span></h3>
                <div className={estilos.tarjetas}>{grupo.reportes.map((reporte) => (
                  <Tarjeta key={foco === reporte.id ? `${reporte.id}:foco` : reporte.id} enfocada={foco === reporte.id} reporte={reporte} urls={urls} yo={yo} admin={admin} ahora={ahora} ocupado={pendiente === reporte.id} alTomar={(tomar, objetivo) => alTomar(reporte, tomar, objetivo)} alCambiarEstado={(estado) => alCambiarEstado(reporte, estado)} alEditar={() => alEditar(reporte)} alComentar={() => alComentar(reporte)} />
                ))}</div>
              </section>
            ))}</div> : <p className={estilos.columnaVacia}>Sin reportes</p>}
          </section>
        );
      })}
    </div>
  );
}

function Resumen({
  reportes,
  resumen,
  mios,
}: {
  reportes: Seguimiento[];
  resumen: ReturnType<typeof resumirSeguimientos>;
  mios: number | null;
}) {
  return (
    <section className={estilos.resumen} aria-label="Resumen de reportes">
      <dl className={estilos.cifras}>
        <div className={`${estilos.cifra} ${estilos.abierto}`}>
          <dt>
            <i className={estilos.punto} />
            Casos abiertos
          </dt>
          <dd>{numero(resumen.abiertos)}</dd>
          <dd className={estilos.cifraNota}>
            {numero(resumen.sinTomar)} sin tomar · {numero(resumen.tomados)}{" "}
            {resumen.tomados === 1 ? "tomado" : "tomados"}
          </dd>
        </div>
        {mios !== null ? (
          <div className={`${estilos.cifra} ${estilos.tomado}`}>
            <dt>
              <i className={estilos.punto} />
              Tomados por vos
            </dt>
            <dd>{numero(mios)}</dd>
            <dd className={estilos.cifraNota}>en curso</dd>
          </div>
        ) : null}
        <div className={`${estilos.cifra} ${estilos.cerrado}`}>
          <dt>
            <i className={estilos.punto} />
            Cerrados
          </dt>
          <dd>{numero(resumen.cerrados)}</dd>
          <dd className={estilos.cifraNota}>de {numero(resumen.total)} reportes</dd>
        </div>
        <div className={estilos.cifra}>
          <dt>Resolución promedio</dt>
          <dd>{duracion(resumen.resolucionPromedioMinutos)}</dd>
          <dd className={estilos.cifraNota}>desde la última apertura</dd>
        </div>
      </dl>
      <Proporcion
        conteos={{ abierto: resumen.sinTomar, tomado: resumen.tomados, cerrado: resumen.cerrados }}
        abrir={(etapa) => abrirDetalleSeguimiento(ETIQUETA_ETAPA[etapa], reportes.filter(r => etapaDe(r) === etapa), reportes.length)}
      />
    </section>
  );
}

/** Barra de proporción por etapa. Cada tramo lleva su conteo en el `title`. */
function Proporcion({
  conteos,
  abrir,
  className = "",
}: {
  conteos: Record<EtapaSeguimiento, number>;
  abrir: (etapa: EtapaSeguimiento) => void;
  className?: string;
}) {
  const total = ETAPAS.reduce((suma, etapa) => suma + conteos[etapa], 0);
  if (total === 0) return null;
  return (
    <div className={`${estilos.proporcion} ${className}`} aria-label="Casos por etapa">
      {ETAPAS.map((etapa) =>
        conteos[etapa] > 0 ? (
          <button
            type="button"
            key={etapa}
            onClick={() => abrir(etapa)}
            aria-label={`${ETIQUETA_ETAPA[etapa]}: ${conteos[etapa]}`}
            className={`${estilos.tramo} ${estilos[etapa]}`}
            style={{ flexGrow: conteos[etapa] }}
            title={`${ETIQUETA_ETAPA[etapa]}: ${conteos[etapa]}`}
          />
        ) : null,
      )}
    </div>
  );
}

/**
 * Lo pendiente, del más viejo al más nuevo: lo que lleva más tiempo esperando
 * va arriba. Lo cerrado, del último cierre para atrás.
 */
function ordenarColumna(reportes: Seguimiento[], etapa: EtapaSeguimiento): Seguimiento[] {
  const tiempo = (fecha: Date | null) => fecha?.getTime() ?? 0;
  return [...reportes].sort((a, b) =>
    etapa === "cerrado"
      ? tiempo(b.atendidoEn) - tiempo(a.atendidoEn)
      : tiempo(a.abiertoEn) - tiempo(b.abiertoEn),
  );
}

function Tarjeta({
  enfocada,
  reporte,
  urls,
  yo,
  admin,
  ahora,
  ocupado,
  alTomar,
  alCambiarEstado,
  alEditar,
  alComentar,
}: {
  enfocada: boolean;
  reporte: Seguimiento;
  urls: Record<string, string>;
  yo: string | null;
  admin: boolean;
  ahora: number | null;
  ocupado: boolean;
  alTomar: (tomar: boolean, objetivo?: string) => void;
  alCambiarEstado: (estado: EstadoSeguimiento) => void;
  alEditar: () => void;
  alComentar: () => void;
}) {
  const [desplegada, setDesplegada] = useState(enfocada);
  const articulo = useRef<HTMLElement>(null);
  const etapa = etapaDe(reporte);

  useEffect(() => {
    if (enfocada) articulo.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [enfocada]);
  const responsables = responsablesSeguimiento(reporte);
  const mio = Boolean(yo) && responsables.includes(yo!.trim().toLowerCase());
  const minutos = ahora === null ? null : minutosAbierto(reporte, ahora);
  const responsableVisual = etapa === "cerrado" ? reporte.atendidoPor : reporte.tomadoPor;
  const necesitaAtencion = ahora !== null && necesitaAtencionSeguimiento(reporte, ahora);

  return (
    <article
      ref={articulo}
      className={`${estilos.tarjeta} ${estilos[etapa]} ${responsableVisual ? estilos.responsableTintado : ""} ${enfocada ? estilos.enfocada : ""}`}
      style={tinteDeResponsable(responsableVisual)}
      aria-busy={ocupado}
    >
      <div className={estilos.tarjetaCabeza}>
        <IdPaquete id={reporte.casoId} idFlex={reporte.idFlex} referenciaExterna={reporte.referenciaExterna} />
        {etapa === "cerrado" ? (
          <span className={estilos.edad} title="Tiempo de resolución">
            {duracion(tiempoResolucionMinutos(reporte))}
          </span>
        ) : minutos !== null ? (
          <span
            className={`${estilos.edad} ${
              minutos >= 3 * UN_DIA ? estilos.edadVencida : minutos >= UN_DIA ? estilos.edadDemorada : ""
            }`}
            title="Tiempo abierto desde la última apertura"
          >
            {compacto(minutos)}
          </span>
        ) : null}
      </div>

      {necesitaAtencion ? <div className={estilos.avisoAtencion} role="status">
        <span className={estilos.atencionIcono} aria-hidden="true">!</span>
        <span><strong>Necesita atención</strong><small>Más de 2 días tomado sin cerrar</small></span>
      </div> : null}

      {reporte.comentarioActualizadoEn && !desplegada ? (
        <div className={estilos.avisoActualizacion} role="status">
          <span className={estilos.avisoActualizacionIcono} aria-hidden="true">✦</span>
          <span>
            <strong>Comentario actualizado</strong>
            <small>
              por {nombreDePersona(reporte.comentarioActualizadoPor)} · {cuando(reporte.comentarioActualizadoEn)}
            </small>
          </span>
        </div>
      ) : null}

      <p className={`${estilos.texto} ${desplegada ? "" : estilos.textoRecortado}`}>
        <TextoConMenciones texto={reporte.comentario} yo={yo} />
      </p>

      {reporte.driver || reporte.seller ? (
        <p className={estilos.responsables}>
          {reporte.driver ? (
            <span>
              <span className={estilos.rotulo}>Driver</span> {reporte.driver}
            </span>
          ) : null}
          {reporte.seller ? (
            <span>
              <span className={estilos.rotulo}>Seller</span> <NombreTienda nombre={reporte.seller} />
            </span>
          ) : null}
        </p>
      ) : null}

      {responsables.length && !desplegada ? <p className={estilos.coResponsables}>{responsables.map((correo) => <span key={correo}><Avatar correo={correo} />{nombreDePersona(correo)}</span>)}</p> : null}
      {reporte.ultimoComentario && !desplegada ? <button type="button" className={estilos.ultimoComentario} onClick={alComentar}><strong>{nombreDePersona(reporte.ultimoComentarioPor ?? null)} · {cuando(reporte.ultimoComentarioEn ?? null)}</strong><span>{reporte.ultimoComentario}</span></button> : null}
      {desplegada ? <Detalle reporte={reporte} urls={urls} admin={admin} alRetirar={(correo) => { if (window.confirm(`¿Retirar a ${nombreDePersona(correo)} de este caso? El otro responsable se conserva.`)) alTomar(false, correo); }} /> : null}

      <div className={estilos.pie}>
        {etapa === "cerrado" ? (
          <span className={estilos.firma}>
            {reporte.atendidoPor ? <Avatar correo={reporte.atendidoPor} /> : null}
            <span className={estilos.nombre}>
              Cerró {reporte.atendidoPor ? nombreDePersona(reporte.atendidoPor) : "—"}
            </span>
          </span>
        ) : (
          <label
            className={`${estilos.tomar} ${mio ? estilos.tomarActivo : ""}`}
            title={
              mio ? "Desmarcar para salir vos; el otro responsable permanece" : responsables.length >= 2 ? "El caso ya tiene dos responsables" : "Tomar un lugar sin quitar al responsable actual"
            }
          >
            <input
              type="checkbox"
              checked={mio}
              disabled={ocupado || !yo || (!mio && responsables.length >= 2)}
              onChange={(e) => alTomar(e.target.checked)}
            />
            {mio && yo ? <Avatar correo={yo} /> : null}
            <span className={estilos.nombre}>
              {mio ? "Tomado por vos" : responsables.length >= 2 ? "Dos responsables" : responsables.length ? "Sumarme" : "Tomar"}
            </span>
          </label>
        )}

        <div className={estilos.acciones} data-noimprimir>
          <BotonIcono etiqueta="Comentarios del caso" texto="Historial" disabled={ocupado} onClick={alComentar}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z" /><path d="M7 9h10M7 13h7" /></svg></BotonIcono>
          {reporte.archivos.length > 0 && !desplegada ? (
            <span className={estilos.clips} title="Adjuntos">
              <IconoClip />
              {reporte.archivos.length}
            </span>
          ) : null}
          <BotonIcono
            etiqueta={desplegada ? "Ocultar detalle" : "Ver detalle"}
            texto={desplegada ? "Menos" : "Detalle"}
            onClick={() => setDesplegada((valor) => !valor)}
          >
            <IconoChevron className={desplegada ? estilos.girado : ""} />
          </BotonIcono>
          <BotonIcono etiqueta="Editar reporte" texto="Editar" disabled={ocupado} onClick={alEditar}>
            <IconoLapiz />
          </BotonIcono>
          {etapa === "cerrado" ? (
            <BotonIcono
              etiqueta="Reabrir"
              texto="Reabrir"
              onClick={() => alCambiarEstado("abierto")}
              disabled={ocupado}
            >
              <IconoReabrir />
            </BotonIcono>
          ) : (
            <BotonIcono
              etiqueta="Cerrar reporte"
              texto="Cerrar caso"
              className={estilos.iconoCerrar}
              onClick={() => alCambiarEstado("cerrado")}
              disabled={ocupado}
            >
              <IconoCheck />
            </BotonIcono>
          )}
        </div>
      </div>
    </article>
  );
}

function Detalle({ reporte, urls, admin, alRetirar }: { reporte: Seguimiento; urls: Record<string, string>; admin: boolean; alRetirar: (correo: string) => void }) {
  return (
    <dl className={estilos.detalle}>
      <EventosDetalleSeguimiento reporte={reporte} admin={admin} alRetirar={alRetirar} />
      {reporte.archivos.length > 0 ? (
        <div>
          <dt>Adjuntos</dt>
          <dd className={estilos.adjuntos}>
            {reporte.archivos.map((ruta, indice) => {
              const url = urls[ruta];
              // Un adjunto que no se pudo firmar se muestra igual: que exista y
              // no abra es información, y esconderlo la pierde.
              return url ? (
                <a
                  key={ruta}
                  className={estilos.adjunto}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <IconoClip />
                  {indice + 1}
                </a>
              ) : (
                <span key={ruta} className={estilos.adjuntoRoto} title={ruta}>
                  no disponible
                </span>
              );
            })}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

/** Resalta cada `@alias`; la mención a quien mira va más marcada. */
function TextoConMenciones({ texto, yo }: { texto: string; yo: string | null }) {
  const miAlias = yo ? aliasDeCorreo(yo) : null;
  return (
    <>
      {tramosConMenciones(texto).map((tramo, indice) =>
        tramo.alias ? (
          <mark
            key={indice}
            className={`${estilos.mencion} ${tramo.alias === miAlias ? estilos.mencionMia : ""}`}
          >
            {tramo.texto}
          </mark>
        ) : (
          tramo.texto
        ),
      )}
    </>
  );
}

function Avatar({ correo }: { correo: string }) {
  return (
    <span
      className={estilos.avatar}
      style={{ background: colorDePersona(correo) }}
      title={nombreDePersona(correo)}
      aria-hidden="true"
    >
      {inicialesDePersona(correo)}
    </span>
  );
}

function BotonIcono({
  etiqueta,
  texto,
  onClick,
  disabled,
  className = "",
  children,
}: {
  etiqueta: string;
  texto?: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={`${estilos.icono} ${className}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={etiqueta}
      title={etiqueta}
    >
      {children}
      {texto ? <span>{texto}</span> : null}
    </button>
  );
}

/** «12 m», «5 h», «3 d»: en una tarjeta alcanza con el orden de magnitud. */
function compacto(minutos: number): string {
  if (minutos < 60) return `${minutos} m`;
  if (minutos < UN_DIA) return `${Math.floor(minutos / 60)} h`;
  return `${Math.floor(minutos / UN_DIA)} d`;
}

/** Fecha y hora visible en Argentina. */
function cuando(fecha: Date | null): string {
  return fechaHoraArgentina(fecha);
}

function IconoVista({ vista }: { vista: VistaSeguimiento }) {
  if (vista === "resumen") return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5V8h5.5" /></svg>
  );
  if (vista === "lista") return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M2 6.5h12M5.5 3v10" /></svg>
  );
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M6 3v10m4-10v10" /></svg>
  );
}

function IconoChevron({ className = "" }: { className?: string }) {
  return (
    <svg className={className} width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconoClip() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M10.5 5.5 6 10a2 2 0 0 0 2.8 2.8l4.7-4.7a3.5 3.5 0 0 0-5-5L3.5 8" strokeLinecap="round" />
    </svg>
  );
}

function IconoLapiz() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M11 2.5 13.5 5 6 12.5H3.5V10Z" strokeLinejoin="round" />
    </svg>
  );
}

function IconoCheck() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m3 8.5 3 3 7-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconoReabrir() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M3 8a5 5 0 1 0 1.5-3.5M3 2.5v2.5h2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
