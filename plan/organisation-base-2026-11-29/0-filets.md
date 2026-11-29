# Étape 0 — Filets de sécurité

## Objectif

Figer le comportement actuel des flux critiques avant d'y toucher. Aucun changement de code métier dans cette étape.

## Fichier(s) impacté(s)

- `package.json` (script `test:fn` pour Deno, script de couverture)
- `scripts/livrer.mjs` et `scripts/livrer-plan.mjs` (étape Deno dans les contrôles)
- Tests nouveaux : `src/lib/caisse/service.test.ts`, `src/lib/repjour/sendServer.test.ts`, `src/lib/repjour/services/recipients.test.ts`, `src/lib/repjour/password.test.ts`, `src/components/auth/ProfilBoard.test.tsx` (changement de mot de passe)

## Travail à réaliser

### 1. Deno dans la chaîne de test

Ajouter un script `test:fn` qui lance `deno test` sur `supabase/functions/`. L'ajouter à la liste des contrôles de `livrer`. Vérifier que Deno est installé sur le poste.

### 2. Mesure de couverture

Ajouter `@vitest/coverage-v8` et un script `test:coverage`. Garder la mesure hors de la chaîne de livraison (elle est lente).

### 3. Tests des flux sans filet

- Caisse : `toSheet` et `toDbUpsert` (mapping des montants), règles de clôture.
- Envoi de rapport : destinataires, envoi serveur, refus d'un destinataire invalide.
- Politique de mot de passe : `validatePassword`, `isPasswordValid`.
- Changement de mot de passe : appel réel de `updateUser`, avec le client mocké.

Chaque test doit échouer si on casse le comportement (vérifier par une mutation rapide).

## Ordre d'exécution

1. Deno dans la chaîne (et vérification qu'il passe sur l'état actuel).
2. Couverture mesurée, baseline notée dans l'index.
3. Tests des flux, un par un.

## Critère de validation

- `pnpm test:fn` vert, branché dans `livrer`.
- `pnpm test:coverage` produit un rapport.
- Chaque nouveau test passe sur l'état actuel et échoue après une mutation volontaire.

## Changements de comportement

Aucun.
