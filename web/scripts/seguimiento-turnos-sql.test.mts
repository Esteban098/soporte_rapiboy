import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
assert.ok(process.env.PGLITE_MODULE,"Indicá PGLITE_MODULE");
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table perfiles(id uuid primary key default gen_random_uuid(),email text unique,nombre text,activo boolean,rol text);
    insert into perfiles(email,nombre,activo,rol) values
      ('esteban@rapiboy.com','Esteban',true,'admin'),('candelaria@rapiboy.com','Cande',true,'operador'),
      ('marianela@rapiboy.com','Marianela',true,'operador'),('agustin@rapiboy.com','Agustin',true,'operador'),('comercial@prueba.invalid','Comercial',true,'comercial');
    create table seguimiento(id uuid primary key,caso_id text,created_at timestamptz default now(),comentario_original text,creado_por text,estado text default 'abierto',abierto_en timestamptz default now(),tomado_por text,tomado_en timestamptz,atendido_por text,atendido_en timestamptz,comentario_actualizado_por text,comentario_actualizado_en timestamptz);
    create table notificaciones(id uuid primary key default gen_random_uuid(),destinatario text,tipo text,autor text,seguimiento_id uuid,caso_id text,extracto text,clave text,unique(destinatario,clave));
    insert into seguimiento(id,caso_id,comentario_original,creado_por,tomado_por,tomado_en) values('11111111-1111-4111-8111-111111111111','123','Comentario original','esteban@rapiboy.com','esteban@rapiboy.com',now());`);
  const migracion=await readFile(new URL("../supabase/migracion-54-seguimiento-turnos.sql",import.meta.url),"utf8");
  await db.exec(migracion);
  const fila=async()=>(await db.query("select * from seguimiento")).rows[0];
  const original=await fila();
  const operar=async(actor:string,accion:string,version:number,texto="",proximo:string|null=null)=>{
    const r=await db.query(`select seguimiento_operar_turno('11111111-1111-4111-8111-111111111111',$1,$2,$3,$4,$5,now()+interval '1 day','manana','2026-11-16',null,array['agustin@rapiboy.com','comercial@prueba.invalid']) as r`,[actor,accion,version,texto,proximo]);
    return r.rows[0].r;
  };
  assert.equal(original.flujo_etapa,"en_atencion");
  assert.equal((await db.query("select * from seguimiento_actividad")).rows.length,1);
  assert.equal((await operar('agustin@rapiboy.com','COMENTARIO',0,'Novedad de tarde')).ok,true);
  assert.equal((await fila()).tomado_por,'esteban@rapiboy.com');
  assert.equal((await fila()).comentario_original,'Comentario original');
  assert.equal((await operar('esteban@rapiboy.com','PASE',Number((await fila()).flujo_version),'Cliente informado','Confirmar mañana')).ok,true);
  const pase=await fila();
  assert.equal(pase.estado,'abierto');assert.equal(pase.tomado_por,null);assert.equal(pase.proximo_paso,'Confirmar mañana');
  assert.equal(String(pase.abierto_en),String(original.abierto_en));assert.equal(pase.creado_por,original.creado_por);
  assert.equal((await operar('agustin@rapiboy.com','CONTINUAR',Number(pase.flujo_version))).ok,true);
  assert.equal((await operar('candelaria@rapiboy.com','CONTINUAR',Number(pase.flujo_version))).ok,false,'no pisar una gestión concurrente');
  assert.equal((await operar('candelaria@rapiboy.com','PASE',Number((await fila()).flujo_version),'','Esperar')).ok,false,'otro operador no entrega un caso ajeno');
  await assert.rejects(operar('comercial@prueba.invalid','COMENTARIO',0,'No permitido'));
  assert.equal((await db.query("select count(*)::int as n from notificaciones where destinatario='comercial@prueba.invalid'")).rows[0].n,0);
  assert.equal((await operar('agustin@rapiboy.com','ESPERA',Number((await fila()).flujo_version),'','Esperar tienda')).ok,true);
  assert.equal((await fila()).flujo_etapa,'en_espera');
  const resumen=await db.query("select * from seguimiento_resumen_actividad(array['11111111-1111-4111-8111-111111111111'::uuid],'esteban@rapiboy.com')");
  assert.ok(Number(resumen.rows[0].nuevas)>0);
  await db.query("select seguimiento_marcar_leido('11111111-1111-4111-8111-111111111111','esteban@rapiboy.com',$1)",[resumen.rows[0].ultima_en]);
  assert.equal(Number((await db.query("select * from seguimiento_resumen_actividad(array['11111111-1111-4111-8111-111111111111'::uuid],'esteban@rapiboy.com')")).rows[0].nuevas),0);
  assert.equal((await operar('esteban@rapiboy.com','CIERRE',Number((await fila()).flujo_version))).ok,true);
  assert.equal((await operar('agustin@rapiboy.com','REAPERTURA',Number((await fila()).flujo_version))).ok,true);
  assert.equal((await db.query("select actor from seguimiento_actividad where tipo='REAPERTURA'")).rows[0].actor,'agustin@rapiboy.com');
  assert.equal((await fila()).proximo_paso,null);
  await db.exec("update perfiles set seguimiento_turno_semana='tarde' where email='candelaria@rapiboy.com'");
  await db.exec(migracion);
  assert.equal((await db.query("select seguimiento_turno_semana as turno from perfiles where email='candelaria@rapiboy.com'")).rows[0].turno,'tarde','reinstalar no pisa preferencias');
  await db.exec("set role anon");
  await assert.rejects(db.query("select seguimiento_operar_turno('11111111-1111-4111-8111-111111111111','esteban@rapiboy.com','CIERRE',0)"));
  await db.exec("reset role");
  console.log("✓ Migración, permisos, comentarios independientes, pase, concurrencia, espera, lectura y auditoría");
} finally { await db.close(); }
