<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Tablero de soporte Rapiboy

## Sistema visual

- La identidad aprobada es **Grafito / Lima**, con tema «Sistema» por defecto. Los tokens
  viven en `src/app/theme.css`, importado desde `globals.css`; no agregar
  colores de marca propios en pantallas. Existe una alternativa clara y una
  preferencia explícita `system`, resuelta antes del primer pintado; las
  elecciones `light` y `dark` guardadas se conservan.
- El fucsia es un acento secundario; no reemplaza los tonos de los estados.
  KPI, badges y cápsulas usan degradados del propio color. El espaciado de texto
  se aumenta con `--tracking-boost`; los marcos principales usan `--radio`.
- Usar los tokens `--on-primary`, `--on-critical` y `--warning-solid` para
  conservar el contraste de controles sólidos. Los estados operativos, colores
  de responsables y repartidores no deben convertirse todos al acento lima.
  En Seguimiento, Esteban conserva azul eléctrico y Candelaria fucsia mediante
  `--persona-esteban` / `--persona-candelaria`; los tintes de responsable son
  más intensos en oscuro y más suaves en claro para mantener su identificación.
- Los KPI compartidos usan `ValorMetrica` (texto seleccionable en Avilock
  para números, porcentajes y unidades; contraste reforzado en claro).
  Los títulos `h1`–`h3` usan la fuente Avilock local; mantener `h4`, controles y
  texto de lectura en SF Pro. El propietario confirmó que dispone de licencia
  para Avilock; el Read Me del ZIP es solo para uso personal y no sustituye esa
  autorización. Verificar sus condiciones antes de publicar el TTF.
  Las tablas y los formularios conservan fuente normal. Las superficies deben
  respetar el ancho disponible; tablas anchas scrollean dentro de su bloque.
- Ver `docs/sistema-visual.md`. Al cambiar el tema ejecutar `test:tema` y
  `test:responsables`, además de las validaciones habituales y revisión móvil.

## Modelo de datos

- Devoluciones (`/devoluciones`) usa la tabla independiente
  `devoluciones_mensuales` (migración 39) y muestra exclusivamente el mes
  calendario vigente en México. `/devoluciones/historial` lee
  `devoluciones_historico`, vive en la familia de navegación existente
  **Históricos** y filtra meses cerrados por rango. El flujo 17 busca en HistorialViaje
  el estado `IdEstado = 22` (`EnProcesoDeDevolucion`, confirmado por operación),
  sin depender de Mensual/Ayer ni del
  estado actual. Guarda una fila por mes de movimiento en México e ID;
  movimientos repetidos no duplican el paquete. La migración 53 instala una
  rotación transaccional e idempotente: copia o actualiza los meses cerrados en
  histórico antes de retirarlos de la tabla vigente.
  Cada día a las 10:00 ARG reconcilia el mes actual y el anterior;
  Actualizar reconcilia el mes actual o el rango histórico seleccionado,
  actualiza la ficha y vuelve a ejecutar la rotación.
  Nunca elimina filas cuando el estado cambia. El webhook exige la credencial
  Header Auth `X-Rapiboy-Token`, compartida con `N8N_TOKEN_DEVOLUCIONES`.
  La migración 40 agrega `fecha_devuelto`: el primer movimiento Devuelto
  posterior a la primera entrada a devolución del mes, aunque el cierre ocurra
  en otro mes. El flujo 17 debe actualizarse después de aplicar esa migración.
  La pantalla calcula promedio, porcentaje cerrado en 72 h y pendientes
  de más de 72 h; Entregado es exitoso y no tiene antigüedad pendiente ni cuenta
  como pendiente/demorado. Tiempo pendiente conserva el orden numérico en horas,
  pero se muestra en días cuando supera 24 h. No mostrar tiempo mediano.
  Fechas ausentes o invertidas no cuentan como cero.
  Los tiempos descuentan las horas que caen en domingo según America/Mexico_City;
  lunes a sábado cuentan completos (24 h por día, sin calendario de feriados).
  Devueltos por día de semana y ranking de fechas se basan en fecha_devuelto en
  México, excluyen domingos y deduplican por ID/fecha cuando se miran varios meses.
  Gráficas y KPIs comparten la búsqueda y filtros de la tabla; agrupación por
  estado actual, driver de la ficha, seller, polígono o mes. En Histórico, un
  rango distingue paquetes únicos de registros mensuales para no ocultar repeticiones.
  Operación e Historial usan IDs de vista diferentes para no heredar filtros
  entre ambas. Las barras y segmentos abren `/detalle` con las mismas filas
  filtradas que aportaron al valor; pendientes excluye resueltos, promedio
  incluye solo tiempos medidos, días deduplica por viaje/fecha mexicana.

- Las tablas compartidas filtran mediante `src/lib/tabla-vista.ts`: solo se
  aplican columnas con filtro visible, OR entre valores y AND entre columnas.
  Normalizar espacios y mostrar los valores activos para poder quitarlos.
  Las preferencias mantienen respaldo en memoria si localStorage falla.
  Las claves de filas distinguen ID y mes. Validar también con
  `node --import tsx scripts/tabla-vista.test.mts` y `npm run test:devoluciones`.

- `mensual` y `cancelados` son tablas operativas. Del día 1 al 9 contienen el
  mes anterior y el actual; desde el día 10 deben contener solamente el actual.
- `mensual_historico` y `cancelados_historico` acumulan los períodos cerrados.
  La web los muestra por mes y permite actualizar el rango elegido con
  `desde` / `hasta`.
- `ayer` es la cola de lo nuevo de una jornada. Se reconstruye en cada ingesta
  y solo entra un caso si su ID no está en `mensual` ni en `cancelados` —ni en
  sus históricas—. La misma corrida lo inserta en `mensual` y en `ayer`, así que
  todo ID de `ayer` está también en `mensual`; lo que no puede pasar es que
  aparezca en `ayer` un caso que ya venía de días anteriores.
- La separación física se instala con `supabase/historico.sql`. La función
  copia antes de borrar, corre dentro de una transacción y es idempotente.
- El mes de pedidos se determina con
  `coalesce(fecha_creacion, fecha_programado)`; el de cancelados, con
  `fecha_colectado`. Los cortes de calendario usan `America/Mexico_City`.
- `Siniestrados` y `Siniestrados Historial` filtran el estado actual
  `Siniestrado` sobre `mensual` y `mensual_historico`, respectivamente. No
  duplicar tablas ni modificar los criterios de ingreso de los workflows. La
  vista operativa permite agregar un ID a `mensual`: el alta común guarda solo
  el ID y el refresco de estados completa el resto cuando encuentra el viaje.
  Reclamo, ubicación, teléfono, indicación y aviso se cargan después desde
  **Información de tienda**, sobre un paquete existente.
- `valor_producto` es `numeric(18, 2)` y viene de
  `Viaje.ValorDeclaradoCompleto`. Lo cargan los flujos 01, 02 y 04 y lo conserva
  la rotación. Un importe desconocido es `null`, no cero. Para bases existentes
  instalar `supabase/migracion-02-valor-producto.sql` antes de importar los flujos.
- `valor_70` se genera en Postgres con `round(valor_producto * 0.70, 2)`.
  `cobrado` es booleano, empieza en `false` y solo lo modifica el equipo desde
  las vistas de Siniestrados. Ambos viven en Mensual e Histórico. Los cambios
  de cobro pasan por `marcar_cobro_siniestrado`: la función bloquea la fila,
  resuelve si está en la tabla operativa o histórica y registra cada transición
  real en `siniestrados_cobros_historial`. Un trigger restaura el último valor
  auditado si un refresco intenta sobrescribirlo. Instalar primero la migración
  03 y, en bases existentes, las migraciones 39 y 40 en ese orden.
  Siniestrados también permite editar `motivo_siniestro` (Perdido en Deposito,
  Roto, Perdido por driver, Mal entregado u Otros) y `comentario_siniestro`.
  Son campos manuales con CRUD desde el editor; n8n no los incluye y la
  rotación los conserva en Histórico. En Histórico se pueden editar las filas
  existentes, sin altas ni bajas. En bases existentes, instalar
  `supabase/migracion-29-siniestrados-detalle.sql`.
  La migración 58 agrega `siniestro_cargado_por` en Mensual e Histórico.
  La migración 59 corrige su significado: «Cargado por» es quien marca Avisado,
  según la última transición real a true en `siniestrados_avisos_historial`.
  La RPC recibe el correo de la sesión, nunca del navegador. El alta manual
  no asigna autor. Desmarcar Avisado conserva la última atribución; volver a
  marcarlo registra al nuevo responsable. Cobrar sin aviso previo activa el
  aviso en la misma transacción y atribuye a ese operador. El backfill usa
  solo auditoría humana, excluye `migracion-56` y elimina atribuciones de altas
  manuales sin aviso auditado. No inferir desde `editado_por` ni agregar esta
  columna a los mapeos de n8n. Se conserva en refrescos y en Histórico.
  Para guardar motivo o comentario, la web valida el estado consultado en
  RapiboyData mediante el webhook 11. Al agregar desde Siniestrados se
  controla que el ID exista, esté en estado Siniestrado y no esté ya en Mensual
  o Histórico. La web guarda de inmediato una foto provisoria con estado
  Siniestrado y la fecha del alta para que el caso sea visible; el refresco 02
  reemplaza esas columnas con las fechas y el estado oficiales del sistema.
- `seguimiento` usa solamente los estados `abierto` y `cerrado` en la columna
  `estado`; cualquier `tomado` legado ahí se migra a abierto. **Tomado** es
  `tomado_por` / `tomado_en` sobre un reporte abierto: cuenta como abierto en
  totales y tiempo de resolución. La migración 55 agrega `tomado_por_2` /
  `tomado_en_2`: máximo dos responsables distintos, con RPC y bloqueo de fila.
  Sumarse no desplaza al primero; retirarse solo quita a quien lo pidió (un
  admin puede retirar a otra persona explícitamente). Cerrar o reabrir conserva
  ambas tomas; cambiar de turno no las modifica. Seguimiento abre en Tablero y
  **Mis casos**, con acceso a **Todos**, Resumen y Lista. Mis casos incluye las
  dos posiciones y los cierres propios; no es una nueva frontera de permisos.
  La vista opcional Turnos conserva la migración 54 y los horarios de Perfil;
  no reemplaza el Tablero ni la colaboración de dos responsables. Ver
  `docs/seguimiento-turnos.md`. Los cerrados se consultan por semana o mes
  de México; todos los abiertos permanecen visibles aunque sean anteriores al
  período para que ningún pendiente desaparezca de la operación. Resumen suma
  la opción Todos para métricas históricas; Lista y Tablero no cargan el
  historial entero. Si driver o
  seller quedan vacíos al crear o editar, se completan directamente desde
  RapiboyData con el webhook 11 —último repartidor del historial y tienda del
  viaje—; no volver a usar `mensual` o `mensual_historico` como respaldo.
  Instalar `supabase/migracion-11-seguimiento-tomado.sql`.
  Los comentarios aceptan menciones `@alias` —la parte local del correo en
  minúsculas, `src/lib/menciones.ts`, compartido por servidor y navegador—.
  Al crear un reporte se notifica a cada mencionado; al editarlo, solo a las
  menciones nuevas; nunca a quien escribe. Los alias repetidos entre dominios
  quedan fuera del directorio. Los avisos van a `notificaciones`
  (`supabase/migracion-12-notificaciones.sql`), se leen sin caché filtrando por
  el correo de la sesión, y un fallo al notificar nunca hace fallar el
  guardado del reporte. La campana está en la barra, junto al selector de tema.
  También crea alertas deduplicadas: los paquetes abiertos con más de dos días
  sin movimiento se agrupan en una alerta por estado para admin y operador
  (nunca Comercial); un seguimiento
  tomado con más de tres días abierto se avisa solo a sus responsables
  operativos activos (hasta dos), una alerta deduplicada por destinatario. Instalar
  `supabase/migracion-30-alertas-operativas.sql` y luego
  `supabase/migracion-31-agrupar-alertas-demora.sql` después de la migración 12.
  Cada reporte conserva `driver` y `seller`
  como foto del pedido al momento del alta; se pueden cargar manualmente y, si
  quedan vacíos, se buscan en RapiboyData mediante el flujo 11. `abierto_en` se
  reinicia al reabrir y el tiempo de resolución es la diferencia hasta `atendido_en`.
  Instalar `supabase/migracion-04-seguimiento-semanal.sql` en bases existentes.
  Los reportes muestran y buscan solo el comentario original: no generar ni
  utilizar resúmenes automáticos al crear, editar, previsualizar o consultar
  desde el asistente. La migración 46 retira la columna heredada `resumen_llm`
  después de desplegar la web; no elimina comentarios ni reportes.
  La migración 47 agrega `comentario_actualizado_por` y
  `comentario_actualizado_en`: se escriben únicamente cuando cambia el texto,
  no al tomar, soltar, cerrar o editar solo responsables. La tarjeta usa esos
  campos para hacer visible que otra persona agregó información.
  `supabase/migracion-55-seguimiento-dos-responsables.sql` debe instalarse antes
  de desplegar esta versión. `seguimiento_comentarios` agrega aportes firmados
  y conserva el texto anterior de las correcciones del motivo. El backfill es
  una fotografía legada, no un historial reconstruido. Los nuevos comentarios
  no reemplazan el motivo ni alteran las tomas; el último se cachea en
  `ultimo_comentario*`. Las ediciones y los cierres usan `revision` para evitar
  sobrescrituras; la adición de comentarios es transaccional e idempotente.
  No agregar bandejas compartidas, nuevos estados, próximos pasos ni rotaciones
  automáticas: se conserva el diseño simple anterior y los horarios no intervienen.
- El **live tracker** vive en sus tablas operativas —`tracker_drivers`,
  `tracker_paquetes`, `tracker_sincronizaciones`, `tracker_demoras`— y no toca ninguna de las
  anteriores. Es la foto de la jornada en curso, no un histórico: la clave de
  repartidores es `id_motoboy` y la de paquetes `id_viaje`, así que una
  reasignación mueve la fila en vez de duplicarla. Se instala con
  `supabase/live-tracker.sql`.
- `tracker_drivers.fecha_operacion` y `tracker_paquetes.fecha_ruta` acotan cada
  jornada y permiten leer la anterior sin mezclarla con hoy. `diaDeOperacion()`
  resuelve hoy con `America/Mexico_City`; `diaDePaquetes()` muestra la última
  jornada operativa antes de las 15:00 —los lunes salta al sábado— y hoy desde
  esa hora. En la vista anterior se filtran los paquetes
  inactivos y los entregados. Las posiciones se leen como la última foto de
  cada repartidor visible y no retroceden junto con la fecha de la ruta. Los
  días viajan como texto a n8n porque la web, n8n y SQL Server pueden estar en
  zonas distintas. Nunca restar horas a mano.
- La página **Última jornada** muestra solo la cola de Ayer y sus métricas de
  casos. La foto cerrada de ruta y su SLA pertenecen a Estadísticas del Live
  Tracker; no duplicarlos aquí ni consultar `tracker_*` para esta página.
- La pestaña **Estadísticas** del Live Tracker no puede calcular SLA ni fin de
  ruta desde `tracker_paquetes`: esa tabla es viva y un viaje puede modificarse
  al día siguiente. `tracker_estadisticas_cerradas` conserva la primera foto de
  cada jornada cerrada y es la única fuente de sus métricas, horarios por
  driver, zonas y mapa de calor. La congela el flujo 20 a las 10:30 ARG, tras
  la sincronización de paquetes; no hacer upsert ni recalcular filas existentes.
- `minutos_sin_actualizar`, `minutos_sin_movimiento` y `estado_posicion` **no se guardan**: los calcula
  la vista `tracker_drivers_vista` al leer, y el navegador los vuelve a
  calcular contra su propio reloj. Una antigüedad guardada envejece mal —diría
  «hace 2 minutos» para siempre— y pintaría de verde a un teléfono apagado.
  Sí se guarda `ultima_movimiento_en`: el trigger la cambia solo cuando la
  coordenada se desplazó al menos 50 metros, para absorber el ruido del GPS.
- En los flujos del tracker, **ningún nodo lee a través del grafo**: nada de
  `$('Otro nodo')` dentro de `{{ }}`. Esa lectura se rompe sola cuando se corta
  la cadena de items y n8n la reporta como «el nodo no se ejecutó», culpando a
  un nodo que no tiene nada que ver. Lo que hace falta aguas abajo se arrastra
  en los datos. Solo se permite en un Code node, con `try/catch`.
- Las funciones de cierre cuentan solas las filas de su `sync_id` en vez de
  recibir el total desde n8n, justamente para que el nodo que cierra no tenga
  que ir a buscarlo a otro lado.
- El lock de sincronización es por tipo y vence a los 10 minutos.
  `tracker_liberar_lock(tipo)` es la salida de emergencia; su caso típico es
  haber ejecutado el nodo «Abrir sincronización» suelto desde el editor de n8n,
  que crea la fila sin que nada la cierre. Instalar
  `supabase/migracion-05-tracker-lock.sql` en bases que ya corrieron el script.
- Un `504` del proxy durante paquetes no es por sí mismo una sincronización
  fallida: la web consulta `tracker_sincronizaciones` y solo lo presenta como
  proceso en curso si n8n abrió el lock de esa jornada. En ese caso relee la
  pantalla cada 15 segundos hasta que el estado deja de ser `running`.
- Ninguna sincronización del tracker desactiva nada si leyó cero filas, y una
  corrida fallida no desactiva nunca. Una consulta que devuelve cero es
  indistinguible de una que no llegó a correr, y vaciar el mapa por eso es peor
  que quedarse con la última foto válida.
- La clasificación de paquetes sale del **nombre** del estado
  (`EstadoViaje.NombreCompleto`), nunca de una lista de `IdEstado`. Los ids
  verificados del proyecto son 22, 24 y los del filtro de fallidos; el resto
  sería adivinado. El vocabulario es el de `src/lib/estados.ts` y está escrito
  dos veces —en la web y en el nodo Code del flujo 09—, así que
  `npm run test:tracker` compara las dos implementaciones sobre todas las
  combinaciones para que no se separen en silencio.
- `SIN_CLASIFICAR` es una categoría interna para los cálculos, no una etiqueta
  operativa. En la tarjeta y el detalle de cada paquete se muestra y se agrupa
  por `EstadoViaje.NombreCompleto`; si el nombre falta, se indica «Estado no
  informado».
- El bloque **Ruta por repartidor**, debajo del mapa, es una cola de revisión:
  presenta únicamente repartidores y cierres de Rapiboy cuyo `estado_meli`
  esté cargado y sea distinto a `nombre_estado`,
  tras ignorar mayúsculas, espacios y acentos. Un estado MELI vacío no es una
  diferencia y no se muestra como «Sin estado»; no inventar equivalencias entre
  vocabularios. El origen verificado es `DetalleViaje.EstadoMeli`: se carga en
  `estado_meli`, pero no debe usarse para filtrar la consulta principal. Solo
  la cola de contraste aplica el filtro; mapa, rutas y estadísticas deben
  conservar todos los paquetes. Instalar
  `supabase/migracion-42-tracker-estado-meli.sql` y mantener consulta, mapeo y
  upsert alineados.
  La cola muestra hasta seis repartidores al abrir, permite filtrar por uno y
  despliega el resto a pedido. El límite es solo visual: no cambia el universo
  comparado ni la cantidad informada.

- Las **colectas en vivo** del mapa de Tiendas viven en `colectas_vivo` (una
  fila por `Colecta.Id`) y `colectas_vivo_drivers` (una por `Motoboy.Id`), las
  escribe solo el flujo 12 y se instalan con
  `supabase/migracion-15-colectas-vivo.sql`. Acumulan: la web filtra por
  `fecha_operacion` con `diaDeOperacion()`. RapiboyData guarda las fechas en hora
  de Argentina aunque el servidor corre en UTC: la consulta las devuelve como
  instantes con `AT TIME ZONE 'Argentina Standard Time'` y el rango del día se
  calcula con `Intl`, nunca restando horas. El estado sale de `Colecta.IdEstado`
  + `FechaCancelada`, nunca de `EstadoViaje`. La ruta de cada repartidor es
  **calculada** (`rutaPendiente` en `src/lib/colectas-vivo.ts`) y se muestra como
  tal. Al rol comercial se le sacan las coordenadas de los repartidores en el
  servidor (`leerColectasDelDia({ sinPosiciones })`). El mapa muestra solo a
  los repartidores elegidos; el camino ya hecho (`recorridoHecho`) junta tiendas
  visitadas y posiciones guardadas en orden de hora, y se pide aparte con
  `recorridosDeRepartidores()`, que exige `operadorActual()`.
  La posición usa el mismo criterio del flujo 08: el punto válido más reciente
  entre `Motoboy` y los eventos de `HistorialViaje` de la jornada, atribuidos
  mediante `H.IdReserva -> ReservaxMotoboy.IdMotoboy`. Un evento con las mismas
  coordenadas del GPS no rejuvenece ese punto; se descartan fechas futuras.
  La consulta del 12 convierte directamente la fecha de origen con
  `AT TIME ZONE`, sin aplicar luego la corrección de tres horas del flujo 08.
  Instalar `supabase/migracion-50-colectas-ultima-ubicacion.sql` antes del flujo
  12 actualizado: preserva la última posición válida ante upserts viejos,
  inválidos o nulos, incluso al cambiar de jornada. No comparte escrituras ni
  depende de que se ejecute Live Tracker; siguen vigentes las tres tablas
  propias y el filtro de posiciones para Comercial.

- La **asistencia** vive en `asistencia_votos`: una respuesta vigente por
  `fecha_operacion` de México e `id_motoboy`, siempre con FK a
  `drivers_activos`. Sus únicos votos nuevos son `RUTA_Y_COLECTA`, `RUTA` y
  `NO_ASISTE`; la falta de fila se muestra como `No votó` y nunca se persiste
  como ausencia. `asistencia_contactos` es el vínculo privado teléfono ->
  `id_motoboy`, nunca forma parte del DTO del navegador ni se duplica en los
  votos. El endpoint `/api/asistencia/votos` verifica
  `ASISTENCIA_WEBHOOK_SECRET`; no recibe ni expone la service_role. El workflow
  de n8n no escucha webhooks ni usa Sheets: consulta la base externa con un rol
  de solo lectura y hace el POST a la plataforma según su cron.

- El directorio operativo de contactos vive en `sellers_activos` para sellers y
  `drivers_activos` para drivers; se instala con las migraciones 17-19, 24 y
  25 y lo sincroniza solo
  `../n8n/13-directorio-activos-whatsapp.json`. No reutiliza `tracker_tiendas`
  ni las tablas antiguas `directorio_drivers`/`tracker_choferes`, que se retiran
  con la migración 26 después de validar la primera sincronización. Las
  asignaciones automáticas requieren una coincidencia única del ID
  extraído del nombre del grupo. Las asignaciones `MANUAL` nunca se reemplazan
  durante una sincronización.
- La relación operativa seller → centro dropOff vive en
  `colectas_asignacion.lugar_colecta` y la reconstruye el flujo 06. No mantener
  listas de correos o nombres dentro de la consulta: se resuelve automáticamente
  con `HistorialViaje.Responsable = Usuario.Email`, validando que el usuario de
  destino sea dropOff por `DetalleUsuario.LlevaCentroDropOff` o por su nombre o
  alias. `sellers_activos.lleva_dropoff` clasifica al centro, pero no representa
  la relación entre una tienda y ese centro.
  Se visualiza en dos pantallas independientes, `/sellers` y `/drivers`, dentro
  del grupo **Base de datos** del sidebar. Las lecturas pasan por
  `src/lib/directorio-datos.ts`, que es `server-only`; el JID queda en el
  servidor para los futuros flujos WAHA y no forma parte del DTO de pantalla.
  La pantalla de Sellers permite asignar Cande o Esteban y editar la ubicación
  manual; la pantalla Drivers también permite ver, agregar, editar y borrar su
  ubicación manual (dirección, latitud y longitud). Ambas pantallas disparan el flujo 13 con el botón Actualizar y muestran sus
  tablas con una cantidad inicial reducida; el resto se despliega a pedido. Las
  tablas especiales que no usan `Tabla.tsx` pasan por `TablaOrdenable.tsx` para
  conservar el mismo ordenamiento por encabezado que Ayer.
  `/sellers/mapa` abre en otra pestaña desde una ubicación o el enlace del
  directorio, con búsqueda por nombre, ID o domicilio y filtros por tipo y origen.
  Manual y sistema se conservan como puntos distintos; no fusionar sucursales.
  Solo admin/operador reciben los domicilios de drivers en este mapa conjunto,
  autorizado para Base de datos; Comercial recibe exclusivamente sellers.
  Nulos y `0, 0` no se dibujan ni se presentan como ubicaciones manuales válidas.

- El chat de sellers vive en `seller_chat_conversaciones`,
  `seller_chat_mensajes`, `seller_chat_eventos`, `seller_chat_lecturas` y
  `seller_chat_ciclos` (migraciones 32-35). El seller vinculado y el nombre de
  perfil de WhatsApp se guardan en la conversación; el nombre se cifra en la
  migración 37. La API estándar de mensajes entrantes no entrega la foto de
  perfil del seller, así que el chat muestra un avatar con inicial. El Chat Bot
  de sellers está marcado BETA y conversa de forma general; mantiene límites
  técnicos para no revelar secretos ni datos de otros sellers. Las respuestas reutilizables viven
  aparte en `seller_chat_respuestas_rapidas` (migración 36): `/` las busca en el
  compositor, Enter inserta la seleccionada y un segundo Enter la envía. La conversación representa el
  contacto durable y cada apertura o reapertura crea un ciclo histórico; los
  reportes se calculan sobre ciclos para no perder cierres anteriores. En la
  interfaz solo existen **Abierto**, **Asignado** y **Cerrado**; internamente
  `bot` y `pendiente` son dos variantes de Abierto necesarias para decidir si
  responde la automatización. Cerrar persiste `cerrado` y un mensaje entrante
  nuevo lo reabre; un webhook duplicado no debe reabrirlo. Eliminar una
  conversación borra sus mensajes y eventos y la oculta del inbox, pero
  conserva el contacto cifrado, el nombre cifrado y `seller_manual_id`. Contactos solo puede
  asignarse a un `sellers_activos` vigente; el vínculo manual prevalece sobre
  la búsqueda automática del webhook. Reportes agrega en SQL sin descifrar
  contenidos. El enlace del menú
  abre `/chats-sellers` en otra pestaña, pero dentro de esa sección la lista y
  el detalle comparten la misma pantalla.

- El **resumen semanal a tiendas** vive en `resumenes_tiendas_semanales` y lo
  envía únicamente el flujo 16. Cuenta casos `Entregado` en la semana cerrada
  anterior solo cuando `editado_en` demuestra que la información de tienda se
  cargó antes de la entrega. Agrupa por `mensual.id_usuario` —nunca por el texto
  de `tienda`— y resuelve el chat desde `sellers_activos.grupo_jid`. La clave
  `(semana_desde, id_usuario)` hace idempotente el envío. Si falta el grupo,
  genera `tienda_sin_grupo` para perfiles admin y operador, nunca Comercial.

- La revisión fotográfica vive en `/evidencias`, las migraciones 38 y 41 y el
  flujo n8n 19. Procesa cualquier evidencia del día salvo las asociadas con
  `Cancelado`. La atribución usa `HistorialViaje.IdReserva` del evento
  histórico asociado para resolver `ReservaxMotoboy.IdMotoboy`, con
  `HistorialViaje.Repartidor` solo como nombre de respaldo; nunca usa la
  asignación actual. Las fotos y filas
  operativas vencen a los siete días, mientras el historial mínimo sin imagen
  permanece para score y auditoría. La evidencia se acepta si permite reconocer
  un paquete o etiqueta, chat, captura de Mercado Libre, llamada o domicilio,
  aunque el texto sea ilegible y no haya contexto visible de entrega. Solo se
  revisa automáticamente cuando la degradación impide reconocer cualquier
  elemento útil. `SOLO_PAQUETE` y `SIN_CONTEXTO_DE_ENTREGA` quedan únicamente
  como valores históricos y no deben volver a generarse. El
  modo inicial es `OBSERVACION`. La bandeja prioriza solo las pendientes del día
  operativo de México; las pendientes de hasta siete días anteriores quedan en
  un desplegable separado, y el histórico nunca expone imágenes.
  La migración 48 agrega validación geográfica separada de la visual: flujo 19
  envía coordenadas del mismo evento de la foto y del destino, nunca el GPS
  actual del driver. Compara eventos Entregado y, desde migración 49, eventos
  con `HistorialViaje.VisitadoMotoboy = 1` aunque no se entreguen. Nunca usar
  la marca actual de Viaje. Si el ID tiene ubicación
  o teléfono en Mensual o Histórico se omite. Radio operativo 2.000 m, configurable
  por admin (50–5.000 m). Fuera de rango genera revisión humana incluso si la
  foto es aceptable; sin GPS no acusa. Finalización atómica en
  `evidencia_entrega_finalizar_geo`; nunca manda coordenadas al modelo.
  La migración 51 conserva los dos puntos solo en la fila operativa de siete
  días y `evidencia_entrega_finalizar_visita_mapa` los guarda después de la
  clasificación. El historial durable conserva únicamente distancia y
  resultado, nunca coordenadas. Conservar orden de instalación: migración,
  web, flujo 19. Las filas
  antiguas quedan sin evaluación, sin reanalizar ni alertar retroactivamente.
  La migración 49 agrega domicilio/estado/visitado únicamente a la fila
  operativa de siete días y usa `evidencia_entrega_finalizar_visita`, conservando
  la RPC 48 por compatibilidad. El historial durable no guarda domicilio.
  Evidencias tiene Pendientes, Coordenadas, Revisadas y Drivers, búsqueda y
  filtros compartidos; IDs con `enlaceViaje`. Configuración plegada y tarjetas
  con foto sin recortar y señales visual/geográfica separadas. Los casos fuera
  de rango abren un detalle desplazable: mapa de OpenStreetMap bajo demanda
  con domicilio y evento diferenciados, seguido por la fotografía.
  Pendientes agrupa por ID histórico del driver (nombre como respaldo) y admite
  selección individual, por driver y de todas las filtradas, incluso plegadas.
  Las decisiones en lote usan la misma RPC individual auditada; la acción
  autentica al operador y procesa hasta 100 IDs deduplicados, con 5 escrituras
  simultáneas. Informa conflictos y errores por separado. Ejecutar también
  `node --conditions=react-server --import tsx scripts/evidencias-lotes.test.mts`.

## Límites entre flujos

- La navegación interna de las familias de pantallas vive únicamente en
  `src/components/NavegacionHorizontal.tsx` y se monta desde `Shell` y
  `ColectasShell`. No repetir pestañas dentro de cada `page.tsx`. Las entradas
  se filtran con `puedeVerRuta`, igual que el menú y el proxy. El sidebar lleva
  un solo título por familia; no volver a agregarle las rutas hijas.

- Los workflows 01 y 02 trabajan únicamente sobre las tablas operativas.
- Los workflows 04 y 05 leen y escriben únicamente las tablas históricas y
  respetan el período seleccionado en el tablero.
- No cambiar `fecha_creacion` ni `fecha_colectado` en un refresco histórico:
  esas columnas fijan el mes al que pertenece cada fila.
- Los upserts automáticos nunca deben pisar `reclamo_tienda`, `ubicacion`,
  `telefono`, `aviso`, `avisado_en`, `foto`, `editado_por`, `editado_en` ni `cobrado`.
- La rotación copia `cobrado` y bloquea las filas que archiva para conservar
  ediciones concurrentes. Nunca insertar `valor_70`: es una columna generada.
- En n8n, mapear únicamente `valor_producto`; no seleccionar ni enviar
  `valor_70` en los nodos Postgres aunque aparezca entre las columnas disponibles.
- `ayer` se vacía solamente dentro de la ingesta diaria y después de confirmar
  que hubo jornada. Una limpieza manual es puntual y no se incorpora al flujo.
- La pantalla `/tiendas` se presenta como **Ruta** dentro de Colectas. La
  antigua distribución editable de tiendas fue retirada; el responsable vive
  en `sellers_activos.soporte_asignado`. Sus tablas son ordenables y la columna
  de última posición usa la marca temporal del último reporte, no el texto de
  antigüedad visible.
- El flujo 12 escribe **solo** `colectas_vivo`, `colectas_vivo_drivers` y
  `colectas_vivo_posiciones` (el recorrido, `migracion-16`; recorta ella misma lo
  de más de 30 días) y lee
  SQL Server en modo lectura. No toca las tablas del flujo 06 ni las del
  tracker. La web lo dispara con `actualizarColectasEnVivo()` (sesión de
  cualquier rol que vea Tiendas) y vuelve a leer; no escribe esas tablas.
- Los flujos 08 y 09 escriben **solo** las tablas `tracker_*` y leen SQL Server
  en modo lectura. No comparten tablas con ningún otro flujo, así que se pueden
  importar, apagar o rehacer sin mirar el resto.
- El flujo 13 escribe directamente `sellers_activos`; incluye sellers normales activos y
  dropoff de México aunque Rapiboy los marque offline, conservando ese dato en
  `offline_sistema`; también escribe `drivers_activos`,
  `whatsapp_grupos`, `whatsapp_asignaciones` y
  `directorio_sync_ejecuciones`. No debe escribir las tablas geográficas del
  tracker ni depender de Google Sheets. Un fallo de SQL Server o WAHA no puede
  desactivar la última foto válida.
- El flujo 18 se ejecuta a las 10:50 ARG y usa la última jornada cerrada
  del tracker, aunque al cerrar la ruta ya no estén activos. Cuenta solamente
  los `PENDIENTE_NO_VISITADO` cuyos destinos
  estén en el polígono del domicilio manual del driver o uno colindante, según
  el mismo KMZ de Cobertura. Con 6 o más avisa al grupo del driver; con 16 o
  más avisa además al grupo operativo. La web entrega los candidatos por el
  worker privado de WhatsApp y registra `avisos_pendientes_manana` **después**
  de que WAHA confirma cada envío; no duplicar ese cálculo en n8n ni marcar un
  aviso antes de enviar el mensaje.
- El flujo de asistencia escribe únicamente a través de `/api/asistencia/votos`.
  El proxy deja pasar esa ruta sin sesión porque el Route Handler exige su
  propio `ASISTENCIA_WEBHOOK_SECRET`; no exponer ninguna otra ruta de la familia.
  El workflow `YhE6J0J8XZ4oBp33` no usa Google Sheets ni webhook. A las 10:00
  ARG de lunes a sábado lee `public.votos` de la base externa con el rol
  `lector_votos`, toma `id_chofer` como IdMotoboy y envía la respuesta más
  reciente del día anterior a la plataforma. No modifica la base externa.
  Integraciones sin ID resuelven el teléfono contra `asistencia_contactos`.
- El live tracker tiene **un solo botón, Actualizar**: corre la sincronización
  de paquetes y posiciones en paralelo para que la consulta larga de paquetes
  no demore el inicio de posiciones. Cada flujo maneja su propio error y lock;
  la pantalla relee la jornada una vez al final. Los
  dos endpoints siguen separados.
- La sincronización de paquetes hace una **reconciliación completa del día**, no un
  refresco de lo guardado. La consulta del flujo 09 no lleva ningún
  `WHERE V.Id IN (...)`: el universo lo definen las reservas del día. Es lo
  único que hace que un paquete agregado a media mañana aparezca solo, y hay
  una prueba que falla si alguien vuelve a meter la lista de ids.
- Los endpoints de sincronización del tracker no escriben en Supabase. Quien
  escribe posiciones y paquetes es n8n, con su credencial y dentro de su
  transacción; la web dispara y vuelve a leer. La única escritura directa es
  el motivo humano confirmado en `tracker_demoras`, separado de las fotos que
  cuentan los `sync_id`.

## Trabajo seguro

- La base se accede desde el servidor con `service_role`; esa clave no puede
  llegar a componentes de cliente, logs ni archivos versionados.
- Antes de borrar o mover datos en Supabase, contar las filas objetivo y
  verificar su destino. Después, comprobar cantidades e intersecciones.
- No truncar tablas ni cambiar workflows activos salvo pedido explícito.
- El rol `comercial` ve solo `/tiendas`, `/colectas`, `/colectas/historial` y
  `/sellers`. Sellers es de solo lectura para este rol: no se muestra el botón
  de sincronización y `/drivers` continúa cerrado.
  La regla vive una sola vez en `src/lib/permisos.ts` y la aplican el proxy,
  el menú y las acciones. `operadorActual()` y `usuarioActual()` devuelven
  `null` para un comercial, así que toda acción o endpoint nuevo queda cerrado
  para él por defecto; `sesionActual()` lo incluye y se usa solo donde
  corresponde (refrescar colectas). La lectura del directorio vive en
  `/sellers`; sus acciones y el resto de Base de datos permanecen restringidos
  a admin y operador. Una pantalla nueva que deba verla un comercial se agrega
  a `RUTAS_COMERCIAL`.
- Los JSON de `../n8n/` son exportaciones importables. Conservar credenciales,
  conexiones, expresiones y columnas protegidas al modificarlos.
- Para una publicación compatible: correr primero las migraciones aditivas,
  desplegar la web y luego importar los workflows actualizados. El código viejo
  ignora columnas nuevas; el código nuevo no puede escribir columnas ausentes.

## Asistente (beta)

- Está **en beta**: la pestaña y el panel lo dicen, y el pie del chat pide
  verificar antes de actuar. Mientras siga así, cambiar el tono, las
  herramientas o el modelo es parte del trabajo normal; lo que no se negocia
  son los límites de abajo —solo lectura, datos que no salen, alcance del
  tablero—, que tienen pruebas.
- La pestaña **Asistente** (`src/components/Asistente.tsx`) está en todas las
  pantallas junto a Seguimiento, y con la misma condición: base Supabase y
  rol admin u operador. `POST /api/asistente` pide `operadorActual()`.
  El panel se puede minimizar desde el encabezado y volver a expandir sin
  perder la conversación; cerrarlo sigue ocultándolo por completo.
- El modelo **no escribe SQL**: recibe herramientas de solo lectura
  (`src/lib/asistente.ts`) que ejecuta `asistente-datos.ts` con
  las mismas funciones de las pantallas, para que el chat y el tablero no
  puedan contestar distinto. Ninguna herramienta escribe; una prueba falla si
  la capa de datos importa una escritura. Una acción nueva —marcar cobrado,
  cerrar un reporte— sería una herramienta aparte y con confirmación.
- `consultar_datos` permite explorar las tablas operativas de Supabase
  (`mensual`, históricos, tracker, colectas, asistencia, directorio,
  notificaciones y seguimiento), con filtros por columna, paginación y un
  máximo de 50 filas. La lista de tablas está cerrada en código: el modelo no
  puede elegir una tabla arbitraria ni enviar SQL. Devuelve los campos de la
  fila para consultas internas, pero descarta nombres de columnas que puedan
  contener credenciales (`password`, `secret`, `clave`, `api_key` o `hash`).
- La fuente RapiboyData se consulta con `buscar_paquete` e `historial_viaje`,
  mediante el webhook autenticado de n8n. El flujo 11 devuelve la ficha
  operativa completa del viaje —estado, dirección, teléfono, destinatario,
  ruta, orden, coordenadas de destino, comentarios y última evidencia— además
  de los movimientos. `consultar_datos` no reemplaza esa fuente ni intenta
  acceder a SQL Server directamente.
- `consultar_sistema` usa ese mismo flujo 11 para consultar directamente
  `Viaje`, `Colecta` y `Motoboy`. La entidad es una lista cerrada y los filtros
  son ID o fecha; el asistente nunca puede mandar una consulta SQL ni un nombre
  de tabla arbitrario. La respuesta se cruza con Supabase: Viaje con `mensual`,
  históricos, `ayer`, cancelados, seguimiento y tracker; Colecta con
  `colectas`; Motoboy con `drivers_activos` y `tracker_drivers`.
- Las respuestas resumidas de las herramientas de pantalla siguen sin enviar
  teléfono, domicilio ni coordenadas: los `…ParaModelo()` eligen campos a mano
  y una prueba lo verifica. La consulta interna `consultar_datos` es la
  excepción explícita para admin/operador: permite ver los campos operativos de
  la tabla solicitada, incluidos datos de contacto y ubicación, porque el
  asistente es de uso interno. Nunca devuelve credenciales ni hashes.
- El chat **no puede ver más que el tablero**. El flujo 11 responde por
  cualquier viaje de Rapiboy, pero `historialParaModelo` no detalla uno que no
  sea modalidad 5 y localidad 9: solo dice que está fuera de alcance.
- El endpoint rechaza antes de llamar a OpenAI las preguntas que no tienen
  relación con la operación o la plataforma. La lista cubre paquetes, viajes,
  rutas, repartidores, sellers, colectas, seguimiento, estados, evidencias y
  métricas; pedidos educativos, creativos o personales reciben una respuesta
  de alcance y no consumen una llamada ni una pregunta del tope diario.
- Lo que lee el modelo incluye texto que escribe cualquiera —comentarios de
  reportes, del repartidor, nombres de tienda—, así que se trata como no
  confiable: las herramientas no escriben, y el chat solo vuelve enlace una
  ruta del tablero o una URL https de `rapiboy.com` (`enlaceExternoPermitido`).
  Un enlace a otro sitio queda como texto.
- Cada pregunta deja una fila en `asistente_uso`
  (`supabase/migracion-14-asistente-uso.sql`): correo, tokens y costo
  estimado con `PRECIOS` de `asistente-costos.ts`, sin la pregunta ni la
  respuesta. El costo se guarda al registrar para que un cambio de precios no
  reescriba lo gastado. Antes de llamar al modelo se revisa el tope diario por
  persona (`ASISTENTE_TOPE_DIARIO`, 150). Sin la tabla, no registra ni frena.
  El administrador lo ve en Perfiles; para los demás la página ni lo lee.
- Cada herramienta devuelve como mucho `TOPE_FILAS` (50) filas y
  `TOPE_RESULTADO` caracteres; una pregunta, como mucho cinco vueltas. Son los
  topes que acotan el costo. El historial viaja sin los resultados de
  herramientas anteriores.
- `buscar_paquete` consulta **primero el sistema** —el flujo 11 de n8n contra
  RapiboyData, fuente del estado actual y de los movimientos— y en paralelo lo
  cruza con el tablero: caso de entrega fallida, siniestro con su 70% y cobro,
  reclamo y aviso, seguimiento, cancelación y ruta del día. `cruzarEstados()`
  compara los dos estados sin acentos; si difieren manda el del sistema, porque
  el tablero lo copia recién en el próximo refresco. Si el sistema no responde,
  contesta con el tablero y lo aclara. `historial_viaje` trae el historial
  entero (60 movimientos) contra 15 de la búsqueda. La web no
  habla con SQL Server: el flujo solo lee, valida que el ID sean dígitos antes
  de interpolarlo —es lo único que entra a la consulta— y pide token
  (`N8N_WEBHOOK_HISTORIAL_VIAJE`, `N8N_TOKEN_HISTORIAL_VIAJE`) porque, a
  diferencia de los demás webhooks, devuelve datos. Una prueba verifica las tres
  cosas. El encabezado es `ChatBot-Rapiboy-Token` (`ENCABEZADO_TOKEN_HISTORIAL`),
  el *Name* de la credencial en n8n; no es el `X-Rapiboy-Token` del flujo 07.
- La primera pregunta de una conversación que contiene un único ID de viaje no
  se redacta con el modelo: `asistente-endpoint.ts` ejecuta `buscar_paquete` y
  arma una ficha fija con ID y estado, domicilio, polígono, tienda,
  `Viaje.ComentarioMotoboy`, `Viaje.ComentarioEstado` (mostrado como comentario
  del operador), evidencia, existencia de Seguimiento y enlaces a Seguimiento,
  evidencia y Rapiboy. La plataforma y la extensión comparten ese endpoint, por
  lo que el contrato se aplica a ambas. Las preguntas siguientes vuelven al
  recorrido normal del modelo con el ID y la ficha dentro del historial. Una
  continuación breve hereda el alcance operativo aunque no repita el ID; un
  pedido explícitamente ajeno sigue rechazado.
- Algunas fotos vienen de la base con la barra de Windows
  (`Firma/202609\014d2c0.jpeg`). `files.rapiboy.com` las sirve igual, pero el
  modelo escapa la barra y rompe el enlace: `enlaceFoto()` las manda con `/`.
- Evidencias se analizan primero con detalle bajo. Solo una `DUDOSA` se vuelve a
  evaluar de manera independiente con detalle alto, y únicamente queda como
  alerta si ambas pasadas coinciden. Se acumulan los tokens de las dos llamadas;
  una `ACEPTABLE` siempre se persiste con tipo `NINGUNO`.
- Colectas: `asignacion_colectas` y `colectas_realizadas` leen las mismas
  tablas que la pantalla, sin dirección, teléfono, correo ni precios.
- Va con `fetch` a OpenAI. Modelo en
  `OPENAI_MODELO_ASISTENTE` (por defecto `gpt-6.1-terra`). El asistente usa
  Responses API con `store:false` y reenvía los items de razonamiento cifrados
  entre llamadas a herramientas; sus filtros opcionales usan `strict:false`.
  No volver a Chat Completions: Terra requiere Responses para herramientas.
  Los errores del proveedor registran solo estado, modelo, código, parámetro e
  ID de petición, nunca su cuerpo; la pantalla distingue configuración, cuota
  y fallos temporales. Los modelos de razonamiento no reciben `temperature`
  ni `max_tokens`. Cada respuesta deja
  en el log quién preguntó y los tokens usados.

- La extensión Firefox usa POST /api/asistente/extension. Es la única excepción
  exacta del proxy para este chat y se autentica con un Bearer personal; no
  agregar secretos globales ni ampliar la excepción a /api/asistente.
- Los tokens viven en asistente_extension_tokens, como SHA-256 y FK a perfiles.
  Vencen en 180 días, se rotan/revocan desde Mi perfil y cada pedido vuelve a
  validar que el perfil esté activo y no sea comercial.
- El content script se inyecta únicamente en web.whatsapp.com, rapiboy.com y
  sus subdominios. El background debe validar además sender.tab.url. La URL API
  debe ser HTTPS, usar exactamente soporte-rapiboy.vercel.app o un dominio
  Rapiboy y tener pathname /api/asistente/extension antes de hacer fetch. El
  historial queda en RAM; nunca guardarlo en browser.storage.local.
- La interfaz vive en Shadow DOM y construye contenido con textContent y nodos.
  No usar innerHTML con respuestas del modelo. Los enlaces aceptados son solo
  HTTPS de Rapiboy.

## Validación

Desde `web/` ejecutar como mínimo:

```bash
npm run typecheck
npm run lint
npm run test:siniestrados
npm run test:cobros
npm run test:seguimiento
npm run test:tracker
npm run test:tiendas
npm run test:responsables
npm run test:permisos
npm run test:lluvia
npm run test:trafico
npm run test:asistente
npm run test:colectas-vivo
npm run test:directorio
npm run test:chat-sellers
```

Los destinos y agrupaciones de navegación viven en `src/lib/navegacion.ts`; el
menú lateral y la barra secundaria consumen esa configuración. No dupliques
rutas o permisos en los componentes.

Además, validar los workflows con `jq empty ../n8n/*.json`. El build no sale a
la red: la tipografía son archivos locales en `src/app/fonts/` cargados con
`next/font/local`, y el polígono de cobertura es `src/lib/cobertura.json`,
versionado y generado a mano con `scripts/cobertura.mts`.

Para cambios en la protección de posiciones de Colectas, ejecutar también
`PGLITE_MODULE=/ruta/temporal/node_modules/@electric-sql/pglite/dist/index.js node --import tsx scripts/colectas-ubicacion-sql.test.mts`.
Usa PostgreSQL aislado en memoria, sin credenciales ni escrituras en Supabase;
comprueba upserts atrasados o inválidos, cambio de jornada, idempotencia y permisos.

Para Seguimiento con dos responsables ejecutar también
`node --conditions=react-server --import tsx scripts/seguimiento-colaboracion.test.mts`
y `PGLITE_MODULE=/ruta/temporal/node_modules/@electric-sql/pglite/dist/index.js node --import tsx scripts/seguimiento-dos-responsables-sql.test.mts`.
La prueba SQL corre en memoria, sin acceso a Supabase ni datos reales.

## Live tracker

- El universo de paquetes se acota con `Usuario.IdModalidad = 5` y
  `Usuario.IdLocalidad = 9`, igual que el resto del tablero, para que los
  totales sean comparables entre pantallas.
- La posición más reciente se elige entre `dbo.Motoboy` y los eventos válidos
  de `HistorialViaje` de la jornada, atribuidos por `HistorialViaje.IdReserva`.
  No rejuvenecer un GPS antiguo con eventos que copian sus coordenadas.
  La migración 44 conserva la posición persistida si una corrida trae una
  anterior o inválida, incluso al cambiar de jornada. Se muestra
  siempre como «última posición conocida». `Viaje.LatitudDestino` es a dónde va
  el paquete, no dónde está la persona: hay una prueba que falla si esa columna
  aparece en la consulta de repartidores.
- La política horaria única está en `src/lib/zona-horaria.ts`: Argentina
  (`America/Argentina/Buenos_Aires`) es el reloj técnico de la plataforma y
  de n8n; toda agenda se expresa ahí y conserva el instante real al trasladar
  un horario de México (+3 h). México queda solo como calendario logístico de
  rutas, domingos y cortes, porque cambiar ese calendario adelantaría la
  jornada real tres horas. No agregar zonas ni ajustes manuales fuera de esa
  política.
- En Estadísticas, “Inicio” y “Fin de ruta” se calculan con la primera y la
  última visita del repartidor, respectivamente. Incluyen tanto entregas como
  visitas no entregadas; el porcentaje y las entregas por hora siguen contando
  solo los paquetes entregados.
- El repartidor de un paquete sale de la reserva
  (`Viaje.IdReserva` → `ReservaxMotoboy.IdMotoboy`).
  `Viaje.IdMotoboyBalanceado` se guarda al lado, sin combinarse: cuando los dos
  no coinciden hay un balanceo a medio aplicar, y eso se mira.
- `ReservaxMotoboy` **no** expone `IdRuta` —está probado, ver `colectas.sql`—
  así que la ruta del repartidor se deriva de `Viaje.IdRuta` de sus paquetes.
- La ficha de un paquete se sincroniza desde RapiboyData, nunca desde
  `mensual`: `Viaje` aporta el estado, destinatario y comentarios; `Direccion`
  aporta teléfono y domicilio; `Poligono.Nombre` aporta el polígono; y
  `FotoViaje`, `HistorialViaje` y `Viaje.Foto` aportan la evidencia. n8n deja
  esa instantánea en `tracker_paquetes` para que el mapa no haga consultas por
  paquete. La prioridad de la foto es FotoViaje, historial y foto del viaje.
- `PROXIMO` es el pendiente de menor `Viaje.Orden`, y solo si ese orden alcanza
  para decidirlo. Con el mínimo empatado, o sin ningún pendiente con orden, no
  hay próximo y la pantalla dice por qué. No completar la secuencia es
  deliberado: el equipo leería un orden inventado como un dato del sistema.
- El mapa reutiliza la proyección y los polígonos de Cobertura. No hay librería
  de mapas: las únicas teselas son las de las capas opcionales, así que la
  pantalla no le pide nada a ningún servidor externo mientras lluvia, calles y
  tráfico estén apagadas. `proyectarEn()` y `proyectar()` tienen que dar el
  mismo resultado o los marcadores quedan corridos respecto del fondo; hay una
  prueba que lo compara.
- La **capa de lluvia** es radar de RainViewer (`src/lib/lluvia.ts`,
  `src/components/Lluvia.tsx`) y sale a internet, igual que las capas de
  TomTom. Va apagada por default y no pide nada hasta que se la prende: con
  la capa apagada, o con RainViewer caído, la pantalla es la de siempre. La API
  es pública y sin clave; pide atribución visible, que va debajo del control.
  Las teselas son Web Mercator y el mapa no lo es: en longitud las dos
  proyecciones coinciden exacto y en latitud queda un corrimiento máximo de
  352 m sobre esta ventana, menos que los 572 m que mide un píxel del radar.
  Hay una prueba que falla si crece. Para una ventana de varios grados de alto
  no alcanzaría: habría que partir cada tesela en franjas. El zoom del mosaico es fijo y está topeado en 7: arriba de
  ese zoom la API pública no da error, da una imagen gris que dice «Zoom Level
  Not Supported» y quedaría pegada sobre la ciudad. Por eso las teselas se
  piden de 512 px y la capa va con un desenfoque suave. Los cuadros se
  precargan antes de animar para que el primer ciclo no parpadee.
- Las capas de **calles y tráfico** son de TomTom (`src/lib/trafico.ts`,
  `src/components/Trafico.tsx`). Sin `TOMTOM_API_KEY` no aparecen; con clave,
  arrancan apagadas. A diferencia de la lluvia, **el zoom sigue al encuadre**:
  a zoom de calle, cubrir la ciudad entera con un zoom fijo serían cientos de
  teselas pagas, y atando el zoom a los píxeles de la pantalla quedan en unas
  dieciséis (`MAX_TESELAS` = 30 es el tope). Las calles van debajo de las zonas —que pasan a contorno, y
  al pasar el mouse se marcan con tinte translúcido y trazo grueso, nunca con
  el relleno opaco del hover general— y el
  tráfico encima de la lluvia, con `pointerEvents="none"` para no tapar los
  clics. Cada tesela se ubica por sus esquinas como el radar: el corrimiento
  queda siempre por debajo de medio píxel de imagen —38 m a zoom 9, con la
  ciudad entera en pantalla y píxeles de 144 m— y desde zoom 12 es de menos de
  un metro. Una prueba lo mide. TomTom manda las
  teselas con `no-store`, así que refrescar el tráfico es volver a montarlas:
  el ciclo de 2 minutos va en la clave de React. La clave de TomTom no es
  secreta —viaja en la URL de cada tesela—; va restringida por dominio y hay
  que mostrar «© TomTom» mientras las capas estén prendidas.

- Los marcadores se dibujan en píxeles, midiendo la caja del SVG con un
  `ResizeObserver`. Escalarlos con el `viewBox` los volvería gigantes al
  acercar e invisibles al alejar.
- El color del marcador dice el **estado** del paquete: verde entregado, rojo
  no entregado, verde azulado devuelto y amarillo retirado. Los destinos
  laborales reemplazan el glifo interior por un maletín sin cambiar el color.
  El aro dice de **quién** es. Lo que todavía no tiene desenlace se pinta del
  color del repartidor y va hueco: lleno es «resuelto», hueco es «falta».
- El pin del repartidor es negro (`--ink`, para que no desaparezca en tema
  oscuro). Su color de identidad queda en el aro y en la línea del recorrido.
- El identificador visible de un paquete es `id_viaje` (`Viaje.Id`), y también
  es el valor del enlace a `rapiboy.com/Operador?modalidad=5&idviaje=`. El
  `tracking_id` (`ReferenciaExterna`) se conserva para trazabilidad. La fila
  no es un botón con el enlace adentro —sería HTML inválido—: el botón va
  estirado por detrás y el enlace por encima.
- El buscador enfoca automáticamente un paquete solo cuando hay una
  coincidencia única, o cuando `id_viaje` coincide exactamente. En ese caso
  selecciona a su repartidor, resalta también paquetes fuera de ruta y centra
  el mapa en `LatitudDestino` / `LongitudDestino`, sin abrir el modal mientras
  se escribe; nunca elige arbitrariamente entre varias coincidencias.
- Entre las 15:00 y las 00:00 de México, un driver con paquetes `PROXIMO` o
  `PENDIENTE_NO_VISITADO` queda demorado tras 30 minutos sin desplazarse al
  menos 50 metros, y solo después de visitar su primera parada
  (`realizoPrimeraParada()`): la de menor `Viaje.Orden` o, si el mínimo está
  empatado, todas las empatadas —elegir una sería inventar la salida real—.
  Sin ningún paquete con orden no hay demora. La fila conserva el contorno rojo aunque se informe el
  inconveniente; el registro solo silencia los avisos. La alerta se puede
  recordar 10 minutos y solo acepta un motivo si el usuario confirma que el
  driver no continuará la ruta. No usarla para pausas normales.
- La pestaña **Estadísticas** lee la jornada operativa anterior a la del mapa
  (`diaOperativoAnterior(diaDePaquetes())`), no la que está en curso: es un
  resumen cerrado y comparable. Calcula todo en el navegador sobre
  `tracker_paquetes`, sin tablas ni flujos nuevos.
- La **ruta propuesta** sale siempre de la bodega (`BODEGA` en `lib/tracker.ts`)
  y encadena la parada más cercana a la anterior. Es vecino más cercano puro y
  tiene que seguir siéndolo: hay una prueba de propiedad que falla si alguien
  cuela un optimizador. No pisa `Viaje.Orden` ni cambia cuál es el próximo
  destino, y arranca apagada.
- La bodega está duplicada a propósito: constante en el código —de ella depende
  un cálculo y no puede quedarse sin origen— y fila en `tracker_tiendas`. Una
  prueba compara las dos.
- El id del repartidor es `Motoboy.Id`, no `ReservaxMotoboy.IdMotoboy`: es el
  número que el mapa de choferes lleva en el nombre de cada punto.
- **Tiendas es una pantalla aparte** (`/tiendas`) y no parte del tracker. Se
  pidió así expresamente. En el menú va dentro del grupo Colectas, pero la ruta
  sigue siendo `/tiendas`: moverla obligaría a cambiar `RUTAS_COMERCIAL`. El
  tracker no lee `tracker_tiendas` ni dibuja comercios; solo conserva `Viaje.IdUsuario` y `Usuario.Alias` como contexto
  del paquete en su ficha.
- En sentido contrario, el mapa de Tiendas **sí** ofrece las capas de lluvia,
  calles y tráfico —los mismos componentes del tracker— y la última posición
  de los repartidores. Todo arranca apagado. Las posiciones salen de
  `leerPosiciones()` (`src/lib/posiciones-datos.ts`), que devuelve solo
  nombre, coordenadas y fecha: nunca domicilio ni paquetes. **El rol comercial
  no las recibe**: está afuera del live tracker a propósito, así que la página
  ni las lee para él, en vez de solo esconder la casilla. Si se decide
  mostrárselas, el cambio es `puedeVerPosiciones` en la página de Tiendas.
- Las casillas de calles y tráfico son `ControlesTomTom`, compartidas: la
  atribución «© TomTom» es condición de uso y vive en un solo lugar.
- En los dos mapas las casillas de capas van en `.barraMapa`, una fila arriba
  del mapa alineada a la derecha, y no en el `<aside>`: el panel es para elegir
  qué mirar. El control del radar y `AtribucionTomTom` van en
  `.barraMapaDetalle`, debajo, y solo existen con esas capas prendidas, para
  que prender una no corra las casillas. Las etiquetas son cortas a propósito
  para que la fila del tracker entre en una línea a 1400 px.
- Una tabla de referencia que falta se **anota y se avisa** (`tablasFaltantes`),
  no se traga con un `catch`. «No corriste la migración» y «esta persona no
  tiene domicilio» son respuestas distintas y la pantalla tiene que decir cuál.
- `tracker_tiendas` es de referencia y la genera `npx tsx scripts/lugares.mts`
  desde los KMZ de `datos/`; los puntos de drivers viven en `drivers_activos`.
  `id_tienda` **no** es único (#55004 tiene dos sucursales) y la
  pantalla lo marca en vez de elegir uno.
- `sellers_activos.soporte_asignado` dice de quién es cada comercio (Grupo A
  `esteban@rapiboy.com`, Grupo B `candelaria@rapiboy.com`) y decide su color en
  todo el tablero. Se cruza **por nombre** con `claveTienda()` más `alias`,
  porque `mensual` y `cancelados` no traen id de tienda. Una columna nueva que
  muestre un comercio va con `tipo: "tienda"` en `Tabla`, o con `NombreTienda`
  fuera de una tabla; no pintar tiendas con colores propios. El índice se lee
  una vez en el layout y nunca tira: sin asignación, el tablero se ve sin
  colores. La asignación se sincroniza desde WAHA y se puede corregir desde la
  tabla Sellers; no existe una tabla separada de distribución.
- El encuadre movible y el fondo de cobertura los pone `LienzoMapa`, compartido
  entre el tracker y tiendas. Tiene tres sutilezas ya resueltas —la escala real
  en píxeles medida con `ResizeObserver`, el foco de la rueda y el re-encuadre
  durante el render—: no reimplementarlas por separado.
- El domicilio de un repartidor es dato sensible: fuera del mapa conjunto de
  Base de datos (`/sellers/mapa`, solo admin/operador), sale del servidor solo
  dentro del repartidor que se está mirando. Comercial nunca recibe estos puntos.
- El color de cada repartidor sale de su `id`, no de su posición en la lista:
  si dependiera del orden, alguien que entra a la jornada le correría el color
  a todos los demás. La paleta está ordenada para que ids corridos —lo normal—
  caigan en tonos que contrastan.

## Chat de sellers

- El chat es independiente de `seguimiento`. Next.js es responsable de validar,
  cifrar y persistir webhooks; n8n solo procesa eventos ya guardados y consulta
  RapiboyData en modo lectura. Un workflow n8n inactivo no explica la ausencia
  de una invocación entrante en Vercel.
- No registrar mensajes, teléfonos, firmas, tokens ni secretos. Los logs deben
  limitarse a códigos de resultado, conteos e indicadores técnicos sin PII.
- Una respuesta HTTP 200 a una prueba sintética no demuestra que un mensaje real
  se haya persistido. Seguir el diagnóstico actualizado en
  [`docs/chat-sellers.md`](docs/chat-sellers.md).

## Cobertura

- La fuente es `datos/poligonos-v10-bfv.kmz`. No editar `src/lib/cobertura.json`
  a mano: se regenera con `npx tsx scripts/cobertura.mts`.
- Solo se usan las carpetas `ZONA 1` y `ZONA 2` (`ZONAS` en el script). Las
  capas por código postal y la `Capa sin título` quedan afuera: nombran por CP y
  no por área de reparto, así que no se pueden comparar con la columna
  `poligono` de un pedido. No volver a incluirlas sin pedido explícito.
- Los polígonos se pisan en los bordes, así que `ubicarPunto()` devuelve todos
  los que cubren el punto. No reducirlo a uno: la prioridad no está declarada.
- `contorno` es el detalle completo y es lo único que puede decidir si un
  domicilio entra. `trazo` está simplificado y sirve solo para dibujar.
- Un polígono puede traer huecos —recortes internos sin servicio—. Este KMZ no
  tiene, una versión anterior sí. Toda verificación tiene que descontarlos.
- Geocodificar una dirección le manda una dirección de cliente a Nominatim
  (OpenStreetMap). Por eso sale del servidor y no del navegador, pide sesión y
  se cachea. Su política admite 1 consulta por segundo: no llamarlo en bucle ni
  por fila de una tabla.

## Pausa temporal de operación (14/12/2026)

- Análisis de Evidencias y SLA de Bodega pausados por defecto en
  `src/lib/pausas-operativas.ts`. Los avisos deben coincidir con los bloqueos
  del servidor. La pausa no afecta Live tracker ni la revisión humana existente.
- n8n 19 conserva la limpieza diaria activa; sus disparadores de análisis
  automático y manual están deshabilitados y desconectados. No desactivar el
  workflow completo: se perdería la limpieza de siete días. n8n 22 está inactivo.
- Reactivación explícita: variables `EVIDENCIAS_ANALISIS_PAUSADO=false` y
  `BODEGA_SLA_PAUSADO=false`, desplegar y reactivar n8n según
  `docs/pausas-operativas.md`. No cambiar los cron.
- Validar con `node --conditions=react-server --import tsx scripts/pausas-operativas.test.mts`
  y `npm run test:bodega`, además de los checks habituales.
