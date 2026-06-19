# Modules Auth / Discrepancy / Audit (Jalon J3)

Authentification JWT, RBAC, workflow de traitement des écarts et piste d'audit.

## Authentification (module `auth`)

- `POST /api/auth/login` — vérifie email + mot de passe (argon2), pose un cookie
  **HttpOnly** `access_token` (JWT signé, 8 h). `@Public()`.
- `POST /api/auth/logout` — efface le cookie.
- `GET /api/auth/me` — profil de l'utilisateur courant.

Guards globaux (`app.module.ts`) : `JwtAuthGuard` (exige le cookie sauf
`@Public()`) puis `RolesGuard` (`@Roles(...)` selon la matrice §7).

## Workflow des écarts (module `discrepancy`)

Statuts : `OPEN → IN_PROGRESS → RESOLVED | TO_ADJUST | DISCARDED | ESCALATED`.

| Endpoint | Rôles | Règle |
|---|---|---|
| `GET /discrepancies` | tous | lecture |
| `PATCH /discrepancies/:id/qualify` | ANALYST, SUPERVISOR | CU-06 |
| `PATCH /discrepancies/:id/resolve` | ANALYST, SUPERVISOR | CU-07 (TO_ADJUST → validation) |
| `POST /discrepancies/:id/validate` | SUPERVISOR | RG-06 / RG-07 |
| `POST /discrepancies/:id/escalate` | ANALYST, SUPERVISOR | CU-08 |
| `GET /discrepancies/to-validate` | SUPERVISOR | file des ajustements |

- **RG-06** : un ajustement (`TO_ADJUST`) n'est clôturé qu'après validation d'un
  superviseur.
- **RG-07** : le superviseur qui a résolu l'écart ne peut pas valider son propre
  ajustement (séparation des tâches → 403).
- **RG-09** : `EscalationScheduler` (cron horaire) escalade les écarts non traités
  au-delà de `discrepancy.autoEscalationHours` (RuleConfig).

## Piste d'audit (module `audit`)

- `@Audit(action, entityType)` + `AuditInterceptor` global → écriture append-only
  dans `AuditLog` après succès (RG-08, RG-13). Ne fait jamais échouer la requête.
- `GET /api/audit` — consultation réservée SUPERVISOR/ADMIN (§7).
