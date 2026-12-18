import { describe, expect, it } from 'vitest';
import { MAX_BYTES_AUDIO, extensionAudio, unirDictado, validarAudio } from './voz';

describe('extensionAudio', () => {
  it('mapea los formatos que graban los navegadores', () => {
    expect(extensionAudio('audio/webm;codecs=opus')).toBe('webm');
    expect(extensionAudio('audio/webm')).toBe('webm');
    expect(extensionAudio('audio/mp4')).toBe('mp4'); // Safari
    expect(extensionAudio('audio/ogg;codecs=opus')).toBe('ogg');
    expect(extensionAudio('audio/mpeg')).toBe('mp3');
    expect(extensionAudio('audio/wav')).toBe('wav');
  });

  it('devuelve null para formatos desconocidos', () => {
    expect(extensionAudio('video/quicktime')).toBeNull();
    expect(extensionAudio('')).toBeNull();
  });
});

describe('validarAudio', () => {
  it('acepta un audio válido', () => {
    expect(validarAudio('audio/webm', 1000)).toEqual({ ok: true, extension: 'webm' });
  });

  it('rechaza audio vacío', () => {
    expect(validarAudio('audio/webm', 0).ok).toBe(false);
  });

  it('rechaza audio demasiado grande', () => {
    expect(validarAudio('audio/webm', MAX_BYTES_AUDIO + 1).ok).toBe(false);
  });

  it('rechaza formatos no soportados', () => {
    expect(validarAudio('application/pdf', 1000).ok).toBe(false);
  });
});

describe('unirDictado', () => {
  it('con caja vacía devuelve el dictado', () => {
    expect(unirDictado('', '  Juan Pérez, DNI 30.123.456  ')).toBe('Juan Pérez, DNI 30.123.456');
  });

  it('agrega el dictado en una línea nueva', () => {
    expect(unirDictado('Reserva para:', 'Juan Pérez')).toBe('Reserva para:\nJuan Pérez');
  });

  it('no duplica saltos de línea', () => {
    expect(unirDictado('Reserva para:\n', 'Juan Pérez')).toBe('Reserva para:\nJuan Pérez');
  });

  it('dictado vacío no cambia nada', () => {
    expect(unirDictado('hola', '   ')).toBe('hola');
  });
});
