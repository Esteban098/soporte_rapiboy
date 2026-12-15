# Pausa temporal de Evidencias y SLA de Bodega

Solicitada el 14 de diciembre de 2026. No requiere migración de base de datos.

La plataforma pausa ambos módulos por defecto. Los avisos se muestran en
`/evidencias` y `/bodega`. Las variables del servidor permiten reactivarlos
independientemente; solo el valor explícito `false` levanta cada pausa:

```dotenv
EVIDENCIAS_ANALISIS_PAUSADO=true
BODEGA_SLA_PAUSADO=true
```

En Evidencias, el webhook autenticado devuelve `estado: pausado` antes de leer
el cuerpo o acceder a la base. El procesador también bloquea llamadas directas:
no reclama evidencias, descarga fotos ni llama al modelo. No hay pop-ups nuevos.
La revisión manual y la consulta de casos existentes siguen disponibles. Su
retención de siete días continúa vigente; no se borran evidencias originales.

En Bodega no se cargan métricas ni mapas. Los tres endpoints mantienen su
control de permisos y responden HTTP 503 con `pausado: true` antes de consultar
la base o disparar sincronizaciones. Live tracker mantiene su funcionamiento.

## n8n

- Flujo 19, `ZSIYCNVlCIow5qA7`: sigue activo exclusivamente para la limpieza
  diaria. Los disparadores de análisis automático y manual están deshabilitados
  y sus conexiones de salida retiradas. Los horarios originales se conservan.
- Flujo 22, `PV2A1QWqe4tS1U8D`: despublicado temporalmente.
- No se modificaron otros flujos. Una ejecución ya iniciada antes de la pausa
  podría terminar; el bloqueo de la plataforma entra en vigor al desplegar.

## Reactivar

1. Cambiar a `false` la variable del módulo deseado en el entorno correspondiente
   y desplegar. En local, reiniciar el servidor si se cambian variables.
2. Evidencias: habilitar sus disparadores automático y manual y reconectar ambos
   a **Leer configuración**. Mantener la limpieza diaria y los cron originales.
   Guardar y publicar la nueva versión del flujo.
3. Bodega: publicar el flujo 22. Luego comprobar el botón Actualizar.
4. Validar una ejecución dentro de la ventana vigente y comprobar que desaparece
   el aviso de pausa. Las fotos de días pausados no se recuperan automáticamente:
   se conserva el criterio de procesar únicamente las subidas del día.
