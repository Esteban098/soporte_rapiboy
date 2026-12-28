import test from "node:test";
import assert from "node:assert/strict";
import { validar, preparar, confirmar, flujo } from "./mensaje-grupo.mjs";

const entrada={accion:"enviar",operador:"test",id:55,tipo:1,grupo:"123@g.us",texto:"Buenas tardes",solicitud:"a".repeat(64)};
const filas=[{grupo_jid:entrada.grupo}];

test("solo un grupo coincidente, nunca contactos ni simulaciones",()=>{
  assert.throws(()=>validar({...entrada,grupo:"123@c.us"}));
  assert.throws(()=>validar({...entrada,id:"55"}));
  for(const destinos of [[],[...filas,...filas],[{grupo_jid:"555@g.us"}]]) {
    assert.equal(preparar(entrada,destinos,{},Date.now()).enviar,false);
  }
  assert.equal(preparar({...entrada,accion:"simular"},filas,{},Date.now()).enviar,false);
  assert.equal(flujo.connections.Texto,undefined);
});

test("no repite una solicitud aceptada dentro de cinco minutos",()=>{
  const memoria={}, t=Date.now();
  const p=preparar(validar(entrada),filas,memoria,t);
  assert.equal(p.payload.chatId,entrada.grupo);
  assert.equal(confirmar(p.solicitud,{error:"fallo"},memoria,t).codigo,"incierto");
  assert.equal(preparar(entrada,filas,memoria,t).enviar,true);
  confirmar(p.solicitud,{id:"mensaje"},memoria,t);
  assert.equal(preparar(entrada,filas,memoria,t+1).codigo,"repetido");
  assert.equal(preparar(entrada,filas,memoria,t+300000).enviar,true);
});
