# Étape 4 ⚠ — Base : journal par ligne, nuages par émetteur, refus

## Objectif

Stocker ce qu'il faut pour apprendre à la ligne et par émetteur, en AJOUT
seulement (l'ancien modèle reste intact pour comparer), dans la même
transaction que l'apprentissage actuel.

## Dépend de

Étape 1 (forme des données mesurée).

## Fichier(s) impacté(s)

- `supabase/migrations/<date>_facturation_apprentissage_ligne.sql` (nouveau)
- `supabase/tests/06_facturation_apprentissage.test.sql` (nouveau)
- `supabase/tests/01_rls_matrice.test.sql` (nouvelles tables)
- `src/lib/facturation/cloudService.ts`, `src/lib/lectures/connus.ts`

## Travail à réaliser

1. Journal `facturation_learned_docs` : colonnes nullables `lignes jsonb`
   (liste `{code, montant, mots, claire, provenance}`) et `refus jsonb`
   (liste de codes).
2. Table `facturation_wordpool_emetteur(issuer, code, token, count ≥ 0)`, clé
   (issuer, code, token), lecture rang ≥ 1, aucune écriture directe.
3. Table `facturation_refus(issuer, code, count ≥ 0)` (compteur, pas de
   négatif dans les nuages).
4. Fonction privée appelée DANS `learn_document`, après le test d'idempotence
   du journal (pas une RPC séparée appelée par le client) : écrit les mots des
   lignes claires par (émetteur, code), les refus, et les montants.
   Signature nouvelle = nouvelle fonction (`facturation_learn_document_v2` +
   relais invoker) ; l'ancienne reste jusqu'à la livraison suivante.
5. Symétrie : `learned_docs_forget`, `corriger`, `emetteurs_regrouper`,
   `issuer_merge`, `issuer_rename`, `issuer_delete` traitent les nouvelles
   tables. `corriger` GARDE les montants et les lignes (défaut actuel corrigé).
   `corriger` avec un code nouveau : les lignes de l'ancien code passent au
   nouveau seulement si la correction est un remplacement un pour un, sinon
   elles sont retirées de l'apprentissage (journal gardé).
6. Lectures bornées : nuages émetteur lus par `.in('issuer', [...])` des
   émetteurs ouverts, jamais en entier.
7. Annulation en séance : passer par `forget` (atomique, deltas figés), plus
   par le recalcul depuis le texte.

## Phase de test /martin

- pgTAP : apprendre puis oublier = état de départ exact (toutes les tables) ;
  deux fois la même facture = une fois ; corriger garde montants et lignes ;
  regrouper déplace les nuages émetteur ; garde « gestion » avant toute
  validation d'argument ; anon refusé.
- `verif_advisor` : relais de même signature, `search_path` figé, pas de
  `<> 'gestion'`.

## Critère de validation

- `pnpm db:reset` puis `pnpm test:db` verts.
- `supabase db diff --local` vide après la migration.
- Livraison sans `--supprimer` (ajout seul).

## Contrôle /borg

- Idempotence : aucune écriture avant le test du journal.
- Symétrie complète sur les 6 fonctions qui touchent l'émetteur.
- RLS des deux nouvelles tables dans la matrice.
