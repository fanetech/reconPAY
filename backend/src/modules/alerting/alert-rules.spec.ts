import { AlertSeverity } from '@prisma/client';
import {
  AlertRule,
  DEFAULT_ADAPTIVE_K,
  adaptiveThreshold,
  compare,
  explain,
} from './alert-rules';

/**
 * Tests de la logique de décision du moteur d'alertes : comparaison aux
 * seuils, calibrage adaptatif et explicabilité. Ce sont les fonctions pures
 * dont dépend chaque alerte émise — elles doivent rester vérifiables
 * indépendamment de la base et du cron.
 */

const rule = (over: Partial<AlertRule> = {}): AlertRule => ({
  metric: 'failureRateByPaymentMethod',
  operator: 'GT',
  threshold: 0.2,
  severity: AlertSeverity.CRITICAL,
  ...over,
});

describe('compare', () => {
  it('applique chaque opérateur au sens strict', () => {
    expect(compare(0.3, 'GT', 0.2)).toBe(true);
    expect(compare(0.2, 'GT', 0.2)).toBe(false);
    expect(compare(0.2, 'GTE', 0.2)).toBe(true);
    expect(compare(0.1, 'LT', 0.2)).toBe(true);
    expect(compare(0.2, 'LT', 0.2)).toBe(false);
    expect(compare(0.2, 'LTE', 0.2)).toBe(true);
    expect(compare(0.2, 'EQ', 0.2)).toBe(true);
  });

  it('ne déclenche pas sur une valeur exactement au seuil avec GT', () => {
    // Cas limite : un taux d'échec de 20 % pile ne doit pas alerter sur
    // une règle « > 20 % », sans quoi le seuil affiché serait trompeur.
    expect(compare(0.2, 'GT', 0.2)).toBe(false);
  });
});

describe('adaptiveThreshold', () => {
  it('borne par le haut quand la règle se déclenche au-dessus', () => {
    // médiane 0.10, MAD 0.01, k=3 → 0.10 + 0.03
    expect(adaptiveThreshold(rule({ operator: 'GT', k: 3 }), 0.1, 0.01)).toBeCloseTo(0.13);
  });

  it('borne par le bas quand la règle se déclenche en-dessous', () => {
    // Un taux de rapprochement qui chute : le seuil doit descendre sous la
    // médiane, pas monter au-dessus.
    expect(
      adaptiveThreshold(rule({ metric: 'autoMatchRate', operator: 'LT', k: 3 }), 0.9, 0.02),
    ).toBeCloseTo(0.84);
  });

  it('utilise la sensibilité par défaut quand k est absent', () => {
    const withoutK = adaptiveThreshold(rule({ operator: 'GT' }), 0.1, 0.01);
    const withDefault = adaptiveThreshold(
      rule({ operator: 'GT', k: DEFAULT_ADAPTIVE_K }),
      0.1,
      0.01,
    );
    expect(withoutK).toBeCloseTo(withDefault);
  });

  it('colle à la médiane quand la série est parfaitement stable', () => {
    // MAD nul : toute valeur différente de la médiane devient anormale.
    expect(adaptiveThreshold(rule({ operator: 'GT', k: 3 }), 0.1, 0)).toBeCloseTo(0.1);
  });
});

describe('explain', () => {
  it('cite la valeur observée, l’opérateur et le seuil', () => {
    const text = explain(rule(), 0.4, 'MOOVMONEY');
    expect(text).toContain('40 %');
    expect(text).toContain('>');
    expect(text).toContain('20 %');
    expect(text).toContain('MOOVMONEY');
  });

  it('indique l’origine du seuil en mode adaptatif', () => {
    // L'explicabilité vaut aussi pour un seuil calculé : sans cette mention,
    // l'analyste ne pourrait pas refaire le raisonnement du moteur.
    const text = explain(rule({ mode: 'ADAPTIVE', k: 3 }), 0.4, 'MOOVMONEY', {
      threshold: 0.13,
      median: 0.1,
      mad: 0.01,
      samples: 20,
    });
    expect(text).toContain('13 %'); // le seuil réellement appliqué
    expect(text).toContain('calibré sur l’historique'.replace('’', "'"));
    expect(text).toContain('20 relevés');
  });

  it('affiche le seuil calibré, pas le seuil de repli', () => {
    const text = explain(rule({ mode: 'ADAPTIVE', threshold: 0.5 }), 0.4, 'CANAL', {
      threshold: 0.13,
      median: 0.1,
      mad: 0.01,
      samples: 20,
    });
    expect(text).toContain('13 %');
    expect(text).not.toContain('seuil 50 %');
  });

  it('distingue un partenaire d’un moyen de paiement', () => {
    const partner = explain(
      rule({ metric: 'partnerOutstandingAmount', threshold: 500000 }),
      766656,
      'Orange',
    );
    expect(partner).toContain('du partenaire Orange');

    const method = explain(rule(), 0.4, 'MOOVMONEY');
    expect(method).toContain('du moyen de paiement MOOVMONEY');
    expect(method).not.toContain('du canal');
  });

  it('mentionne la fenêtre de persistance quand elle est définie', () => {
    expect(explain(rule({ windowMinutes: 15 }), 0.4)).toContain('15 min');
    expect(explain(rule(), 0.4)).not.toContain('persistant');
  });
});
