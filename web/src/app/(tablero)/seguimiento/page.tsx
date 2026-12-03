import { BUCKET_SEGUIMIENTO, FIRMA_SEGUNDOS, modoDatos } from "@/lib/config";
import { cargarSeguimientosPeriodo } from "@/lib/datos";
import { etiquetaPeriodo, type PeriodoSeguimiento } from "@/lib/seguimiento";
import { operadorActual } from "@/lib/sesion";
import { firmarArchivos } from "@/lib/supabase";
import { PageHead } from "@/components/Shell";
import { Callout } from "@/components/Card";
import { TableroSeguimiento } from "@/components/TableroSeguimiento";
import { contextoTurnos, resumenActividad } from "@/lib/seguimiento-turnos-datos";
import estilos from "@/components/ui.module.css";

export const metadata = { title: "Seguimiento" };

export default async function Seguimiento({
  searchParams,
}: {
  /** `?reporte=<id>`: lo usa la campana para abrir el reporte que te menciona. */
  searchParams: Promise<{
    reporte?: string | string[];
    vista?: string;
    periodo?: string;
    fecha?: string;
  }>;
}) {
  const parametros = await searchParams;
  const vistaInicial = parametros.vista === "lista" || parametros.vista === "resumen" || parametros.vista === "turnos"
    ? parametros.vista
    : "tablero";
  const agrupacion: PeriodoSeguimiento = parametros.periodo === "todos" && vistaInicial === "resumen"
    ? "todos"
    : parametros.periodo === "mes" ? "mes" : "semana";
  const foco = typeof parametros.reporte === "string" ? parametros.reporte : null;
  const [{ reportes, sinTabla, clave }, operador] = await Promise.all([
    cargarSeguimientosPeriodo(agrupacion, parametros.fecha, foco),
    operadorActual(),
  ]);

  const turnos = await contextoTurnos();
  const actividad = turnos.disponible && operador ? await resumenActividad(reportes.map((r) => r.id),operador.email) : [];
  // Todos los adjuntos de la página se firman de una sola vez, antes de pintar:
  // el bucket es privado y cada URL vale una hora.
  const rutas = vistaInicial === "tablero" || vistaInicial === "turnos" ? reportes.flatMap((reporte) => reporte.archivos) : [];
  const firmadas = await firmarArchivos(BUCKET_SEGUIMIENTO, rutas, FIRMA_SEGUNDOS);

  return (
    <>
      <PageHead
        eyebrow="Reportes del equipo"
        titulo="Seguimiento"
        dek="Tus casos, sin perderlos al cambiar de turno. Hasta dos responsables por caso."
      />

      <div className={estilos.stack}>
        {reportes.some((r) => r.revision === undefined) ? <Callout tono="warning" titulo="Falta habilitar los dos responsables y los comentarios">Ejecutá <code>web/supabase/migracion-55-seguimiento-dos-responsables.sql</code> antes de usar las nuevas acciones. La migración conserva los casos y sus tomas existentes.</Callout> : null}
        {sinTabla ? (
          <Callout tono="critical" titulo="Falta crear la tabla">
            La base todavía no tiene <code>seguimiento</code>. Está el script listo en{" "}
            <code>web/supabase/seguimiento.sql</code>: se pega entero en el SQL Editor de Supabase
            y se corre una vez. Crea la tabla, sus índices y el bucket privado de adjuntos.
          </Callout>
        ) : null}

        {modoDatos() !== "supabase" ? (
          <Callout tono="critical" titulo="El tablero no está leyendo la base">
            Los reportes se guardan en Supabase y ahora mismo la fuente de datos es otra, así que
            esta sección queda vacía y la pestaña de carga no aparece. Vuelve sola al configurar
            SUPABASE_URL y SUPABASE_SERVICE_KEY, o sacando ORIGEN_DATOS.
          </Callout>
        ) : null}

        <TableroSeguimiento
          reportes={reportes}
          urls={Object.fromEntries(firmadas)}
          yo={operador?.email ?? null}
          admin={operador?.rol === "admin"}
          foco={foco}
          vistaInicial={vistaInicial}
          agrupacion={agrupacion}
          clavePeriodo={clave}
          etiquetaPeriodo={agrupacion === "todos" ? "Todo el historial" : etiquetaPeriodo(agrupacion, clave)}
          turnos={turnos}
          actividad={actividad}
          momento={new Date().toISOString()}
        />

        {foco && !reportes.some((reporte) => reporte.id === foco) ? (
          <Callout titulo="Ese reporte ya no está">
            La notificación apunta a un reporte que fue borrado.
          </Callout>
        ) : null}
      </div>
    </>
  );
}
