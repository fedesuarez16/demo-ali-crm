import { describe, expect, it } from 'vitest';
import { armarMensajes, esTelefonoCopiloto, telefonosCopiloto } from './conversacion';

describe('telefonosCopiloto', () => {
  it('usa los números por defecto si no hay variable de entorno', () => {
    expect(telefonosCopiloto(undefined)).toEqual(['1133370937', '2214770671', '2214770660']);
  });

  it('lee una lista separada por comas y se queda con los últimos 10 dígitos', () => {
    expect(telefonosCopiloto('+54 9 11 3337-0937, 5492216273335')).toEqual(['1133370937', '2216273335']);
  });

  it('descarta entradas cortas', () => {
    expect(telefonosCopiloto('123, 5491133370937')).toEqual(['1133370937']);
  });
});

describe('esTelefonoCopiloto', () => {
  const lista = ['1133370937'];

  it.each(['+541133370937', '5491133370937', '5491133370937@s.whatsapp.net', 'WAID:5491133370937'])(
    'reconoce %s',
    (tel) => expect(esTelefonoCopiloto(tel, lista)).toBe(true),
  );

  it('rechaza otros números y valores vacíos', () => {
    expect(esTelefonoCopiloto('+5492216273335', lista)).toBe(false);
    expect(esTelefonoCopiloto('', lista)).toBe(false);
    expect(esTelefonoCopiloto(null, lista)).toBe(false);
  });
});

describe('armarMensajes', () => {
  const m = (id: number, message_type: number, content: string, extra: Record<string, unknown> = {}) => ({
    id,
    message_type,
    content,
    private: false,
    ...extra,
  });

  it('mapea entrantes a user y salientes a assistant, y agrega el mensaje actual al final', () => {
    const out = armarMensajes([m(1, 0, 'hola'), m(2, 1, '¿en qué te ayudo?')], 'agendá una llamada', 3);
    expect(out).toEqual([
      { role: 'user', content: 'hola' },
      { role: 'assistant', content: '¿en qué te ayudo?' },
      { role: 'user', content: 'agendá una llamada' },
    ]);
  });

  it('descarta notas privadas, actividad, vacíos y el mensaje actual que ya vino en el historial', () => {
    const out = armarMensajes(
      [m(1, 0, 'hola'), m(2, 1, 'nota', { private: true }), m(3, 2, 'asignado'), m(4, 1, '  '), m(5, 0, 'actual')],
      'actual',
      5,
    );
    expect(out).toEqual([{ role: 'user', content: 'hola\n\nactual' }]);
  });

  it('une roles consecutivos y arranca siempre con user', () => {
    const out = armarMensajes([m(1, 1, 'plantilla'), m(2, 0, 'a'), m(3, 0, 'b'), m(4, 1, 'ok')], 'c', 9);
    expect(out).toEqual([
      { role: 'user', content: 'a\n\nb' },
      { role: 'assistant', content: 'ok' },
      { role: 'user', content: 'c' },
    ]);
  });

  it('ordena por id y se queda con los últimos N', () => {
    const historial = Array.from({ length: 30 }, (_, i) => m(30 - i, i % 2, `t${30 - i}`));
    const out = armarMensajes(historial, 'fin', 99, 4);
    // ids 27..30 = assistant, user, assistant, user → el assistant inicial se descarta
    expect(out).toEqual([
      { role: 'user', content: 't28' },
      { role: 'assistant', content: 't29' },
      { role: 'user', content: 't30\n\nfin' },
    ]);
  });
});
