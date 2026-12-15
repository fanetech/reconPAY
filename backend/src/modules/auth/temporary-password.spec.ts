import { generateTemporaryPassword } from './temporary-password';

describe('generateTemporaryPassword', () => {
  it('respecte la longueur demandée (12 par défaut)', () => {
    expect(generateTemporaryPassword()).toHaveLength(12);
    expect(generateTemporaryPassword(20)).toHaveLength(20);
  });

  it('contient une majuscule, une minuscule, un chiffre et un symbole', () => {
    for (let i = 0; i < 200; i++) {
      const p = generateTemporaryPassword();
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[!@#$%&*?]/);
    }
  });

  it('exclut les caractères ambigus (0 O 1 l I)', () => {
    for (let i = 0; i < 200; i++) {
      expect(generateTemporaryPassword()).not.toMatch(/[0O1lI]/);
    }
  });

  it('ne produit pas deux fois le même mot de passe', () => {
    const set = new Set(Array.from({ length: 100 }, () => generateTemporaryPassword()));
    expect(set.size).toBe(100);
  });
});
