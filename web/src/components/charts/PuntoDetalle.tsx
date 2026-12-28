type Props = {
  cx?: number;
  cy?: number;
  color: string;
  etiqueta: string;
  abrir: () => void;
};

/** Un punto activable por puntero o teclado en las series de Recharts. */
export function PuntoDetalle({ cx, cy, color, etiqueta, abrir }: Props) {
  if (cx == null || cy == null) return null;
  return (
    <circle cx={cx} cy={cy} r={5} fill={color} stroke="var(--surface)" strokeWidth={1}
      role="button" tabIndex={0} style={{ cursor: "pointer" }} aria-label={etiqueta}
      onClick={(e) => {
        e.stopPropagation();
        abrir();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          abrir();
        }
      }} />
  );
}
