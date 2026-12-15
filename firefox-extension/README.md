# Extensión Firefox · Herramientas Rapiboy

Envía el texto seleccionado en WhatsApp Web al flujo `07-firefox-gestiones`
de n8n. El flujo interpreta el ID y los datos aportados por la tienda y actualiza
las columnas de soporte de `public.mensual` en Supabase.

Las cabeceras `Pedido: IDRapiboy-referencia` y
`Pedido: IDRapiboy-IDFlex-referencia` conservan el primer segmento como ID
Rapiboy, incluso con asteriscos de WhatsApp. Un mensaje completo que solo
aporta un número alterno explícito se valida también con una regla local del
flujo: acepta diez dígitos o el prefijo mexicano `52`, conserva los espacios
y no confunde la referencia externa con el teléfono. Los mensajes ambiguos
continúan requiriendo revisión. Esta interpretación vive en el flujo 07 de
n8n: para activarla hay que actualizar ese flujo; no requiere reinstalar el
complemento. Prueba de regresión desde `web/`:
`node --import tsx scripts/firefox-gestiones-sql.test.mts`.

También agrega el **Asistente operativo** como una pestaña delgada en el borde
derecho. El panel entra desde ese lateral y se minimiza al pulsar fuera. Las
respuestas muestran negritas y enlaces autorizados sin inyectar HTML. Se
inyecta exclusivamente en WhatsApp Web, rapiboy.com y sus subdominios HTTPS.
No se ejecuta ni aparece en otros sitios. La conversación
vive en la memoria del proceso de fondo y desaparece al cerrar Firefox; no se
escribe en el almacenamiento local.

Desde la versión 3.2.0 WhatsApp Web suma un espacio operativo integrado con su
misma tipografía, variables de color y temas. A la izquierda aparecen dos
bandejas por etiqueta —`Esteban` y `Drivers` por defecto—, configurables desde
el engranaje. WAHA entrega labels, chats, extractos y no leídos; si no está
disponible, la extensión usa el último directorio sincronizado de Supabase.

Al seleccionar un grupo vinculado, el panel derecho muestra el resumen de la
tienda, casos abiertos, Seguimientos, demorados, no entregados y siniestros. El
agente conserva la interfaz lateral de 3.0.3 y se abre desde **Asistente**. El
botón **Cargar seguimiento** detecta un ID de viaje reciente y crea el reporte
por `/api/seguimiento/extension`; driver y seller se completan desde
RapiboyData si quedan vacíos. WAHA y Supabase se consultan exclusivamente en el
servidor: su API key nunca entra en el paquete ni en WhatsApp Web.

## Vincular el Asistente

1. En la plataforma, abrir **Mi perfil → Asistente en Firefox**.
2. Pulsar **Generar vinculación** y copiar el token: se muestra una sola vez.
3. En about:addons → **Rapiboy · Herramientas** → Preferencias, cargar la URL
   `https://soporte-rapiboy.vercel.app/api/asistente/extension` y el token personal `rbx_`.
4. Guardar y recargar WhatsApp Web o la página Rapiboy.

La URL debe ser el despliegue oficial anterior —o un dominio HTTPS de Rapiboy—
y terminar exactamente en `/api/asistente/extension`. La extensión rechaza
cualquier otro destino antes de enviar el token o el historial.

Cada persona usa su propio token, válido por 180 días y revocable desde Mi
perfil. Supabase guarda únicamente SHA-256 del token, vinculado por FK a
perfiles.id; desactivar el perfil también corta el acceso. La tabla se crea con
web/supabase/migracion-52-asistente-extension.sql y tiene RLS sin políticas
públicas. El endpoint de Seguimiento vuelve a comprobar el token y el perfil en
cada consulta o alta; los perfiles comerciales continúan excluidos.

## Instalación permanente (lo que usan los operadores)

Firefox de release solo instala de forma permanente extensiones **firmadas por
Mozilla**. La firma es gratuita y no obliga a publicar en la tienda pública: se
usa el canal **unlisted** (autodistribución), que devuelve un `.xpi` firmado
para repartir por nuestros medios.

### 1. Credenciales de AMO (una sola vez)

Crear una cuenta en <https://addons.mozilla.org> y generar las claves en
<https://addons.mozilla.org/developers/addon/api/key/>. Quedan dos valores:
`JWT issuer` y `JWT secret`. **No se versionan.**

### 2. Guardar las claves localmente

Copiar la plantilla y completarla:

```bash
cp firma.ejemplo.cjs firma.cjs
```

`firma.cjs` está en `.gitignore`. Alternativa sin archivo: exportar
`WEB_EXT_API_KEY` y `WEB_EXT_API_SECRET` en el entorno.

### 3. Firmar

```bash
npm install
npm run lint    # reproduce las validaciones de AMO
npm run sign
```

Mozilla valida y firma automáticamente (suele tardar un par de minutos). El
resultado queda en `artefactos/`, con un nombre generado por AMO
(`<hash>-<version>.xpi`). Conviene renombrarlo antes de repartirlo:

```bash
mv artefactos/*-3.2.0.xpi artefactos/rapiboy-herramientas-3.2.0.xpi
```

Renombrar no invalida la firma: va dentro del paquete, no en el nombre.

Correr `npm run lint` antes de firmar evita subir una versión que AMO va a
rechazar; con 0 errores la firma pasa sin intervención humana.

### 4. Instalar en la máquina del operador

1. Abrir Firefox y arrastrar el `.xpi` a una ventana (o `Ctrl+O` y elegirlo).
2. Aceptar los permisos que pide el diálogo.
3. Abrir las opciones de la extensión (`about:addons` → Rapiboy · Herramientas →
   Preferencias) y cargar el nombre del operador y el token configurado en la
   credencial Header Auth del webhook de n8n.

La extensión queda instalada de forma permanente: sobrevive reinicios y
actualizaciones de Firefox. **No** hay que volver a cargarla cada día.

### 5. Publicar una versión nueva

Subir el `version` de `manifest.json` (AMO rechaza una versión ya firmada),
volver a firmar y repartir el `.xpi` nuevo. Instalarlo encima actualiza la
extensión conservando la configuración, porque el `browser_specific_settings.
gecko.id` no cambia.

Si en algún momento queremos actualizaciones automáticas, hay que agregar
`applications.gecko.update_url` al manifest y alojar un `updates.json` propio;
hoy no está en uso.

## Desarrollo

Para probar cambios sin firmar:

```bash
npm install
npx web-ext run          # abre un Firefox limpio con la extensión cargada
```

Alternativa manual: `about:debugging#/runtime/this-firefox` →
**Cargar complemento temporal** → `manifest.json`. Esa carga es temporal y se
pierde al cerrar Firefox; sirve solo para desarrollo.

## Configuración

La URL predeterminada es
`https://linux.rapitools.com.ar/webhook/firefox-gestiones`. Puede cambiarse en
las opciones sin volver a empaquetar la extensión, siempre que conserve el
host `linux.rapitools.com.ar`. Para usar otro dominio también hay que cambiar el
permiso de host en `manifest.json` y volver a firmar.

El token queda en `browser.storage.local`: no se versiona ni se incluye en el
paquete. Sigue siendo una credencial distribuida a operadores y debe rotarse si
se retira un equipo.
