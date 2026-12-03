# SLA de Bodega

Pantalla `/bodega`, diseñada para celular. Resume el SLA de la jornada actual
de México y permite desplegar cada repartidor, filtrar por nombre/ID y estado
de salida, ordenar por nombre/SLA/pendientes/cantidad de paquetes/salida y abrir
una ventana con mapa, paquetes asignados y sus evidencias. El contador principal
muestra paquetes, no cantidad de rutas. Usa la estética del tablero y colores
operativos compartidos con fondos definidos para cada indicador.

## Acceso

Desde Perfiles, el administrador puede crear o editar un usuario y elegir
**Bodeguero · solo SLA de Bodega**. Ese usuario entra directamente a `/bodega`;
no tiene acceso a Perfil, Live Tracker, Asistente, Seguimiento ni al resto del
tablero. Cuenta con selector de tema y cierre de sesión en la propia pantalla.
Admin y Operador también pueden entrar desde Herramientas → SLA de Bodega.
Comercial queda excluido.

El control se aplica en el proxy y en los endpoints. Las acciones anteriores
siguen usando la sesión de soporte, que excluye a Bodeguero. La extensión del
Asistente también rechaza este rol. El ingreso con Google consulta el perfil
existente para conservar sus restricciones y rechazar perfiles desactivados.
Después de cambiar el rol de una sesión ya abierta, volver a iniciar sesión,
como exige el esquema existente de roles en JWT.

## Instalación y fuentes

1. Aplicar `supabase/migracion-55-bodega-sla.sql`. Agrega el valor al enum real
   `rol_perfil`, la columna `tracker_paquetes.fecha_retirado` y su trigger.
   Se puede repetir. No cambia perfiles existentes ni elimina datos.
2. Instalar/activar `n8n/22-bodega-sla.json`. La instancia configurada tiene
   el flujo `PV2A1QWqe4tS1U8D`, en el proyecto personal de Esteban Larcher.
3. Publicar la web. No requiere crear tablas paralelas de paquetes o drivers.

El flujo tiene dos webhooks POST con Header Auth `X-Rapiboy-Token`:
`/webhook/bodega-paquetes` y `/webhook/bodega-posiciones`. Reutilizan la
credencial ya utilizada por Devoluciones. La web usa el valor servidor
`N8N_TOKEN_DEVOLUCIONES` y deriva el host desde `N8N_WEBHOOKS_TRACKER_PAQUETES`
o `N8N_WEBHOOKS_TRACKER_POSICIONES`, las conexiones existentes del Tracker.
No poner el token en variables `NEXT_PUBLIC_*` ni en el navegador.

`n8n/tracker-bodega-sla.sql` consulta el universo existente: reservas de la
jornada no canceladas, sellers de localidad 9 y modalidad 5. Usa el índice
real `IX_IdReserva_IdModalidad_IdViajeOnDemand_IdLocalidad_Fecha` de Viaje
y devuelve un único JSON para evitar miles de serializaciones en n8n.
No consulta fotografías ni HistorialViaje. Incluye coordenadas y domicilio de
destino de `Viaje` para que los paquetes sean visibles en el mapa. Las columnas
de fotografías, teléfonos y estado MELI no se nombran en su upsert: conserva el
resto del detalle que carga Live Tracker. Las posiciones usan la consulta existente
que elige la última ubicación válida de GPS o evento atribuido por reserva.

La lectura general selecciona solo cifras, nombres de repartidores y posiciones.
El endpoint `/api/bodega/paquetes?driver=ID` carga a pedido los paquetes activos
no cancelados del driver y la jornada vigente. Incluye sus domicilios,
coordenadas y fotografías. Prioriza las copias vigentes de
`evidencias_entrega_revision.foto_ruta`, con URLs firmadas por 15 minutos: son
las mismas fotos del análisis, independientemente de su calidad o decisión.
Si no hay copia, muestra `tracker_paquetes.evidencia_foto` identificada como
evidencia del viaje. No consulta teléfono, destinatario, notas internas ni score;
no dispara análisis ni guarda nuevas copias. Se mantiene la retención de 7 días.

## Cálculos

- **Viajes**: paquetes activos y no cancelados. Los estados desconocidos
  permanecen en el denominador. Se informa aparte cancelados y fuera de ruta.
- **SLA**: entregados / viajes. No entregados utiliza el desenlace compartido
  de `tracker.ts`. Pendientes es el resto. Un universo vacío muestra `—`.
- **Visitados**: indicador de visita, fecha de visita o estado Entregado.
  La fecha viene de `Viaje.FechaUltimaVisita`, verificada en RapiboyData;
  `VisitadoMotoboy` por sí solo puede estar falso en viajes ya entregados.
- **Antes de 21 h MX**: visitados con fecha en la jornada de México y hora
  anterior a las 21:00, sobre el total de viajes. Equivale a las 00:00 ARG del
  día siguiente. Las visitas sin hora no se inventan y se informan aparte.
- **Visitados Flex**: visitados con `Viaje.IdFlex` informado y distinto de
  cero / total de viajes Flex.
- **Rutas**: IDs únicos de `Viaje.IdRuta`. Finalizadas cuando todos sus viajes
  activos tienen desenlace resuelto; sin iniciar cuando ninguno tiene retiro
  o visita; abiertas las restantes. Es un indicador operativo derivado de los
  paquetes, no una copia de la marca administrativa de cierre de reserva.
- **Salida por repartidor**: todos sus paquetes tienen retiro observado,
  visita o entrega. Una visita o entrega acredita salida física aunque la
  pantalla se haya abierto después; no permite inventar la hora de retiro.
  El estado de retiro verificado es `IdEstado = 12`, «Retirado en camino a
  destino». Su `FechaCambioEstado` se conserva en `fecha_retirado` al avanzar
  el estado y se limpia si cambia la reserva o jornada. La hora de salida
  completa se muestra solo cuando todos tienen hora de retiro conocida.
- **Salida global**: repartidores con retiro completo / repartidores con
  paquetes. Los paquetes sin driver cuentan en el SLA y se señalan aparte;
  impiden afirmar que todos salieron.

Los nombres del sistema conservan su color en el detalle de cada repartidor.
Los cambios de estado llegan de RapiboyData, sin edición desde Bodega.

## Actualización y costos

Siempre se lee hoy en México, incluso antes de las 15:00. No hereda la vista
de pendientes anteriores de Live Tracker. Solo consulta al abrir/recargar la
página o pulsar **Actualizar todo**, que solicita paquetes y posiciones en
paralelo. No hay polling, ni lecturas cada 15 segundos, ni consultas al cambiar
el foco o recuperar conexión. El botón solo muestra carga durante una pulsación
manual; la consulta inicial no lo deja girando ni bloqueado.

La última sincronización se comprueba por tipo y jornada: una corrida en curso
se comparte. Cada nueva pulsación vuelve a consultar el origen, aunque haya una
corrida reciente exitosa. Los bloqueos existentes de Postgres evitan
carreras entre celulares y con Tracker. El flujo no tiene agenda propia y no
modifica los horarios de los workflows existentes. Un resultado de cero filas
no desactiva ni vacía los datos anteriores.

Los mapas se montan al abrirlos y encuadran al driver y los destinos de sus
paquetes. Los marcadores conservan el color del estado y abren la evidencia
al seleccionarlos. El domicilio aparece en el detalle y la selección, sin
rotular destinos como «Parada 1». La línea punteada solo conecta un orden real
sin duplicados; no inventa una ruta vial. Un driver sin GPS sigue mostrando los
paquetes con coordenadas y los que no tienen posición permanecen en la lista.
La antigüedad se muestra contra la última lectura. Calles de TomTom es opcional y arranca
apagado, con atribución al activarlo. No se interpolan posiciones entre reportes.
Las ejecuciones del flujo no guardan sus entradas/salidas ni secretos en logs.

## Validación

```bash
npm run test:bodega
npm run test:tracker
npm run test:permisos
npm run test:asistente
npm run typecheck
npm run lint
npm run build
```

Migración aislada, sin Supabase:

```bash
PGLITE_MODULE=/ruta/temporal/node_modules/@electric-sql/pglite/dist/index.js node --import tsx scripts/bodega-sql.test.mts
```

Con un servidor local en 3015 iniciado con `AUTH_ABIERTO=1`:

```bash
node --import tsx scripts/bodega-ui.test.mts
```

La prueba visual intercepta las APIs: usa datos sintéticos, comprueba tamaños
360/390/768 px, ambos temas, filtros, orden, mapas con paquetes, domicilios,
evidencias y ausencia de polling incluso al avanzar el reloj; no escribe datos
ni dispara n8n. `BODEGA_UI_URL` permite cambiar la URL del servidor local.
