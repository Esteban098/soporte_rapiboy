import { directorioGrupos } from "@/lib/mensaje-grupo";
import { operadorActual } from "@/lib/sesion";

export async function GET() {
  if (!await operadorActual()) return Response.json({}, {status:403});
  const grupos = await Promise.all([directorioGrupos("tienda"), directorioGrupos("driver")]);
  return Response.json(grupos.flat().map(({tipo,id,nombre})=>({tipo,id,nombre})), {
    headers: {"Cache-Control":"private, no-store"},
  });
}
