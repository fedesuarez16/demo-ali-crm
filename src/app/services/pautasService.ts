type Pauta = { texto?: string | null; activo?: boolean | null };

/**
 * Nombres únicos (sin distinguir mayúsculas/espacios) y ordenados de las pautas.
 * Con `soloActivas` descarta las desactivadas; `activo` null cuenta como activa.
 */
export const nombresDePautas = (pautas: Pauta[], { soloActivas = false } = {}): string[] => {
  const vistos = new Set<string>();
  const nombres: string[] = [];
  for (const pauta of pautas) {
    if (soloActivas && pauta.activo === false) continue;
    const texto = (pauta.texto || '').trim();
    const clave = texto.toLowerCase();
    if (!texto || vistos.has(clave)) continue;
    vistos.add(clave);
    nombres.push(texto);
  }
  return nombres.sort((a, b) => a.localeCompare(b, 'es'));
};

const fetchPautas = async (): Promise<Pauta[]> => {
  const response = await fetch('/api/pautas');
  if (!response.ok) throw new Error(`GET /api/pautas respondió ${response.status}`);
  return response.json();
};

/**
 * Nombres de todas las campañas (tabla `pautas`), activas y desactivadas.
 * Es la misma fuente que muestra /campanas-activas, así los filtros de /leads coinciden.
 */
export const getNombresCampanas = async (): Promise<string[]> => {
  try {
    return nombresDePautas(await fetchPautas());
  } catch (error) {
    console.error('Error obteniendo campañas:', error);
    return [];
  }
};

/** Solo las campañas activas de /campanas-activas: las que se pueden asignar a un lead. */
export const getNombresCampanasActivas = async (): Promise<string[]> => {
  try {
    return nombresDePautas(await fetchPautas(), { soloActivas: true });
  } catch (error) {
    console.error('Error obteniendo campañas activas:', error);
    return [];
  }
};
