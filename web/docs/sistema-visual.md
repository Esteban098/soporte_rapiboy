# Sistema visual de Rapiboy

El tablero usa salvia y grafito verdoso, con superficies translúcidas inspiradas
en Sylva y tarjetas de indicadores inspiradas en Hovira. Lima identifica acciones
y selección. Celeste destaca información, coral alertas y arena pendientes.

## Fuente única de estilos

- `src/app/theme.css` define paletas, estados, superficies, mapas, tipografía,
  radios y movimiento. `globals.css` la importa desde el layout raíz.
- Urbanist variable se sirve localmente mediante `next/font/local`. La
  licencia OFL se encuentra junto a la fuente en `src/app/fonts/`.
- `ui.module.css` y `Card.tsx`: estructura general, sidebar, encabezados,
  tarjetas, KPI, tablas compartidas y avisos.
- La barra lateral comparte la fuente Urbanist con los encabezados y comienza
  compacta en escritorio; solo queda abierta cuando el usuario lo elige.
- `IconoSeccion.tsx`: iconos decorativos; los destinos y permisos siguen en
  `lib/navegacion.ts` y `lib/permisos.ts`.
- `ValorMetrica.tsx`: los KPI muestran texto real, seleccionable y copiable;
  cifras, porcentajes, signos y unidades (horas, minutos, etc.) usan la misma
  fuente Urbanist de los títulos. También se aplica a los totales destacados de
  gráficos y tarjetas. Los números de tablas, ejes y texto de lectura
  mantienen Urbanist para conservar la legibilidad operativa.
- Las cifras KPI se ajustan al ancho de su tarjeta; los valores largos pueden
  ocupar dos líneas. Las cifras Urbanist tienen mayor tamaño en KPI, totales y
  centros de gráficos, con límites proporcionales al contenedor para evitar
  recortes en móvil; los títulos mantienen su escala compacta. Estos suman un
  interletraje leve (`--display-word-spacing`, 0,022 em) sin alterar el de las
  cifras; tablas y formularios conservan su tipografía. El tema claro oscurece
  levemente los
  tonos de la fuente de exhibición dentro de cada color original para conservar
  contraste. Todos los KPI y
  badges llevan un degradado sutil derivado de su tono propio; el celeste
  distingue información.
- `charts/ArcoDistribucion.tsx`: semicírculo ampliado con pista rayada, arco
  grueso y borde exterior fino por categoría, total central y tooltip. El
  desglose de estados muestra hasta ocho categorías y agrupa el resto en
  «Otros»; su leyenda queda debajo del gráfico y la tabla conserva el detalle.
- El menú plegado deja íconos circulares con nombres en `title`; Perfiles queda
  como engranaje al pie y el botón de sesión conserva su nombre accesible.
  Actualizar usa una acción destacada en lima.
- Los módulos especializados consumen los mismos tokens: Colectas, chat y
  administración del chat, Evidencias, mapas, acceso, errores y editores.

No crear nuevas paletas locales para una pantalla. Un color de estado se
expresa con su token (`--critical`, `--estado-entregado`, etc.), nunca
reutilizando el acento de marca para representar todos los resultados.

## Paleta y contraste

| Función | Claro | Oscuro |
| --- | --- | --- |
| Fondo | `#e2e8df` | `#101512` |
| Superficie | `#fcfcf9` | `#1c231f` |
| Texto | `#13171a` | `#f5f8f2` |
| Acción principal | `#c4ef4f` | `#c4ef4f` |
| Indicadores | Celeste, coral y arena | Celeste, coral y arena |

Los encabezados, el menú y las tarjetas comparten superficies translúcidas.
Esteban conserva el azul y Candelaria el rosa. El tono de los estados tiene
variantes de tinta y fondo para mantener el contraste en cada tema.

Se respeta `prefers-reduced-motion` y el foco de teclado sigue siendo visible.
`--tracking-boost` suma 0,004 em a los espaciados originales de texto y cifras;
`--radio` y `--radio-2` definen los marcos principales más redondeados.

## Preferencias

Sin preferencia guardada se aplica «Sistema». Se respetan las elecciones previas
`light` y `dark`. «Sistema» se guarda explícitamente como `system`; el script
del encabezado resuelve la paleta antes del primer pintado. El selector escucha
cambios de sistema y sincroniza pestañas mediante el evento `storage`.
Sin acceso a almacenamiento el arranque también sigue al sistema. Si el navegador
no ofrece `matchMedia`, se usa claro como fallback.

La impresión mantiene papel blanco y texto oscuro; no imprime botones de control.

## Alcance y verificación

El cambio es de presentación. No modifica datos, permisos, APIs, horarios,
consultas, automatizaciones ni criterios operativos. Las tablas conservan su
orden, filtros, columnas y expansión de filas. Colectas y chat mantienen sus
accesos en ventana independiente.

Pruebas: `npm run test:tema`, `npm run test:responsables`, `npm run typecheck`,
`npm run lint`, suites operativas de `AGENTS.md` y `npm run build`.
La prueba de tema comprueba primer pintado, almacenamiento inaccesible y
contraste de texto de al menos 4,5:1 en los pares principales de ambas paletas.

La revisión visual local usa datos ficticios: escritorio y móvil, formulario de
acceso, tabla expandida, selección de tema, Tracker, Asistencia, Evidencias,
conversaciones, perfiles, contactos, mensajes rápidos y reportes. Las rutas
dependientes de Supabase requieren esa conexión para una comprobación integral
con datos reales; las vistas de prueba no se incluyen en producción.
