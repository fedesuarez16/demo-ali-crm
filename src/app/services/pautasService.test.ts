import { describe, expect, it } from 'vitest';
import { nombresDePautas } from './pautasService';

const pautas = [
  { texto: 'Calle 10 n° 500', activo: true },
  { texto: ' calle 10 N° 500 ', activo: true },
  { texto: 'Avenida 7', activo: false },
  { texto: 'Barrio Norte', activo: null },
  { texto: '', activo: true },
];

describe('nombresDePautas', () => {
  it('devuelve todas las campañas sin duplicados, ordenadas', () => {
    expect(nombresDePautas(pautas)).toEqual(['Avenida 7', 'Barrio Norte', 'Calle 10 n° 500']);
  });

  it('con soloActivas descarta las desactivadas (activo null cuenta como activa)', () => {
    expect(nombresDePautas(pautas, { soloActivas: true })).toEqual(['Barrio Norte', 'Calle 10 n° 500']);
  });
});
