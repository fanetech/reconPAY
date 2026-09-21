import { medianAbsoluteDeviation } from './indicator-history.service';

/**
 * Tests de la mesure de dispersion qui fonde les seuils adaptatifs.
 *
 * Le choix du MAD plutôt que de l'écart-type n'est pas cosmétique : les
 * valeurs aberrantes sont précisément ce que le moteur cherche à détecter.
 * Si elles gonflent la mesure de dispersion, le seuil s'élargit et laisse
 * passer l'anomalie suivante. Ces tests verrouillent cette propriété.
 */
describe('medianAbsoluteDeviation', () => {
  it('vaut zéro sur une série constante', () => {
    expect(medianAbsoluteDeviation([0.1, 0.1, 0.1, 0.1])).toBe(0);
  });

  it('mesure la dispersion ordinaire d’une série régulière', () => {
    // Écarts à la médiane (3) : 2, 1, 0, 1, 2 → médiane des écarts = 1
    expect(medianAbsoluteDeviation([1, 2, 3, 4, 5])).toBe(1);
  });

  it('reste insensible à une valeur aberrante isolée', () => {
    const normal = [10, 10, 11, 10, 9, 10, 11, 10, 9, 10];
    const withOutlier = [...normal, 500];

    const before = medianAbsoluteDeviation(normal);
    const after = medianAbsoluteDeviation(withOutlier);

    // Une valeur 50× supérieure ne doit pas faire exploser la dispersion.
    expect(after).toBeLessThanOrEqual(before + 1);
  });

  it('se dégrade moins que l’écart-type face à une valeur aberrante', () => {
    const normal = [10, 10, 11, 10, 9, 10, 11, 10, 9, 10];
    const withOutlier = [...normal, 500];

    const stdDev = (values: number[]): number => {
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance =
        values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
      return Math.sqrt(variance);
    };

    const madRatio =
      medianAbsoluteDeviation(withOutlier) / Math.max(medianAbsoluteDeviation(normal), 1e-9);
    const stdRatio = stdDev(withOutlier) / Math.max(stdDev(normal), 1e-9);

    // C'est la justification du choix : le MAD bouge bien moins.
    expect(madRatio).toBeLessThan(stdRatio);
  });

  it('gère une série de longueur paire', () => {
    // Médiane de [1,2,3,4] = 2.5 ; écarts : 1.5, 0.5, 0.5, 1.5 → 1
    expect(medianAbsoluteDeviation([1, 2, 3, 4])).toBe(1);
  });

  it('ne modifie pas le tableau reçu', () => {
    const values = [5, 1, 3];
    medianAbsoluteDeviation(values);
    expect(values).toEqual([5, 1, 3]);
  });
});
