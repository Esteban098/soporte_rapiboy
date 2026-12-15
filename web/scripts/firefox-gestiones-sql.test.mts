import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const flujo = JSON.parse(readFileSync(new URL("../../n8n/07-firefox-gestiones.json", import.meta.url), "utf8"));
const nodo = (nombre: string) => flujo.nodes.find((n: { name: string }) => n.name === nombre).parameters;
const captura = {
  body: "***Pedido:*** 33047437 - 48669881276 - 9007199254740993\n\nEntregar en: Calle de Prueba 341, Edificio A, depto. 1004.",
  operator: "Prueba local",
};

test("el encabezado con tres identificadores conserva el ID interno", () => {
  const validar = new Function("$json", "$", nodo("Validar interpretación").jsCode);
  const resultado = validar({ output_text: JSON.stringify({
    idPedido: "9007199254740993", reclamoTienda: "DIRECCION Y NUMERO",
    ubicacion: "Calle de Prueba 341, Edificio A, depto. 1004.", confianza: 0.95,
  }) }, () => ({ first: () => ({ json: captura }) }));
  assert.equal(resultado.listo, true);
  assert.equal(resultado.idPedido, "33047437");
  assert.match(resultado.ubicacion, /depto\. 1004/);
});

test("el pedido compuesto con teléfono alterno se interpreta aun si la IA lo rechaza", () => {
  const validar = new Function("$json", "$", nodo("Validar interpretación").jsCode);
  const body = "Buen dia\n\n**Pedido:* 33585487-2000020200769000\n*Se solicita:* comparto numero alterno 56 3448 4492";
  for (const output_text of ["no es JSON", "null", JSON.stringify({
    idPedido: "2000020200769000", reclamoTienda: "SEGUIMIENTO",
    confianza: 0.4, requiereRevision: true,
  })]) {
    const resultado = validar({ output_text }, () => ({ first: () => ({ json: { ...captura, body } }) }));
    assert.equal(resultado.listo, true);
    assert.equal(resultado.idPedido, "33585487");
    assert.equal(resultado.reclamoTienda, "NUMERO ALTERNO");
    assert.equal(resultado.telefono, "56 3448 4492");
    assert.equal(resultado.ubicacion, "");
    assert.equal(resultado.operator, captura.operator);
  }
});

test("los teléfonos explícitos preservan su formato sin usar la referencia como teléfono", () => {
  const validar = new Function("$json", "$", nodo("Validar interpretación").jsCode);
  for (const ids of ["33585487", "33585487-2000020200769000", "33585487 - 48669881276 - 2000020200769000"]) {
    for (const telefono of ["56 3448 4492", "+52 56 3448 4492"]) {
      const body = `**Pedido:** ${ids}\n**Se solicita:** teléfono alternativo: ${telefono}`;
      const resultado = validar({ output_text: "{}" }, () => ({ first: () => ({ json: { ...captura, body } }) }));
      assert.equal(resultado.listo, true);
      assert.equal(resultado.telefono, telefono);
      assert.equal(resultado.idPedido, "33585487");
    }
  }
});

test("los mensajes ambiguos no evitan la revisión manual", () => {
  const validar = new Function("$json", "$", nodo("Validar interpretación").jsCode);
  for (const body of [
    "Pedido: 33585487-2000020200769000\nSe solicita: comparto numero alterno 2000020200769000",
    "Pedido: 33585487\nPedido: 33585488\nSe solicita: numero alterno 56 3448 4492",
    "Pedido: 33585487\nSe solicita: numero alterno 56 3448 4492 o 55 1234 5678",
    "Pedido: 33585487\nSe solicita: numero alterno 5634484492\nNo usar ese número",
    "Pedido: 33585487\nSe solicita: numero alterno 1234567",
  ]) {
    const resultado = validar({ output_text: JSON.stringify({ requiereRevision: true, confianza: 0.2 }) }, () => ({ first: () => ({ json: { ...captura, body } }) }));
    assert.equal(resultado.listo, false);
  }
});
