/** Pausa temporal solicitada por operación. Reactivar exige un false explícito. */
export const analisisEvidenciasPausado = () => process.env.EVIDENCIAS_ANALISIS_PAUSADO?.trim().toLowerCase() !== "false";
export const slaBodegaPausado = () => process.env.BODEGA_SLA_PAUSADO?.trim().toLowerCase() !== "false";

export const AVISO_EVIDENCIAS_PAUSADAS = "El análisis automático de evidencias está temporalmente desactivado. No se analizan fotos nuevas ni se muestran alertas emergentes. Los casos ya procesados siguen disponibles para revisión y las copias vencen a los 7 días.";
export const AVISO_BODEGA_PAUSADA = "El SLA de Bodega está temporalmente desactivado. Las métricas, el mapa y la actualización de esta pantalla estarán disponibles cuando se reactive el módulo.";
