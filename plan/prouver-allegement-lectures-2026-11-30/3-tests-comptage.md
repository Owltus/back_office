# Étape 3 — Tests qui comptent les requêtes par page

## Objectif

Pour chaque page prioritaire, un test qui échoue si la page part plus de requêtes que son budget, ou une requête non prévue.

## Contexte

Aucun test actuel ne compte les appels à `supabase.from` ou `supabase.rpc` sur une page entière. Les tests existants vérifient des formes (nom de table, filtre, forme du résultat), pas le volume. Ce test est la preuve automatique qui manquait.

## Fichier(s) impacté(s)

- Nouveau : `src/lib/lectures/pages.test.tsx` (ou un test par page dans son dossier).
- Nouveau : `src/lib/lectures/compteur.ts` (utilitaire : espion sur le client, liste des appels, budget).
- Aucun fichier de page n'est modifié par cette étape.

## Travail à réaliser

### 1. Utilitaire d'espionnage

`compteur.ts` installe des espions sur `supabase.from` et `supabase.rpc` (et sur `fetch` pour les appels REST directs), renvoie la liste des appels (table ou RPC, colonnes, filtres) et permet d'en compter par nom.

### 2. Budget par page

Pour chaque page, le budget est une liste de requêtes attendues au montage, avec leur nombre maximum. Le budget se déduit de la mesure de l'étape 1, après correction, et s'écrit dans le test.

Exemple (à confirmer par la mesure) : `/repjour` : repjour_dashboard 1, pdj_daily_agg 1, rapro_rooms 1 (plage), rapro_occupancy 1, pdj_externals 1, pdj_addon 1 (vue distincte), parking_daily_occupation 1 : total 7 au plus.

### 3. Tests par page prioritaire

Un test par page : PDJ, RepJour (dashboard, analytique, gestion), Rapprochement, Parking, Caisse, Classeur (liste et tableau de bord), Planning (mois et semaine), Facturation.

Chaque test monte la route avec des données du seed et compte les appels.

### 4. Test de non-régression sur les lectures interdites

Pour chaque page, une liste de tables interdites au montage (par exemple `pdj_addon_production` brute, `planning_absences` sans borne, `caisse_cautions` sans période). Le test échoue si une de ces tables apparaît.

## Ordre d'exécution

1. Écrire `compteur.ts` et son test.
2. Écrire le test de `/repjour` (page la plus représentative).
3. Dupliquer le modèle sur les autres pages.

## Critère de validation

- `pnpm exec vitest run src/lib/lectures` vert.
- Un test de contrôle : retirer une correction (remettre un `select('*')`) fait échouer le test de la page concernée.
- Chaque budget est justifié par une ligne du tableau de l'étape 1.

## Contrôle /borg

Critique au sens du plan : un test de comptage faux donne une fausse preuve. À relire avec la mutation : retirer une lecture dans un composant doit faire échouer le test, et en ajouter une doit aussi le faire échouer.
