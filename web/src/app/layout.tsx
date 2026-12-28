import type { Metadata } from "next";
import localFont from "next/font/local";
import { SCRIPT_TEMA } from "@/lib/tema";
import { SCRIPT_MENU } from "@/lib/menu";
import "./globals.css";

const urbanist = localFont({
  src: "./fonts/Urbanist.ttf",
  variable: "--fuente-urbanist",
  weight: "100 900",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Tablero de Operación",
    template: "%s · Tablero de Operación",
  },
  description: "Casos abiertos, demoras y reclamos de tienda de la operación de México.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    /* `suppressHydrationWarning` porque los scripts de tema y menú estampan
       `data-theme` y `data-menu` en `<html>` antes de hidratar y React vería
       atributos que no renderizó. */
    <html lang="es-MX" className={urbanist.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_MENU }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
