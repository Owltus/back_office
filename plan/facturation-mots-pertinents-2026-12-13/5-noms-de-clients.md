# Étape 5 — Ne plus apprendre ni garder les noms de clients

## Objectif

⚠ D2 = (B) : partout ci-dessous, « site de réservation » se lit « fournisseur de
la liste livrée » (`SEED_RULES`).

Les factures d'un site de réservation n'apprennent plus aucun mot, et ceux déjà
retenus peuvent être effacés.

## Dépend de

Étape 4. Décisions D2 et D3.

## Fichier(s) impacté(s)

- `src/lib/facturation/constants.ts` (marque sur la règle des sites de
  réservation)
- `src/lib/facturation/designations.ts`,
  `src/components/facturation/InvoicePanel.tsx`
- `supabase/migrations/<date>_facturation_vider_mots.sql` (nouveau)
- `src/lib/facturation/cloudService.ts`,
  `src/components/facturation/FacturationRevue.tsx`

## Travail à réaliser

1. Au tampon, émetteur reconnu par son NOM (affiché ou clé) : lignes envoyées avec
   `mots: {}` et **`claire: true`**, et `deltas: {}`. Montants, imputations, refus
   et emplacement du tampon inchangés.
   ⚠ `claire: false` ferait apprendre toute la facture.
2. L'imputation reste proposée par la liste livrée.
3. Effacement : fonction privée à garde `gestion` (`is distinct from`) et relais
   invoker. Elle vide les mots d'un émetteur au journal (`lignes[].mots`,
   `deltas`) et dans les deux nuages.
4. Appelée par le bouton existant « Reconstruire » pour les sites de réservation,
   avec sa confirmation qui le dit. Pas de nouveau bouton.
5. Même passage quand une correction d'historique attribue une facture à l'un
   d'eux.

## Phase de test /martin

- Un fournisseur ordinaire qui CITE Booking apprend normalement.
- Après effacement puis reconstruction : 0 mot de cet émetteur dans les trois
  tables ; montants et dépenses identiques au centime.
- Oublier une telle facture : état de départ. Compte sans `gestion` : refusé.
- Mutations : `claire: false`, reconnaissance par le texte.

## Critère de validation

- En local, 0 mot d'Expedia en base, montants de la galaxie des dépenses
  inchangés.
- En production : RIEN sans accord séparé, après la mise en ligne.

## Contrôle /borg

- L'effacement ne touche aucun autre émetteur ; la garde refuse un compte sans
  droit (cas NULL compris) ; la migration n'écrit aucune donnée à elle seule.
