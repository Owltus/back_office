# Étape 9 ⚠ — Validation globale

## Objectif

Prouver, chiffres à l'appui, que le chantier répond à la demande, avant toute
livraison (« push » seulement sur demande).

## Dépend de

Toutes les étapes.

## Travail à réaliser

1. Banc complet : tableau avant / après (journal rejoué, factures générées,
   calibration, temps).
2. Relecture adverse (agents neufs, sans mes conclusions) : symétrie
   apprendre / oublier, idempotence, désignations fausses marquées claires,
   friction du flux.
3. `pnpm build`, `npx tsc --noEmit`, `pnpm test`, `pnpm db:reset` +
   `pnpm test:db`.
4. Bilan dans `00-INDEX.md` et mise à jour de `CLAUDE.md` (section
   Facturation).

## Critère de validation

- Le scénario de l'utilisateur (fournisseur à 6 imputations, 25 factures à 4,
  une à 1) passe sur les factures générées.
- Aucune régression mesurée sur le journal rejoué.

## Contrôle /borg

- Revue de toute la zone touchée ; aucune lecture non bornée ; aucune donnée
  écrite par une migration ; livraison sans `--supprimer`.
