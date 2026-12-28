"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GruposAgente } from "./GruposAgente";
import type { Grupo } from "@/lib/mensaje-grupo";
import type { MensajeChat } from "@/lib/asistente";
import estilos from "./asistente.module.css";

const SUGERENCIAS = [
  "¿En qué estado está el paquete 30448011?",
  "¿Cuántos casos abiertos hay este mes y en qué estados?",
  "Reportes de seguimiento abiertos sin tomar",
  "¿Qué repartidores van más atrasados hoy?",
];

type Entrada = MensajeChat & { error?: boolean };

export function Asistente() {
  const pagina = usePathname() === "/agente";
  const [grupo, setGrupo] = useState<Grupo | null>(null);
  const destino = pagina ? grupo : null;
  const [abierto, setAbierto] = useState(false);
  const [minimizado, setMinimizado] = useState(false);
  const [mensajes, setMensajes] = useState<Entrada[]>([]);
  const [borrador, setBorrador] = useState("");
  const [pensando, setPensando] = useState(false);
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  // Escape cierra, como cualquier panel que tape contenido.
  useEffect(() => {
    if (!abierto || pagina) return;
    campo.current?.focus();
    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [abierto, pagina]);

  // La respuesta nueva queda a la vista.
  useEffect(() => {
    lista.current?.scrollTo({ top: lista.current.scrollHeight, behavior: "smooth" });
  }, [mensajes, pensando]);

  async function preguntar(pregunta: string) {
    const texto = destino ? `Enviar a ${destino.tipo} #${destino.id}: ${pregunta.trim()}` : pregunta.trim();
    if (!pregunta.trim() || pensando) return;

    // Los errores se muestran pero no viajan: no son parte de la conversación.
    const historial = [...mensajes.filter((m) => !m.error), { rol: "usuario" as const, texto }];
    setMensajes((previos) => [...previos, { rol: "usuario", texto }]);
    setBorrador("");
    setGrupo(null);
    setPensando(true);

    try {
      const respuesta = await fetch("/api/asistente", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mensajes: historial.map(({ rol, texto }) => ({ rol, texto })) }),
      });
      const datos = (await respuesta.json().catch(() => null)) as
        | { ok: true; texto: string }
        | { ok: false; error: string }
        | null;

      setMensajes((previos) => [
        ...previos,
        datos?.ok
          ? { rol: "asistente", texto: datos.texto }
          : { rol: "asistente", texto: datos?.error ?? "No se pudo obtener respuesta.", error: true },
      ]);
    } catch {
      setMensajes((previos) => [
        ...previos,
        { rol: "asistente", texto: "Se perdió la conexión. Si pediste un envío, revisá el grupo antes de reintentar.", error: true },
      ]);
    } finally {
      setPensando(false);
    }
  }

  function alTeclear(evento: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Enter envía; Shift+Enter hace un salto de línea, como en cualquier chat.
    if (evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) {
      evento.preventDefault();
      void preguntar(borrador);
    }
  }

  if (!pagina && !abierto) {
    return (
      <button
        type="button"
        className={estilos.pestana}
        onClick={() => {
          setMinimizado(false);
          setAbierto(true);
        }}
        data-noimprimir
      >
        <IconoChispa />
        Asistente
        <span className={estilos.beta}>Beta</span>
      </button>
    );
  }

  if (!pagina && minimizado) {
    return (
      <button
        type="button"
        className={estilos.minimizado}
        onClick={() => setMinimizado(false)}
        aria-label="Expandir Asistente"
        data-noimprimir
      >
        <IconoChispa />
        <span>Asistente</span>
        <span className={estilos.beta}>Beta</span>
      </button>
    );
  }

  const panel = (
    <section className={pagina ? estilos.amplio : estilos.panel} aria-label="Asistente" data-noimprimir>
      <header className={estilos.cabecera}>
        <h2 className={estilos.titulo}>
          {pagina ? "Conversación" : <Link href="/agente">Abrir agente ↗</Link>}
        </h2>
        <div className={estilos.acciones}>
          {mensajes.length > 0 ? (
            <button
              type="button"
              className={estilos.nueva}
              onClick={() => { setMensajes([]); setGrupo(null); setBorrador(""); }}
              disabled={pensando}
            >
              Nueva conversación
            </button>
          ) : null}
          {!pagina && <>
          <button
            type="button"
            className={estilos.minimizar}
            onClick={() => setMinimizado(true)}
            aria-label="Minimizar Asistente"
            title="Minimizar"
          >
            −
          </button>
          <button type="button" className={estilos.cerrar} onClick={() => setAbierto(false)} aria-label="Cerrar">
            ✕
          </button>
          </>}
        </div>
      </header>

      <div ref={lista} className={estilos.mensajes} aria-live="polite">
        {destino && !mensajes.length ? <div className={estilos.vacio}>Escribí el mensaje para {destino.nombre}. Voy a corregirlo antes de enviarlo.</div> : mensajes.length === 0 ? (
          <div className={estilos.vacio}>
            <p className={estilos.vacioTexto}>
              Consultá paquetes, casos y rutas o pedime un envío por WhatsApp.
              <br />Ejemplo: «Enviar a tienda #123: ¿Ya tienen listos los paquetes?»
            </p>
            <ul className={estilos.sugerencias}>
              <li>
                <button type="button" className={estilos.sugerencia} disabled={!!borrador.trim()} onClick={() => {
                  setBorrador("Cargar en Seguimiento ID: comentario");
                  requestAnimationFrame(() => {
                    campo.current?.focus();
                    campo.current?.setSelectionRange(22, 24);
                  });
                }}>
                  Crear caso en Seguimiento · ID y comentario
                </button>
              </li>
              {SUGERENCIAS.map((sugerencia) => (
                <li key={sugerencia}>
                  <button type="button" className={estilos.sugerencia} onClick={() => void preguntar(sugerencia)}>
                    {sugerencia}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          mensajes.map((mensaje, i) => (
            <div
              key={i}
              className={`${estilos.burbuja} ${
                mensaje.rol === "usuario" ? estilos.usuario : mensaje.error ? estilos.fallo : estilos.respuesta
              }`}
            >
              {mensaje.rol === "usuario" ? mensaje.texto : <Texto texto={mensaje.texto} />}
            </div>
          ))
        )}
        {pensando ? (
          <div className={`${estilos.burbuja} ${estilos.respuesta} ${estilos.pensando}`} role="status">
            <Girando /> Procesando tu solicitud…
          </div>
        ) : null}
      </div>

      {destino && <div className={estilos.destino}>
        <strong>{destino.tipo === "driver" ? "Driver" : "Tienda"} · {destino.nombre} #{destino.id}</strong>
        <button type="button" onClick={()=>setGrupo(null)}>Quitar</button>
      </div>}
      <form
        className={estilos.formulario}
        onSubmit={(evento) => {
          evento.preventDefault();
          void preguntar(borrador);
        }}
      >
        <textarea
          ref={campo}
          className={estilos.entrada}
          rows={2}
          placeholder={destino ? "Escribí el mensaje para el grupo…" : "Escribí una consulta o una orden…"}
          value={borrador}
          onChange={(evento) => setBorrador(evento.target.value)}
          onKeyDown={alTeclear}
          maxLength={destino ? 1950 : 2000}
          aria-label="Pregunta"
        />
        <button type="submit" className={estilos.enviar} disabled={pensando || !borrador.trim()}>
          {destino ? "Corregir y enviar" : "Enviar"}
        </button>
      </form>
      <p className={estilos.pie}>
        Los mensajes a grupos se corrigen y se envían directamente. Verificá el destinatario antes de enviar.
      </p>
    </section>
  );
  if (!pagina) return panel;
  return <div className={estilos.espacio}>
    {panel}
    <GruposAgente ocupado={pensando} elegir={g=>{setGrupo(g);campo.current?.focus();}} />
  </div>;
}

/**
 * Lo poco de formato que se le pide al modelo: párrafos, listas con «- »,
 * **negrita** y enlaces. Se arma con elementos y no con HTML, así
 * que nada de lo que devuelva el modelo puede inyectar marcado.
 */
function Texto({ texto }: { texto: string }) {
  const bloques: { lista: boolean; lineas: string[] }[] = [];
  for (const linea of texto.split("\n")) {
    const limpia = linea.trim();
    if (!limpia) {
      bloques.push({ lista: false, lineas: [] });
      continue;
    }
    const esItem = /^[-*•]\s+/.test(limpia);
    const contenido = limpia.replace(/^[-*•]\s+/, "");
    const ultimo = bloques.at(-1);
    if (ultimo && ultimo.lista === esItem && ultimo.lineas.length > 0) ultimo.lineas.push(contenido);
    else bloques.push({ lista: esItem, lineas: [contenido] });
  }

  return (
    <>
      {bloques
        .filter((bloque) => bloque.lineas.length > 0)
        .map((bloque, i) =>
          bloque.lista ? (
            <ul key={i} className={estilos.lista}>
              {bloque.lineas.map((linea, j) => (
                <li key={j}>
                  <EnLinea texto={linea} />
                </li>
              ))}
            </ul>
          ) : (
            <p key={i} className={estilos.parrafo}>
              {bloque.lineas.map((linea, j) => (
                <Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  <EnLinea texto={linea} />
                </Fragment>
              ))}
            </p>
          ),
        )}
    </>
  );
}

/**
 * Negrita, enlaces `[texto](url)` y, por si el modelo lo pega suelto, el
 * enlace a un reporte.
 *
 * Solo se vuelven enlace las rutas del tablero y las URLs https de Rapiboy
 * (el operador y las fotos de `files.rapiboy.com`). El texto que lee el modelo
 * incluye comentarios que escribe cualquiera —reportes, repartidores,
 * tiendas—, y uno armado a propósito podría hacerle devolver un enlace a otro
 * sitio con datos en la URL. Con esta lista, ese enlace queda como texto.
 */
function enlaceExternoPermitido(url: string): boolean {
  try {
    const destino = new URL(url);
    return (
      destino.protocol === "https:" &&
      (destino.hostname === "rapiboy.com" || destino.hostname.endsWith(".rapiboy.com"))
    );
  } catch {
    return false;
  }
}
const MARCAS = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|`?\/seguimiento\?reporte=[\w-]+`?)/g;

function EnLinea({ texto }: { texto: string }) {
  return (
    <>
      {texto.split(MARCAS).map((parte, i) => {
        if (parte.startsWith("**") && parte.endsWith("**")) return <strong key={i}>{parte.slice(2, -2)}</strong>;

        const markdown = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(parte);
        const [etiqueta, destino] = markdown
          ? [markdown[1], markdown[2]]
          : parte.includes("/seguimiento?reporte=")
            ? ["Ver reporte", parte.replace(/`/g, "")]
            : [null, null];

        if (destino && /^\/(?!\/)/.test(destino)) {
          return (
            <Link key={i} href={destino} className={estilos.enlace}>
              {etiqueta}
            </Link>
          );
        }
        if (destino && enlaceExternoPermitido(destino)) {
          return (
            <a key={i} href={destino} target="_blank" rel="noopener noreferrer" className={estilos.enlace}>
              {etiqueta}
            </a>
          );
        }
        return <Fragment key={i}>{markdown ? etiqueta : parte.replace(/`/g, "")}</Fragment>;
      })}
    </>
  );
}

function IconoChispa() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path
        d="M8 1.5 9.4 6.1 14 7.5 9.4 8.9 8 13.5 6.6 8.9 2 7.5 6.6 6.1Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Girando() {
  return (
    <svg className={estilos.girando} width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.25" />
      <path d="M14 8a6 6 0 0 0-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
