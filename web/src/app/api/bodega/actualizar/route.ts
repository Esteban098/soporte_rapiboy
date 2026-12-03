import { sesionBodega } from "@/lib/sesion";
import { actualizarBodega } from "../nucleo";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
export async function POST() { return actualizarBodega(await sesionBodega()); }
