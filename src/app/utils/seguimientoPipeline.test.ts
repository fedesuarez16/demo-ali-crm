import { describe, it, expect } from 'vitest';
import { armarPipeline, seguimientoPorLead, textoSiguiente } from './seguimientoPipeline';
import type { SeguimientoCiclo, Especiales } from '../services/seguimientoCicloService';
import type { PlantillaSeguimiento } from '../services/plantillasService';

const fila = (over: Partial<SeguimientoCiclo>): SeguimientoCiclo => ({
  id: 1,
  remoteJid: '5492215735321',
  telefono: '5492215735321',
  leadId: 10,
  nombre: 'Ana',
  estadoLead: 'frío',
  estadoFila: 'pendiente',
  seguimientosCount: 0,
  proximoToque: 1,
  fechaProgramada: new Date('2026-12-01T12:00:00Z'),
  enviadoAt: null,
  conversacionId: null,
  estado: 'programado',
  ...over,
});

const especial: PlantillaSeguimiento = {
  id: 1, codigo: 300, nombre: 'Baja de valor', mensaje: '', nombreYcloud: 'baja_valor', activa: true,
};
const sinEspeciales: Especiales = new Map();
const conEspecial: Especiales = new Map([[300, especial]]);

const estados = (p: ReturnType<typeof armarPipeline>) => p!.pasos.map((x) => x.estado);

describe('armarPipeline', () => {
  it('sin fila no hay pipeline', () => {
    expect(armarPipeline(undefined, sinEspeciales)).toBeNull();
  });

  it('con 2 toques enviados marca T1-T2 enviados y T3 como siguiente', () => {
    const p = armarPipeline(fila({ seguimientosCount: 2, proximoToque: 3 }), sinEspeciales)!;
    expect(p.pasos).toHaveLength(8);
    expect(estados(p)).toEqual([
      'enviado', 'enviado', 'siguiente', 'pendiente', 'pendiente', 'pendiente', 'pendiente', 'pendiente',
    ]);
    expect(p.ultimoEnviado).toBe('T2');
    expect(p.siguiente).toMatchObject({ etiqueta: 'T3', estado: 'programado' });
  });

  it('recién cargado (count 0): nada enviado, T1 siguiente', () => {
    const p = armarPipeline(fila({ seguimientosCount: 0, proximoToque: 1 }), sinEspeciales)!;
    expect(estados(p)[0]).toBe('siguiente');
    expect(p.ultimoEnviado).toBeNull();
  });

  it('ciclo completado: todo enviado y sin siguiente', () => {
    const p = armarPipeline(
      fila({ estadoFila: 'completado', estado: 'completado', seguimientosCount: 8, proximoToque: null }),
      sinEspeciales,
    )!;
    expect(estados(p).every((e) => e === 'enviado')).toBe(true);
    expect(p.siguiente).toBeNull();
    expect(p.ultimoEnviado).toBe('T8');
  });

  it('toque especial: el siguiente es la plantilla, el ciclo queda sin marcar', () => {
    const p = armarPipeline(fila({ seguimientosCount: 300, proximoToque: 300 }), conEspecial)!;
    expect(p.siguiente).toMatchObject({ etiqueta: 'Baja de valor', especial: true });
    expect(estados(p).every((e) => e === 'pendiente')).toBe(true);
  });

  it('contador heredado fuera de ciclo: no hay pipeline', () => {
    expect(
      armarPipeline(fila({ seguimientosCount: 100, proximoToque: null, estado: 'fuera_de_ciclo' }), sinEspeciales),
    ).toBeNull();
  });
});

describe('seguimientoPorLead', () => {
  it('prefiere la fila activa sobre la completada del mismo lead', () => {
    const completada = fila({ id: 1, estadoFila: 'completado', estado: 'completado' });
    const activa = fila({ id: 2, estadoFila: 'pendiente' });
    const m = seguimientoPorLead([completada, activa]);
    expect(m.get('10')?.id).toBe(2);
  });

  it('ignora filas sin lead', () => {
    expect(seguimientoPorLead([fila({ leadId: null })]).size).toBe(0);
  });
});

describe('textoSiguiente', () => {
  const ahora = new Date('2026-11-27T12:00:00Z');
  it('vencido sale en la próxima corrida', () => {
    expect(textoSiguiente({ etiqueta: 'T3', fecha: null, estado: 'vencido', especial: false }, ahora)).toBe('T3 · hoy');
  });
  it('programado muestra en cuántos días', () => {
    const fecha = new Date('2026-12-04T12:00:00Z');
    expect(textoSiguiente({ etiqueta: 'T3', fecha, estado: 'programado', especial: false }, ahora)).toBe('T3 · en 7 d');
  });
  it('en pausa lo dice', () => {
    expect(textoSiguiente({ etiqueta: 'T3', fecha: null, estado: 'en_pausa', especial: false }, ahora)).toBe('T3 · en pausa');
  });
});
