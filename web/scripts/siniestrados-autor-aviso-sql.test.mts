/** RPC reales en PostgreSQL aislado, sin credenciales ni Supabase. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
assert.ok(process.env.PGLITE_MODULE, "Indicá PGLITE_MODULE");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
const sql = async (nombre: string) => readFile(new URL(`../supabase/${nombre}`, import.meta.url), "utf8");
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table mensual(id bigint primary key, estado text default 'Siniestrado',
      editado_por text, editado_en timestamptz, cobrado boolean not null default false);
    create table mensual_historico(like mensual including all);
    create table siniestrados_cobros_historial(viaje_id bigint, origen text,
      cobrado_anterior boolean, cobrado_nuevo boolean, cambiado_por text);`);
  const aviso = await sql("migracion-56-siniestrados-avisado.sql");
  await db.exec(aviso.slice(0, aviso.indexOf("-- Reinstala la rotación")) + "commit;");
  await db.exec(await sql("migracion-58-siniestrados-cargado-por.sql"));
  await db.exec(`insert into mensual(id,siniestro_cargado_por) values(1,'creador@example.test'),(2,'creador@example.test');
    insert into mensual_historico(id) values(3),(4);
    select * from marcar_aviso_siniestrado(1,true,'esteban@example.test');
    select * from marcar_aviso_siniestrado(3,true,'cande@example.test');
    insert into siniestrados_avisos_historial(viaje_id,origen,avisado_anterior,avisado_nuevo,cambiado_por)
    values(4,'mensual_historico',false,true,'migracion-56');`);
  const cambio = await sql("migracion-59-siniestrados-autor-aviso.sql");
  await db.exec(cambio); await db.exec(cambio);
  const autor = async (tabla: string, id: number) => (await db.query(
    `select siniestro_cargado_por from ${tabla} where id=$1`, [id])).rows[0]?.siniestro_cargado_por;
  assert.equal(await autor("mensual", 1), "esteban@example.test", "backfill usa aviso, no creador");
  assert.equal(await autor("mensual", 2), null);
  assert.equal(await autor("mensual_historico", 3), "cande@example.test");
  assert.equal(await autor("mensual_historico", 4), null, "excluir aviso sintético");
  await db.exec(`select * from marcar_aviso_siniestrado(1,true,'otro@example.test');`);
  assert.equal(await autor("mensual", 1), "esteban@example.test", "reintento sin cambio conserva autor");
  await db.exec(`select * from marcar_aviso_siniestrado(1,false,'otro@example.test');`);
  assert.equal(await autor("mensual", 1), "esteban@example.test", "desmarcar conserva último aviso");
  await db.exec(`select * from marcar_aviso_siniestrado(1,true,'agustin@example.test');
    update mensual set siniestro_cargado_por='intruso@example.test',editado_por='editor@example.test' where id=1;`);
  assert.equal(await autor("mensual", 1), "agustin@example.test", "remarcar actualiza y editar conserva");
  await db.exec(`select * from marcar_cobro_siniestrado(2,true,'marianella@example.test');`);
  assert.equal(await autor("mensual", 2), "marianella@example.test", "aviso implícito al cobrar");
  await db.exec(`insert into mensual_historico(id,estado) select id,estado from mensual where id=1;
    delete from mensual where id=1;
    insert into mensual_historico(id) values(1) on conflict(id) do update set siniestro_cargado_por=null;`);
  assert.equal(await autor("mensual_historico", 1), "agustin@example.test", "rotación y refresco");
  await db.exec(`select * from marcar_aviso_siniestrado(3,false,'otro@example.test');
    select * from marcar_aviso_siniestrado(3,true,'noche@example.test');`);
  assert.equal(await autor("mensual_historico", 3), "noche@example.test");
  console.log("✓ Autor del aviso: backfill, RPC, reintentos, cobro, refrescos y archivado");
} finally { await db.close(); }
