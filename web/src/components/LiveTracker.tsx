"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  colorDeDriver,
  demorasPorZona,
  agruparEntregasPorHora,
  enlaceAlOperador,
  estadoDemoraDriver,
  estadoOperativoIgual,
  paquetesCerradosConEstadoMeliDistinto,
  estadosDelSistemaSinCategoria,
  normalizarBusqueda,
  paqueteCoincideConBusqueda,
  paqueteUnicoDeBusqueda,
  porcentajeEntregado,
  type Sincronizacion,
  type EstadoDemora,
  type Ventana,
} from "@/lib/tracker";
import type {
  DatosDelTracker,
  DriverDelTracker,
  EstadisticasCerradasDelTracker,
  PaqueteDelTracker,
  PaqueteEstadisticaCerrada,
} from "@/lib/tracker-datos";
import { etiquetaPaquete, MapaTracker } from "./MapaTracker";
import { IdPaquete } from "./IdPaquete";
import { ControlLluvia, useLluvia } from "./Lluvia";
import { AtribucionTomTom, ControlesTomTom, useCiclo } from "./Trafico";
import { REFRESCO_TRAFICO_MS } from "@/lib/trafico";
import { NombreTienda } from "./ColorTiendas";
import { abrirDetalle } from "@/lib/detalle";
import type { Columna } from "./Tabla";
import { Pista } from "./charts/Tooltip";
import { Kpi } from "./Card";
import { caminos, proyectar } from "@/lib/cobertura";
import { horaArgentina } from "@/lib/formato";
import estilos from "./live-tracker.module.css";

/**
 * La pantalla del live tracker: panel de repartidores a la izquierda, mapa a la
 * derecha.
 *
 * Todo el estado de trabajo —la selección, el buscador, el filtro, el encuadre—
 * vive acá adentro y no en la URL ni en el servidor. Es lo que hace que
 * actualizar no lo pierda: el botón trae datos nuevos por `fetch` y
 * reemplaza solamente `datos`, así que el resto de la pantalla ni se entera.
 *
 * Arranca sin nadie seleccionado a propósito. Con veinte repartidores y sus
 * paradas encima, el mapa completo no dice nada; la pantalla es útil desde que
 * alguien elige a quién quiere mirar.
 */

type Sync = "posiciones" | "paquetes";
type SyncEnCurso = Sync | "ambos";

type Aviso = { tono: "ok" | "error"; texto: string };
type ResultadoSync = { ok: boolean; texto: string; enCurso: boolean };
type OrdenLista = "porcentaje" | "total" | "entregados" | "actualizacion" | "demora";
type DireccionOrden = "desc" | "asc";
type PestanaTracker = "mapa" | "estadisticas";

export function LiveTracker({
  inicial,
  estadisticas,
  ventana,
  hayFlujoPosiciones,
  hayFlujoPaquetes,
  claveTomTom,
  children,
}: {
  inicial: DatosDelTracker;
  estadisticas?: EstadisticasCerradasDelTracker;
  ventana: Ventana;
  hayFlujoPosiciones: boolean;
  hayFlujoPaquetes: boolean;
  /** Sin clave no se ofrecen las capas de calles y tráfico. */
  claveTomTom: string | null;
  /** Los polígonos de cobertura, dibujados en el servidor. */
  children: React.ReactNode;
}) {
  const [datos, setDatos] = useState(inicial);
  const [seleccion, setSeleccion] = useState<number[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [orden, setOrden] = useState<OrdenLista>("porcentaje");
  const [direccionOrden, setDireccionOrden] = useState<DireccionOrden>("desc");
  const [mostrarInactivos, setMostrarInactivos] = useState(false);
  const [pestana, setPestana] = useState<PestanaTracker>("mapa");

  /*
   * La ruta propuesta arranca apagada, y no es una preferencia de estilo.
   *
   * El orden que manda es el del sistema —el que el repartidor tiene en su
   * app— y la propuesta es un cálculo de este tablero. Encendida por defecto,
   * alguien la leería como la ruta asignada y le diría a un repartidor que va
   * en el orden equivocado. Prendida a mano, se sabe lo que se está mirando.
   */
  const [mostrarPropuesta, setMostrarPropuesta] = useState(false);
  const lluvia = useLluvia(ventana);

  /*
   * Calles y tráfico arrancan apagados, como la lluvia, y por lo mismo: cada
   * capa prendida le pide imágenes a TomTom -que cobra por tesela y ve qué zona
   * se está mirando-, y la pantalla tiene que servir sin pedirle nada a nadie.
   */
  const [verCalles, setVerCalles] = useState(false);
  const [verTrafico, setVerTrafico] = useState(false);
  const cicloTrafico = useCiclo(verTrafico, REFRESCO_TRAFICO_MS);
  const [paqueteActivo, setPaqueteActivo] = useState<number | null>(null);
  const [paqueteBuscado, setPaqueteBuscado] = useState<number | null>(null);
  const [poligonoActivo, setPoligonoActivo] = useState<{ nombre: string; zona: string } | null>(null);
  const [corriendo, setCorriendo] = useState<SyncEnCurso | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [paquetesEnCurso, setPaquetesEnCurso] = useState(false);
  const [ahora, setAhora] = useState(() => Date.now());
  const [recordatorios, setRecordatorios] = useState<Record<number, number>>({});

  /*
   * El candado del doble clic.
   *
   * `corriendo` deshabilita el botón, pero el estado de React se aplica en
   * el siguiente render: dos clics muy seguidos entran los dos antes de que el
   * botón se apague. La ref cambia en el acto y corta el segundo.
   */
  const enVuelo = useRef(false);

  const demoras = useMemo(
    () =>
      new Map(
        datos.drivers.map((driver) => [
          driver.id,
          estadoDemoraDriver(driver, new Date(ahora)),
        ]),
      ),
    [datos.drivers, ahora],
  );

  const filtrados = useMemo(() => {
    const texto = normalizarBusqueda(busqueda);
    const coinciden = texto
      ? datos.drivers.filter(
          (d) =>
            normalizarBusqueda(d.nombre).includes(texto) ||
            String(d.id).includes(texto) ||
            d.paquetes.some((p) => paqueteCoincideConBusqueda(p, texto)),
        )
      : datos.drivers;
    return [...coinciden].sort((a, b) =>
      compararDrivers(a, b, orden, direccionOrden, ahora),
    );
  }, [datos.drivers, busqueda, orden, direccionOrden, ahora]);

  const elegidos = useMemo(
    () =>
      datos.drivers
        .filter((d) => seleccion.includes(d.id))
        .sort((a, b) => compararDrivers(a, b, orden, direccionOrden, ahora)),
    [datos.drivers, seleccion, orden, direccionOrden, ahora],
  );

  const demoraParaNotificar = useMemo(
    () =>
      datos.drivers
        .map((driver) => ({ driver, estado: demoras.get(driver.id) }))
        .filter(
          (item): item is { driver: DriverDelTracker; estado: EstadoDemora } =>
            item.estado?.notificar === true && (recordatorios[item.driver.id] ?? 0) <= ahora,
        )
        .sort(
          (a, b) =>
            b.estado.minutosSinMovimiento - a.estado.minutosSinMovimiento ||
            a.driver.nombre.localeCompare(b.driver.nombre, "es"),
        )[0] ?? null,
    [datos.drivers, demoras, recordatorios, ahora],
  );

  const paqueteSeleccionado = useMemo(
    () =>
      paqueteActivo == null
        ? null
        : datos.drivers
            .flatMap((driver) => driver.paquetes.map((paquete) => ({ paquete, driver })))
            .find(({ paquete }) => paquete.id_viaje === paqueteActivo) ?? null,
    [datos.drivers, paqueteActivo],
  );

  const paqueteEnMapa = paqueteActivo ?? paqueteBuscado;

  const seleccionarPaquete = useCallback((id: number | null) => {
    setPaqueteBuscado(null);
    setPaqueteActivo(id);
  }, []);

  const horas = useMemo(
    () => agruparEntregasPorHora((elegidos.length > 0 ? elegidos : datos.drivers).flatMap((d) => d.paquetes.map(p => ({ ...p, nombre_motoboy: d.nombre })))),
    [datos.drivers, elegidos],
  );

  const releer = useCallback(async () => {
    const respuesta = await fetch("/api/live-tracker/datos", { cache: "no-store" });
    const cuerpo = await respuesta.json().catch(() => null);
    if (!respuesta.ok || !cuerpo?.ok) {
      throw new Error(cuerpo?.error ?? "No se pudo releer la jornada.");
    }
    /*
     * Se reemplazan los datos y nada más. La selección se conserva por id, así
     * que un repartidor que dejó de operar desaparece de la lista pero no
     * arrastra a los demás; y si vuelve, vuelve seleccionado.
     */
    const nuevos = cuerpo.datos as DatosDelTracker;
    setDatos(nuevos);
    return nuevos;
  }, []);

  // La pantalla abierta envejece con el reloj y relee la base cada diez
  // minutos. n8n actualiza la foto cada treinta; este pulso hace que la alerta
  // aparezca sin exigir una recarga manual y que un recordatorio vuelva a hora.
  useEffect(() => {
    const reloj = window.setInterval(() => setAhora(Date.now()), 60_000);
    return () => window.clearInterval(reloj);
  }, []);

  useEffect(() => {
    const refresco = window.setInterval(() => {
      releer()
        .then(() => setAhora(Date.now()))
        .catch(() => {});
    }, 10 * 60_000);
    return () => window.clearInterval(refresco);
  }, [releer]);

  // Un 504 del proxy no corta necesariamente el worker de n8n. Mientras la
  // bitácora diga `running`, se relee cada quince segundos y se avisa solo al
  // terminar o al fallar realmente, sin pedirle al operador que recargue.
  useEffect(() => {
    if (!paquetesEnCurso) return;
    let vigente = true;
    const comprobar = async () => {
      try {
        const nuevos = await releer();
        if (!vigente) return;
        const sync = nuevos.sincronizaciones.paquetes;
        if (sync?.estado === "running") return;
        setPaquetesEnCurso(false);
        setAhora(Date.now());
        setAviso({
          tono: sync?.estado === "failed" ? "error" : "ok",
          texto: sync?.estado === "failed"
            ? `Paquetes: la sincronización terminó con un error${sync.mensaje_error ? ". Revisá el detalle en n8n." : "."}`
            : "Paquetes: actualización terminada. La ruta ya muestra los datos nuevos.",
        });
      } catch {
        // El siguiente pulso reintenta; la última foto válida se conserva.
      }
    };
    void comprobar();
    const intervalo = window.setInterval(() => void comprobar(), 15_000);
    return () => { vigente = false; window.clearInterval(intervalo); };
  }, [paquetesEnCurso, releer]);

  /*
   * Un solo botón inicia las dos sincronizaciones al mismo tiempo.
   *
   * La consulta de paquetes puede tardar varios minutos. Si esperáramos su
   * respuesta antes de pedir posiciones, un timeout o una navegación del
   * usuario impediría que la segunda llamada siquiera empezara. Los flujos son
   * independientes y la consulta de posiciones obtiene los drivers desde las
   * reservas del día, por lo que pueden correr en paralelo con locks separados.
   * Si uno falla, el otro sigue y la jornada se relee con lo que haya quedado.
   */
  async function actualizar() {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setAviso(null);

    const partes: string[] = [];
    let fallo = false;
    let paquetesPendientes = false;

    try {
      setCorriendo("ambos");
      const resultados = await Promise.all(
        (["paquetes", "posiciones"] as const).map(async (cual) => ({
          cual,
          resultado: await sincronizar(cual),
        })),
      );
      for (const { cual, resultado } of resultados) {
        if (!resultado.ok) fallo = true;
        if (resultado.enCurso && cual === "paquetes") paquetesPendientes = true;
        partes.push(resultado.texto);
      }

      setCorriendo(null);
      await releer().catch(() => {
        fallo = true;
        partes.push("No se pudo releer la jornada.");
      });
      setAviso({ tono: fallo ? "error" : "ok", texto: partes.join(" ") });
      if (paquetesPendientes) setPaquetesEnCurso(true);
    } finally {
      enVuelo.current = false;
      setCorriendo(null);
    }
  }

  return (
    <div className={estilos.pantalla}>
      {demoraParaNotificar ? (
        <AlertaDemora
          key={demoraParaNotificar.driver.id}
          driver={demoraParaNotificar.driver}
          estado={demoraParaNotificar.estado}
          puedeRegistrar={!datos.tablasFaltantes.includes("tracker_demoras")}
          onRecordar={() =>
            setRecordatorios((actuales) => ({
              ...actuales,
              [demoraParaNotificar.driver.id]: Date.now() + 10 * 60_000,
            }))
          }
          onGuardado={async () => {
            await releer();
            setAhora(Date.now());
          }}
        />
      ) : null}

      <aside className={estilos.panel} aria-label="Repartidores del día">
        <div className={estilos.panelBarra}>
          <input
            className={estilos.buscador}
            value={busqueda}
            onChange={(e) => {
              const valor = e.target.value;
              setBusqueda(valor);
              setPaqueteBuscado(null);

              const texto = normalizarBusqueda(valor);
              const coincideConDriver = datos.drivers.some(
                (driver) =>
                  normalizarBusqueda(driver.nombre).includes(texto) ||
                  String(driver.id).includes(texto),
              );
              if (!texto || coincideConDriver) return;

              const encontrado = paqueteUnicoDeBusqueda(datos.drivers, valor);
              setPaqueteBuscado(encontrado?.paquete.id_viaje ?? null);
              if (!encontrado) return;
              setSeleccion([encontrado.driver.id]);
              setPaqueteActivo(null);
              setPoligonoActivo(null);
            }}
            placeholder="Buscar repartidor, dirección o ID de viaje"
            aria-label="Buscar por repartidor, dirección o ID de viaje"
            type="search"
          />
        </div>

        <label className={estilos.ordenLista}>
          <span>Ordenar repartidores por</span>
          <span className={estilos.ordenControl}>
            <select value={orden} onChange={(e) => setOrden(e.target.value as OrdenLista)}>
              <option value="porcentaje">% entregado</option>
              <option value="total">Paquetes totales</option>
              <option value="entregados">Paquetes entregados</option>
              <option value="actualizacion">Última actualización</option>
              <option value="demora">Demorados sin movimiento</option>
            </select>
            <button
              type="button"
              className={estilos.direccionOrden}
              onClick={() => setDireccionOrden((actual) => (actual === "desc" ? "asc" : "desc"))}
              aria-label={direccionOrden === "desc" ? "Orden descendente: mayor a menor" : "Orden ascendente: menor a mayor"}
              title={direccionOrden === "desc" ? "Mayor a menor" : "Menor a mayor"}
            >
              {direccionOrden === "desc" ? "↓" : "↑"}
            </button>
          </span>
        </label>

        <div className={estilos.acciones}>
          <button
            type="button"
            className={estilos.sync}
            onClick={actualizar}
            disabled={corriendo !== null}
            title={tituloActualizar(hayFlujoPaquetes, hayFlujoPosiciones)}
          >
            {corriendo ? "Actualizando paquetes y posiciones…" : "Actualizar"}
          </button>
        </div>

        <div className={estilos.sincronizaciones}>
          <Marca titulo="Posiciones" sync={datos.sincronizaciones.drivers} />
          <Marca titulo="Paquetes" sync={datos.sincronizaciones.paquetes} />
        </div>

        {datos.pendientesAnteriores ? (
          <p className={estilos.aviso} role="status">
            Hasta las 15:00 de México se conserva la ruta del {datos.dia}. Las entregas cambian
            a verde sin salir del total; las posiciones son las últimas disponibles de los repartidores.
          </p>
        ) : null}

        {aviso ? (
          <p
            className={`${estilos.aviso} ${aviso.tono === "error" ? estilos.avisoError : ""}`}
            role={aviso.tono === "error" ? "alert" : "status"}
          >
            {aviso.texto}
          </p>
        ) : null}

        {datos.tablasFaltantes.includes("drivers_activos") ? (
          /*
           * Decir qué falta y qué correr, en vez de dejar la pantalla a medias
           * sin explicación. Sin esto, un mapa sin domicilios se lee como «no
           * hay domicilios cargados» y no como «falta la migración».
           */
          <p className={estilos.aviso} role="status">
            Falta correr <code>supabase/migracion-25-drivers-activos.sql</code>: no existe{" "}
            drivers_activos. El mapa funciona igual, pero sin los domicilios de los
            repartidores.
          </p>
        ) : null}

        {datos.tablasFaltantes.includes("tracker_demoras") ? (
          <p className={`${estilos.aviso} ${estilos.avisoError}`} role="status">
            Falta correr <code>supabase/migracion-10-tracker-demoras.sql</code>. Las alertas se
            muestran, pero no se puede registrar el motivo hasta instalarla.
          </p>
        ) : null}

        <ul className={estilos.lista}>
          {filtrados.length === 0 ? (
            <li className={estilos.vacio}>
              {datos.drivers.length === 0
                ? "No hay repartidores con una ruta activa para hoy. Probá «Actualizar»."
                : "Ningún repartidor coincide con la búsqueda."}
            </li>
          ) : (
            filtrados.map((driver) => (
              <FilaDriver
                key={driver.id}
                driver={driver}
                elegido={seleccion.includes(driver.id)}
                demora={demoras.get(driver.id)?.demorado === true}
                onAlternar={() =>
                  setSeleccion((antes) =>
                    antes.includes(driver.id)
                      ? antes.filter((id) => id !== driver.id)
                      : [...antes, driver.id],
                  )
                }
              />
            ))
          )}
        </ul>

        {datos.huerfanos.length > 0 ? (
          <p className={estilos.huerfanos}>
            {datos.huerfanos.length} paquete{datos.huerfanos.length === 1 ? "" : "s"} de hoy sin
            repartidor asignado. No se dibujan en el mapa porque no hay a qué ruta atarlos.
          </p>
        ) : null}
      </aside>

      <div className={estilos.derecha}>
        <div className={estilos.pestanas} role="tablist" aria-label="Vista del tracker">
          <button type="button" role="tab" aria-selected={pestana === "mapa"} className={pestana === "mapa" ? estilos.pestanaActiva : estilos.pestana} onClick={() => setPestana("mapa")}>Mapa en vivo</button>
          <button type="button" role="tab" aria-selected={pestana === "estadisticas"} className={pestana === "estadisticas" ? estilos.pestanaActiva : estilos.pestana} onClick={() => setPestana("estadisticas")}>Estadísticas</button>
        </div>
        {pestana === "estadisticas" ? (
          <EstadisticasTracker
            estadisticas={estadisticas?.paquetes.length ? estadisticas : estadisticasProvisorias(datos)}
            ventana={ventana}
            fotoCerrada={Boolean(estadisticas?.paquetes.length)}
          />
        ) : null}
        {pestana === "mapa" ? <>
        {/*
          Las casillas van arriba del mapa y no en el panel: dicen qué se ve en
          el mapa, y el panel queda para elegir a quién mirar.
        */}
        <div className={estilos.barraMapa}>
          {/* Las etiquetas son cortas porque la barra está pegada al mapa: «ver… sobre
              el mapa» se entendía en el panel y acá sobra. El grupo con nombre le
              devuelve ese contexto a quien usa lector de pantalla. */}
          <div className={estilos.barraMapaCasillas} role="group" aria-label="Capas del mapa">
            <label className={estilos.filtro}>
              <input
                type="checkbox"
                checked={mostrarInactivos}
                onChange={(e) => setMostrarInactivos(e.target.checked)}
              />
              Cancelados y retirados
            </label>

            <label className={estilos.filtro}>
              <input
                type="checkbox"
                checked={mostrarPropuesta}
                onChange={(e) => setMostrarPropuesta(e.target.checked)}
              />
              Ruta por cercanía
            </label>

            <label className={estilos.filtro}>
              <input
                type="checkbox"
                checked={lluvia.activa}
                onChange={(e) => lluvia.prender(e.target.checked)}
              />
              Lluvia
            </label>

            {claveTomTom ? (
              <ControlesTomTom
                calles={verCalles}
                trafico={verTrafico}
                onCalles={setVerCalles}
                onTrafico={setVerTrafico}
              />
            ) : null}
          </div>

          {lluvia.activa || (claveTomTom && (verCalles || verTrafico)) ? (
            <div className={estilos.barraMapaDetalle}>
              {lluvia.activa ? <ControlLluvia estado={lluvia} /> : null}
              {claveTomTom && (verCalles || verTrafico) ? (
                <AtribucionTomTom trafico={verTrafico} />
              ) : null}
            </div>
          ) : null}
        </div>

        <MapaTracker
          ventana={ventana}
          drivers={datos.drivers}
          seleccionados={seleccion}
          mostrarInactivos={mostrarInactivos}
          mostrarPropuesta={mostrarPropuesta}
          lluvia={lluvia}
          tomtom={
            claveTomTom && (verCalles || verTrafico)
              ? { clave: claveTomTom, calles: verCalles, trafico: verTrafico, ciclo: cicloTrafico }
              : null
          }
          paqueteActivo={paqueteEnMapa}
          onPaquete={seleccionarPaquete}
          onPoligono={(poligono) => {
            setPaqueteActivo(null);
            setPaqueteBuscado(null);
            setPoligonoActivo(poligono);
          }}
        >
          {children}
        </MapaTracker>

        <RutasConEstadosDistintos
          drivers={datos.drivers}
          paqueteActivo={paqueteEnMapa}
          onPaquete={seleccionarPaquete}
        />

        <EntregasPorHora horas={horas} acotado={elegidos.length > 0} />

        {elegidos.length > 0 ? (
          <div className={estilos.detalles}>
            {elegidos.map((driver) => (
              <DetalleDriver
                key={driver.id}
                driver={driver}
                mostrarInactivos={mostrarInactivos}
                mostrarPropuesta={mostrarPropuesta}
                paqueteActivo={paqueteEnMapa}
                onPaquete={seleccionarPaquete}
              />
            ))}
          </div>
        ) : null}
        </> : null}
      </div>

      {paqueteSeleccionado ? (
        <DetallePaqueteModal
          key={paqueteSeleccionado.paquete.id_viaje}
          paquete={paqueteSeleccionado.paquete}
          driver={paqueteSeleccionado.driver}
          onCerrar={() => setPaqueteActivo(null)}
        />
      ) : null}

      {poligonoActivo ? (
        <DetallePoligono poligono={poligonoActivo} onCerrar={() => setPoligonoActivo(null)} />
      ) : null}
    </div>
  );
}

function FilaDriver({
  driver,
  elegido,
  demora,
  onAlternar,
}: {
  driver: DriverDelTracker;
  elegido: boolean;
  demora: boolean;
  onAlternar: () => void;
}) {
  const color = colorDeDriver(driver.id);
  const { resumen } = driver;

  return (
    <li>
      <label
        className={`${estilos.fila} ${elegido ? estilos.filaElegida : ""} ${demora ? estilos.filaDemorada : ""}`}
      >
        <input type="checkbox" checked={elegido} onChange={onAlternar} />
        <span className={estilos.chip} style={{ background: color }} aria-hidden="true" />
        <span className={estilos.filaTexto}>
          <span className={estilos.filaNombre}>{driver.nombre}</span>
          <span className={estilos.filaDato}>
            #{driver.id} · {resumen.enRuta} paq. ·{" "}
            {porcentajeEntregado(resumen) == null
              ? "sin ruta"
              : `${Math.round(porcentajeEntregado(resumen) as number)}% entregado`}
          </span>
        </span>
        <span
          className={`${estilos.pastilla} ${estilos[`pos${driver.estadoPosicion}`] ?? ""}`}
          title={`Última posición: ${textoAntiguedad(driver)}`}
        >
          {textoCorto(driver)}
        </span>
      </label>
    </li>
  );
}

function compararDrivers(
  a: DriverDelTracker,
  b: DriverDelTracker,
  orden: OrdenLista,
  direccion: DireccionOrden,
  ahora: number,
): number {
  let diferencia = 0;
  if (orden === "porcentaje") {
    diferencia = (porcentajeEntregado(b.resumen) ?? -1) - (porcentajeEntregado(a.resumen) ?? -1);
  } else if (orden === "total") {
    diferencia = b.resumen.enRuta - a.resumen.enRuta;
  } else if (orden === "entregados") {
    diferencia = b.resumen.entregados - a.resumen.entregados;
  } else if (orden === "demora") {
    const demoraA = estadoDemoraDriver(a, new Date(ahora));
    const demoraB = estadoDemoraDriver(b, new Date(ahora));
    diferencia =
      Number(demoraB.demorado) - Number(demoraA.demorado) ||
      demoraB.minutosSinMovimiento - demoraA.minutosSinMovimiento;
  } else {
    diferencia = fechaNumero(b.fechaPosicion) - fechaNumero(a.fechaPosicion);
  }
  return (direccion === "desc" ? diferencia : -diferencia) || a.nombre.localeCompare(b.nombre, "es");
}

function fechaNumero(fecha: string | null): number {
  if (!fecha) return -1;
  const numero = new Date(fecha).getTime();
  return Number.isFinite(numero) ? numero : -1;
}

function duracion(segundos: number): string {
  const total = Math.max(0, Math.round(segundos));
  const horas = Math.floor(total / 3600);
  const minutos = Math.floor((total % 3600) / 60);
  const segundosRestantes = total % 60;
  return `${horas} h ${String(minutos).padStart(2, "0")} m ${String(segundosRestantes).padStart(2, "0")} s`;
}

function estadisticasProvisorias(datos: DatosDelTracker): EstadisticasCerradasDelTracker {
  return {
    dia: datos.dia,
    paquetes: datos.drivers.flatMap((driver) => driver.paquetes.map((paquete) => ({
      fecha_ruta: datos.dia,
      id_viaje: paquete.id_viaje,
      id_motoboy: driver.id,
      nombre_motoboy: driver.nombre,
      clasificacion: paquete.clasificacion,
      activo_en_ruta: paquete.activo_en_ruta,
      poligono: paquete.poligono,
      latitud_destino: paquete.latitud_destino,
      longitud_destino: paquete.longitud_destino,
      fecha_programado: paquete.fecha_programado,
      fecha_visita: paquete.fecha_visita,
      fecha_cambio_estado: paquete.fecha_cambio_estado,
      congelado_en: paquete.sincronizado_en,
    }))),
  };
}

function EstadisticasTracker({
  estadisticas,
  ventana,
  fotoCerrada,
}: {
  estadisticas: EstadisticasCerradasDelTracker;
  ventana: Ventana;
  fotoCerrada: boolean;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [ordenColumna, setOrdenColumna] = useState("entregas");
  const [ascendente, setAscendente] = useState(false);
  const [ordenZona, setOrdenZona] = useState("promedio");
  const [ascendenteZona, setAscendenteZona] = useState(false);
  const [mostrarTodo, setMostrarTodo] = useState(false);
  const paquetes = estadisticas.paquetes;
  const entregados = paquetes.filter((p) => p.clasificacion === "VISITADO_ENTREGADO");
  const paquetesPorDriver = new Map<number, { id: number; nombre: string; paquetes: PaqueteEstadisticaCerrada[] }>();
  for (const paquete of paquetes) {
    const driver = paquetesPorDriver.get(paquete.id_motoboy) ?? {
      id: paquete.id_motoboy,
      nombre: paquete.nombre_motoboy,
      paquetes: [],
    };
    driver.paquetes.push(paquete);
    paquetesPorDriver.set(paquete.id_motoboy, driver);
  }
  const porDriver = [...paquetesPorDriver.values()]
    .map((driver) => {
      const entregas = driver.paquetes.filter((p) => p.clasificacion === "VISITADO_ENTREGADO");
      const visitas = driver.paquetes.filter(
        (p) => p.clasificacion === "VISITADO_ENTREGADO" || p.clasificacion === "VISITADO_NO_ENTREGADO",
      );
      const horas = new Set(
        entregas.map((p) => (p.fecha_visita ?? p.fecha_cambio_estado)?.slice(0, 13)).filter(Boolean),
      ).size;
      // El inicio y el fin de ruta se basan en la primera y última visita,
      // tanto si terminó entregada como si quedó no entregada.
      const marcas = visitas.map((p) => Date.parse(p.fecha_visita ?? p.fecha_cambio_estado ?? "")).filter(Number.isFinite);
      const inicio = marcas.length ? Math.min(...marcas) : null;
      const fin = marcas.length ? Math.max(...marcas) : null;
      const total = driver.paquetes.filter((p) => p.activo_en_ruta).length;
      return { driver, entregas: entregas.length, total, porcentaje: total ? (entregas.length / total) * 100 : 0, porHora: horas ? entregas.length / horas : 0, inicio, fin };
    })
    .filter((fila) => normalizarBusqueda(fila.driver.nombre).includes(normalizarBusqueda(busqueda)));
  porDriver.sort((a, b) => {
    const diferencia = ordenColumna === "driver" ? a.driver.nombre.localeCompare(b.driver.nombre, "es-MX") : ordenColumna === "inicio" ? (a.inicio ?? Infinity) - (b.inicio ?? Infinity) : ordenColumna === "fin" ? (a.fin ?? Infinity) - (b.fin ?? Infinity) : ordenColumna === "porHora" ? b.porHora - a.porHora : ordenColumna === "porcentaje" ? b.porcentaje - a.porcentaje : ordenColumna === "total" ? b.total - a.total : b.entregas - a.entregas;
    return (ascendente ? -1 : 1) * (diferencia || a.driver.nombre.localeCompare(b.driver.nombre, "es"));
  });

  const zonasOrdenadas = demorasPorZona(entregados)
    .filter((fila) => normalizarBusqueda(fila.zona).includes(normalizarBusqueda(busqueda)))
    .sort((a, b) => {
      const diferencia = ordenZona === "zona" ? a.zona.localeCompare(b.zona, "es-MX") : ordenZona === "cantidad" ? a.cantidad - b.cantidad : (a.promedioMinutos ?? Infinity) - (b.promedioMinutos ?? Infinity);
      return (ascendenteZona ? 1 : -1) * (diferencia || a.zona.localeCompare(b.zona, "es-MX"));
    });

  /*
   * La grilla es la misma ventana que dibuja la cobertura, y cada destino se
   * ubica con `proyectar()`, igual que en el mapa: así las celdas caen sobre
   * las zonas correctas. Un destino fuera de la ventana no entra, en vez de
   * estirar la grilla y correrla respecto del fondo.
   */
  const conteo = Array.from({ length: 64 }, () => [] as PaqueteEstadisticaCerrada[]);
  for (const p of entregados) {
    if (p.latitud_destino == null || p.longitud_destino == null) continue;
    const { x, y } = proyectar({ lon: p.longitud_destino, lat: p.latitud_destino });
    if (x < 0 || x >= ventana.ancho || y < 0 || y >= ventana.alto) continue;
    conteo[Math.floor((y / ventana.alto) * 8) * 8 + Math.floor((x / ventana.ancho) * 8)].push(p);
  }
  const celdas = conteo.map((filas, indice) => ({ filas, cantidad: filas.length, x: indice % 8, y: Math.floor(indice / 8) }));
  const maxCelda = Math.max(1, ...celdas.map((c) => c.cantidad));
  const cambiarOrden = (columna: string) => {
    if (ordenColumna === columna) setAscendente((valor) => !valor);
    else { setOrdenColumna(columna); setAscendente(false); }
  };
  const cambiarOrdenZona = (columna: string) => {
    if (ordenZona === columna) setAscendenteZona((valor) => !valor);
    else { setOrdenZona(columna); setAscendenteZona(false); }
  };
  const iconoOrden = (columna: string) => ordenColumna === columna ? (ascendente ? "↑" : "↓") : "↕";
  const iconoOrdenZona = (columna: string) => ordenZona === columna ? (ascendenteZona ? "↑" : "↓") : "↕";
  const visibleDrivers = mostrarTodo ? porDriver : porDriver.slice(0, 8);
  const visibleZonas = mostrarTodo ? zonasOrdenadas : zonasOrdenadas.slice(0, 8);
  const maxEntregasDriver = Math.max(1, ...porDriver.map((fila) => fila.entregas));
  const entregasHora = agruparEntregasPorHora(entregados);
  const maxEntregasHora = Math.max(1, ...entregasHora.map((fila) => fila.cantidad));

  return (
    <section className={estilos.estadisticas} aria-label="Estadísticas de la jornada">
      <p className={estilos.subtituloEstadisticas}>Resumen operativo cerrado del {estadisticas.dia}</p>
      {!fotoCerrada ? (
        <p className={estilos.subtituloEstadisticas}>
          Todavía no existe la foto cerrada de esta jornada; se muestra una referencia viva que puede cambiar.
        </p>
      ) : null}
      <div className={estilos.filtrosEstadisticas}>
        <input className={estilos.buscador} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar driver o zona" aria-label="Buscar en estadísticas" />
      </div>
      <div className={estilos.kpis}>
        <Kpi etiqueta="Paquetes entregados" valor={String(entregados.length)} />
        <Kpi etiqueta="Paquetes en ruta" valor={String(paquetes.filter((p) => p.activo_en_ruta).length)} />
        <Kpi etiqueta="Drivers" valor={String(porDriver.length)} />
        <Kpi etiqueta="Tasa global" valor={`${paquetes.length ? Math.round((entregados.length / paquetes.length) * 100) : 0}%`} />
      </div>
      <Pista que="una barra o zona del mapa" />
      <div className={estilos.graficosGrid}>
        <div className={estilos.grafico}><h2>Entregas por driver</h2><div className={estilos.barras}>{porDriver.slice(0, 8).map((fila) => <button type="button" className={estilos.barraFila} key={fila.driver.id} onClick={() => abrirEntregas(fila.driver.nombre, fila.driver.paquetes.filter(p => p.clasificacion === "VISITADO_ENTREGADO"), entregados.length)}><span>{fila.driver.nombre}</span><i style={{ width: `${(fila.entregas / maxEntregasDriver) * 100}%` }} /><b>{fila.entregas}</b></button>)}</div></div>
        <div className={estilos.grafico}><h2>Entregas por hora</h2><div className={estilos.columnas}>{entregasHora.map((fila) => <button type="button" className={estilos.columna} key={fila.hora} onClick={() => abrirEntregas(rotuloHora(fila.hora), fila.filas, entregados.length)} title={`${fila.hora}:00 · ${fila.cantidad} entregas`}><i style={{ height: `${(fila.cantidad / maxEntregasHora) * 100}%` }} /><small>{fila.hora}</small></button>)}</div></div>
      </div>
      <div className={estilos.tablaBloque}>
        <h2>Entregas por driver</h2>
        <div className={estilos.tablaScroll}><table><thead><tr><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrden("driver")}>Driver {iconoOrden("driver")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrden("entregas")}>Entregados {iconoOrden("entregas")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrden("total")}>Total {iconoOrden("total")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrden("porcentaje")}>% {iconoOrden("porcentaje")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrden("porHora")}>Entregas/h {iconoOrden("porHora")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrden("inicio")}>Inicio {iconoOrden("inicio")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrden("fin")}>Fin de ruta {iconoOrden("fin")}</button></th></tr></thead><tbody>{visibleDrivers.map((fila) => <tr key={fila.driver.id}><td>{fila.driver.nombre}</td><td>{fila.entregas}</td><td>{fila.total}</td><td>{Math.round(fila.porcentaje)}%</td><td>{fila.porHora.toFixed(1)}</td><td>{fila.inicio == null ? "Sin datos" : horaArgentina(fila.inicio)}</td><td>{fila.fin == null ? "Sin datos" : horaArgentina(fila.fin)}</td></tr>)}</tbody></table></div>
        {porDriver.length > 8 ? <button type="button" className={estilos.mostrarTodo} onClick={() => setMostrarTodo((valor) => !valor)}>{mostrarTodo ? "Mostrar menos" : "Mostrar todo"}</button> : null}
      </div>
      <div className={estilos.estadisticasGrid}>
        <div className={estilos.tablaBloque}><h2>Zonas más lentas</h2><p className={estilos.subtituloEstadisticas}>Demora promedio desde el inicio del horario programado hasta la visita o entrega.</p><div className={estilos.tablaScroll}><table><thead><tr><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrdenZona("zona")}>Zona {iconoOrdenZona("zona")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrdenZona("cantidad")}>Entregas {iconoOrdenZona("cantidad")}</button></th><th><button type="button" className={estilos.encabezadoOrden} onClick={() => cambiarOrdenZona("promedio")}>Demora promedio {iconoOrdenZona("promedio")}</button></th></tr></thead><tbody>{visibleZonas.map((fila) => <tr key={fila.zona}><td>{fila.zona}</td><td>{fila.cantidad}</td><td>{fila.promedioMinutos == null ? "Sin datos de horario" : duracion(fila.promedioMinutos * 60)}</td></tr>)}</tbody></table></div>{zonasOrdenadas.length > 8 ? <button type="button" className={estilos.mostrarTodo} onClick={() => setMostrarTodo((valor) => !valor)}>{mostrarTodo ? "Mostrar menos" : "Mostrar todo"}</button> : null}</div>
        <div className={estilos.tablaBloque}><h2>Mapa de calor de entregas</h2><svg className={estilos.calorMapa} viewBox={`0 0 ${ventana.ancho} ${ventana.alto}`} role="group" aria-label="Mapa de calor de entregas sobre cobertura"><g className={estilos.calorCobertura}>{caminos().map((poligono) => <path key={poligono.clave} d={poligono.d} />)}</g>{celdas.map((celda) => <rect key={`${celda.x}-${celda.y}`} x={(celda.x / 8) * ventana.ancho} y={(celda.y / 8) * ventana.alto} width={ventana.ancho / 8} height={ventana.alto / 8} className={estilos.calorCelda}
          role={celda.cantidad ? "button" : undefined}
          tabIndex={celda.cantidad ? 0 : undefined}
          aria-label={celda.cantidad ? `${celda.cantidad} entregas en la zona ${celda.x + 1}, ${celda.y + 1}` : undefined}
          onClick={celda.cantidad ? () => abrirEntregas(`Zona ${celda.x + 1}, ${celda.y + 1}`, celda.filas, entregados.length) : undefined}
          onKeyDown={(e) => {
            if (celda.cantidad && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              abrirEntregas(`Zona ${celda.x + 1}, ${celda.y + 1}`, celda.filas, entregados.length);
            }
          }} style={{ opacity: celda.cantidad ? 0.18 + (celda.cantidad / maxCelda) * 0.82 : 0.04 }} />)}</svg><p className={estilos.ayuda}>Concentración de destinos entregados sobre las zonas de cobertura.</p></div>
      </div>
    </section>
  );
}

function AlertaDemora({
  driver,
  estado,
  puedeRegistrar,
  onRecordar,
  onGuardado,
}: {
  driver: DriverDelTracker;
  estado: EstadoDemora;
  puedeRegistrar: boolean;
  onRecordar: () => void;
  onGuardado: () => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!confirmado) {
      setError("Confirmá que el driver informó que no continuará la ruta.");
      return;
    }

    setGuardando(true);
    setError(null);
    try {
      const respuesta = await fetch("/api/live-tracker/demoras", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idDriver: driver.id,
          motivo,
          confirmaQueNoContinua: confirmado,
        }),
      });
      const cuerpo = await respuesta.json().catch(() => null);
      if (!respuesta.ok || !cuerpo?.ok) {
        setError(cuerpo?.error ?? "No se pudo guardar el motivo.");
        return;
      }
      await onGuardado();
    } catch {
      setError("No se pudo guardar el motivo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section
      className={estilos.alertaDemora}
      role="alertdialog"
      aria-labelledby={`alerta-demora-${driver.id}`}
      aria-describedby={`detalle-demora-${driver.id}`}
    >
      <div className={estilos.alertaDemoraCabecera}>
        <div>
          <span className={estilos.alertaDemoraEyebrow}>Driver sin movimiento</span>
          <h2 id={`alerta-demora-${driver.id}`}>{driver.nombre}</h2>
        </div>
        <button type="button" onClick={onRecordar} disabled={guardando}>
          Recordar en 10 min
        </button>
      </div>

      <p id={`detalle-demora-${driver.id}`}>
        Lleva {estado.minutosSinMovimiento} min sin desplazarse y conserva {estado.paquetesSinVisitar}{" "}
        paquete{estado.paquetesSinVisitar === 1 ? "" : "s"} sin visitar. Comunicate con el driver.
      </p>

      <form onSubmit={guardar}>
        <label>
          <span>Motivo confirmado</span>
          <textarea
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
            rows={3}
            minLength={5}
            maxLength={1000}
            required
            disabled={guardando || !puedeRegistrar}
            placeholder="Ej.: rotura de la moto, robo o choque. No completar si todavía puede continuar."
          />
        </label>

        <label className={estilos.confirmacionDemora}>
          <input
            type="checkbox"
            checked={confirmado}
            onChange={(evento) => setConfirmado(evento.target.checked)}
            disabled={guardando || !puedeRegistrar}
          />
          Confirmo que el driver informó un inconveniente y no continuará la ruta.
        </label>

        {!puedeRegistrar ? (
          <p className={estilos.alertaDemoraError}>
            Falta instalar <code>web/supabase/migracion-10-tracker-demoras.sql</code>.
          </p>
        ) : null}
        {error ? <p className={estilos.alertaDemoraError}>{error}</p> : null}

        <button
          type="submit"
          className={estilos.guardarDemora}
          disabled={guardando || !puedeRegistrar || !confirmado || motivo.trim().length < 5}
        >
          {guardando ? "Guardando…" : "Registrar inconveniente y dejar de notificar"}
        </button>
      </form>
    </section>
  );
}

type EntregaDetalle = Pick<PaqueteEstadisticaCerrada, "id_viaje" | "poligono" | "fecha_visita" | "fecha_cambio_estado"> &
  { nombre_motoboy?: string; tienda?: string | null };

const columnasEntregas: Columna[] = [
  { clave: "viaje", titulo: "Viaje", tipo: "viaje" },
  { clave: "driver", titulo: "Repartidor" },
  { clave: "tienda", titulo: "Tienda", tipo: "tienda" },
  { clave: "poligono", titulo: "Polígono" },
  { clave: "hora", titulo: "Hora de entrega (México)" },
];

const rotuloHora = (hora: number) => `${String(hora).padStart(2, "0")}:00–${String(hora).padStart(2, "0")}:59`;

function abrirEntregas(contexto: string, paquetes: EntregaDetalle[], totalUniverso: number) {
  const formato = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" });
  abrirDetalle({
    titulo: "Live Tracker · Entregas",
    contexto,
    columnas: columnasEntregas,
    totalUniverso,
    filas: paquetes.map((p) => {
      const fecha = Date.parse(p.fecha_visita ?? p.fecha_cambio_estado ?? "");
      return { viaje: p.id_viaje, driver: p.nombre_motoboy ?? null, tienda: p.tienda ?? null, poligono: p.poligono, hora: Number.isFinite(fecha) ? formato.format(fecha) : null };
    }),
  });
}

function EntregasPorHora({
  horas,
  acotado,
}: {
  horas: { hora: number; cantidad: number; filas: EntregaDetalle[] }[];
  acotado: boolean;
}) {
  const maximo = Math.max(1, ...horas.map((h) => h.cantidad));
  const total = horas.reduce((suma, h) => suma + h.cantidad, 0);

  return (
    <section className={estilos.horas} aria-label="Paquetes entregados por hora">
      <header className={estilos.horasHead}>
        <div>
          <h2>Entregados por hora</h2>
          <p>Hora de Ciudad de México{acotado ? " · repartidores seleccionados" : " · todas las rutas"}</p>
        </div>
        <strong>{total} entregados con horario</strong>
      </header>
      <div className={estilos.graficoHoras}>
        {horas.map(({ hora, cantidad, filas }) => (
          <button type="button" onClick={() => abrirEntregas(rotuloHora(hora), filas, total)}
            key={hora}
            className={estilos.horaColumna}
            title={`${String(hora).padStart(2, "0")}:00 · ${cantidad} paquete${cantidad === 1 ? "" : "s"}`}
          >
            <span className={estilos.horaCantidad}>{cantidad || ""}</span>
            <span
              className={estilos.horaBarra}
              style={{ height: `${cantidad === 0 ? 2 : Math.max(8, (cantidad / maximo) * 100)}%` }}
            />
            <span className={estilos.horaEtiqueta}>{hora % 3 === 0 ? `${hora}h` : ""}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function RutasConEstadosDistintos({
  drivers,
  paqueteActivo,
  onPaquete,
}: {
  drivers: DriverDelTracker[];
  paqueteActivo: number | null;
  onPaquete: (id: number | null) => void;
}) {
  const [driverSeleccionado, setDriverSeleccionado] = useState("todos");
  const [mostrarTodos, setMostrarTodos] = useState(false);
  // Esta lista es una cola de revisión, no el detalle entero de la ruta.
  // Un estado MELI ausente no permite comparar y por eso no entra: tampoco se
  // muestra como "Sin estado" junto a una diferencia real.
  const conDiferencias = drivers
    .map((driver) => {
      const paquetes = paquetesCerradosConEstadoMeliDistinto(
        driver.paquetes.filter((paquete) => paquete.activo_en_ruta),
      );
      return {
        driver,
        paquetes,
        entregasNoReflejadas: paquetes.filter(esEntregaNoReflejada).length,
      };
    })
    .filter(({ paquetes }) => paquetes.length > 0)
    .sort(
      (a, b) =>
        b.entregasNoReflejadas - a.entregasNoReflejadas ||
        b.paquetes.length - a.paquetes.length ||
        a.driver.nombre.localeCompare(b.driver.nombre, "es"),
    );
  const diferencias = conDiferencias.reduce((total, { paquetes }) => total + paquetes.length, 0);
  const LIMITE_INICIAL = 6;
  // Una actualización puede sacar al driver elegido de la cola. En ese caso
  // volvemos visualmente a Todos sin dejar un select apuntando a una opción inexistente.
  const seleccionVigente = driverSeleccionado === "todos" ||
    conDiferencias.some(({ driver }) => String(driver.id) === driverSeleccionado)
    ? driverSeleccionado
    : "todos";
  const filtrados = seleccionVigente === "todos"
    ? conDiferencias
    : conDiferencias.filter(({ driver }) => String(driver.id) === seleccionVigente);
  const visibles = seleccionVigente === "todos" && !mostrarTodos
    ? filtrados.slice(0, LIMITE_INICIAL)
    : filtrados;
  const ocultos = Math.max(0, filtrados.length - visibles.length);

  return (
    <section className={estilos.cruceEstados} aria-labelledby="cruce-estados-titulo">
      <header className={estilos.cruceEstadosHead}>
        <div>
          <h2 id="cruce-estados-titulo">Ruta por repartidor</h2>
          <p>Paquetes de la jornada agrupados por driver y contraste de estado entre Rapiboy y MELI.</p>
        </div>
        <strong>
          {diferencias} cierre{diferencias === 1 ? "" : "s"} con estado distinto
        </strong>
      </header>

      {conDiferencias.length === 0 ? (
        <p className={estilos.cruceEstadosVacio}>
          No hay cierres con estados distintos entre Rapiboy y MELI para esta jornada.
        </p>
      ) : (
        <>
          <div className={estilos.cruceControles}>
            <label>
              <span>Repartidor</span>
              <select
                value={seleccionVigente}
                onChange={(evento) => {
                  setDriverSeleccionado(evento.target.value);
                  setMostrarTodos(false);
                }}
              >
                <option value="todos">Todos ({conDiferencias.length})</option>
                {conDiferencias.map(({ driver, paquetes }) => (
                  <option key={driver.id} value={driver.id}>
                    {driver.nombre} · {paquetes.length}
                  </option>
                ))}
              </select>
            </label>
            <span aria-live="polite">
              Mostrando {visibles.length} de {filtrados.length} repartidores
            </span>
          </div>

          <div className={estilos.cruceEstadosLista}>
            {visibles.map(({ driver, paquetes, entregasNoReflejadas }) => {
              return (
                <details
                  key={driver.id}
                  className={`${estilos.cruceDriver} ${
                    entregasNoReflejadas > 0 ? estilos.cruceDriverPrioritario : ""
                  }`}
                >
                <summary>
                  <span className={estilos.chip} style={{ background: colorDeDriver(driver.id) }} aria-hidden="true" />
                  <span className={estilos.cruceDriverNombre}>{driver.nombre}</span>
                  <span className={estilos.cruceDriverDatos}>
                    #{driver.id} · {paquetes.length} con estado distinto
                    {entregasNoReflejadas > 0
                      ? ` · ${entregasNoReflejadas} entrega${entregasNoReflejadas === 1 ? "" : "s"} no reflejada${entregasNoReflejadas === 1 ? "" : "s"}`
                      : ""}
                  </span>
                </summary>
                <ul className={estilos.crucePaquetes}>
                  {paquetes.map((paquete) => {
                    const entregadoEnRapiboy = estadoOperativoIgual(paquete.nombre_estado, "Entregado");
                    const entregadoEnMeli = estadoOperativoIgual(paquete.estado_meli, "Entregado");
                    const entregaNoReflejada = esEntregaNoReflejada(paquete);
                    const etiquetaRevision = entregadoEnRapiboy
                      ? "Entrega no reflejada en MELI"
                      : entregadoEnMeli
                        ? "Entrega no reflejada en Rapiboy"
                        : "Revisar";
                    return (
                      <li
                        key={paquete.id_viaje}
                        className={`${estilos.crucePaqueteDiferente} ${
                          entregaNoReflejada ? estilos.crucePaqueteEntregaNoReflejada : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onPaquete(paqueteActivo === paquete.id_viaje ? null : paquete.id_viaje)}
                          aria-pressed={paqueteActivo === paquete.id_viaje}
                        >
                          #{paquete.id_viaje}
                        </button>
                        <span className={estilos.cruceTienda}>{paquete.tienda ?? "Sin tienda"}</span>
                        <span className={estilos.cruceEstado}>
                          <small>Rapiboy</small>{paquete.nombre_estado ?? "Sin estado"}
                        </span>
                        <span className={estilos.cruceEstado}>
                          <small>MELI</small>{paquete.estado_meli ?? "Sin estado"}
                        </span>
                        <em>{etiquetaRevision}</em>
                      </li>
                    );
                  })}
                </ul>
                </details>
              );
            })}
          </div>

          {seleccionVigente === "todos" && filtrados.length > LIMITE_INICIAL ? (
            <button
              type="button"
              className={estilos.cruceMostrar}
              onClick={() => setMostrarTodos((actual) => !actual)}
            >
              {mostrarTodos ? "Mostrar menos" : `Ver ${ocultos} repartidor${ocultos === 1 ? "" : "es"} más`}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

function esEntregaNoReflejada(
  paquete: Pick<PaqueteDelTracker, "nombre_estado" | "estado_meli">,
): boolean {
  return (
    estadoOperativoIgual(paquete.nombre_estado, "Entregado") !==
    estadoOperativoIgual(paquete.estado_meli, "Entregado")
  );
}

function DetalleDriver({
  driver,
  mostrarInactivos,
  mostrarPropuesta,
  paqueteActivo,
  onPaquete,
}: {
  driver: DriverDelTracker;
  mostrarInactivos: boolean;
  mostrarPropuesta: boolean;
  paqueteActivo: number | null;
  onPaquete: (id: number | null) => void;
}) {
  const color = colorDeDriver(driver.id);
  const { resumen } = driver;
  const estadosDelSistema = estadosDelSistemaSinCategoria(driver.paquetes);

  const visibles = driver.paquetes.filter(
    (p) =>
      mostrarInactivos ||
      p.id_viaje === paqueteActivo ||
      (p.clasificacion !== "CANCELADO" && p.clasificacion !== "RETIRADO_DE_RUTA"),
  );

  return (
    <section className={estilos.detalle} style={{ borderTopColor: color }}>
      <header className={estilos.detalleHead}>
        <span className={estilos.chip} style={{ background: color }} aria-hidden="true" />
        <h3 className={estilos.detalleTitulo}>{driver.nombre}</h3>
        <span className={estilos.detalleSub}>
          #{driver.id}
          {driver.rutas.length > 0 ? ` · ruta ${driver.rutas.join(", ")}` : ""}
          {driver.idReserva != null ? ` · reserva ${driver.idReserva}` : ""}
        </span>
      </header>

      <p className={estilos.detallePos}>
        {driver.posicion
          ? `Última posición conocida: ${textoAntiguedad(driver)}`
          : "Sin posición conocida: el dispositivo no reportó coordenadas válidas."}
        {driver.poligonos.length > 0 ? ` · ${driver.poligonos.join(" / ")}` : ""}
      </p>

      <p className={estilos.detallePos}>
        {driver.domicilio
          ? "Su domicilio está marcado en el mapa con una casita."
          : "Sin domicilio cargado en el mapa de choferes."}
      </p>

      {driver.demoraInformada ? (
        <p className={estilos.demoraInformada}>
          <strong>Inconveniente registrado:</strong> {driver.demoraInformada.motivo}
          <span>
            {` · ${driver.demoraInformada.registrado_por} · ${fechaHoraMexico(driver.demoraInformada.registrado_en)}`}
          </span>
        </p>
      ) : null}

      <div className={estilos.cifras}>
        <Cifra etiqueta="Paquetes" valor={resumen.enRuta} />
        <Cifra etiqueta="Entregados" valor={resumen.entregados} />
        <Cifra etiqueta="No entregados" valor={resumen.noEntregados} />
        <Cifra etiqueta="Pendientes" valor={resumen.pendientes} />
        <Cifra
          etiqueta="Avance"
          valor={resumen.avance == null ? "—" : `${Math.round(resumen.avance)}%`}
        />
        {estadosDelSistema.map(({ estado, cantidad }) => (
          <Cifra key={estado} etiqueta={estado} valor={cantidad} />
        ))}
        {resumen.cancelados + resumen.retirados > 0 ? (
          <Cifra etiqueta="Fuera de ruta" valor={resumen.cancelados + resumen.retirados} />
        ) : null}
      </div>

      <p className={estilos.proximo}>
        {driver.proximo ? (
          <>
            <strong>Próximo destino:</strong> <EnlaceViaje paquete={driver.proximo} />
            {driver.proximo.orden != null ? ` (orden ${driver.proximo.orden})` : ""}
            {driver.proximo.direccion ? ` — ${driver.proximo.direccion}` : ""}
          </>
        ) : resumen.pendientes === 0 ? (
          <>No le quedan paradas pendientes.</>
        ) : (
          /*
           * Decir por qué no hay próximo, en vez de mostrar el primero de la
           * lista. Sin orden declarado —o con dos pendientes compartiéndolo—
           * elegir uno sería inventar la secuencia, y el equipo lo tomaría como
           * un dato del sistema.
           */
          <>
            No se puede señalar el próximo destino:{" "}
            {driver.secuencia.sinOrden > 0 && driver.secuencia.duplicados > 0
              ? `${driver.secuencia.sinOrden} pendientes sin orden y ${driver.secuencia.duplicados} con el orden repetido.`
              : driver.secuencia.sinOrden > 0
                ? `${driver.secuencia.sinOrden} pendiente${driver.secuencia.sinOrden === 1 ? "" : "s"} sin orden asignado.`
                : `${driver.secuencia.duplicados} pendientes comparten el mismo orden.`}
          </>
        )}
      </p>

      {mostrarPropuesta ? <Propuesta driver={driver} /> : null}

      <ul className={estilos.paquetes}>
        {visibles.map((paquete) => (
          /*
           * Dos cosas para tocar en la misma fila: el id abre el viaje en
           * Rapiboy y el resto lo señala en el mapa.
           *
           * Por eso la fila no es un botón con el enlace adentro —un `<a>`
           * dentro de un `<button>` es HTML inválido y los lectores de
           * pantalla lo anuncian mal—. El botón va detrás, estirado sobre toda
           * la fila, y el enlace queda por encima. Se sigue pudiendo tocar
           * cualquier parte para seleccionar, y el id lleva al sistema.
           */
          <li
            key={paquete.id_viaje}
            className={`${estilos.paquete} ${paqueteActivo === paquete.id_viaje ? estilos.paqueteActivo : ""}`}
          >
            <button
              type="button"
              className={estilos.paqueteFondo}
              aria-pressed={paqueteActivo === paquete.id_viaje}
              onClick={() => onPaquete(paqueteActivo === paquete.id_viaje ? null : paquete.id_viaje)}
            >
              {/* Lo que se lee en voz alta al llegar al botón: el texto de la
                  fila está afuera, así que hay que nombrarlo acá. */}
              <span className={estilos.soloLectores}>
                Ver en el mapa el paquete {paquete.id_viaje}
                {paquete.direccion ? `, ${paquete.direccion}` : ""}
              </span>
            </button>

            <span className={estilos.paqueteOrden} style={{ color }}>
              {paquete.orden ?? "—"}
            </span>
            <span className={estilos.paqueteTexto}>
              <EnlaceViaje paquete={paquete} />
              <span className={estilos.paqueteDir}>{paquete.direccion ?? "sin dirección"}</span>
            </span>
            <span className={`${estilos.tag} ${estilos[`tag${paquete.clasificacion}`] ?? ""}`}>
              {etiquetaPaquete(paquete)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DetallePaqueteModal({
  paquete,
  driver,
  onCerrar,
}: {
  paquete: PaqueteDelTracker;
  driver: DriverDelTracker;
  onCerrar: () => void;
}) {
  const [verEvidencia, setVerEvidencia] = useState(false);
  const direccion = paquete.direccion;
  const maps =
    paquete.latitud_destino != null && paquete.longitud_destino != null
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${paquete.latitud_destino},${paquete.longitud_destino}`)}`
      : direccion
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}`
        : null;

  useEffect(() => {
    const cerrar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", cerrar);
    return () => window.removeEventListener("keydown", cerrar);
  }, [onCerrar]);

  return (
    <div className={estilos.modalFondo} role="presentation" onMouseDown={onCerrar}>
      <section
        className={estilos.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="detalle-paquete-titulo"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className={estilos.modalAcciones}>
          {maps ? (
            <a href={maps} target="_blank" rel="noopener noreferrer">
              Ir a Google Maps
            </a>
          ) : null}
          <a href={enlaceAlOperador(paquete.id_viaje)} target="_blank" rel="noopener noreferrer">
            Abrir en Rapiboy
          </a>
        </div>

        <header className={estilos.modalHead}>
          <span className={`${estilos.tag} ${estilos[`tag${paquete.clasificacion}`] ?? ""}`}>
            {etiquetaPaquete(paquete)}
          </span>
          <h2 id="detalle-paquete-titulo">Paquete #{paquete.id_viaje}</h2>
        </header>

        <dl className={estilos.modalDatos}>
          <DatoModal etiqueta="Dirección" valor={direccion} />
          <DatoModal etiqueta="Teléfono" valor={paquete.telefono} telefono />
          <DatoModal etiqueta="Ciudad" valor={paquete.ciudad} />
          <DatoModal etiqueta="Barrio" valor={paquete.barrio} />
          <DatoModal etiqueta="Código postal" valor={paquete.codigo_postal} />
          <DatoModal etiqueta="Tipo de destino" valor={paquete.es_laboral ? "Domicilio laboral" : "Domicilio particular"} />
          <DatoModal etiqueta="Polígono" valor={paquete.poligono} />
          {paquete.tienda ? (
            <div>
              <dt>Tienda</dt>
              <dd>
                <NombreTienda nombre={paquete.tienda} />
              </dd>
            </div>
          ) : null}
          <DatoModal etiqueta="Repartidor" valor={driver.nombre} />
          <DatoModal etiqueta="Aclaraciones de dirección" valor={paquete.observacion_direccion} />
          <DatoModal etiqueta="Comentario del repartidor" valor={paquete.comentario_motoboy} />
          <DatoModal etiqueta="Comentario de estado" valor={paquete.comentario_estado} />
          <DatoModal etiqueta="Motivo no entregado" valor={paquete.motivo_no_entregado} />
          <DatoModal etiqueta="Motivo no devuelto" valor={paquete.motivo_no_devuelto} />
          <DatoModal etiqueta="Recibe" valor={paquete.nombre_recibe} />
          <DatoModal etiqueta="Ruta" valor={paquete.id_ruta == null ? null : String(paquete.id_ruta)} />
          <DatoModal etiqueta="Orden" valor={paquete.orden == null ? null : String(paquete.orden)} />
          <DatoModal etiqueta="Estado del sistema" valor={paquete.nombre_estado} />
          <DatoModal etiqueta="Programado" valor={fechaMexico(paquete.fecha_programado)} />
          <DatoModal etiqueta="Visita" valor={fechaMexico(paquete.fecha_visita)} />
          <DatoModal etiqueta="Último cambio" valor={fechaMexico(paquete.fecha_cambio_estado)} />
          <div><span>Identificadores</span><EnlaceViaje paquete={paquete} /></div>
        </dl>

        {paquete.evidencia_foto ? (
          <div className={estilos.evidencia}>
            <button type="button" onClick={() => setVerEvidencia((antes) => !antes)}>
              {verEvidencia ? "Ocultar evidencia" : "Ver evidencia"}
            </button>
            {verEvidencia ? (
              <a href={paquete.evidencia_foto} target="_blank" rel="noopener noreferrer">
                {/* La última foto viene de FotoViaje, HistorialViaje o Viaje. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={paquete.evidencia_foto} alt={`Última evidencia del paquete ${paquete.id_viaje}`} />
              </a>
            ) : null}
          </div>
        ) : (
          <p className={estilos.sinEvidencia}>Este paquete no tiene una foto de evidencia cargada.</p>
        )}

        <button type="button" className={estilos.cerrarModal} onClick={onCerrar}>
          Cerrar
        </button>
      </section>
    </div>
  );
}

function DatoModal({ etiqueta, valor, telefono = false }: { etiqueta: string; valor?: string | null; telefono?: boolean }) {
  if (!valor) return null;
  return (
    <div>
      <dt>{etiqueta}</dt>
      <dd>{telefono ? <a href={`tel:${valor.replace(/\s+/g, "")}`}>{valor}</a> : valor}</dd>
    </div>
  );
}

function DetallePoligono({
  poligono,
  onCerrar,
}: {
  poligono: { nombre: string; zona: string };
  onCerrar: () => void;
}) {
  useEffect(() => {
    const cerrar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", cerrar);
    return () => window.removeEventListener("keydown", cerrar);
  }, [onCerrar]);

  return (
    <div className={estilos.modalFondo} role="presentation" onMouseDown={onCerrar}>
      <section
        className={`${estilos.modal} ${estilos.modalPoligono}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="detalle-poligono-titulo"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <span className={estilos.modalEyebrow}>Polígono del KMZ</span>
        <h2 id="detalle-poligono-titulo">{poligono.nombre}</h2>
        {poligono.zona && poligono.zona !== poligono.nombre ? <p>Zona: {poligono.zona}</p> : null}
        <button type="button" className={estilos.cerrarModal} onClick={onCerrar}>
          Cerrar
        </button>
      </section>
    </div>
  );
}

function fechaMexico(valor: string | null): string | null {
  if (!valor) return null;
  const fecha = new Date(valor);
  if (!Number.isFinite(fecha.getTime())) return valor;
  return `${fecha.toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    dateStyle: "short",
    timeStyle: "short",
  })} hs arg`;
}

/**
 * El id del viaje, que abre ese viaje en el sistema de Rapiboy.
 *
 * Es la salida del tablero hacia donde se opera: acá se mira, allá se toca.
 * Abre en otra pestaña porque nadie quiere perder la selección y el encuadre
 * del mapa por ir a ver un pedido; `noopener` va con eso, para que la pestaña
 * nueva no quede con una referencia a esta.
 */
function EnlaceViaje({ paquete }: { paquete: PaqueteDelTracker }) {
  return (
    <IdPaquete id={paquete.id_viaje} idFlex={paquete.id_flex} referenciaExterna={paquete.tracking_id} prefijo="#" />
  );
}

/**
 * La ruta propuesta por cercanía, en palabras.
 *
 * Dice de dónde sale —siempre la bodega—, cuántas paradas ordenó y cuánto
 * mide, y solo compara contra la ruta
 * real cuando el servidor pudo medir las dos sobre exactamente las mismas
 * paradas. Con órdenes faltantes o repetidos, los dos números medirían
 * recorridos distintos y el «ahorro» sería un artefacto de la resta: ahí no se
 * muestra ninguno.
 *
 * Los kilómetros son de línea recta, no de calle, y el texto lo dice. Un
 * número que parece de ruteo y no lo es termina en una promesa de horario que
 * nadie puede cumplir.
 */
function Propuesta({ driver }: { driver: DriverDelTracker }) {
  const { propuesta } = driver;

  if (!propuesta) {
    return (
      <p className={estilos.propuesta}>
        Con menos de dos paradas pendientes ubicables no hay nada que ordenar.
      </p>
    );
  }

  const ahorro =
    propuesta.kmDeclarado == null ? null : propuesta.kmDeclarado - propuesta.km;

  return (
    <p className={estilos.propuesta}>
      <strong>Ruta propuesta:</strong> desde la bodega, {propuesta.secuencia.length} paradas,{" "}
      {propuesta.km.toFixed(1)} km en línea recta.{" "}
      {ahorro == null ? (
        <>No se compara con el orden del sistema porque no cubren las mismas paradas.</>
      ) : ahorro > 0.1 ? (
        <>
          El orden del sistema mide {propuesta.kmDeclarado?.toFixed(1)} km: son{" "}
          {ahorro.toFixed(1)} km menos.
        </>
      ) : ahorro < -0.1 ? (
        <>
          El orden del sistema mide {propuesta.kmDeclarado?.toFixed(1)} km, o sea{" "}
          {Math.abs(ahorro).toFixed(1)} km menos que esta propuesta.
        </>
      ) : (
        <>Mide prácticamente lo mismo que el orden del sistema.</>
      )}{" "}
      Cada parada es la más cercana a la anterior. Es una sugerencia calculada,
      no la ruta asignada.
    </p>
  );
}

function Cifra({ etiqueta, valor }: { etiqueta: string; valor: number | string }) {
  return (
    <span className={estilos.cifra}>
      <span className={estilos.cifraValor}>{valor}</span>
      <span className={estilos.cifraEtiqueta}>{etiqueta}</span>
    </span>
  );
}

/** Cuándo corrió por última vez cada sincronización y cómo le fue. */
function Marca({ titulo, sync }: { titulo: string; sync: Sincronizacion | null }) {
  if (!sync) {
    return (
      <span className={estilos.marca}>
        <b>{titulo}</b> nunca
      </span>
    );
  }

  const hora = horaArgentina(sync.fecha_fin ?? sync.fecha_inicio);

  return (
    <span className={`${estilos.marca} ${sync.estado === "failed" ? estilos.marcaFalla : ""}`}>
      <b>{titulo}</b>{" "}
      {sync.estado === "running"
        ? "corriendo…"
        : sync.estado === "failed"
          ? `falló ${hora}`
          : `${hora} · ${sync.registros_leidos}`}
    </span>
  );
}

function textoAntiguedad(driver: DriverDelTracker): string {
  if (!driver.posicion) return "sin posición";
  if (!driver.fechaPosicion) return "sin fecha";
  const minutos = driver.minutosSinActualizar;
  const hora = horaArgentina(driver.fechaPosicion);
  if (minutos == null) return hora;
  return minutos < 60 ? `${hora} (hace ${minutos} min)` : `${hora} (hace ${Math.floor(minutos / 60)} h)`;
}

function fechaHoraMexico(fecha: string): string {
  const instante = new Date(fecha);
  if (!Number.isFinite(instante.getTime())) return "fecha no disponible";
  return `${new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(instante)} hs arg`;
}

function textoCorto(driver: DriverDelTracker): string {
  if (!driver.posicion) return "sin GPS";
  const minutos = driver.minutosSinActualizar;
  if (minutos == null) return "s/f";
  if (minutos < 60) return `${minutos}m`;
  return `${Math.floor(minutos / 60)}h`;
}

/**
 * Corre una sincronización y la cuenta en una frase.
 *
 * No tira: devuelve si salió bien, para que el botón pueda seguir con la
 * otra aunque esta haya fallado.
 */
async function sincronizar(cual: Sync): Promise<ResultadoSync> {
  const ruta =
    cual === "posiciones" ? "/api/live-tracker/sync/drivers" : "/api/live-tracker/sync/shipments";
  const nombre = cual === "posiciones" ? "Posiciones" : "Paquetes";

  try {
    const respuesta = await fetch(ruta, { method: "POST", cache: "no-store" });
    const cuerpo = await respuesta.json().catch(() => null);
    if (!respuesta.ok || !cuerpo?.ok) {
      return {
        ok: false,
        texto: `${nombre}: ${cuerpo?.error ?? `la sincronización respondió ${respuesta.status}.`}`,
        enCurso: false,
      };
    }
    if (cuerpo.enCurso === true) {
      return { ok: true, enCurso: true, texto: `${nombre}: actualización en curso; se refrescará sola al terminar.` };
    }
    return { ok: true, enCurso: false, texto: resumenEnPalabras(cual, cuerpo) };
  } catch {
    return { ok: false, enCurso: false, texto: `${nombre}: no se pudo completar la sincronización.` };
  }
}

/** Qué hace el botón, y qué parte no puede hacer si falta un webhook. */
function tituloActualizar(hayPaquetes: boolean, hayPosiciones: boolean): string {
  const faltan = [
    hayPaquetes ? null : "N8N_WEBHOOKS_TRACKER_PAQUETES",
    hayPosiciones ? null : "N8N_WEBHOOKS_TRACKER_POSICIONES",
  ].filter(Boolean);
  const base =
    "Vuelve a preguntar cuáles son los paquetes de las rutas y descubre los que se agregaron; después relee la última posición conocida de cada repartidor.";
  return faltan.length === 0
    ? base
    : `${base} Falta configurar ${faltan.join(" y ")}, así que esa parte va a fallar.`;
}

/**
 * El resultado de una corrida, en una frase.
 *
 * Se nombra lo que cambió y no solo cuántas filas se leyeron: «31 paquetes» no
 * dice nada, «1 nuevo» sí. Es la confirmación de que el paquete que alguien
 * agregó a la ruta hace un minuto ya está en el mapa.
 */
function resumenEnPalabras(cual: Sync, r: Record<string, unknown>): string {
  const partes: string[] = [];
  const numero = (clave: string) => Number(r[clave]) || 0;
  const insertados = numero("insertados"); const actualizados = numero("actualizados");
  const desactivados = numero("desactivados"); const omitidos = numero("omitidos"); const conError = numero("conError");
  const leidosNumero = numero("leidos");
  if (insertados) partes.push(`${insertados} nuevo${insertados === 1 ? "" : "s"}`);
  if (actualizados) partes.push(`${actualizados} actualizado${actualizados === 1 ? "" : "s"}`);
  if (desactivados) {
    partes.push(
      cual === "posiciones"
        ? `${desactivados} fuera de operación`
        : `${desactivados} fuera de ruta`,
    );
  }
  if (omitidos) partes.push(`${omitidos} omitido${omitidos === 1 ? "" : "s"}`);
  if (conError) partes.push(`${conError} con error`);

  const que = cual === "posiciones" ? "repartidores" : "paquetes";
  const leidos = `${leidosNumero} ${que} leídos`;
  return partes.length === 0 ? `${leidos}. Sin cambios.` : `${leidos}: ${partes.join(", ")}.`;
}
