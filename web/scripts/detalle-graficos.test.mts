import test from "node:test";
import assert from "node:assert/strict";
import { abrirDetalle, leerDetalle } from "../src/lib/detalle";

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
    abrirDetalle(datos);
    assert.equal(urls.length,1);
    const url = new URL(urls[0],"https://example.org");
    assert.equal(url.pathname,"/detalle");
    if(lleno) assert.equal(destino.opener,null);
    assert.deepEqual(leerDetalle(url.searchParams.get("d")!),datos);
  }
});
