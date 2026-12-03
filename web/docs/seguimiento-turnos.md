# Seguimiento y pases de turno

Instalar `supabase/migracion-54-seguimiento-turnos.sql` antes de desplegar la web.
Es transaccional y se puede repetir: no vuelve a asignar los horarios que las
personas ya cambiaron ni duplica la actividad inicial de cada reporte.
No requiere nuevas variables de entorno ni procesos n8n programados.

## Horarios

La agenda usa `America/Argentina/Buenos_Aires`, mediante `ZONA_PLATAFORMA`.
De lunes a viernes: mañana 10:00–17:30; tarde 17:30–02:00 del día siguiente.
Configuración inicial: Esteban y Candelaria por la mañana; Marianela y Agustin
por la tarde. Los correos reales de los perfiles determinan la asignación.

Los sábados por la mañana está Esteban. Por la tarde rota una persona por
semana: Candelaria, Marianela, Agustin. La fecha base inicial es el sábado
14/11/2026, asignado a Candelaria. El administrador puede modificar el orden,
la fecha base y la anticipación del recordatorio en Perfil.
El domingo no empieza ningún turno: la guardia del sábado termina a las 02:00
del domingo y el próximo turno comienza el lunes a las 10:00.

Cada persona puede elegir en Perfil su turno habitual y participación del
sábado. Estos cambios afectan la cobertura y los pases futuros; no reasignan
casos ni vuelven a enviar notificaciones ya creadas. Revisar la cobertura al
cambiar personas o la lista de rotación.

## Trabajo diario

La vista inicial de Seguimiento es Tablero. Turnos sigue como vista opcional,
junto con Resumen y Lista. Todos los abiertos permanecen visibles y los cerrados
respetan el período seleccionado, como antes.

- **Continuar**: toma el caso con el usuario de sesión. No se puede quitar un
  caso a otro responsable activo salvo siendo administrador.
- **Dejar pase**: exige próximo paso y fecha de revisión; permite elegir turno
  y, opcionalmente, persona de ese turno. Libera al responsable actual y deja
  el caso Por retomar. Se puede aplicar a varios casos seleccionados.
- **En espera**: conserva el responsable y exige próximo paso y revisión.
  Cuando vence la revisión aparece en Por retomar para hacerlo visible.
- **Comentario**: agrega una entrada con autor y fecha, sin reemplazar el
  texto original ni cambiar al responsable. Ver actividad permite consultar
  también los eventos anteriores, en páginas de 50.

El reloj muestra cobertura y recuerda preparar el pase, inicialmente 30 minutos
antes del fin del turno. No libera casos automáticamente. Pasar o continuar
conserva la antigüedad del abierto; reabrir inicia un nuevo período abierto.
Los casos no desaparecen porque termine un turno.

## Actividad y avisos

La actividad persiste en `seguimiento_actividad`; las lecturas individuales,
en `seguimiento_lecturas`. Abrir la actividad marca como leído hasta la última
entrada cargada, sin ocultar comentarios que entren después. Las tarjetas
muestran novedades ajenas sin leer. La campana recibe avisos para creador,
responsable y destinatarios de un pase, excluyendo al autor y perfiles
inactivos o comerciales. Las menciones siguen funcionando.

La migración conserva como entrada inicial el comentario que existe en cada
reporte. No atribuye retroactivamente autores a párrafos escritos a mano en un
único comentario. Las ediciones del texto original desde vistas anteriores
dejan una entrada de auditoría.

## Seguridad y concurrencia

Las tablas nuevas tienen RLS sin permisos para clientes anónimos/autenticados.
Las acciones del servidor obtienen el usuario de la sesión y las funciones SQL
validan perfil activo y rol. El rol Comercial queda excluido.
Las gestiones bloquean el reporte y comparan su versión: ante una modificación
simultánea se pide actualizar antes de reintentar. Los comentarios se agregan
independientemente de la versión. Una falla parcial de un pase masivo informa
qué casos fallaron: cerrar y actualizar antes de preparar los restantes.

## Validación

Desde `web/`:

```bash
npm run test:turnos
npm run test:seguimiento
npm run test:permisos
npm run typecheck
npm run lint
npm run build
```

Prueba SQL aislada, con PGlite instalado en una carpeta temporal:

```bash
PGLITE_MODULE=/ruta/temporal/node_modules/@electric-sql/pglite/dist/index.js node --import tsx scripts/seguimiento-turnos-sql.test.mts
```

La prueba no usa credenciales ni toca Supabase: verifica migración repetible,
permisos, pases, comentarios, versiones, lecturas y cierre/reapertura.
