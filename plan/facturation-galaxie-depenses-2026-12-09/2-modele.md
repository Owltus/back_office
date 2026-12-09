# Étape 2 — Modèle pur du système

## Objectif

Transformer les lignes de dépenses en astres positionnés, en temps linéaire,
déterministe (mêmes données = même dessin), testable sans navigateur.

## Fichier

- `src/lib/facturation/systemeDepenses.ts` (+ tests)

## Travail

1. Hiérarchie selon D1. Rayon proportionnel à √montant (l'AIRE suit
   l'argent), bornes min/max, rayon des orbites dérivé des tailles.
2. Disposition sans simulation : comptes répartis sur une spirale ou un
   anneau triés par montant, enfants sur des orbites concentriques, angles
   tirés d'un hachage stable (`hash01`). Aucune boucle quadratique.
3. Couleur par section (palette existante), totaux et parts calculés une
   fois.
4. Tests : montants conservés (somme des enfants = parent), déterministe,
   500 astres en moins de 5 ms, aucune position non finie.
