import { computeCatchUpWindow } from './connectors';

/**
 * Tests du calcul de fenêtre en mode rattrapage progressif : un curseur qui
 * avance depuis une date de départ fixée jusqu'au présent, sans jamais
 * reculer, et qui redevient actif dès que du temps s'écoule après avoir
 * rattrapé — c'est la propriété centrale demandée par l'utilisateur.
 */
describe('computeCatchUpWindow', () => {
  it('renvoie [cursor ; maintenant] quand aucune taille de bloc n’est fixée', () => {
    const cursor = new Date(Date.now() - 60_000); // il y a 1 minute
    const window = computeCatchUpWindow(cursor);
    expect(window).not.toBeNull();
    expect(window!.from).toBe(cursor.toISOString());
    // `to` doit être proche de "maintenant", pas d'une valeur arbitraire.
    expect(new Date(window!.to).getTime()).toBeGreaterThanOrEqual(
      Date.now() - 1000,
    );
  });

  it('borne la fenêtre à maxBlockMinutes quand le retard est important', () => {
    // Curseur très ancien (10 jours) avec un bloc max de 1 jour : la
    // fenêtre ne doit couvrir qu'un jour, pas tout le retard d'un coup.
    const cursor = new Date(Date.now() - 10 * 24 * 60 * 60_000);
    const window = computeCatchUpWindow(cursor, 24 * 60);
    expect(window).not.toBeNull();
    expect(window!.from).toBe(cursor.toISOString());
    const spanMinutes =
      (new Date(window!.to).getTime() - new Date(window!.from).getTime()) /
      60_000;
    expect(spanMinutes).toBeCloseTo(24 * 60, 0);
  });

  it('ne dépasse jamais le présent même avec un grand maxBlockMinutes', () => {
    // Curseur récent (5 minutes de retard) avec un bloc max de 24h : la
    // fenêtre doit s'arrêter à "maintenant", pas courir dans le futur.
    const cursor = new Date(Date.now() - 5 * 60_000);
    const window = computeCatchUpWindow(cursor, 24 * 60);
    expect(window).not.toBeNull();
    expect(new Date(window!.to).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('renvoie null quand le curseur a déjà rattrapé le présent', () => {
    // Rien à faire ce cycle-ci : distinct d'une fenêtre vide mais valide,
    // pour que l'appelant sache qu'aucun import n'a été tenté.
    const cursor = new Date(Date.now() + 60_000); // dans le futur
    expect(computeCatchUpWindow(cursor)).toBeNull();
  });

  it('redevient actif dès qu’un peu de temps s’est écoulé après rattrapage', () => {
    // Propriété centrale demandée : le curseur "continue lorsque la date
    // actuelle va évoluer" — un cycle qui rattrape exactement le présent
    // redevient dû quelques instants plus tard.
    const now = new Date();
    expect(computeCatchUpWindow(now)).toBeNull();

    const laterCursor = now; // le curseur avancé au cycle précédent
    const future = new Date(now.getTime() + 5000); // 5s plus tard
    jest.useFakeTimers().setSystemTime(future);
    const window = computeCatchUpWindow(laterCursor);
    expect(window).not.toBeNull();
    expect(window!.from).toBe(laterCursor.toISOString());
    jest.useRealTimers();
  });
});
