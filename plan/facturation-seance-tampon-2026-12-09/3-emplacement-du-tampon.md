# Étape 3 — Emplacement du tampon par fournisseur

## Objectif

Le tampon d'une facture se pose d'office là où il était sur la dernière
facture tamponnée du même fournisseur ; le déplacer puis tamponner en fait le
nouvel emplacement (D2, D3, D4).

## Fichiers

- Migration d'ajout `supabase/migrations/<date>_facturation_tampon_emplacements.sql`
  (table `facturation_tampon_emplacements` : émetteur, page, x et y en
  proportion de la page, échelle, date ; RLS lecture rang ≥ 1, écriture par
  RPC `security definer` dans `private` + relais invoker, garde du droit
  d'écriture de la page facturation) ; pgTAP ; `TESTS_SUR_COPIE`.
- `src/lib/facturation/emplacementTampon.ts` (pur : conversion proportion ↔
  points, bornage `clampStampPosition`, page bornée), `cloudService.ts`,
  `keys.ts`, `FacturationBoard.tsx`, `InvoicePanel.tsx`.

## Travail

1. Écriture au tampon (D3), dans la même séquence que l'apprentissage, sans
   le bloquer s'il échoue.
2. Lecture : quand l'émetteur d'une facture est connu (fin de lecture,
   re-détection de l'étape 1, saisie de l'émetteur) et que la facture n'a pas
   encore de position choisie à la main.
3. Cache : une lecture bornée (`in('issuer', …)`) des seuls émetteurs ouverts,
   patch local après le tampon ; clé dans `PREFIXES_SENSIBLES` si nécessaire
   (préfixe `facturation` déjà exclu).
4. Tests : proportions sur page de taille différente, page bornée, jamais
   d'écrasement d'une position déplacée à la main, émetteur renommé /
   regroupé (suivre `emetteurs_regrouper`, `issuer_rename`, `issuer_merge`,
   `issuer_delete`).

## Critère de validation

- pgTAP (droits, garde, regroupement) vert sur la copie et dans une base
  jetable ; tsc ; vitest.

## Contrôle /borg

RLS et garde de rôle ; aucune donnée écrite par la migration ; symétrie avec
les opérations sur les émetteurs.
