# Étape 4 — Flou du tampon dans le PDF

## Objectif

Le PDF tamponné montre le même cartouche dépoli que l'écran (D1).

## Fichiers

- `src/lib/facturation/stamp.ts`, nouveau `src/lib/facturation/depoli.ts`
- réutilise `ouvrirPdf` (`extract.ts`) ou le document du calque net

## Travail

1. Rendre par pdf.js la zone de la page sous le cartouche (marge du flou
   comprise, 150-200 ppp), appliquer le flou et le voile blanc à 33 % (mêmes
   valeurs que l'écran, une seule source de constantes), insérer en image
   découpée selon le contour arrondi, SOUS le texte du cartouche, dans le
   calque optionnel existant.
2. Repli sur le voile seul si le rendu échoue (scan illisible, délai).
3. Vérifier visuellement (PDF ouvert dans le navigateur, impression), taille
   du fichier avant / après.

## Critère de validation

- Rendu proche de l'écran sur une facture native et un scan ; poids ajouté
  chiffré ; tsc ; vitest.
