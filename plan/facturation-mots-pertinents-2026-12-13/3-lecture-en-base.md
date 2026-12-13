# Étape 3 — Mots courants et voix rendus par la base

## Objectif

Une fonction de lecture rend la liste des mots courants et les voix par
imputation.

## Dépend de

Étape 2 (variante retenue).

## Fichier(s) impacté(s)

- `supabase/migrations/<date>_facturation_mots_pertinents.sql` (nouveau, AJOUT
  seul)
- `supabase/tests/` (nouveau test), `00_socle`, `02`
- `supabase/snippets/verif_advisor.sql` si une aide privée s'ajoute

## Travail à réaliser

1. `public.facturation_savoir_global()`, `security invoker`, `search_path` vide,
   un seul `jsonb` (pas de plafond de 1 000 lignes) :
   - `courants` : mots du journal (`deltas`) vus chez au moins 3 émetteurs et dans
     au moins 2 imputations ;
   - `voix` : imputation → mot → nombre d'émetteurs
     (`facturation_wordpool_emetteur`).
2. Fermée à `anon`. Les RLS de la page Facturation s'appliquent.
3. Coût : relevé à 34 factures, puis sur 1 000 factures fictives en local.

## Phase de test /martin

- Base et TypeScript rendent le même résultat sur le même jeu de factures.
- Apprendre puis oublier : résultat de départ. Regrouper deux fournisseurs : une
  voix de moins, c'est voulu.
- Un compte sans droit sur la page ne lit rien.

## Critère de validation

- `pnpm db:reset` puis `pnpm test:db` ; moins de 300 ms à 1 000 factures, sinon
  revoir le calcul avant de continuer.
- ⚠ `pnpm db:reset` efface la copie locale de la prod : relever d'abord le rejeu
  des factures réelles, ou prévenir l'utilisateur qu'il faudra la recopier.

## Contrôle /borg

- Aucune fonction d'écriture modifiée ; aucun droit `anon` ; migration sans
  `drop` ni écriture de données.
