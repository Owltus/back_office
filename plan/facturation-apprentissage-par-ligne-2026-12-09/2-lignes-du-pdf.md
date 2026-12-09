# Étape 2 ⚠ — Garder les lignes du PDF, trouver la désignation de chaque montant

## Objectif

Pour chaque montant cliquable, connaître la **désignation** (les mots de la
même ligne, à sa gauche) et dire si elle est **claire**. Une désignation
douteuse n'apprendra rien.

## Dépend de

Étape 1 (factures générées pour tester).

## Faits établis

- `fragmentsNatifs` / `fragmentsOcr` (`extract.ts` l.66-105) calculent les
  positions puis seules les zones de montants sont gardées.
- Un PDF lettre par lettre n'a aucun montant cliquable (recollage avec espace,
  `zonesMontants.ts` l.108).
- L'OCR aplatit les lignes de Tesseract (l.95) : on les regroupe ensuite par
  hauteur, ce qui casse sur un scan penché.
- L'empreinte d'un PDF natif dépend de `readNativeText` : **ne pas toucher au
  texte ni à son ordre**, les nouvelles données vivent à côté.

## Fichier(s) impacté(s)

- `src/lib/facturation/extract.ts`
- `src/lib/facturation/zonesMontants.ts`
- `src/lib/facturation/lignes.ts` (nouveau, pur)
- `src/lib/facturation/types.ts`
- tests : `zonesMontants.test.ts`, `lignes.test.ts`, `extract.test.ts`

## Travail à réaliser

1. Garder, par page, les **lignes** (texte, boîte, mots) : en natif depuis les
   fragments, en OCR depuis les lignes de Tesseract (plus regroupées par
   hauteur), avec la confiance des mots.
2. Recoller sans espace deux fragments très proches (≈ 0,15 × hauteur) :
   répare les PDF lettre par lettre.
3. `ZoneMontant.designation?: { texte, mots, boite, claire, raison? }`.
   Règle (D7) : les mots à gauche du montant sur sa ligne, plus au plus deux
   lignes juste au-dessus sans montant ni quantité. **Claire** seulement si :
   au moins 2 mots utiles (hors mots vides), aucune autre zone de montant sur
   la même ligne à gauche, pas d'ambiguïté de hauteur avec la ligne voisine,
   confiance OCR suffisante.
4. La clé `cleZone(page, rang)` ne doit pas bouger pour un même PDF (tri
   stable, testé).

## Phase de test /martin

- Factures générées : désignation exacte sur tableau simple, désignation sur
  2 lignes, colonne des prix éloignée, lettre par lettre, deux montants sur une
  ligne (quantité × prix = total) → seul le total, et désignation partagée.
- Faux blocs Tesseract (ligne penchée) : la désignation suit la ligne de
  Tesseract.
- Empreinte d'un PDF natif identique avant / après (test).

## Critère de validation

- Sur les factures générées : ≥ 95 % des désignations claires sont justes,
  aucune désignation fausse marquée claire (les cas pièges sont « douteux »).
- `npx tsc --noEmit`, `npx vitest run src/lib/facturation` verts.

## Contrôle /borg

- Empreintes (`hashDocument`) inchangées sur les PDF de test.
- Aucune régression des zones de montants existantes (`zonesMontants.test.ts`).
- Mémoire : taille des lignes gardées par page mesurée (≤ quelques centaines de
  ko pour 30 pages).
