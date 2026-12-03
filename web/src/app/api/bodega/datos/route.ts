import { sesionBodega } from "@/lib/sesion";
import { responderBodega } from "../nucleo";
export const dynamic = "force-dynamic";
export async function GET() { return responderBodega(await sesionBodega()); }
