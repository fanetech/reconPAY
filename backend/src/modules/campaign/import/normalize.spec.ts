import { guessMapping } from './normalize';

describe('guessMapping : canal et moyen de paiement', () => {
  it('range platform_type dans le canal et payment_method dans le moyen de paiement', () => {
    const m = guessMapping([
      'id',
      'amount',
      'created_at',
      'platform_type',
      'payment_method',
    ]);
    expect(m.category).toBe('platform_type');
    expect(m.paymentMethod).toBe('payment_method');
  });

  it('reconnaît third_party_module comme moyen de paiement (Orange, Moov...)', () => {
    const m = guessMapping(['transfer_id', 'amount', 'created_at', 'third_party_module']);
    expect(m.paymentMethod).toBe('third_party_module');
    expect(m.category).toBeUndefined();
  });

  it('ne devine jamais la même colonne pour le canal et le moyen de paiement', () => {
    const m = guessMapping(['ref', 'amount', 'date', 'canal', 'moyen_paiement']);
    expect(m.category).toBe('canal');
    expect(m.paymentMethod).toBe('moyen_paiement');
    expect(m.category).not.toBe(m.paymentMethod);
  });
});
