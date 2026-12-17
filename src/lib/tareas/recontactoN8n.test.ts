// Banco de pruebas de la rama "Recontacto" (tareas Miranda) del workflow "Team ali - calificador".
// Ejecuta el jsCode tal cual está en workflows/*.json, con $input y $('Nodo') simulados.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const wf = JSON.parse(readFileSync(join(process.cwd(), 'workflows/Team ali - calificador.json'), 'utf8'));

function codigo(nombre: string): string {
  const n = wf.nodes.find((x: any) => x.name === nombre);
  if (!n) throw new Error(`No existe el nodo ${nombre}`);
  return n.parameters.jsCode;
}

function correr(nombre: string, input: unknown, nodos: Record<string, unknown> = {}): any[] {
  const $input = { first: () => ({ json: input }), all: () => [{ json: input }] };
  const $ = (n: string) => ({ first: () => ({ json: nodos[n] }) });
  const fn = new Function('$input', '$', 'console', `return (() => {${codigo(nombre)}})()`);
  return fn($input, $, { log() {} });
}

// 17/12/2026 15:00 en Buenos Aires
const AHORA = new Date('2026-12-17T18:00:00Z');
const seg = (d: Date) => Math.floor(d.getTime() / 1000);
const hace = (min: number) => seg(AHORA) - min * 60;

const PREP = { whatsapp_id: '5492215735321', conversation_id: '77', MODELO: 'claude-haiku-5-5' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AHORA);
});
afterEach(() => vi.useRealTimers());

describe('Recontacto - preparar', () => {
  it('normaliza el teléfono y corta si faltan datos', () => {
    expect(correr('Recontacto - preparar', { whatsapp_id: '+54 9 221 573-5321', conversation_id: 77 })[0].json).toMatchObject({
      whatsapp_id: '5492215735321',
      conversation_id: '77',
    });
    expect(correr('Recontacto - preparar', { whatsapp_id: '123', conversation_id: '77' })).toEqual([]);
    expect(correr('Recontacto - preparar', { whatsapp_id: '5492215735321' })).toEqual([]);
  });
});

describe('Recontacto - ¿menciona una fecha?', () => {
  const msg = (id: number, tipo: 0 | 1, content: string, min: number) => ({ id, message_type: tipo, content, created_at: hace(min), private: false });
  const correrCon = (mensajes: unknown[]) => correr('Recontacto - ¿menciona una fecha?', { payload: mensajes }, { 'Recontacto - preparar': PREP });

  it('arma el pedido a Claude cuando el cliente menciona una fecha', () => {
    const [r] = correrCon([
      msg(1, 1, 'Hola! ¿Seguís buscando?', 10),
      msg(2, 0, 'Sí, pero me voy de vacaciones, vuelvo el 14 de enero', 5),
      msg(3, 1, 'Perfecto, buen viaje!', 4),
    ]);
    expect(r.json.mensaje_id).toBe(2);
    expect(r.json.hoy).toBe('2026-12-17');
    expect(r.json.cita).toBe('Sí, pero me voy de vacaciones, vuelvo el 14 de enero');
    expect(r.json.body.model).toBe('claude-haiku-5-5');
    expect(r.json.body.output_config.format.type).toBe('json_schema');
    const user = r.json.body.messages[0].content;
    expect(user).toContain('2026-12-17');
    expect(user).toContain('vuelvo el 14 de enero');
  });

  it.each([
    'Freno la búsqueda hasta octubre',
    'Contactame más adelante',
    'después de las fiestas lo vemos',
    'escribime en 2 semanas',
    'el 5/3 vuelvo a Argentina',
  ])('pasa el filtro: %s', (texto) => {
    expect(correrCon([msg(1, 0, texto, 1)])).toHaveLength(1);
  });

  it('no llama al modelo si el mensaje no sugiere una fecha', () => {
    expect(correrCon([msg(1, 0, 'Hola, ¿cuánto sale el depto de calle 7?', 1)])).toEqual([]);
  });

  it('ignora mensajes viejos, del asesor y notas privadas', () => {
    expect(
      correrCon([
        msg(1, 0, 'vuelvo en marzo', 120),
        msg(2, 1, 'te escribo en marzo', 1),
        { ...msg(3, 0, 'vuelvo en marzo', 1), private: true },
      ]),
    ).toEqual([]);
  });
});

describe('Recontacto - validar', () => {
  const CAND = { hoy: '2026-12-17', mensaje_id: 2, cita: 'vuelvo el 14 de enero' };
  const respuesta = (json: object) => ({ content: [{ type: 'text', text: JSON.stringify(json) }] });
  const correrCon = (resp: unknown) =>
    correr('Recontacto - validar', resp, { 'Recontacto - preparar': PREP, 'Recontacto - ¿menciona una fecha?': CAND });
  const OK = { recontactar: true, fecha: '2027-01-15', motivo: 'Vuelve de vacaciones', cita: 'vuelvo el 14 de enero', fecha_aproximada: false };

  it('devuelve los parámetros para guardar', () => {
    expect(correrCon(respuesta(OK))[0].json.params).toEqual([
      '5492215735321',
      '2027-01-15',
      'Vuelve de vacaciones',
      'vuelvo el 14 de enero',
      false,
      2,
      '77',
      'claude-haiku-5-5',
    ]);
  });

  it.each([
    ['no hay recontacto', { ...OK, recontactar: false }],
    ['fecha de hoy', { ...OK, fecha: '2026-12-17' }],
    ['fecha pasada', { ...OK, fecha: '2026-11-01' }],
    ['fecha inexistente', { ...OK, fecha: '2027-02-30' }],
    ['formato inválido', { ...OK, fecha: '15/01/2027' }],
    ['más de 18 meses', { ...OK, fecha: '2028-12-01' }],
  ])('descarta: %s', (_, json) => {
    expect(correrCon(respuesta(json))).toEqual([]);
  });

  it('descarta rechazos y errores de la API', () => {
    expect(correrCon({ stop_reason: 'refusal', content: [] })).toEqual([]);
    expect(correrCon({ error: { message: 'overloaded' } })).toEqual([]);
  });

  it('completa motivo y cita si el modelo los deja vacíos', () => {
    const [r] = correrCon(respuesta({ ...OK, motivo: '', cita: '' }));
    expect(r.json.params[2]).toBe('Pidió que lo contacten más adelante');
    expect(r.json.params[3]).toBe('vuelvo el 14 de enero');
  });
});

describe('conexiones', () => {
  const alcanzables = (desde: string): Set<string> => {
    const vistos = new Set<string>();
    const pila = [desde];
    while (pila.length) {
      const n = pila.pop()!;
      if (vistos.has(n)) continue;
      vistos.add(n);
      for (const salida of wf.connections[n]?.main ?? []) for (const c of salida ?? []) pila.push(c.node);
    }
    return vistos;
  };

  it('la rama cuelga solo del trigger del agente, no del webhook del CRM (responde con el último nodo)', () => {
    expect(alcanzables('Cuando lo llama el agente').has('Recontacto - guardar')).toBe(true);
    expect([...alcanzables('Cuando lo pide el CRM')].some((n) => n.startsWith('Recontacto'))).toBe(false);
  });

  it('el calificador sigue conectado igual', () => {
    expect(alcanzables('Cuando lo llama el agente').has('Guardar calificación')).toBe(true);
  });
});
