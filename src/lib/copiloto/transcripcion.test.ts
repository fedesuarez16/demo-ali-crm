import { describe, expect, it } from 'vitest';
import { conversacionesActivas, transcribir } from './transcripcion';

// 14/12/2026 12:00 hora Argentina = 15:00 UTC
const T = Date.UTC(2026, 11, 14, 15, 0) / 1000;

describe('transcribir', () => {
  const m = (id: number, message_type: number, content: string | null, extra: Record<string, unknown> = {}) => ({
    id,
    message_type,
    content,
    created_at: T + id * 60,
    private: false,
    ...extra,
  });

  it('ordena, marca quién habla y pone la hora local', () => {
    const out = transcribir([m(2, 1, 'Hola, ¿qué buscás?'), m(1, 0, 'Info del depto')]);
    expect(out).toEqual([
      { de: 'Cliente', texto: 'Info del depto', fecha: '14/12 12:01' },
      { de: 'Equipo', texto: 'Hola, ¿qué buscás?', fecha: '14/12 12:02' },
    ]);
  });

  it('descarta notas privadas, actividad y vacíos, y marca adjuntos sin texto', () => {
    const out = transcribir([
      m(1, 0, 'a'),
      m(2, 1, 'nota interna', { private: true }),
      m(3, 2, 'Conversación asignada'),
      m(4, 1, '   '),
      m(5, 0, null, { attachments: [{ file_type: 'audio' }] }),
    ]);
    expect(out.map((x) => x.texto)).toEqual(['a', '[audio]']);
  });

  it('se queda con los últimos N y recorta textos largos', () => {
    const largo = 'x'.repeat(900);
    const out = transcribir([m(1, 0, 'viejo'), m(2, 0, 'medio'), m(3, 1, largo)], { max: 2, maxChars: 10 });
    expect(out.map((x) => x.texto)).toEqual(['medio', 'xxxxxxxxxx…']);
  });

  it('filtra por fecha mínima (unix)', () => {
    const out = transcribir([m(1, 0, 'antes'), m(5, 0, 'después')], { desde: T + 3 * 60 });
    expect(out.map((x) => x.texto)).toEqual(['después']);
  });
});

describe('conversacionesActivas', () => {
  const c = (id: number, last_activity_at: number, phone: string, name = `Contacto ${id}`) => ({
    id,
    last_activity_at,
    meta: { sender: { name, phone_number: phone } },
  });

  it('filtra por actividad desde la fecha, excluye teléfonos y ordena de la más reciente', () => {
    const out = conversacionesActivas(
      [c(1, T - 100, '+5492211111111'), c(2, T + 50, '+5492212222222'), c(3, T + 90, '+5491133370937'), c(4, T + 10, '+5492214444444')],
      { desde: T, excluir: ['1133370937'] },
    );
    expect(out).toEqual([
      { id: 2, nombre: 'Contacto 2', telefono: '+5492212222222', ultima_actividad: T + 50 },
      { id: 4, nombre: 'Contacto 4', telefono: '+5492214444444', ultima_actividad: T + 10 },
    ]);
  });

  it('deduplica conversaciones del mismo contacto (se queda con la más reciente)', () => {
    const out = conversacionesActivas([c(1, T + 5, '+5492211111111'), c(2, T + 9, '5492211111111')], { desde: T });
    expect(out.map((x) => x.id)).toEqual([2]);
  });
});
