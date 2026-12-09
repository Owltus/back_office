# Étape 5 — Capter les refus

## Objectif

Une imputation **proposée** par le moteur puis retirée (croix, décochée dans
la liste, ou interdite) est un refus. Il est figé au tampon et envoyé avec
l'apprentissage (étape 4).

## Dépend de

Étape 4.

## Fichier(s) impacté(s)

- `src/lib/facturation/types.ts` (`InvoiceRecord.refuses`)
- `src/components/facturation/InvoicePanel.tsx` (trois chemins de retrait)
- `src/components/facturation/CodePicker.tsx`
- `src/lib/facturation/refus.ts` (nouveau, pur) et son test

## Travail à réaliser

1. Un helper unique : retrait d'un code présent dans `detection.codes` (D6) →
   ajouté à `refuses` ; ré-ajout → retiré de `refuses`.
2. Branché sur la croix, le choix d'imputations et l'interdiction.
3. Une proposition qui disparaît par re-détection (sans geste) n'est PAS un
   refus.
4. Figé au tampon comme `learnedCodes`, envoyé dans `learn_document_v2`.

## Phase de test /martin

- Propriétés : `refuses ∩ codes = ∅` ; un code ajouté à la main puis retiré
  n'est jamais un refus ; ordre des gestes sans effet sur le résultat final.

## Critère de validation

- Tests verts, mutation « tout retrait est un refus » attrapée.

## Fait (2026-12-09)

- `refus.ts` (pur) : `changerCodes` (diff avant / après), `retirerCode`,
  `ajouterCode`. Branchés sur la croix, le choix d'imputations (diff dans
  `InvoicePanel`, `CodePicker` inchangé) et l'interdiction (`handleBan`).
- Figé au tampon : `learnedRefus` à côté de `learnedCodes` (effacé par
  l'annulation de l'apprentissage) ; envoi à `learn_document_v2` à l'étape 8.
- Tests `refus.test.ts` : `refuses ∩ codes = ∅`, refuses = proposés absents à la
  fin (donc indépendant de l'ordre), et la mutation « tout retrait est un refus »
  attrapée (`fc.check(...).failed`).
