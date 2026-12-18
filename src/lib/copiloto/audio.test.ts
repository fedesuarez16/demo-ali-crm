import { describe, expect, it } from 'vitest';
import { audioDelMensaje } from './audio';

const audio = (url: string) => ({ file_type: 'audio', data_url: url });

describe('audioDelMensaje', () => {
  it('devuelve la URL del audio del mensaje actual', () => {
    const historial = [
      { id: 1, message_type: 0, content: 'hola', attachments: [] },
      { id: 2, message_type: 0, content: null, attachments: [audio('https://cw/a2.ogg')] },
    ];
    expect(audioDelMensaje(historial, 2)).toBe('https://cw/a2.ogg');
  });

  it('sin message_id toma el último audio entrante', () => {
    const historial = [
      { id: 5, message_type: 0, content: null, attachments: [audio('https://cw/viejo.ogg')] },
      { id: 7, message_type: 1, content: 'respuesta del copiloto' },
      { id: 9, message_type: 0, content: '', attachments: [audio('https://cw/nuevo.ogg')] },
    ];
    expect(audioDelMensaje(historial, null)).toBe('https://cw/nuevo.ogg');
  });

  it('ignora adjuntos que no son audio y mensajes salientes', () => {
    expect(audioDelMensaje([{ id: 3, message_type: 0, attachments: [{ file_type: 'image', data_url: 'https://cw/f.jpg' }] }], 3)).toBeNull();
    expect(audioDelMensaje([{ id: 4, message_type: 1, attachments: [audio('https://cw/x.ogg')] }], null)).toBeNull();
    expect(audioDelMensaje([], 1)).toBeNull();
  });
});
