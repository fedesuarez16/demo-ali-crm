import { describe, expect, it } from 'vitest';
import { agruparTareas, construirTareas, tipoTareaDeColumna, type EventoTarea, type LeadTarea } from './tareas';

// 12/12/2026 15:00 en Buenos Aires (UTC-3)
const AHORA = new Date('2026-12-12T18:00:00Z');

const lead = (p: Partial<LeadTarea> & { id: string; estado: string }): LeadTarea => ({
  nombre: `Lead ${p.id}`,
  telefono: '5492215735321',
  ultima_interaccion: '2026-12-12T12:00:00',
  ...p,
});

describe('tipoTareaDeColumna', () => {
  it.each([
    ['llamada', 'llamada'],
    ['llamadas ali', 'llamada'],
    ['Llamadas Nanu', 'llamada'],
    ['visita', 'visita'],
    ['precactaciones coordinadas', 'reunion'],
    ['caliente', 'contactar'],
    ['tibio', 'contactar'],
    ['seguimiento importante ali', 'contactar'],
    ['vender', 'contactar'],
    ['referidos', 'contactar'],
    ['busqueda', 'busqueda'],
    ['seguimiento busquedas', 'busqueda'],
    ['busqueda higth ticket', 'busqueda'],
  ])('%s → %s', (col, tipo) => {
    expect(tipoTareaDeColumna(col)).toBe(tipo);
  });

  it.each(['frío', 'trash', 'busquedas trash', 'ya resolvio', 'freno la busqueda', 'busquedas realizadas', 'busquedas hight ticket realizadas', 'trabaja con otro agente', 'agentes', 'alquiler', 'team ali'])(
    '%s no genera tarea',
    (col) => {
      expect(tipoTareaDeColumna(col)).toBeNull();
    },
  );
});

describe('construirTareas', () => {
  it('ignora leads en columnas sin tarea', () => {
    expect(construirTareas([lead({ id: '1', estado: 'frío' })], [], AHORA)).toEqual([]);
  });

  it('calcula el vencimiento según el tipo desde la última interacción', () => {
    const [llamada, busqueda] = construirTareas(
      [lead({ id: '1', estado: 'llamada' }), lead({ id: '2', estado: 'busqueda' })],
      [],
      AHORA,
    );
    expect(llamada.tipo).toBe('llamada');
    expect(llamada.vence).toBe('2026-12-12T12:00:00.000Z');
    expect(busqueda.vence).toBe('2026-12-19T12:00:00.000Z');
    expect(llamada.conHora).toBe(false);
  });

  it('el evento del calendario reemplaza a la tarea derivada de la columna del mismo lead', () => {
    const ev: EventoTarea = {
      id: 9,
      lead_id: 1,
      titulo: 'Visita Calle 7',
      inicio: '2026-12-13T14:00:00Z',
      tipo: 'visita',
      lead_nombre: 'Lead 1',
      lead_telefono: '549221',
    };
    const tareas = construirTareas([lead({ id: '1', estado: 'llamada' })], [ev], AHORA);
    expect(tareas).toHaveLength(1);
    expect(tareas[0]).toMatchObject({ origen: 'calendario', tipo: 'visita', conHora: true, vence: '2026-12-13T14:00:00.000Z' });
  });

  it('sin última interacción usa la fecha de creación', () => {
    const [t] = construirTareas(
      [lead({ id: '1', estado: 'caliente', ultima_interaccion: undefined, created_at: '2026-12-01T10:00:00' })],
      [],
      AHORA,
    );
    expect(t.vence).toBe('2026-12-02T10:00:00.000Z');
  });
});

describe('agruparTareas', () => {
  it('separa vencidas, hoy, mañana y próximas en hora de Buenos Aires', () => {
    const tareas = construirTareas(
      [
        lead({ id: 'v', estado: 'caliente', ultima_interaccion: '2026-12-10T09:00:00' }), // vence 11/12 06:00 AR (las fechas sin zona de Supabase son UTC)
        lead({ id: 'h', estado: 'llamada', ultima_interaccion: '2026-12-12T20:00:00' }), // hoy más tarde
        lead({ id: 'h2', estado: 'llamada', ultima_interaccion: '2026-12-12T08:00:00' }), // hoy, ya pasó la hora: sigue siendo hoy
        lead({ id: 'm', estado: 'visita', ultima_interaccion: '2026-12-12T23:30:00' }), // 13/12
        lead({ id: 'p', estado: 'busqueda' }), // 19/12
      ],
      [],
      AHORA,
    );
    const g = agruparTareas(tareas, AHORA);
    expect(g.vencidas.map((t) => t.leadId)).toEqual(['v']);
    expect(g.hoy.map((t) => t.leadId)).toEqual(['h2', 'h']);
    expect(g.manana.map((t) => t.leadId)).toEqual(['m']);
    expect(g.proximas.map((t) => t.leadId)).toEqual(['p']);
  });

  it('ordena las vencidas de la más reciente a la más vieja', () => {
    const tareas = construirTareas(
      [
        lead({ id: 'vieja', estado: 'tibio', ultima_interaccion: '2026-09-01T12:00:00' }),
        lead({ id: 'reciente', estado: 'tibio', ultima_interaccion: '2026-12-05T12:00:00' }),
      ],
      [],
      AHORA,
    );
    expect(agruparTareas(tareas, AHORA).vencidas.map((t) => t.leadId)).toEqual(['reciente', 'vieja']);
  });
});
