import test from 'node:test';
import assert from 'node:assert/strict';
import { corregirDirectorio } from './compatibilidad-directorios.mjs';

const credencial = { id: 'postgres-prueba', name: 'Solo prueba' };
const node = (name, parameters = {}) => ({ id: name, name, type: 'n8n-nodes-base.googleSheets', typeVersion: 4.7, position: [0, 0], parameters, credentials: { googleSheetsOAuth2Api: { id: 'sheets-prueba' } } });

test('los avisos cruzan nombres normalizados y conservan el envío y su confirmación', () => {
  const original = { id: 'qttrWEVzpdcAsKAx', nodes: [
    node('Chats de los repartidores'), node('Chats de los grupos'),
    node('Casos por avisar', { query: "select id, repartidor, informacion_enviar from public.mensual where aviso = 'NO AVISADO';" }),
    node('Cruzar con el chat', { mergeByFields: { values: [{ field1: 'nombre ', field2: 'repartidor' }] } }),
    node('¿Tiene chat cargado?', { conditions: { conditions: [{ leftValue: "={{ $('Chats de los repartidores').item.json.waha }}" }] } }),
    { ...node('Avisar al repartidor'), type: 'n8n-nodes-base.httpRequest' },
    { ...node('Marcar como avisado'), type: 'n8n-nodes-base.postgres' },
  ], connections: { 'Avisar al repartidor': { main: [[{ node: 'Marcar como avisado', type: 'main', index: 0 }]] } } };
  const corrected = corregirDirectorio(original, credencial);
  assert.deepEqual(corrected.connections, original.connections);
  for (const name of ['Avisar al repartidor', 'Marcar como avisado']) assert.deepEqual(corrected.nodes.find(n => n.name === name), original.nodes.find(n => n.name === name));
  const directory = corrected.nodes.find(n => n.name === 'Chats de los repartidores');
  assert.equal(directory.type, 'n8n-nodes-base.postgres');
  assert.deepEqual(directory.credentials, { postgres: credencial });
  assert.match(directory.parameters.query, /having count\(distinct grupo_jid\) = 1/);
  assert.match(directory.parameters.query, /activo = true/);
  assert.match(corrected.nodes.find(n => n.name === 'Casos por avisar').parameters.query, /as clave_repartidor/);
  assert.deepEqual(corrected.nodes.find(n => n.name === 'Cruzar con el chat').parameters.mergeByFields.values, [{ field1: 'clave_repartidor', field2: 'clave_repartidor' }]);
  assert.equal(original.nodes[0].type, 'n8n-nodes-base.googleSheets');
  assert.deepEqual(corregirDirectorio(corrected, credencial), corrected);
});

test('CEDIS conserva la planificación y continúa aunque todavía no haya llegadas ni colectas', () => {
  const names = ['get_Id_driver', 'get_Id_driver1', 'Microsoft SQL', 'Llegadas CEDIS · sábado', 'drivers_colecta', 'Microsoft SQL1', 'get_IDs_ruta', 'get_IDs_ruta1'];
  const original = { id: 'PGHtBFcsnPtdkuDp', nodes: names.map(name => node(name)), connections: {} };
  const corrected = corregirDirectorio(original, credencial);
  for (const name of ['get_Id_driver', 'get_Id_driver1']) {
    const n = corrected.nodes.find(n => n.name === name);
    assert.match(n.parameters.query, /id_motoboy as "ID"/);
    assert.match(n.parameters.query, /grupo_jid as waha/);
  }
  for (const name of names.slice(2)) assert.equal(corrected.nodes.find(n => n.name === name).alwaysOutputData, true);
  assert.equal(corrected.nodes.find(n => n.name === 'get_IDs_ruta').type, 'n8n-nodes-base.googleSheets');
});

test('la hoja se limpia después de leer y se reemiten todas las filas conservando cabeceras', () => {
  const original = { id: 'dVobmDR20sQPFkDN', nodes: [
    node('SellerActivos', { query: 'select U.Id from Usuario U\nINNER JOIN Zona Z ON U.IdZona = Z.Id\nwhere U.IdLocalidad = 9;' }),
    node('active_sellers', { query: 'select U.Id from Usuario U\nINNER JOIN Zona Z ON U.IdZona = Z.Id\nwhere U.IdLocalidad = 9;' }),
    node('clear_sheet', { operation: 'delete', documentId: 'doc', sheetName: 'drivers', numberToDelete: 500 }),
    node('clear_sheet1', { operation: 'delete', documentId: 'doc', sheetName: 'sellers', numberToDelete: 1000 }),
  ], connections: {} };
  const corrected = corregirDirectorio(original, credencial);
  for (const name of ['SellerActivos', 'active_sellers']) {
    const query = corrected.nodes.find(n => n.name === name).parameters.query;
    assert.doesNotMatch(query, /JOIN Zona/);
    assert.match(query, /where U.IdLocalidad = 9/);
  }
  assert.equal(corrected.connections['Schedule Trigger'].main[0][0].node, 'active_drivers');
  assert.equal(corrected.connections['active_drivers'].main[0][0].node, 'clear_sheet');
  const clear = corrected.nodes.find(n => n.name === 'clear_sheet');
  assert.equal(clear.parameters.keepFirstRow, true);
  assert.equal(clear.parameters.operation, 'clear');
  assert.equal(clear.executeOnce, true);
  const restore = corrected.nodes.find(n => n.name === 'Filas de drivers leídas');
  const execute = new Function('$', restore.parameters.jsCode);
  const rows = Array.from({ length: 20 }, (_, id) => ({ json: { ID: id + 1 } }));
  assert.deepEqual(execute(() => ({ all: () => rows })), rows);
  assert.deepEqual(corregirDirectorio(corrected, credencial), corrected);
});

test('no modifica flujos ajenos ni acepta una estructura inesperada', () => {
  assert.throws(() => corregirDirectorio({ id: 'ajeno', nodes: [] }, credencial), /fuera del alcance/);
  assert.throws(() => corregirDirectorio({ id: 'qttrWEVzpdcAsKAx', nodes: [] }, credencial), /Falta el nodo/);
});

test('la plantilla importable conserva el cruce de demorados y mantiene los envíos apagados', async () => {
  const { readFileSync } = await import('node:fs');
  const template = JSON.parse(readFileSync(new URL('./03-whatsapp-apagado.json', import.meta.url), 'utf8'));
  const merge = template.nodes.find(n => n.name === 'Cruzar con el grupo');
  const source = template.nodes.find(n => n.name === 'Chats de los grupos');
  const [join] = merge.parameters.mergeByFields.values;
  assert.equal(join.field1, 'Repartidor');
  assert.match(source.parameters.query, /min\(nombre\) as "Repartidor"/);
  assert.match(source.parameters.query, /min\(grupo_jid\) as "Id Grupo"/);
  assert.equal(template.active, false);
  for (const name of ['Avisar al repartidor', 'Reclamar al grupo', 'Marcar como avisado']) {
    assert.equal(template.nodes.find(n => n.name === name).disabled, true);
  }
});
