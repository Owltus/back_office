# Étape 4 — Page

## Objectif

Une page lisible : la scène, un panneau de détail, une période.

## Fichiers

- `src/components/facturation/FacturationGalaxie.tsx`, `src/routes/facturation/galaxie.tsx`
- `src/components/facturation/GalaxyCard.tsx`, `src/lib/facturation/chargement.ts`
- `src/components/shared/skeleton/PageShapes.tsx` (silhouette)

## Travail

1. Panneau au clic : compte (libellé, total, part), ses codes, leurs
   fournisseurs, avec montants ; mention des factures sans montant.
2. Période selon D4 (sur la date du tampon, dite comme telle).
3. En-tête : total HT de la période, nombre de factures.
4. Bouton « Prévisualisation graphique » de la page Facturation actif dès
   qu'il y a des dépenses (plus le nuage de mots) ; libellé à revoir.
5. Squelette relevé sur le DOM réel.
