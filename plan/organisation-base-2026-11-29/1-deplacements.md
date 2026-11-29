# Étape 1 — Déplacements et renommages purs

## Objectif

Regrouper les modules éparpillés et lever les collisions de noms, sans aucun changement de logique. Un seul type de changement par commit : déplacement, ou renommage, jamais les deux à la fois.

## Fichier(s) impacté(s)

- `src/components/parking/MouseGlyph.tsx` vers `src/components/shared/`
- `src/lib/afficheStore.ts` vers `src/lib/affiche/store.ts`
- `src/lib/facturationStore.ts` vers `src/lib/facturation/store.ts`
- `src/lib/print.ts` vers `src/lib/print/index.ts` (collision avec le dossier)
- `src/lib/baby-cots/*` vers `src/lib/literie/` (chemins seulement)
- `src/lib/poster/*` vers `src/lib/affiche/` (chemins seulement)
- `src/lib/caisse/shift.ts` vers `src/lib/caisse/periode.ts`
- `src/components/shared/skeleton/RouteSkeleton.tsx` (import `AnalytiqueSkeleton` déplacé)
- Tous les importeurs de ces fichiers (recherche avant chaque déplacement)

## Travail à réaliser

### 1. Un déplacement par commit

Pour chaque fichier : recherche des importeurs, déplacement, mise à jour des chemins, tests du périmètre. Pas de changement de contenu.

### 2. Renommage `shift` vers `periode` (caisse)

Renommer le fichier et les identifiants qui désignent la période de caisse. Ne pas toucher aux `shift` du planning (autre concept).

### 3. Routes alignées

Aucun renommage de route visible. Le nom de route `/affichage` reste (URL inchangée). Seul le dossier de composants est aligné, si on le décide.

## Ordre d'exécution

1. `MouseGlyph` vers `shared`.
2. Stores vers leurs dossiers.
3. `print.ts` vers `print/index.ts`.
4. `poster` vers `affiche`, puis `baby-cots` vers `literie`.
5. `shift` vers `periode` dans la caisse.

## Critère de validation

- `pnpm exec tsc --noEmit` sans erreur après chaque commit.
- `pnpm exec vitest run` sur le périmètre, puis complet avant commit.
- `pnpm build` vert après le lot.
- Recherche finale : aucun import de l'ancien chemin.

## Changements de comportement

Aucun. Les URL, les noms de tables et les exports publics ne changent pas.
