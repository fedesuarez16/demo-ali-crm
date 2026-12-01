import { CICLO, getPaso, type Especiales, type EstadoSeguimiento, type SeguimientoCiclo } from '../services/seguimientoCicloService';

export type EstadoPaso = 'enviado' | 'siguiente' | 'pendiente';

export interface SiguienteToque {
  etiqueta: string;
  fecha: Date | null;
  estado: EstadoSeguimiento;
  especial: boolean;
}

export interface PipelineSeguimiento {
  /** Los 8 toques del ciclo, en orden. */
  pasos: { toque: number; etiqueta: string; estado: EstadoPaso }[];
  ultimoEnviado: string | null;
  siguiente: SiguienteToque | null;
}

/**
 * Pipeline de toques para la card del lead, a partir de su fila en cola_seguimientos.
 * seguimientos_count = toques del ciclo ya enviados. Un toque especial (count = código de plantilla)
 * no dice en qué punto del ciclo está el lead, así que el ciclo queda sin marcar.
 * Contadores heredados fuera de ciclo → null (no hay nada confiable que dibujar).
 */
export const armarPipeline = (
  fila: SeguimientoCiclo | undefined,
  especiales: Especiales,
): PipelineSeguimiento | null => {
  if (!fila || fila.estado === 'fuera_de_ciclo') return null;

  const completado = fila.estado === 'completado';
  const esEspecial = especiales.has(fila.seguimientosCount);
  const enviados = esEspecial ? 0 : completado ? CICLO.length : Math.min(fila.seguimientosCount, CICLO.length);

  const pasos = CICLO.map(({ toque }) => ({
    toque,
    etiqueta: `T${toque}`,
    estado: (toque <= enviados ? 'enviado' : !completado && !esEspecial && toque === enviados + 1 ? 'siguiente' : 'pendiente') as EstadoPaso,
  }));

  const paso = fila.proximoToque != null ? getPaso(fila.proximoToque, especiales) : null;
  return {
    pasos,
    ultimoEnviado: enviados > 0 ? `T${enviados}` : null,
    siguiente: paso && !completado
      ? { etiqueta: paso.etiqueta, fecha: fila.fechaProgramada, estado: fila.estado, especial: paso.especial }
      : null,
  };
};

const ACTIVAS = new Set(['pendiente', 'procesando', 'error']);

/** Una fila por lead (clave = Lead.id como string): la activa gana sobre la completada. */
export const seguimientoPorLead = (filas: SeguimientoCiclo[]): Map<string, SeguimientoCiclo> => {
  const out = new Map<string, SeguimientoCiclo>();
  for (const f of filas) {
    if (f.leadId == null) continue;
    const key = String(f.leadId);
    const previa = out.get(key);
    if (!previa || (!ACTIVAS.has(previa.estadoFila) && ACTIVAS.has(f.estadoFila))) out.set(key, f);
  }
  return out;
};

const DIA_MS = 86_400_000;

/** Texto corto del próximo toque para la card: "T3 · en 7 d", "T3 · hoy", "T3 · en pausa". */
export const textoSiguiente = (s: SiguienteToque, ahora: Date = new Date()): string => {
  const sufijo = (() => {
    switch (s.estado) {
      case 'vencido': return 'hoy';
      case 'enviando': return 'enviando';
      case 'en_pausa': return 'en pausa';
      case 'error': return 'error';
      case 'sin_plantilla': return 'sin plantilla';
      default: {
        if (!s.fecha) return null;
        const dias = Math.ceil((s.fecha.getTime() - ahora.getTime()) / DIA_MS);
        return dias <= 0 ? 'hoy' : `en ${dias} d`;
      }
    }
  })();
  return sufijo ? `${s.etiqueta} · ${sufijo}` : s.etiqueta;
};
