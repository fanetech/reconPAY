import { PrismaClient, PartnerType, ChannelCode, Role } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

/**
 * Seed des données de référence (J1) :
 * - 4 canaux, partenaires (banques, mobile money, switch),
 * - quelques marchands,
 * - un utilisateur de test par rôle,
 * - règles de matching par défaut (RuleConfig — lues par le moteur en J2).
 * Idempotent : ré-exécutable sans doublon (upsert sur clés naturelles).
 */
const DEMO_ORG_ID = '00000000-0000-0000-0000-000000000001';

async function main(): Promise<void> {
  // Le seed réécrit règles, rôles et noms : le démarrage Docker ne le lance donc
  // que sur une base vide, pour ne pas écraser les réglages d'une base déjà utilisée.
  if (process.env.SEED_ONLY_IF_EMPTY === 'true' && (await prisma.user.count()) > 0) {
    // eslint-disable-next-line no-console
    console.log('Base déjà initialisée : seed ignoré.');
    return;
  }

  // ---- Structure de démonstration (multi-structures) ----
  await prisma.organization.upsert({
    where: { id: DEMO_ORG_ID },
    update: { name: 'Structure Démo' },
    create: { id: DEMO_ORG_ID, name: 'Structure Démo' },
  });

  // ---- Canaux ----
  const channels: Array<{ code: ChannelCode; name: string }> = [
    { code: ChannelCode.TPE, name: 'Terminal de paiement électronique' },
    { code: ChannelCode.MOBILE_MONEY, name: 'Mobile Money' },
    { code: ChannelCode.ECOMMERCE, name: 'E-commerce' },
    { code: ChannelCode.TRANSFER, name: 'Virement' },
  ];
  for (const c of channels) {
    await prisma.channel.upsert({
      where: { code: c.code },
      update: { name: c.name },
      create: c,
    });
  }

  // ---- Partenaires ----
  const partners: Array<{ code: string; name: string; type: PartnerType }> = [
    { code: 'ECOBANK', name: 'Ecobank', type: PartnerType.BANK },
    { code: 'BOA', name: 'Bank of Africa', type: PartnerType.BANK },
    { code: 'ORANGE_MONEY', name: 'Orange Money', type: PartnerType.MOBILE_MONEY },
    { code: 'MOOV_MONEY', name: 'Moov Money', type: PartnerType.MOBILE_MONEY },
    { code: 'GIM_UEMOA', name: 'GIM-UEMOA', type: PartnerType.SWITCH },
  ];
  for (const p of partners) {
    await prisma.partner.upsert({
      where: { code: p.code },
      update: { name: p.name, type: p.type },
      create: p,
    });
  }

  // ---- Marchands ----
  const merchants = [
    { externalId: 'MID-0001', name: 'Boutique Centrale', mcc: '5411' },
    { externalId: 'MID-0002', name: 'Station Total Kwamé', mcc: '5541' },
    { externalId: 'MID-0003', name: 'Pharmacie du Marché', mcc: '5912' },
    { externalId: 'MID-0004', name: 'Restaurant Le Baobab', mcc: '5812' },
    { externalId: 'MID-0005', name: 'Hôtel Indépendance', mcc: '7011' },
  ];
  for (const m of merchants) {
    await prisma.merchant.upsert({
      where: { externalId: m.externalId },
      update: { name: m.name, mcc: m.mcc },
      create: { ...m, channelIds: [ChannelCode.TPE, ChannelCode.ECOMMERCE] },
    });
  }

  // ---- Utilisateurs de test (un par rôle) ----
  const password = await argon2.hash('Password123!');
  const users: Array<{ email: string; fullName: string; role: Role }> = [
    { email: 'analyst@demo.local', fullName: 'Awa Analyste', role: Role.ANALYST },
    { email: 'supervisor@demo.local', fullName: 'Boris Superviseur', role: Role.SUPERVISOR },
    { email: 'admin@demo.local', fullName: 'Carine Admin', role: Role.ADMIN },
  ];
  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { fullName: u.fullName, role: u.role },
      create: { ...u, passwordHash: password, organizationId: DEMO_ORG_ID },
    });
  }

  // ---- Règles de matching par défaut (RuleConfig) ----
  const rules: Array<{ key: string; value: unknown; description: string }> = [
    {
      key: 'matching.amountToleranceFcfa',
      value: 0,
      description: 'Tolérance de montant en FCFA hors frais structurels (RG-02).',
    },
    {
      key: 'matching.dateWindowBusinessDays',
      value: 2,
      description: 'Fenêtre de rapprochement par défaut en jours ouvrés (RG-03).',
    },
    {
      key: 'discrepancy.autoEscalationHours',
      value: 48,
      description: "Délai avant escalade automatique d'un écart non traité (RG-09).",
    },
    {
      key: 'alerting.rules',
      value: [
        { metric: 'autoMatchRate', operator: 'LT', threshold: 0.5, severity: 'CRITICAL' },
        { metric: 'autoMatchRate', operator: 'LT', threshold: 0.8, severity: 'WARNING' },
        { metric: 'failureRateByPaymentMethod', operator: 'GT', threshold: 0.2, severity: 'CRITICAL' },
        { metric: 'failureRateByPaymentMethod', operator: 'GT', threshold: 0.1, severity: 'WARNING' },
        { metric: 'openDiscrepancies', operator: 'GT', threshold: 10, severity: 'WARNING' },
        { metric: 'avgLatencyDays', operator: 'GT', threshold: 2, severity: 'INFO' },
      ],
      description:
        "Règles d'alerte par seuils : métrique, opérateur (GT/GTE/LT/LTE/EQ), seuil, criticité, fenêtre en minutes (windowMinutes). Évaluées par campagne sur les indicateurs.",
    },
  ];
  for (const r of rules) {
    await prisma.ruleConfig.upsert({
      where: { organizationId_key: { organizationId: DEMO_ORG_ID, key: r.key } },
      update: { value: r.value as object, description: r.description },
      create: {
        organizationId: DEMO_ORG_ID,
        key: r.key,
        value: r.value as object,
        description: r.description,
      },
    });
  }

  // eslint-disable-next-line no-console
  console.log(
    `Seed terminé: ${channels.length} canaux, ${partners.length} partenaires, ${merchants.length} marchands, ${users.length} utilisateurs, ${rules.length} règles.`,
  );
  // eslint-disable-next-line no-console
  console.log('Identifiants de test (mot de passe: Password123!): analyst@ / supervisor@ / admin@demo.local');
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
