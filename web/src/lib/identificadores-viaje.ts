export type ReferenciasViaje = {
  idFlex?: string | null;
  referenciaExterna?: string | null;
};

/** Mantener las referencias como texto desde SQL Server hasta el navegador. */
export function identificadorViaje(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const texto = valor.trim().replace(/^[#*]+|[*]+$/g, "").trim();
  const limpio = /^\d{1,3}(?:\.\d{3})+$/.test(texto) ? texto.replaceAll(".", "") : texto;
  return /^\d{1,19}$/.test(limpio) && /[1-9]/.test(limpio) ? limpio : null;
}

export function esIdRapiboy(id: string): boolean {
  return /^\d{1,10}$/.test(id) && Number(id) > 0 && Number(id) <= 2147483647;
}

export function identificadoresEnTexto(texto: string): string[] {
  const candidatos = texto.match(/\b(?:\d{1,3}(?:\.\d{3}){2,6}|\d{7,19})\b/g) ?? [];
  return [...new Set(candidatos.map(identificadorViaje).filter((id): id is string => id !== null))];
}
