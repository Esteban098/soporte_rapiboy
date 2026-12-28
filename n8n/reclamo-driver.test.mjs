import test from "node:test";
import assert from "node:assert/strict";
import { preparar, confirmar, flujo } from "./reclamo-driver.mjs";

const solicitud = { id:"34000000", accion:"enviar", chatId:"otro" };
const viaje = { id:34000000, evento:12, driverId:55, domicilio:"Calle 1", poligono:"Centro", fecha:"01/12/2026 11:20", foto:"https://files.rapiboy.com/imagen.jpg" };
const destino = { driver:"Prueba", grupo:"123@g.us" };
const ahora = Date.now();

test("usa el grupo y la foto de la entrega, ignora el destino del solicitante", () => {
  const {payload} = preparar(solicitud, viaje, destino, {}, ahora);
  assert.equal(payload.chatId, destino.grupo);
  assert.equal(payload.file.url, viaje.foto);
  for (const campo of [solicitud.id,viaje.domicilio,viaje.poligono,viaje.fecha]) assert.ok(payload.caption.includes(campo));
});

test("sin entrega, reserva, grupo operativo, datos o evidencia válida, no envía", () => {
  for (const cambio of [{id:1},{evento:null},{driverId:null},{poligono:" "},{domicilio:null},{foto:"https://files.rapiboy.com.ejemplo.com/a.jpg"}]) {
    assert.equal(preparar(solicitud,{...viaje,...cambio},destino,{},ahora).enviar,false);
  }
  for (const grupo of [null,"123@c.us"]) assert.equal(preparar(solicitud,viaje,{...destino,grupo},{},ahora).codigo,"grupo");
  const prueba = preparar({...solicitud,accion:"simular"},viaje,destino,{},ahora);
  assert.equal(prueba.enviar,false);
  assert.equal(prueba.payload,undefined);
});

test("solo registra una aceptación con ID y bloquea repeticiones por 24h", () => {
  const memoria = {};
  const prepararAhora = t => preparar(solicitud,viaje,destino,memoria,t);
  const p = prepararAhora(ahora);
  assert.equal(confirmar(p,{error:"fallo"},memoria,ahora).codigo,"incierto");
  assert.equal(prepararAhora(ahora).enviar,true);
  assert.equal(confirmar(p,{id:"msg"},memoria,ahora).codigo,"aceptado");
  assert.equal(prepararAhora(ahora+1).codigo,"repetido");
  assert.equal(prepararAhora(ahora+86400000).enviar,true);
  assert.equal(flujo.connections["Enviar foto"].main[1][0].node,"Sin envío");
});
