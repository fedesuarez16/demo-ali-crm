import { describe, expect, it } from 'vitest';
import {
  MAX_ADJUNTOS,
  MAX_BYTES_ADJUNTO,
  clasificarAdjunto,
  construirContenidoUsuario,
  normalizarAdjuntos,
  pathAdjuntoValido,
} from './adjuntos';

describe('clasificarAdjunto', () => {
  it('reconoce imágenes soportadas por mime', () => {
    expect(clasificarAdjunto('image/jpeg', 'foto.jpg')).toBe('imagen');
    expect(clasificarAdjunto('image/png', 'x.png')).toBe('imagen');
    expect(clasificarAdjunto('image/webp', 'x.webp')).toBe('imagen');
  });

  it('reconoce PDF por mime o por extensión', () => {
    expect(clasificarAdjunto('application/pdf', 'escritura.pdf')).toBe('pdf');
    expect(clasificarAdjunto('', 'ESCRITURA.PDF')).toBe('pdf');
  });

  it('reconoce Word .docx', () => {
    expect(
      clasificarAdjunto(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'modelo.docx'
      )
    ).toBe('docx');
    expect(clasificarAdjunto('application/octet-stream', 'modelo.docx')).toBe('docx');
  });

  it('reconoce texto plano', () => {
    expect(clasificarAdjunto('text/plain', 'notas.txt')).toBe('texto');
  });

  it('rechaza formatos que el modelo no puede leer', () => {
    expect(clasificarAdjunto('application/msword', 'viejo.doc')).toBeNull();
    expect(clasificarAdjunto('image/heic', 'IMG_1.heic')).toBeNull();
    expect(clasificarAdjunto('application/zip', 'a.zip')).toBeNull();
  });
});

describe('pathAdjuntoValido', () => {
  it('acepta solo paths generados por el server', () => {
    expect(pathAdjuntoValido('subidas/2b1c7c2e-0b4e-4a51-9a64-0d7c2a1f9e10/escritura.pdf')).toBe(true);
  });

  it('rechaza traversal y paths ajenos', () => {
    expect(pathAdjuntoValido('../secreto.pdf')).toBe(false);
    expect(pathAdjuntoValido('subidas/../../x.pdf')).toBe(false);
    expect(pathAdjuntoValido('otra/2b1c7c2e-0b4e-4a51-9a64-0d7c2a1f9e10/a.pdf')).toBe(false);
    expect(pathAdjuntoValido('subidas/no-uuid/a.pdf')).toBe(false);
  });
});

describe('normalizarAdjuntos', () => {
  const ok = {
    path: 'subidas/2b1c7c2e-0b4e-4a51-9a64-0d7c2a1f9e10/escritura.pdf',
    nombre: 'escritura.pdf',
    mime: 'application/pdf',
    tamano: 1000,
  };

  it('devuelve lista vacía si no hay adjuntos', () => {
    expect(normalizarAdjuntos(undefined)).toEqual({ ok: true, adjuntos: [] });
  });

  it('completa el tipo y conserva los datos', () => {
    expect(normalizarAdjuntos([ok])).toEqual({ ok: true, adjuntos: [{ ...ok, tipo: 'pdf' }] });
  });

  it('rechaza más del máximo permitido', () => {
    const r = normalizarAdjuntos(Array.from({ length: MAX_ADJUNTOS + 1 }, () => ok));
    expect(r.ok).toBe(false);
  });

  it('rechaza archivos demasiado grandes', () => {
    const r = normalizarAdjuntos([{ ...ok, tamano: MAX_BYTES_ADJUNTO + 1 }]);
    expect(r.ok).toBe(false);
  });

  it('rechaza tipos no soportados con un mensaje que nombra el archivo', () => {
    const r = normalizarAdjuntos([{ ...ok, nombre: 'viejo.doc', mime: 'application/msword' }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('viejo.doc');
  });

  it('rechaza paths inválidos', () => {
    const r = normalizarAdjuntos([{ ...ok, path: '../x.pdf' }]);
    expect(r.ok).toBe(false);
  });
});

describe('construirContenidoUsuario', () => {
  it('sin adjuntos devuelve el texto plano', () => {
    expect(construirContenidoUsuario('hola', [])).toBe('hola');
  });

  it('arma partes de imagen, pdf y texto extraído en orden', () => {
    const partes = construirContenidoUsuario('¿Qué nomenclatura tiene?', [
      { tipo: 'imagen', nombre: 'foto.jpg', mime: 'image/jpeg', base64: 'AAA' },
      { tipo: 'pdf', nombre: 'escritura.pdf', mime: 'application/pdf', base64: 'BBB' },
      { tipo: 'docx', nombre: 'modelo.docx', mime: 'x', texto: 'Contenido del Word' },
    ]);

    expect(partes).toEqual([
      { type: 'text', text: '¿Qué nomenclatura tiene?' },
      { type: 'text', text: 'Adjunto 1: imagen «foto.jpg»' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA', detail: 'high' } },
      { type: 'text', text: 'Adjunto 2: PDF «escritura.pdf»' },
      { type: 'file', file: { filename: 'escritura.pdf', file_data: 'data:application/pdf;base64,BBB' } },
      {
        type: 'text',
        text: 'Adjunto 3: documento «modelo.docx» (texto extraído)\n<<<\nContenido del Word\n>>>',
      },
    ]);
  });

  it('si el texto viene vacío pide analizar los adjuntos', () => {
    const partes = construirContenidoUsuario('', [
      { tipo: 'texto', nombre: 'n.txt', mime: 'text/plain', texto: 'x' },
    ]);
    expect(Array.isArray(partes) && partes[0]).toEqual({
      type: 'text',
      text: '(El usuario adjuntó archivos sin mensaje. Resumí qué son y qué datos importantes contienen.)',
    });
  });

  it('avisa cuando un adjunto no se pudo leer', () => {
    const partes = construirContenidoUsuario('hola', [
      { tipo: 'pdf', nombre: 'roto.pdf', mime: 'application/pdf', error: 'no disponible' },
    ]);
    expect(partes).toContainEqual({
      type: 'text',
      text: 'Adjunto 1: «roto.pdf» — no se pudo leer (no disponible). Avisale al usuario.',
    });
  });
});
