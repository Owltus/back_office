# Étape 1 — Dépendances et plugin Tailwind inutilisés

## Objectif

Retirer du `package.json` les paquets qui ne sont importés nulle part, et le plugin Tailwind `typography` qui n'est jamais chargé.

## Fichier(s) impacté(s)

- `package.json` (dépendances, override `@tailwindcss/typography>postcss-selector-parser`)
- `pnpm-lock.yaml`

## Travail à réaliser

### 1. Vérifier une dernière fois chaque paquet

Pour chacun, recherche d'usages dans `src/`, `supabase/`, `scripts/`, `cloudflare/`, configs et tests :

- `@tanstack/react-form`
- `@tanstack/react-table`
- `@tanstack/match-sorter-utils`
- `react-easy-crop` (seule mention : un commentaire dans `src/lib/classeur/images.ts`)
- `@tailwindcss/typography` (aucun `@plugin` dans `src/styles.css`, aucune classe `prose` Tailwind)

Ne pas retirer si une occurrence réelle apparaît.

### 2. Retirer les entrées

Supprimer les lignes de `dependencies` ou `devDependencies` correspondantes, et l'override `@tailwindcss/typography>postcss-selector-parser` qui n'a plus de cible.

### 3. Régénérer le lockfile

`pnpm install --lockfile-only` (sans récupérer de nouveaux paquets). Vérifier que le diff du lockfile ne contient que les suppressions attendues.

### 4. Corriger le commentaire

`src/lib/classeur/images.ts:404` mentionne `react-easy-crop` : le reformuler sans le nom du paquet retiré.

## Ordre d'exécution

1. Recherche d'usages finale.
2. Suppression dans `package.json`.
3. `pnpm install --lockfile-only`.
4. Vérification du diff du lockfile.
5. Tests et build.

## Critère de validation

- `pnpm exec tsc --noEmit` sans erreur.
- `pnpm exec vitest run` vert.
- `pnpm build` vert, même taille de bundle à quelques kilo-octets près.
- Diff du lockfile limité aux paquets retirés et à leurs dépendances transitives.
- Pages de recadrage d'image (classeur) testées à la main en local : l'outil de recadrage doit fonctionner comme avant.

## Contrôle /borg

Non requis (pas de SQL, pas de changement d'exécution). Vérifier seulement que le bundle ne perd aucune librairie réellement utilisée.
