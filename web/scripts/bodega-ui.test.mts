import assert from "node:assert/strict";
import { chromium } from "playwright";
import { armarBodega, type DetalleDriverBodega, type PaqueteBodega } from "../src/lib/bodega";
import { diaDeOperacion } from "../src/lib/tracker";

// APIs e imágenes interceptadas: no ejecuta n8n ni escribe en Supabase.
const dia = diaDeOperacion();
const paquetes: PaqueteBodega[] = Array.from({ length: 120 }, (_, i) => ({
  id_viaje: i + 1, id_motoboy: Math.floor(i / 40) + 1, id_ruta: Math.floor(i / 40) + 1,
  id_flex: i % 5 ? String(i + 100) : null,
  nombre_estado: i % 10 < 7 ? "Entregado" : i % 10 === 7 ? "Pedido no entregado" : "Para retirar",
  activo_en_ruta: true, visitado: i % 10 < 8, fecha_visita: i % 10 < 8 ? new Date().toISOString() : null,
  fecha_retirado: i < 40 || i % 10 < 8 ? new Date(Date.now() - 3600000).toISOString() : null,
  sincronizado_en: new Date().toISOString(),
}));
const posiciones = [
  { id_motoboy: 1, nombre: "Repartidor Centro", apellido: null, latitud: 19.43, longitud: -99.13, fecha_ultima_posicion: new Date().toISOString() },
  { id_motoboy: 2, nombre: "Repartidor Norte", apellido: null, latitud: 19.5, longitud: -99.14, fecha_ultima_posicion: new Date(Date.now() - 20 * 60000).toISOString() },
  { id_motoboy: 3, nombre: "Repartidor Sur", apellido: null, latitud: null, longitud: null, fecha_ultima_posicion: null },
];
let datos = armarBodega(paquetes, posiciones, [], dia);
const detalle = (id: number): DetalleDriverBodega => ({ idDriver: id, dia, aviso: null,
  paquetes: paquetes.filter((p) => p.id_motoboy === id).map((p, i) => ({
    id: p.id_viaje, estado: p.nombre_estado!, tienda: "Tienda de prueba", domicilio: `Calle del Sol ${i + 25}, Colonia Centro`, orden: i + 1,
    posicion: i === 39 ? null : { lat: 19.43 + Math.floor(i / 10) * 0.006, lon: -99.15 + (i % 10) * 0.005 },
    evidencias: i === 0 ? [{ id: `e-${p.id_viaje}`, url: "https://evidencia.prueba.invalid/foto.svg", fecha: new Date().toISOString(), origen: "analisis" }] : [],
  })),
});
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.clock.install();
  const errores: string[] = [];
  page.on("pageerror", (e) => errores.push(e.message));
  let llamadas = 0, lecturas = 0, detalles = 0;
  let liberarPrimera!: () => void, liberarManual!: () => void;
  const primera = new Promise<void>((r) => { liberarPrimera = r; });
  const manual = new Promise<void>((r) => { liberarManual = r; });
  await page.route("https://evidencia.prueba.invalid/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="280"><rect width="400" height="280" fill="#edf0e9"/><rect x="105" y="45" width="190" height="185" rx="5" fill="#bc8a52"/><path d="M200 45v185" stroke="#edcea8" stroke-width="22"/><rect x="125" y="115" width="70" height="65" fill="white"/><text x="200" y="260" text-anchor="middle" font-family="sans-serif" fill="#333">Evidencia sintética de prueba</text></svg>' }));
  await page.route("**/api/bodega/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith("/actualizar")) {
      llamadas++;
      if (llamadas === 1) await primera;
      if (llamadas === 2) await manual;
      await route.fulfill({ json: { ok: true, resultados: [{ ok: true, tipo: "drivers" }, { ok: true, tipo: "paquetes" }] } });
    } else if (u.pathname.endsWith("/paquetes")) {
      detalles++;
      await route.fulfill({ json: { ok: true, datos: detalle(Number(u.searchParams.get("driver"))) } });
    } else { lecturas++; await route.fulfill({ json: { ok: true, datos } }); }
  });
  await page.goto((process.env.BODEGA_UI_URL ?? "http://127.0.0.1:3015") + "/bodega");
  const boton = page.getByRole("button", { name: "Actualizar todo" });
  await boton.waitFor();
  assert.equal(await boton.isEnabled(), true, "La carga inicial no debe bloquear el botón manual");
  liberarPrimera();
  await page.getByText("84 de 120 paquetes", { exact: true }).waitFor();
  await page.clock.fastForward(90000);
  assert.equal(llamadas, 1, "No debe haber sincronización periódica");
  assert.equal(lecturas, 1, "No debe haber lecturas cada 15 segundos");
  await boton.click();
  await page.getByRole("button", { name: "Actualizando…" }).waitFor();
  liberarManual();
  await page.getByText("Paquetes y posiciones actualizados.").waitFor();
  assert.equal(llamadas, 2);

  await page.addStyleTag({ content: "nextjs-portal { display:none !important; }" });
  for (const tema of ["light", "dark"]) for (const ancho of [360, 390, 768]) {
    await page.setViewportSize({ width: ancho, height: 844 });
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), tema);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow en ${ancho}px ${tema}`);
    await page.screenshot({ path: `/private/tmp/bodega-v2-${tema}-${ancho}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const tarjetas = page.locator('section[aria-label="SLA por repartidor"] > details');
  await page.getByLabel("Ordenar repartidores").selectOption("nombre");
  assert.match(await tarjetas.first().innerText(), /Repartidor Centro/);
  const norte = tarjetas.filter({ has: page.locator("summary", { hasText: "Repartidor Norte" }) });
  await norte.locator("summary").click({ position: { x: 80, y: 20 } });
  await norte.getByRole("button", { name: "Ver ruta" }).click();
  const dialogo = page.getByRole("dialog", { name: "Repartidor Norte" });
  await dialogo.locator('g[role="button"]').first().waitFor();
  assert.equal(await dialogo.locator('g[role="button"]').count(), 39);
  const pin = dialogo.locator('g[role="button"][aria-label^="Paquete 41:"]');
  await pin.focus(); await pin.press("Enter");
  await dialogo.getByAltText("Evidencia del paquete 41").waitFor();
  assert.ok((await dialogo.innerText()).includes("Calle del Sol 25, Colonia Centro"));
  const previas = detalles;
  await page.clock.fastForward(90000);
  assert.equal(detalles, previas, "El detalle tampoco debe tener polling");
  await page.screenshot({ path: "/private/tmp/bodega-v2-mapa.png", fullPage: true });
  await dialogo.getByRole("tab", { name: "Paquetes y evidencias" }).click();
  await dialogo.getByAltText("Evidencia del paquete 41").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "/private/tmp/bodega-v2-evidencia.png" });
  await dialogo.getByRole("button", { name: "Cerrar ventana" }).click();

  await page.getByRole("searchbox").fill("Sur");
  const sur = tarjetas.filter({ has: page.locator("summary", { hasText: "Repartidor Sur" }) });
  await sur.getByRole("button", { name: "Por salir", exact: true }).click();
  const dialogoSur = page.getByRole("dialog", { name: "Repartidor Sur" });
  await dialogoSur.getByRole("tab", { name: "Mapa de ruta" }).click();
  await dialogoSur.locator('g[role="button"]').first().waitFor();
  assert.equal(await dialogoSur.locator('g[role="button"]').count(), 39, "Sin GPS del driver también se ven los paquetes");
  await page.keyboard.press("Escape");
  await page.getByRole("searchbox").fill("");
  datos = armarBodega(paquetes.map((p) => ({ ...p, fecha_retirado: new Date(Date.now() - 60000).toISOString() })), posiciones, [], dia);
  await boton.click();
  await page.getByText("Todos en ruta", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Ver estado de salida de todos los repartidores" }).click();
  assert.ok(await page.getByRole("dialog", { name: "Salida de repartidores" }).isVisible());
  assert.equal(await page.getByRole("dialog").getByText("En ruta", { exact: true }).count(), 3);
  assert.deepEqual(errores, []);
  console.log("✓ Bodega: móvil claro/oscuro, orden, domicilios, paquetes en mapa, evidencias y actualización solo al recargar/pulsar");
} finally { await browser.close(); }
