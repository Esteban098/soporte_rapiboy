/** PostgreSQL aislado: no usa Supabase ni credenciales. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
assert.ok(process.env.PGLITE_MODULE, "Indicá PGLITE_MODULE con una instalación temporal de @electric-sql/pglite");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated;
    create table mensual(id bigint primary key, estado text, editado_por text);
    create table mensual_historico(like mensual including all);
    insert into mensual values(1,'Siniestrado','ultimo-editor@example.test');`);
  const sql = await readFile(new URL("../supabase/migracion-58-siniestrados-cargado-por.sql", import.meta.url), "utf8");
  await db.exec(sql); await db.exec(sql);
  const autor = async (tabla: string, id: number) => (await db.query(`select siniestro_cargado_por from ${tabla} where id=$1`, [id])).rows[0]?.siniestro_cargado_por;
  assert.equal(await autor("mensual", 1), null, "no atribuir el alta al último editor");
  await db.exec(`insert into mensual(id,estado,siniestro_cargado_por) values(2,'Siniestrado','autor@example.test');
    update mensual set editado_por='editor@example.test',siniestro_cargado_por=null where id=2;`);
  assert.equal(await autor("mensual", 2), "autor@example.test");
  await db.exec(`insert into mensual(id,estado,siniestro_cargado_por) values(2,'Siniestrado','otro@example.test')
    on conflict(id) do update set siniestro_cargado_por=excluded.siniestro_cargado_por;`);
  assert.equal(await autor("mensual", 2), "autor@example.test", "upsert no reemplaza al autor");
  await db.exec(`begin;
    insert into mensual_historico(id,estado,editado_por) select id,estado,editado_por from mensual where id=2;
    delete from mensual where id=2; commit;`);
  assert.equal(await autor("mensual_historico", 2), "autor@example.test", "la rotación no necesita incluir la columna nueva");
  await db.exec(`update mensual_historico set estado='Entregado',siniestro_cargado_por=null,editado_por='nuevo-editor@example.test' where id=2;`);
  assert.equal(await autor("mensual_historico", 2), "autor@example.test");
  await db.exec(`insert into mensual_historico(id,estado) values(3,'Siniestrado');`);
  assert.equal(await autor("mensual_historico", 3), null, "las altas automáticas no inventan un usuario");
  await db.exec(sql);
  assert.equal(await autor("mensual_historico", 2), "autor@example.test", "reinstalar conserva los autores");
  console.log("✓ Autor de siniestros: altas, refrescos, upserts, rotación e idempotencia correctos");
} finally { await db.close(); }
