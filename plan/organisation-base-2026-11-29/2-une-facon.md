# Étape 2 — Une seule façon de faire

## Objectif

Remplacer les variantes par une norme unique, module par module. Chaque sous-étape est un changement de logique minimal, testé, avec son commit.

## Fichier(s) impacté(s)

- `src/lib/errors.ts` (messageErreur unique), `src/lib/planning/erreurs.ts`, `src/lib/classeur/erreur.ts`, `src/lib/repjour/sendServerError.ts`
- `src/lib/format/index.ts`, `src/lib/caisse/format.ts`, `src/lib/repjour/format.ts`
- `src/lib/shared/dates.ts`, et les cinq copies de dates ISO (`todayIso`, `localDateStr` x2, `dateStr`, `toIso`)
- `src/lib/log.ts` (nouveau), et les 38 `console.error` et 7 `console.warn` de `src/`
- `src/components/repjour/boards/ComptesBoard.tsx`, `ProfilBoard.tsx`, `src/components/auth/AuthContext.tsx` (accès base sortis vers `lib/`)
- `src/lib/*/keys.ts` (factories manquantes), clés en kebab-case

## Travail à réaliser

### 2.1 Montants : un seul `fmtEur`

Garder `lib/format/index.ts` comme norme. La version caisse devient `fmtEurCent` (même comportement, nom distinct). Corriger les imports selon la décimale voulue, module par module.

Test : pour chaque écran caisse, comparer le texte rendu avant et après.

### 2.2 Dates : un seul `toIsoDate`

Ajouter `toIsoDate` dans `lib/shared/dates.ts`. Remplacer les cinq copies. Test unitaire sur les cas de fuseau (minuit, changement d'heure).

### 2.3 Erreurs : un seul `messageErreur`

Créer `lib/errors.ts` avec `messageErreur(err, action)` et un mapping de codes injecté par domaine (42501, 23505, PL400 à PL423). Migrer planning, classeur, repjour. Les règles dupliquées disparaissent.

### 2.4 Accès base hors `lib/`

Sortir les appels `supabase.from/rpc/auth` de `ComptesBoard`, `ProfilBoard`, `AuthContext` vers `lib/auth/` et `lib/repjour/`. Zone sensible (droits, comptes) : tests de non-régression avant tout, et vérification manuelle des rôles après.

### 2.5 Journal : `lib/log.ts`

Helper `log.error(scope, err)`, préfixe `[scope]` en minuscules. Remplacer les appels existants module par module. Pas de changement de message affiché.

### 2.6 Clés de cache

Factory `xKeys` pour chaque module qui en manque (rapro, pdj, repjour, facturation, caisse). Clés en kebab-case. Mettre à jour `PREFIXES_SENSIBLES` de `queryPersist.ts` en même temps.

## Ordre d'exécution

1. 2.2 (dates), le plus simple et sans risque.
2. 2.1 (montants), avec comparaison écran par écran.
3. 2.3 (erreurs).
4. 2.5 (journal).
5. 2.6 (clés, avec test de persistance).
6. 2.4 (accès base), en dernier car le plus sensible.

## Critère de validation

- Tests du périmètre verts à chaque sous-étape.
- Recherche de l'ancienne variante : zéro occurrence restante.
- Vérification manuelle en local des écrans touchés (affichage des montants, messages d'erreur, rôles).

## Changements de comportement (à valider avant exécution)

- **Écritures refusées signalées** (caution, clôture de caisse, easter egg) : un message apparaît là où il n'y en avait pas. Changement volontaire, à valider.
- **Unification des montants** : si un écran change de décimales, c'est un changement de comportement. À valider écran par écran.
- **Suppression de PDJ** : rendre la suppression atomique ou la séquencer avec état d'attente. Changement de comportement, à valider.

Tout autre écart constaté pendant l'étape s'arrête et est signalé.
