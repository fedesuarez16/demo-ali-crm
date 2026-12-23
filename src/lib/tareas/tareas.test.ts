import { describe, expect, it } from 'vitest';
import {
  agruparTareas,
  seccionesPorHacer,
  aplicarAccion,
  construirTareas,
  tipoTareaDeColumna,
  linkWhatsApp,
  type EventoTarea,
  type LeadTarea,
  type MensajeTarea,
  type RecontactoTarea,
  type SeguimientoTarea,
} from './tareas';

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

const evento = (p: Partial<EventoTarea> = {}): EventoTarea => ({
  id: 9,
  lead_id: 1,
  titulo: 'Visita Calle 7',
  inicio: '2026-12-13T14:00:00Z',
  tipo: 'visita',
  lead_nombre: 'Lead 1',
  lead_telefono: '549221',
  ...p,
});

const seg = (p: Partial<SeguimientoTarea> & { tarea_key: string }): SeguimientoTarea => ({
  columna: null,
  estado: 'pendiente',
  plazo_dias: 7,
  vence_at: null,
  vence_con_hora: false,
  realizada_at: null,
  ...p,
});

describe('construirTareas', () => {
  it('ignora leads en columnas sin tarea', () => {
    expect(construirTareas([lead({ id: '1', estado: 'frío' })], [], AHORA)).toEqual([]);
  });

  it('solo las columnas llamadas, búsqueda, visita y los seguimientos de Andrés, Nahír y Magali dan tarea', () => {
    const conTarea = ['llamada', 'llamadas ali', 'llamadas nanu', 'llamo andres - (sin respuesta)', 'Búsqueda', 'visita', 'seguimiento importante ali', 'seguimiento nanu', 'seguimiento de magui'];
    const sinTarea = ['caliente', 'tibio', 'vender', 'referidos', 'precactaciones coordinadas', 'seguimiento busquedas', 'busqueda higth ticket', 'ofertaron por propiedad nuestra'];
    const tareas = construirTareas(
      [...conTarea, ...sinTarea].map((estado, i) => lead({ id: String(i), estado })),
      [],
      AHORA,
    );
    expect(tareas.map((t) => t.columna).sort()).toEqual([...conTarea].sort());
    expect(Object.fromEntries(tareas.map((t) => [t.columna, t.tipo]))).toEqual({
      llamada: 'llamada',
      'llamadas ali': 'llamada',
      'llamadas nanu': 'llamada',
      'llamo andres - (sin respuesta)': 'llamada',
      Búsqueda: 'busqueda',
      visita: 'visita',
      'seguimiento importante ali': 'contactar',
      'seguimiento nanu': 'contactar',
      'seguimiento de magui': 'contactar',
    });
  });

  it('por defecto vence a los 7 días de la última interacción, sea cual sea el tipo', () => {
    const [llamada, busqueda] = construirTareas(
      [lead({ id: '1', estado: 'llamada' }), lead({ id: '2', estado: 'busqueda' })],
      [],
      AHORA,
    );
    expect(llamada).toMatchObject({ tipo: 'llamada', estado: 'pendiente', plazoDias: 7, conHora: false });
    expect(llamada.vence).toBe('2026-12-19T12:00:00.000Z');
    expect(busqueda.vence).toBe('2026-12-19T12:00:00.000Z');
  });

  it('sin última interacción usa la fecha de creación', () => {
    const [t] = construirTareas(
      [lead({ id: '1', estado: 'seguimiento nanu', ultima_interaccion: undefined, created_at: '2026-12-01T10:00:00' })],
      [],
      AHORA,
    );
    expect(t.vence).toBe('2026-12-08T10:00:00.000Z');
  });

  it('el evento del calendario reemplaza a la tarea derivada de la columna del mismo lead', () => {
    const tareas = construirTareas([lead({ id: '1', estado: 'llamada' })], [evento()], AHORA);
    expect(tareas).toHaveLength(1);
    expect(tareas[0]).toMatchObject({ origen: 'calendario', tipo: 'visita', conHora: true, vence: '2026-12-13T14:00:00.000Z' });
  });

  it('usa el plazo guardado del lead en vez de los 7 días', () => {
    const [t] = construirTareas([lead({ id: '1', estado: 'llamada' })], [], AHORA, [
      seg({ tarea_key: 'lead-1', columna: 'llamada', plazo_dias: 2 }),
    ]);
    expect(t.plazoDias).toBe(2);
    expect(t.vence).toBe('2026-12-14T12:00:00.000Z');
  });

  it('el vencimiento guardado gana sobre el calculado', () => {
    const [t] = construirTareas([lead({ id: '1', estado: 'llamada' })], [], AHORA, [
      seg({ tarea_key: 'lead-1', columna: 'llamada', estado: 'realizada', vence_at: '2026-12-30T15:00:00.000Z', vence_con_hora: true, realizada_at: '2026-12-12T17:00:00.000Z' }),
    ]);
    expect(t).toMatchObject({ estado: 'realizada', vence: '2026-12-30T15:00:00.000Z', conHora: true, realizadaAt: '2026-12-12T17:00:00.000Z' });
  });

  it('si el lead cambió de columna, el seguimiento viejo no aplica: es una tarea nueva', () => {
    const [t] = construirTareas([lead({ id: '1', estado: 'visita' })], [], AHORA, [
      seg({ tarea_key: 'lead-1', columna: 'llamada', estado: 'realizada', plazo_dias: 2 }),
    ]);
    expect(t).toMatchObject({ estado: 'pendiente', plazoDias: 7 });
  });

  it('en un evento del calendario toma el estado pero no mueve la hora', () => {
    const [t] = construirTareas([], [evento()], AHORA, [
      seg({ tarea_key: 'ev-9', estado: 'realizada', vence_at: '2026-12-30T15:00:00.000Z' }),
    ]);
    expect(t).toMatchObject({ estado: 'realizada', vence: '2026-12-13T14:00:00.000Z' });
  });
});

describe('agruparTareas', () => {
  it('separa pendientes, vencidas y realizadas', () => {
    const tareas = construirTareas(
      [
        lead({ id: 'v', estado: 'seguimiento nanu', ultima_interaccion: '2026-12-01T09:00:00' }), // venció el 8/12
        lead({ id: 'h', estado: 'llamada', ultima_interaccion: '2026-12-05T08:00:00' }), // vence hoy, ya pasó la hora: sigue pendiente
        lead({ id: 'p', estado: 'busqueda' }), // 19/12
        lead({ id: 'r', estado: 'visita', ultima_interaccion: '2026-11-01T12:00:00' }), // vencida pero realizada
      ],
      [],
      AHORA,
      [seg({ tarea_key: 'lead-r', columna: 'visita', estado: 'realizada', realizada_at: '2026-12-10T12:00:00Z' })],
    );
    const g = agruparTareas(tareas, AHORA);
    expect(g.vencidas.map((t) => t.leadId)).toEqual(['v']);
    expect(g.pendientes.map((t) => t.leadId)).toEqual(['h', 'p']);
    expect(g.realizadas.map((t) => t.leadId)).toEqual(['r']);
  });

  it('con hora exacta vence en cuanto pasa la hora', () => {
    const tareas = construirTareas([], [evento({ inicio: '2026-12-12T17:00:00Z' })], AHORA);
    expect(agruparTareas(tareas, AHORA).vencidas).toHaveLength(1);
  });

  it('ordena las vencidas y las realizadas de la más reciente a la más vieja', () => {
    const tareas = construirTareas(
      [
        lead({ id: 'vieja', estado: 'seguimiento de magui', ultima_interaccion: '2026-09-01T12:00:00' }),
        lead({ id: 'reciente', estado: 'seguimiento de magui', ultima_interaccion: '2026-12-01T12:00:00' }),
        lead({ id: 'r1', estado: 'visita' }),
        lead({ id: 'r2', estado: 'visita' }),
      ],
      [],
      AHORA,
      [
        seg({ tarea_key: 'lead-r1', columna: 'visita', estado: 'realizada', realizada_at: '2026-12-01T12:00:00Z' }),
        seg({ tarea_key: 'lead-r2', columna: 'visita', estado: 'realizada', realizada_at: '2026-12-11T12:00:00Z' }),
      ],
    );
    const g = agruparTareas(tareas, AHORA);
    expect(g.vencidas.map((t) => t.leadId)).toEqual(['reciente', 'vieja']);
    expect(g.realizadas.map((t) => t.leadId)).toEqual(['r2', 'r1']);
  });
});

describe('aplicarAccion', () => {
  const [base] = construirTareas([lead({ id: '1', estado: 'llamada' })], [], AHORA, [
    seg({ tarea_key: 'lead-1', columna: 'llamada', plazo_dias: 3 }),
  ]);

  it('posponer corre el vencimiento un plazo desde ahora', () => {
    expect(aplicarAccion(base, { accion: 'posponer' }, AHORA)).toEqual(
      seg({ tarea_key: 'lead-1', columna: 'llamada', plazo_dias: 3, vence_at: '2026-12-15T18:00:00.000Z' }),
    );
  });

  it('realizada guarda cuándo se hizo y conserva el vencimiento', () => {
    expect(aplicarAccion(base, { accion: 'realizada' }, AHORA)).toMatchObject({
      estado: 'realizada',
      realizada_at: AHORA.toISOString(),
      vence_at: base.vence,
    });
  });

  it('volver a pendiente reabre con un plazo nuevo desde ahora', () => {
    const [hecha] = construirTareas([lead({ id: '1', estado: 'llamada' })], [], AHORA, [
      seg({ tarea_key: 'lead-1', columna: 'llamada', estado: 'realizada', realizada_at: '2026-12-01T00:00:00Z' }),
    ]);
    expect(aplicarAccion(hecha, { accion: 'pendiente' }, AHORA)).toMatchObject({
      estado: 'pendiente',
      realizada_at: null,
      vence_at: '2026-12-19T18:00:00.000Z',
    });
  });

  it('cambiar el plazo lo guarda y recalcula el vencimiento desde ahora', () => {
    expect(aplicarAccion(base, { accion: 'plazo', dias: 14 }, AHORA)).toMatchObject({
      plazo_dias: 14,
      vence_at: '2026-12-26T18:00:00.000Z',
      vence_con_hora: false,
    });
  });

  it('fijar fecha y hora exacta', () => {
    expect(aplicarAccion(base, { accion: 'vence', vence: '2026-12-20T13:30:00.000Z' }, AHORA)).toMatchObject({
      vence_at: '2026-12-20T13:30:00.000Z',
      vence_con_hora: true,
    });
  });

  it('rechaza plazos inválidos', () => {
    expect(() => aplicarAccion(base, { accion: 'plazo', dias: 0 }, AHORA)).toThrow();
  });
});

const recontacto = (p: Partial<RecontactoTarea> = {}): RecontactoTarea => ({
  id: 5,
  lead_id: 1,
  fecha: '2027-01-15',
  motivo: 'Vuelve de vacaciones',
  cita: 'vuelvo el 14 de enero',
  fecha_aproximada: false,
  lead_nombre: 'Lead 1',
  lead_telefono: '5492215735321',
  ...p,
});

describe('recontactos de Miranda', () => {
  it('crea una tarea de recontacto con la fecha que dijo el cliente, a las 9 de Buenos Aires', () => {
    const [t] = construirTareas([], [], AHORA, [], [recontacto()]);
    expect(t).toMatchObject({
      key: 'mi-5',
      leadId: '1',
      tipo: 'recontacto',
      origen: 'miranda',
      vence: '2027-01-15T12:00:00.000Z',
      conHora: false,
      estado: 'pendiente',
      motivo: 'Vuelve de vacaciones',
      cita: 'vuelvo el 14 de enero',
      fechaAproximada: false,
    });
  });

  it('mientras está pendiente reemplaza a la tarea de la columna del mismo lead', () => {
    const tareas = construirTareas([lead({ id: '1', estado: 'seguimiento de magui' }), lead({ id: '2', estado: 'seguimiento de magui' })], [], AHORA, [], [recontacto()]);
    expect(tareas.map((t) => t.key).sort()).toEqual(['lead-2', 'mi-5']);
  });

  it('realizada, la tarea de la columna vuelve a aparecer', () => {
    const tareas = construirTareas(
      [lead({ id: '1', estado: 'seguimiento de magui' })],
      [],
      AHORA,
      [seg({ tarea_key: 'mi-5', estado: 'realizada', realizada_at: '2026-12-12T17:00:00.000Z' })],
      [recontacto()],
    );
    expect(tareas.map((t) => t.key).sort()).toEqual(['lead-1', 'mi-5']);
  });

  it('respeta la fecha cambiada a mano', () => {
    const [t] = construirTareas([], [], AHORA, [seg({ tarea_key: 'mi-5', vence_at: '2027-02-01T15:00:00.000Z', vence_con_hora: true })], [recontacto()]);
    expect(t.vence).toBe('2027-02-01T15:00:00.000Z');
    expect(t.conHora).toBe(true);
  });

  it('al cambiarle la fecha conserva la hora fijada', () => {
    const [t] = construirTareas([], [], AHORA, [], [recontacto()]);
    expect(aplicarAccion(t, { accion: 'vence', vence: '2027-02-01T15:00:00.000Z' }, AHORA)).toMatchObject({
      tarea_key: 'mi-5',
      vence_at: '2027-02-01T15:00:00.000Z',
      vence_con_hora: true,
    });
  });
});

const mensaje = (p: Partial<MensajeTarea> = {}): MensajeTarea => ({
  id: 3,
  lead_id: 1,
  mensaje: 'Hola, ¿seguís buscando en City Bell?',
  vence_at: '2026-12-12T18:00:00Z',
  lead_nombre: 'Lead 1',
  lead_telefono: '+54 9 221 573-5321',
  ...p,
});

describe('mensajes pedidos al copiloto', () => {
  it('crea una tarea "mensaje" con el texto, que vence a la hora pedida', () => {
    const [t] = construirTareas([], [], AHORA, [], [], [mensaje()]);
    expect(t).toMatchObject({
      key: 'msg-3',
      leadId: '1',
      tipo: 'mensaje',
      origen: 'copiloto',
      titulo: 'Hola, ¿seguís buscando en City Bell?',
      mensaje: 'Hola, ¿seguís buscando en City Bell?',
      vence: '2026-12-12T18:00:00.000Z',
      conHora: true,
      estado: 'pendiente',
    });
  });

  it('no reemplaza a la tarea de la columna del mismo lead', () => {
    const tareas = construirTareas([lead({ id: '1', estado: 'seguimiento de magui' })], [], AHORA, [], [], [mensaje()]);
    expect(tareas.map((t) => t.key).sort()).toEqual(['lead-1', 'msg-3']);
  });

  it('toma el estado y la fecha guardados', () => {
    const [t] = construirTareas([], [], AHORA, [seg({ tarea_key: 'msg-3', estado: 'realizada', realizada_at: '2026-12-12T19:00:00.000Z', vence_at: '2026-12-13T12:00:00.000Z' })], [], [mensaje()]);
    expect(t).toMatchObject({ estado: 'realizada', vence: '2026-12-13T12:00:00.000Z' });
  });
});

describe('linkWhatsApp', () => {
  it('arma wa.me con los dígitos del teléfono y el texto precargado', () => {
    expect(linkWhatsApp('+54 9 221 573-5321', 'Hola ¿cómo va?')).toBe('https://wa.me/5492215735321?text=Hola%20%C2%BFc%C3%B3mo%20va%3F');
  });

  it('sin teléfono no hay link', () => {
    expect(linkWhatsApp('', 'Hola')).toBeNull();
    expect(linkWhatsApp(null, 'Hola')).toBeNull();
  });
});

describe('seccionesPorHacer', () => {
  // AHORA = sábado 12/12 15:00 en Buenos Aires; sin hora, vencen a los 7 días de la última interacción
  const pendientes = (ultimas: Record<string, string>) =>
    construirTareas(
      Object.entries(ultimas).map(([id, u]) => lead({ id, estado: 'llamada', ultima_interaccion: u })),
      [],
      AHORA,
    );

  it('ordena lo que hay que hacer: atrasadas, hoy, mañana, esta semana y más adelante', () => {
    const tareas = pendientes({
      despues: '2026-12-12T09:00:00', // 19/12
      semana: '2026-12-10T09:00:00', // 17/12
      manana: '2026-12-06T09:00:00', // 13/12
      hoy: '2026-12-05T09:00:00', // 12/12
      atrasada: '2026-12-01T09:00:00', // 8/12
    });
    const s = seccionesPorHacer(tareas, AHORA);
    expect(s.map((x) => [x.id, x.tareas.map((t) => t.leadId)])).toEqual([
      ['atrasadas', ['atrasada']],
      ['hoy', ['hoy']],
      ['manana', ['manana']],
      ['semana', ['semana']],
      ['despues', ['despues']],
    ]);
    expect(s.map((x) => x.label)).toEqual(['Atrasadas', 'Hoy', 'Mañana', 'Próximos 7 días', 'Más adelante']);
  });

  it('omite secciones vacías y deja afuera las realizadas', () => {
    const tareas = construirTareas(
      [lead({ id: 'h', estado: 'llamada', ultima_interaccion: '2026-12-05T09:00:00' }), lead({ id: 'r', estado: 'visita' })],
      [],
      AHORA,
      [seg({ tarea_key: 'lead-r', columna: 'visita', estado: 'realizada', realizada_at: '2026-12-10T12:00:00Z' })],
    );
    expect(seccionesPorHacer(tareas, AHORA).map((x) => [x.id, x.tareas.map((t) => t.leadId)])).toEqual([['hoy', ['h']]]);
  });

  it('en atrasadas pone primero la que venció hace menos', () => {
    const tareas = pendientes({ vieja: '2026-11-01T09:00:00', reciente: '2026-12-03T09:00:00' });
    expect(seccionesPorHacer(tareas, AHORA)[0].tareas.map((t) => t.leadId)).toEqual(['reciente', 'vieja']);
  });
});
