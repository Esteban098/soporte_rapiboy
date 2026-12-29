import test from "node:test";
import assert from "node:assert/strict";
import { abrirDetalle, guardarDetalle, leerDetalle } from "../src/lib/detalle";

test("el recorte llega a otra pestaña aun con la cuota compartida llena", t => {
  for (const lleno of [false, true]) {
    const datos = {titulo:"Casos", contexto:"Estado: Entregado", totalUniverso:10, columnas:[], filas:[{id:42}]};
    const local = new Map<string,string>();
    const sesion = new Map<string,string>();
    const urls: string[] = [];
    const destino = {opener: {} as unknown, sessionStorage: {setItem:sesion.set.bind(sesion)}, location:{replace:(url:string)=>urls.push(url)}};
    const objetos = {
      localStorage: {setItem:(k:string,v:string)=>{if(lleno) throw Error("QuotaExceededError");local.set(k,v);},getItem:local.get.bind(local)},
      sessionStorage: {getItem:sesion.get.bind(sesion)},
      window:{open:(url:string,target:string)=>{assert.equal(target,"_blank");if(url!=="about:blank")urls.push(url);return destino;}},
    };
    for(const [k,value] of Object.entries(objetos)) Object.defineProperty(globalThis,k,{configurable:true,value});
    t.after(()=>{for(const k of Object.keys(objetos)) Reflect.deleteProperty(globalThis,k);});
    const enlace = guardarDetalle(datos);
    assert.equal(urls.length, 0, "guardar el recorte no abre la pestaña por código");
    if (lleno) assert.equal(enlace, null);
    else {
      assert.ok(enlace);
      const urlEnlace = new URL(enlace, "https://example.org");
      assert.deepEqual(leerDetalle(urlEnlace.searchParams.get("d")!), datos);
    }
    abrirDetalle(datos);
    assert.equal(urls.length,1);
    const url = new URL(urls[0],"https://example.org");
    assert.equal(url.pathname,"/detalle");
    if(lleno) assert.equal(destino.opener,null);
    assert.deepEqual(leerDetalle(url.searchParams.get("d")!),datos);
  }
});

test("las horas del Tracker conservan los paquetes que forman cada barra", async () => {
  const { agruparEntregasPorHora, entregadosPorHora } = await import("../src/lib/tracker");
  const paquetes = [
    { id: 101, clasificacion: "VISITADO_ENTREGADO", fecha_visita: "2026-12-28T15:30:00Z", fecha_cambio_estado: null },
    { id: 102, clasificacion: "VISITADO_ENTREGADO", fecha_visita: null, fecha_cambio_estado: "2026-12-28T15:45:00Z" },
    { id: 103, clasificacion: "VISITADO_NO_ENTREGADO", fecha_visita: "2026-12-28T15:45:00Z", fecha_cambio_estado: null },
    { id: 104, clasificacion: "VISITADO_ENTREGADO", fecha_visita: "2026-12-28T16:00:00Z", fecha_cambio_estado: null },
  ] as const;
  const grupos = agruparEntregasPorHora([...paquetes]);
  assert.deepEqual(grupos[9].filas.map(p => p.id), [101, 102]);
  assert.deepEqual(grupos[10].filas.map(p => p.id), [104]);
  assert.deepEqual(grupos.map(({ hora, cantidad }) => ({ hora, cantidad })), entregadosPorHora([...paquetes]));
});
