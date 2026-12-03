import { sesionBodega } from "@/lib/sesion";
import { responderPaquetesBodega } from "../nucleo";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return responderPaquetesBodega(await sesionBodega(), new URL(request.url).searchParams.get("driver"));
}
