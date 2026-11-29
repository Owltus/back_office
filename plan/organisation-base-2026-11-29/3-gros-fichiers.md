# Étape 3 — Découpage des gros fichiers et des boards

## Objectif

Séparer les responsabilités des fichiers qui en mélangent plusieurs : moteur de planning, boards de vue, pages d'aide. Toujours après l'étape 0 (filets) et 2 (norme).

## Fichier(s) impacté(s)

- `src/lib/planning/generateur.ts` (5124 lignes) : modèle MILP, résolution, ordre de décision
- `src/lib/planning/semaine.ts` (4465 lignes) : analyse, absences, contexte
- `src/lib/planning/verificateur.ts` (2098 lignes) : règles de contrat et de repos
- `src/components/parking/ParkingBoard.tsx` (2151 lignes)
- `src/components/pdj/BreakfastBoard.tsx` (1984 lignes)
- `src/components/caisse/CaisseBoard.tsx` (1721 lignes)
- `src/components/rapro/RaproBoard.tsx` (1527 lignes)
- `src/components/literie/BabyCotBoard.tsx` (1531 lignes)
- `src/components/shared/skeleton/PageShapes.tsx` (1426 lignes) : un fichier par domaine
- `src/components/planning/AidePlanningContenu.tsx` (1371 lignes) : texte d'aide à extraire en contenu

## Travail à réaliser

### 3.1 Moteur de planning (sous mutation testing)

Avant tout découpage : ajouter `generateur`, `solveur`, `cycles`, `regles` à la mutation (étape 0). Découper ensuite : modèle, résolution, ordre de décision, en gardant les mêmes exports publics (un fichier de réexport pendant la transition).

Découper `semaine.ts` : analyse, absences, heures, contexte. Même principe.

Découper `verificateur.ts` par famille de règles.

### 3.2 Boards : hooks de données extraits

Pour chaque board : extraire les lectures (requêtes, mutations, calculs) dans un hook `use<Domaine>Data`, et garder le board pour la vue. Un hook par board, sans changement de rendu. Test de rendu avant et après.

### 3.3 Squelettes par domaine

Découper `PageShapes.tsx` en un fichier par domaine (`shapes/planning.tsx`, `shapes/caisse.tsx`...), avec un fichier de réexport pour ne rien casser.

### 3.4 Aide en contenu

Extraire `AidePlanningContenu` en données (fichier de contenu), le composant ne fait que rendre.

## Ordre d'exécution

1. Mutation testing du moteur, baseline notée.
2. Moteur de planning, module par module, avec la suite de tests après chaque extraction.
3. `semaine.ts` puis `verificateur.ts`.
4. Boards, un par commit (caisse d'abord, plus simple).
5. `PageShapes.tsx`, puis aide.

## Critère de validation

- Aucun fichier de plus de 1000 lignes dans le périmètre (sauf exception justifiée).
- Tests du moteur verts sans modification des assertions.
- Score de mutation du moteur au moins égal à la baseline.
- Rendu identique (tests de rendu et vérification manuelle sur les écrans touchés).

## Changements de comportement

Aucun si le découpage est pur. Tout changement de règle métier (même mineur) s'arrête et est signalé, comme la règle de l'étape 2.

## Contrôle /borg

Requis sur le moteur de planning (`generateur.ts`, `semaine.ts`) : vérifier que les résultats de génération sur un jeu de référence sont identiques avant et après.
