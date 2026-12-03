import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

if (!process.env.PGLITE_MODULE) throw Error("Indicá PGLITE_MODULE con la ruta de una instalación temporal de PGlite.");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
try {
  await db.exec(`create type public.rol_perfil as enum ('admin','operador','comercial');
    create table public.tracker_paquetes(id_viaje bigint primary key,id_reserva bigint,fecha_ruta date);`);
  const sql = readFileSync(new URL("../supabase/migracion-55-bodega-sla.sql", import.meta.url), "utf8");
  await db.exec(sql);
  await db.exec(sql);
  await db.exec(`insert into public.tracker_paquetes values(1,10,'2026-12-01','2026-12-01T18:00:00Z');`);
  const retiro = async () => (await db.query("select fecha_retirado::text as fecha from public.tracker_paquetes where id_viaje=1")).rows[0].fecha;
  await db.exec("update public.tracker_paquetes set fecha_retirado=null where id_viaje=1");
  assert.ok(await retiro());
  // Un upsert antiguo que no nombra la columna no debe heredar la marca al
  // cambiar la reserva ni al comenzar una jornada nueva.
  await db.exec("update public.tracker_paquetes set id_reserva=11 where id_viaje=1");
  assert.equal(await retiro(), null);
  await db.exec("update public.tracker_paquetes set fecha_retirado='2026-12-01T20:00:00Z' where id_viaje=1");
  await db.exec("update public.tracker_paquetes set fecha_ruta='2026-12-02' where id_viaje=1");
  assert.equal(await retiro(), null);
  const roles = (await db.query("select enum_range(null::public.rol_perfil)::text as roles")).rows[0].roles;
  assert.match(roles, /bodeguero/);
  console.log("✓ Migración repetible: rol Bodeguero, retiro conservado y reinicio por reserva/jornada");
} finally { await db.close(); }
