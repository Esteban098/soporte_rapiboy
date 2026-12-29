"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { textoParaCopiarPaquetes } from "@/lib/despachar";
import { colorEstado } from "@/lib/estados";
import { CeldaTexto } from "./CeldaTexto";
import { NombreTienda } from "./ColorTiendas";
import { CobroSiniestrado } from "./CobroSiniestrado";
import { IdPaquete } from "./IdPaquete";
import { AvisoSiniestrado } from "./AvisoSiniestrado";
import type { OrigenCobro } from "@/lib/siniestrados";
import {
  guardarPreferencia,
  leerPreferencia,
  parsearColumnasOcultas,
  sinPreferencias,
  suscribirPreferencias,
} from "@/lib/preferencias";
import { useVista } from "./useVista";
import { claveFilaTabla } from "@/lib/tabla-vista";
import { EditorCaso, type Edicion } from "./EditorCaso";
import { numero, porcentaje, decimal, duracionHoras } from "@/lib/formato";
import { AsignarSoporteSeller } from "./AsignarSoporteSeller";
import { EditarUbicacionSeller } from "./EditarUbicacionSeller";
import { EditarUbicacionDriver } from "./EditarUbicacionDriver";
import { EnlaceUbicacionDirectorio } from "./EnlaceUbicacionDirectorio";
import { ChipCaso, TextoEstado } from "./Card";
import estilos from "./ui.module.css";
import tabla from "./tabla.module.css";

/**
 * Tabla ordenable y filtrable, común a todo el proyecto.
 *
 * Las filas llegan como objetos planos y las columnas describen cómo mostrar
 * cada valor. Es así, y no con funciones de render, porque las páginas son
 * Server Components y las funciones no cruzan ese límite.
 */
export type TipoColumna =
  | "texto"
  | "viaje"
  | "numero"
  | "decimal"
  | "duracion"
  | "porcentaje"
  | "estado"
  | "caso"
  | "cobrado"
  | "avisadoSiniestro"
  | "aviso"
  | "dias"
  /** Un comercio, pintado con el color de quien lo tiene asignado. */
  | "tienda"
  | "soporte"
  | "ubicacion"
  | "ubicacionDriver"
  | "ubicacionSistema";

export type Columna = {
  clave: string;
  titulo: string;
  tipo?: TipoColumna;
};

export type Fila = Record<string, string | number | boolean | null>;

export type Filtro = {
  clave: string;
  etiqueta: string;
  /** Valores ofrecidos. Si se omite, se arman con los que traigan las filas. */
  opciones?: string[];
};

type Orden = { clave: string; asc: boolean } | null;

export function Tabla({
  id,
  titulo,
  columnas,
  filas,
  filtros = [],
  ordenInicial,
  vacio = "No hay datos para mostrar.",
  limite,
  editable = false,
  soloEdicion = false,
  cobros,
  compacta = false,
  columnasIniciales,
  copiarPaquetes,
}: {
  /** Identifica la tabla para recordar qué columnas ocultó cada persona. */
  id: string;
  /** Encabezado que lleva la tabla al imprimirse. */
  titulo?: string;
  columnas: Columna[];
  filas: Fila[];
  filtros?: Filtro[];
  ordenInicial?: { clave: string; asc: boolean };
  vacio?: string;
  /** Cuántas filas mostrar de entrada. El resto se despliega a pedido. */
  limite?: number;
  /**
   * Habilita agregar paquetes y editar su información manual.
   *
   * Va como bandera y no como funciones porque esto se usa desde componentes de
   * servidor, y las funciones no cruzan esa frontera. La tabla se encarga del
   * formulario, que llama a las acciones directamente.
   *
   * Solo tiene sentido en las tablas que leen `mensual`: es la única con
   * columnas de soporte. `ayer` se rehace entera cada mañana, así que editarla
   * sería escribir en algo que se borra.
   */
  editable?: boolean;
  /** En Histórico solo se editan filas existentes: no hay altas ni bajas. */
  soloEdicion?: boolean;
  cobros?: OrigenCobro;
  /** Variante densa para directorios: conserva controles y legibilidad. */
  compacta?: boolean;
  /** Columnas visibles al abrir por primera vez; el menú conserva todas. */
  columnasIniciales?: readonly string[];
  copiarPaquetes?: "datos" | "conComentario";
}) {
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set());
  const [estadoCopia, setEstadoCopia] = useState("");
  const filasMarcadas = copiarPaquetes ? filas.filter(f => marcados.has(String(f.id))) : [];
  function alternarPaquetes(ids: string[], marcar: boolean) {
    setMarcados(previos => {
      const siguientes = new Set(previos);
      ids.forEach(id => marcar ? siguientes.add(id) : siguientes.delete(id));
      return siguientes;
    });
    setEstadoCopia("");
  }
  async function copiarSeleccion() {
    try {
      await navigator.clipboard.writeText(textoParaCopiarPaquetes(filasMarcadas, copiarPaquetes === "conComentario"));
      setEstadoCopia(`Se copiaron los datos de ${filasMarcadas.length} paquete(s).`);
    } catch {
      setEstadoCopia("No se pudo copiar al portapapeles. Revisá el permiso del navegador.");
    }
  }

  const [orden, setOrden] = useState<Orden>(ordenInicial ?? null);
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [expandida, setExpandida] = useState(false);
  /** Cuándo se mandó a imprimir. Vacío hasta que alguien lo hace. */
  const [momento, setMomento] = useState("");

  const ocultasCrudas = useSyncExternalStore(
    suscribirPreferencias,
    () => leerPreferencia(id, "columnas"),
    sinPreferencias,
  );
  const ocultas = useMemo(() => {
    if (ocultasCrudas) {
      return new Set(parsearColumnasOcultas(ocultasCrudas).filter((clave) => clave !== "__todas__"));
    }
    if (!columnasIniciales) return new Set<string>();
    const visibles = new Set(columnasIniciales);
    return new Set(columnas.filter((columna) => !visibles.has(columna.clave)).map((columna) => columna.clave));
  }, [columnas, columnasIniciales, ocultasCrudas]);

  const {
    seleccion,
    busqueda,
    setBusqueda,
    opcionesPorFiltro,
    filtradas,
    alternarValor,
    limpiarFiltro,
    limpiarTodo,
    hayFiltros,
  } = useVista({ id, filas, columnas, filtros });

  const ordenadas = useMemo(() => {
    if (!orden) return filtradas;
    const copia = [...filtradas];
    copia.sort((a, b) => {
      const x = a[orden.clave];
      const y = b[orden.clave];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      const comparacion =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "es-MX", { numeric: true });
      return orden.asc ? comparacion : -comparacion;
    });
    return copia;
  }, [filtradas, orden]);

  // Ninguna tabla larga ocupa la pantalla de entrada: el detalle se despliega a pedido.
  const limiteInicial = Math.min(limite ?? 10, 10);
  const visibles = !expandida ? ordenadas.slice(0, limiteInicial) : ordenadas;
  const columnasVisibles = columnas.filter((c) => !ocultas.has(c.clave));
  const mostrarCamposSiniestro = columnas.some(
    (columna) => columna.clave === "motivoSiniestro" || columna.clave === "comentarioSiniestro",
  );

  /**
   * Imprime esta tabla y nada más.
   *
   * Se usa la impresión del navegador en lugar de generar el PDF por código:
   * imprime el DOM tal como está, así lo que sale en el papel es exactamente lo
   * que hay en pantalla —mismos filtros, misma búsqueda, mismas columnas— sin
   * tener que reproducir esa lógica en otro lado.
   */
  function imprimir() {
    setImprimiendo(true);

    // La fecha se sella acá y no al pintar la tabla. Al pintar tenía dos
    // problemas: decía cuándo se abrió la página en vez de cuándo se imprimió
    // —una pestaña abierta desde la mañana salía con la hora del desayuno— y,
    // sobre todo, `es-MX` no se formatea igual en Node que en el navegador
    // ("2 de septiembre de 2026, 1:46 p.m." contra "…de 2026 a las 1:46 p.m."),
    // así que el servidor y el cliente renderizaban textos distintos y React
    // tiraba un error de hidratación en cada pantalla del tablero.
    setMomento(new Date().toLocaleString("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires",
      dateStyle: "long",
      timeStyle: "short",
    }) + " hs arg");

    // El papel no tiene "ver más filas": se despliegan todas antes de imprimir.
    const limitadaAntes = ordenadas.length > limiteInicial && !expandida;
    if (limitadaAntes) setExpandida(true);

    // Dos cuadros para que React pinte las filas nuevas antes de abrir el diálogo.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        window.print();
        setImprimiendo(false);
        if (limitadaAntes) setExpandida(false);
      }),
    );
  }

  function cambiarOcultas(proximo: Set<string>) {
    guardarPreferencia(id, "columnas", proximo.size === 0 && columnasIniciales ? ["__todas__"] : [...proximo]);
  }

  function alternarColumna(clave: string) {
    const proximo = new Set(ocultas);
    if (proximo.has(clave)) proximo.delete(clave);
    else proximo.add(clave);
    cambiarOcultas(proximo);
  }

  function alternarOrden(clave: string) {
    setOrden((previo) =>
      previo?.clave === clave ? { clave, asc: !previo.asc } : { clave, asc: true },
    );
  }

  const filtrosActivos = Object.entries(seleccion);

  return (
    <div data-imprimir={imprimiendo ? "si" : undefined}>
      {edicion ? (
        <EditorCaso
          edicion={edicion}
          alCerrar={() => setEdicion(null)}
          mostrarSiniestro={mostrarCamposSiniestro}
          origen={cobros}
          puedeBorrar={!soloEdicion}
        />
      ) : null}

      <div className={tabla.filtros} data-noimprimir>
        {editable && !soloEdicion ? (
          <button
            type="button"
            className={tabla.agregar}
                        onClick={() => setEdicion({ modo: "nuevo" })}
          >
            {mostrarCamposSiniestro ? "+ Agregar paquete siniestrado" : "+ Agregar paquete"}
          </button>
        ) : null}

        {copiarPaquetes && <>
          <button type="button" className={tabla.imprimir} disabled={!filasMarcadas.length} onClick={copiarSeleccion}>
            Copiar seleccionados ({filasMarcadas.length})
          </button>
          {filasMarcadas.length > 0 && <button type="button" className={tabla.limpiar}
            onClick={() => { setMarcados(new Set()); setEstadoCopia(""); }}>Limpiar selección</button>}
          <span role="status">{estadoCopia}</span>
        </>}
        <label className={tabla.filtro}>
          <span className={tabla.filtroEtiqueta}>Buscar</span>
          <input
            type="search"
            className={tabla.buscador}
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Viaje, tienda, repartidor, zona…"
          />
        </label>

        {filtros.map((filtro) => {
          const elegidos = seleccion[filtro.clave] ?? [];
          return (
            <details key={filtro.clave} className={tabla.columnas}>
              <summary className={tabla.columnasResumen}>
                {filtro.etiqueta}
                {elegidos.length > 0 ? (
                  <span className={tabla.ocultasBadge}>{elegidos.length}</span>
                ) : null}
              </summary>
              <div className={tabla.columnasPanel}>
                {opcionesPorFiltro[filtro.clave]?.map((opcion) => (
                  <label key={opcion} className={tabla.columnaOpcion}>
                    <input
                      type="checkbox"
                      checked={elegidos.includes(opcion)}
                      onChange={() => alternarValor(filtro.clave, opcion)}
                    />
                    {opcion}
                  </label>
                ))}
                {elegidos.length > 0 ? (
                  <button
                    type="button"
                    className={tabla.mostrarTodas}
                    onClick={() => limpiarFiltro(filtro.clave)}
                  >
                    Quitar filtro
                  </button>
                ) : null}
              </div>
            </details>
          );
        })}

        <details className={tabla.columnas}>
          <summary className={tabla.columnasResumen}>
            Columnas
            {ocultas.size > 0 ? <span className={tabla.ocultasBadge}>{ocultas.size}</span> : null}
          </summary>
          <div className={tabla.columnasPanel}>
            {columnas.map((columna) => (
              <label key={columna.clave} className={tabla.columnaOpcion}>
                <input
                  type="checkbox"
                  checked={!ocultas.has(columna.clave)}
                  onChange={() => alternarColumna(columna.clave)}
                />
                {columna.titulo}
              </label>
            ))}
            {ocultas.size > 0 ? (
              <button type="button" className={tabla.mostrarTodas} onClick={() => cambiarOcultas(new Set())}>
                Mostrar todas
              </button>
            ) : null}
          </div>
        </details>

        <button type="button" className={tabla.imprimir} onClick={imprimir}>
          Imprimir
        </button>

        {hayFiltros ? (
          <button type="button" className={tabla.limpiar} onClick={limpiarTodo}>
            Limpiar filtros
          </button>
        ) : null}

        <span className={tabla.conteo}>
          {numero(ordenadas.length)}
          {ordenadas.length === filas.length ? " filas" : ` de ${numero(filas.length)}`}
        </span>
      </div>

      {filtrosActivos.length > 0 ? <div className={tabla.filtrosActivos} data-noimprimir aria-label="Filtros aplicados">
        {filtrosActivos.flatMap(([clave, valores]) => valores.map((valor) => <button key={`${clave}:${valor}`} type="button" className={tabla.limpiar} onClick={() => alternarValor(clave, valor)} aria-label={`Quitar ${etiquetaDe(filtros, clave)}: ${valor}`}>{etiquetaDe(filtros, clave)}: {valor} ×</button>))}
      </div> : null}

      <div className={tabla.encabezadoImpreso}>
        <h2>{titulo ?? "Tabla"}</h2>
        <p>
          {numero(ordenadas.length)}
          {ordenadas.length === filas.length ? " filas" : ` de ${numero(filas.length)} filas`}
          {momento ? " · " : null}
          {momento}
        </p>
        {filtrosActivos.length > 0 || busqueda ? (
          <p>
            {busqueda ? `Búsqueda: "${busqueda}"` : null}
            {busqueda && filtrosActivos.length > 0 ? " · " : null}
            {filtrosActivos
              .map(([clave, valores]) => `${etiquetaDe(filtros, clave)}: ${valores.join(", ")}`)
              .join(" · ")}
          </p>
        ) : null}
      </div>

      {ordenadas.length === 0 ? (
        <p className={estilos.empty}>{vacio}</p>
      ) : (
        <div className={`${estilos.tableWrap} ${compacta ? estilos.tableWrapCompacta : ""}`}>
          <table className={`${estilos.table} ${compacta ? estilos.tableCompacta : ""}`}>
            <thead>
              <tr>
                {editable ? <th data-noimprimir aria-label="Acciones" /> : null}
                {copiarPaquetes && <th data-noimprimir>
                  <input type="checkbox" aria-label="Seleccionar todos los paquetes visibles"
                    checked={visibles.length > 0 && visibles.every(f => marcados.has(String(f.id)))}
                    onChange={e => alternarPaquetes(visibles.map(f => String(f.id)), e.target.checked)} />
                </th>}
                {columnasVisibles.map((columna) => {
                  const activa = orden?.clave === columna.clave;
                  const numerica = esNumerica(columna.tipo);
                  return (
                    <th key={columna.clave} className={numerica ? estilos.num : undefined}>
                      <button
                        type="button"
                        className={`${tabla.encabezado} ${activa ? tabla.encabezadoActivo : ""}`}
                        onClick={() => alternarOrden(columna.clave)}
                        aria-label={`Ordenar por ${columna.titulo}`}
                      >
                        {columna.titulo}
                        <span className={tabla.flecha} aria-hidden="true">
                          {activa ? (orden!.asc ? "▲" : "▼") : "↕"}
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibles.map((fila, indice) => (
                <tr key={claveFilaTabla(fila, indice)}>
                  {editable ? (
                    <td data-noimprimir className={tabla.celdaAccion}>
                      <button
                        type="button"
                        className={tabla.editar}
                        onClick={() => setEdicion(edicionDe(fila))}
                        aria-label={mostrarCamposSiniestro
                          ? `Editar el siniestro ${fila.id}`
                          : `Editar la información de tienda del paquete ${fila.id}`}
                      >
                        {mostrarCamposSiniestro ? "Editar siniestro" : "Información de tienda"}
                      </button>
                    </td>
                  ) : null}
                  {copiarPaquetes && <td data-noimprimir>
                    <input type="checkbox" aria-label={`Seleccionar paquete ${fila.id}`}
                      checked={marcados.has(String(fila.id))}
                      onChange={e => alternarPaquetes([String(fila.id)], e.target.checked)} />
                  </td>}
                  {columnasVisibles.map((columna) => (
                    <Celda
                      key={columna.clave}
                      columna={columna}
                      valor={fila[columna.clave]}
                      fila={fila}
                      cobros={cobros}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {ordenadas.length > limiteInicial ? (
        <button type="button" className={tabla.masFilas} onClick={() => setExpandida((v) => !v)} data-noimprimir>
          {expandida
            ? `Mostrar solo ${numero(limiteInicial)} filas`
            : `Ver las ${numero(ordenadas.length)} filas`}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Arma el formulario a partir de la fila que ya está en pantalla, sin volver a
 * pedirle nada a la base: son los mismos datos que se están mostrando.
 */
function edicionDe(fila: Fila): Edicion {
  const texto = (valor: unknown) => (valor == null ? "" : String(valor));
  return {
    modo: "editar",
    id: Number(fila.id),
    datos: {
      reclamoTienda: texto(fila.reclamo),
      ubicacion: texto(fila.ubicacion),
      telefono: texto(fila.telefono),
      aviso: texto(fila.aviso).toUpperCase(),
      motivoSiniestro: texto(fila.motivoSiniestro),
      comentarioSiniestro: texto(fila.comentarioSiniestro),
    },
  };
}

function etiquetaDe(filtros: Filtro[], clave: string): string {
  return filtros.find((f) => f.clave === clave)?.etiqueta ?? clave;
}

function esNumerica(tipo?: TipoColumna): boolean {
  return tipo === "numero" || tipo === "decimal" || tipo === "duracion" || tipo === "porcentaje" || tipo === "dias";
}

function Celda({
  columna,
  valor,
  fila,
  cobros,
}: {
  columna: Columna;
  valor: Fila[string];
  fila: Fila;
  cobros?: OrigenCobro;
}) {
  // Sin recortes: cada celda muestra su contenido completo y la tabla scrollea
  // en horizontal si no entra.
  const clase = esNumerica(columna.tipo) ? estilos.num : undefined;

  if (columna.tipo === "soporte") {
    return (
      <td className={clase}>
        <AsignarSoporteSeller
          id={Number(fila.id)}
          valor={valor === "CANDE" || valor === "ESTEBAN" ? valor : null}
        />
      </td>
    );
  }

  if (columna.tipo === "ubicacion") {
    return (
      <td className={clase}>
        <EditarUbicacionSeller
          id={Number(fila.id)}
          ubicacion={String(fila.ubicacionManual ?? "")}
          latitud={fila.latitudManual == null ? null : Number(fila.latitudManual)}
          longitud={fila.longitudManual == null ? null : Number(fila.longitudManual)}
        />
      </td>
    );
  }

  if (columna.tipo === "ubicacionDriver") {
    return <td className={clase}><EditarUbicacionDriver id={Number(fila.id)} ubicacion={String(fila.ubicacionManual ?? "")} latitud={fila.latitudManual == null ? null : Number(fila.latitudManual)} longitud={fila.longitudManual == null ? null : Number(fila.longitudManual)} /></td>;
  }

  if (columna.tipo === "ubicacionSistema") {
    return <td className={clase}>{valor ? <EnlaceUbicacionDirectorio tipo={fila.entidadMapa === "driver" ? "driver" : "seller"} id={Number(fila.id)} origen="sistema" texto={String(valor)} /> : "—"}</td>;
  }

  if (valor == null || valor === "") {
    return (
      <td className={clase}>
        —
      </td>
    );
  }

  switch (columna.tipo) {
    case "cobrado":
      return (
        <td>
          {cobros && typeof valor === "boolean" ? (
            <CobroSiniestrado id={Number(fila.id)} cobrado={valor} origen={cobros} />
          ) : valor === true ? "Sí" : valor === false ? "No" : "—"}
        </td>
      );
    case "avisadoSiniestro":
      return (
        <td>
          {cobros && typeof valor === "boolean" ? (
            <AvisoSiniestrado
              id={Number(fila.id)}
              avisado={valor}
              cobrado={fila.cobrado === true}
              origen={cobros}
            />
          ) : valor === true ? "Sí" : valor === false ? "No" : "—"}
        </td>
      );
    case "viaje":
      return (
        <td className={clase}>
          <IdPaquete id={String(valor)} idFlex={String(fila.idFlex ?? "")} referenciaExterna={String(fila.referenciaExterna ?? "")} />
        </td>
      );
    case "estado": {
      const texto = <TextoEstado estado={String(valor)} color={colorEstado(String(valor))} />;
      // La foto la trae la fila, no la columna: las tablas de agregados no
      // tienen un viaje detrás, así que ahí el estado queda como texto.
      const foto = typeof fila.foto === "string" ? fila.foto : "";
      return (
        <td className={clase}>
          {foto ? (
            <a
              className={tabla.enlaceFoto}
              href={foto}
              target="_blank"
              rel="noopener noreferrer"
              title={`Ver la foto de la entrega del viaje ${fila.id}`}
            >
              {texto}
            </a>
          ) : (
            texto
          )}
        </td>
      );
    }
    case "caso":
      return (
        <td className={clase}>
          <ChipCaso cerrado={valor === "Cerrado"} />
        </td>
      );
    case "aviso": {
      const avisado = String(valor).toUpperCase() === "AVISADO";
      const etiqueta = avisado ? "Avisado al repartidor" : "Sin avisar al repartidor";
      return (
        <td className={clase}>
          <span
            className={`${tabla.aviso} ${avisado ? tabla.avisoOk : tabla.avisoPendiente}`}
            title={etiqueta}
          >
            <IconoCelular />
            <span className={tabla.soloLectores}>{etiqueta}</span>
          </span>
        </td>
      );
    }
    case "dias": {
      const dias = Number(valor);
      const tono =
        dias > 2 ? estilos.textoCritico : dias > 1 ? estilos.textoAlerta : estilos.textoBueno;
      return (
        <td className={clase}>
          <span className={tono}>
            {dias}d
          </span>
        </td>
      );
    }
    case "tienda":
      return (
        <td className={clase}>
          <NombreTienda nombre={String(valor)}>
            <CeldaTexto valor={String(valor)} />
          </NombreTienda>
        </td>
      );
    case "numero":
      return (
        <td className={clase}>
          {numero(Number(valor))}
        </td>
      );
    case "decimal":
      return (
        <td className={clase}>
          {decimal(Number(valor))}
        </td>
      );
    case "duracion":
      return <td className={clase}>{duracionHoras(Number(valor))}</td>;
    case "porcentaje":
      return (
        <td className={clase}>
          {porcentaje(Number(valor))}
        </td>
      );
    default:
      return (
        <td className={clase}>
          <CeldaTexto valor={String(valor)} />
        </td>
      );
  }
}

/**
 * Celular para la columna de aviso. El color dice el estado y el `title` más el
 * texto para lectores de pantalla lo dicen con palabras: el color solo no puede
 * ser el único portador del dato.
 */
function IconoCelular() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <rect
        x="4.25"
        y="1.75"
        width="7.5"
        height="12.5"
        rx="1.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <line
        x1="6.9"
        y1="12.1"
        x2="9.1"
        y2="12.1"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
