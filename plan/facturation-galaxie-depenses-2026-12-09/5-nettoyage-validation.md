# Étape 5 — Nettoyage et validation

## Objectif

Retirer l'ancienne galaxie (ECharts, nébuleuse de mots, `buildGalaxy` et ses
tests) selon D3, mesurer, relire.

## Travail

1. Retrait de `GalaxyChart*`, niveau mots de `galaxy.ts`, tests associés ;
   echarts reste si un autre écran l'utilise (vérifier).
2. `pnpm build` (chunks : three hors de la route principale), tsc, vitest,
   pgTAP de l'étape 1.
3. Mesure dans le navigateur : images/s au repos, en rotation, au survol,
   avec les données locales et un jeu gonflé (500 astres).
4. Relecture adverse par un agent neuf ; bilan dans `00-INDEX.md`,
   CLAUDE.md et la mémoire.

## Contrôle /borg

Aucune lecture non bornée ; migration d'ajout ; aucune régression sur la
page Facturation.
