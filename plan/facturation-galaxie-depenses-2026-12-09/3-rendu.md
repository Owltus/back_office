# Étape 3 — Rendu three.js, repli 2D, tableau accessible

## Objectif

Une scène belle et fluide (60 images/s sur un poste modeste), qui ne
travaille que quand quelque chose bouge.

## Fichiers

- `src/components/facturation/GalaxieDepenses.tsx` (coquille, `lazy`)
- `src/components/facturation/GalaxieDepenses.render.tsx` (three, `import()`)
- `src/components/facturation/GalaxieDepenses2D.tsx` (repli canvas)

## Travail

1. three sans surcouche : astres en `InstancedMesh` (quelques appels de
   dessin), matériau émissif, halo par sprite additif, fond étoilé en
   points, `UnrealBloomPass` seulement si le poste suit (images/s mesurées).
2. Caméra selon D2 ; orbite à la souris, molette, double clic pour centrer
   un astre ; animation douce des orbites, figée si `prefers-reduced-motion`.
3. Boucle de rendu arrêtée quand rien ne bouge et onglet caché ;
   `devicePixelRatio` plafonné ; perte de contexte WebGL gérée (bascule 2D).
4. Survol par lancer de rayon, libellés en DOM superposé (une vingtaine au
   plus, les plus gros d'abord), infobulle : nom, montant HT, part, nombre de
   factures.
5. Repli Canvas 2D sur le même modèle (pas de WebGL, contexte perdu, poste
   lent, ou bascule « 3D / plan »).
6. Tableau compte > code > fournisseur avec montants : vérité pour les
   lecteurs d'écran et pour les tests.
