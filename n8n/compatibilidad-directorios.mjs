import { readFileSync } from 'node:fs';

const sql = (nombre) => readFileSync(new URL(`sql/${nombre}.sql`, import.meta.url), 'utf8');
export const FLUJOS_DIRECTORIO = [
  'qttrWEVzpdcAsKAx', 'PGHtBFcsnPtdkuDp', 'w6xCmiaTXPt1RdCk', 'dVobmDR20sQPFkDN',
];

/** Aplica cambios acotados a una copia; conserva conexiones y nodos de envío. */
export function corregirDirectorio(original, credencialPostgres) {
  const flujo = structuredClone(original);
  const requerir = (nombre) => {
    const nodo = flujo.nodes.find((n) => n.name === nombre);
    if (!nodo) throw new Error(`Falta el nodo ${nombre}`);
    return nodo;
  };
  const lectura = (nombre, porNombre = false) => {
    const nodo = requerir(nombre);
    nodo.type = 'n8n-nodes-base.postgres';
    nodo.typeVersion = 2.6;
    nodo.parameters = { operation: 'executeQuery', query: sql(porNombre ? 'directorio-drivers-por-nombre' : 'directorio-drivers-grupos'), options: {} };
    nodo.credentials = { postgres: structuredClone(credencialPostgres) };
    nodo.executeOnce = true;
    nodo.notes = 'Directorio operativo de Supabase; no depende de DB_Webhook ni de fórmulas de Google Sheets.';
  };

  if (flujo.id === 'qttrWEVzpdcAsKAx') {
    lectura('Chats de los repartidores', true);
    lectura('Chats de los grupos', true);
    const casos = requerir('Casos por avisar');
    const q = casos.parameters.query;
    if (!q.includes('as clave_repartidor')) {
      if (!/select\s+id,\s*repartidor,\s*informacion_enviar/i.test(q)) throw new Error('La consulta de avisos cambió; revisar antes de actualizar');
      casos.parameters.query = q.replace(/select\s+id,\s*repartidor,\s*informacion_enviar/i,
        "select id, repartidor, informacion_enviar, lower(regexp_replace(translate(btrim(repartidor), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'), '\\s+', ' ', 'g')) as clave_repartidor");
    }
    requerir('Cruzar con el chat').parameters.mergeByFields.values = [{ field1: 'clave_repartidor', field2: 'clave_repartidor' }];
    for (const c of requerir('¿Tiene chat cargado?').parameters.conditions.conditions) {
      if (typeof c.leftValue === 'string' && c.leftValue.includes("$('Chats de los repartidores')")) c.leftValue = '={{ $json.waha }}';
    }
  } else if (flujo.id === 'PGHtBFcsnPtdkuDp') {
    lectura('get_Id_driver');
    lectura('get_Id_driver1');
    // Sin llegadas o sin colectas el selector debe seguir evaluando los drivers.
    for (const nombre of ['Microsoft SQL', 'Llegadas CEDIS · sábado', 'drivers_colecta', 'Microsoft SQL1', 'get_IDs_ruta', 'get_IDs_ruta1']) requerir(nombre).alwaysOutputData = true;
  } else if (flujo.id === 'w6xCmiaTXPt1RdCk') {
    lectura('get_Id_driver1');
  } else if (flujo.id === 'dVobmDR20sQPFkDN') {
    // Zona no aporta columnas ni filtros de negocio y ya no tiene permiso SELECT.
    for (const nombre of ['SellerActivos', 'active_sellers']) {
      const nodo = requerir(nombre);
      nodo.parameters.query = nodo.parameters.query.replace(/^[ \t]*INNER JOIN Zona Z ON U\.IdZona = Z\.Id[ \t]*\r?\n/gim, '');
    }
    for (const [trigger, fuente, limpiar, append, restaurar] of [
      ['Schedule Trigger', 'active_drivers', 'clear_sheet', 'Append row in sheet', 'Filas de drivers leídas'],
      ['Schedule Trigger1', 'active_sellers', 'clear_sheet1', 'Append row in sheet1', 'Filas de sellers leídas'],
    ]) {
      const limpieza = requerir(limpiar);
      const { documentId, sheetName } = limpieza.parameters;
      limpieza.parameters = { operation: 'clear', documentId, sheetName, clear: 'wholeSheet', keepFirstRow: true };
      limpieza.executeOnce = true;
      limpieza.notes = 'Primero consulta el origen. Limpia valores conservando cabeceras; funciona también si solo queda una fila.';
      const node = { id: `restaurar-${fuente}`, name: restaurar, type: 'n8n-nodes-base.code', typeVersion: 2,
        position: [limpieza.position[0] + 180, limpieza.position[1]],
        parameters: { jsCode: `return $('${fuente}').all();` } };
      if (!flujo.nodes.some((n) => n.name === restaurar)) flujo.nodes.push(node);
      const edge = (name) => ({ main: [[{ node: name, type: 'main', index: 0 }]] });
      flujo.connections[trigger] = edge(fuente);
      flujo.connections[fuente] = edge(limpiar);
      flujo.connections[limpiar] = edge(restaurar);
      flujo.connections[restaurar] = edge(append);
    }
  } else throw new Error('Flujo fuera del alcance de esta corrección');
  return flujo;
}
