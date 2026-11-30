# Étape 8 — Conformité : suppressions, clés, textes, doc, code mort

## Objectif

Corriger les écarts aux règles du projet relevés par le rapport de conformité, qui ne concernent pas la taille des lectures.

## Contexte

Écarts relevés :

- **Suppressions sans contrôle** : `deleteCaution` (`src/lib/caisse/service.ts:432-440`) et `deleteReport`, `deleteDayData`, `deleteMonthData` (`src/lib/repjour/services/data.ts:216-247`) ne vérifient pas le nombre de lignes. Un refus de la RLS s'affiche comme « supprimé ». `deleteYearBudget` (`daily.ts:664-680`) est le modèle correct.
- **Clés hors factory** : `HorairesPage.tsx:218` (`['planning','absences-par-motif']`), parking (`ParkingAnalytiqueBoard.tsx:52`, `ParkingAnalytiqueMoisBoard.tsx:55,62`).
- **Persistance** : `caisseKeys.sheet` contient `comment` et `operator_initials`, non exclue du cache disque (`src/lib/queryPersist.ts:109-124`).
- **Texte à l'écran** : `ComptesManager.tsx:136` contient des guillemets (« à nommer »). Règle : pas de guillemets à l'écran (le projet interdit « » dans l'interface).
- **Documentation** : CLAUDE.md affirme que `DashboardBoard` a un abonnement temps réel (faux, retiré le 2026-09-06). `queryPersist.ts:102` cite un `select('*')` qui n'existe plus.
- **Code mort** : `fetchLatestReport`, `fetchReportByDate`, `fetchYearAnalytics`, `fetchShiftsDepuis`, `fetchPreviousReportInMonth` sans appelant ; commentaires qui citent des fonctions supprimées (`fetchBudget`, `fetchAvailableDates`).

## Fichier(s) impacté(s)

- `src/lib/caisse/service.ts`, `src/lib/repjour/services/data.ts`, `src/lib/repjour/services/daily.ts`
- `src/components/planning/parametres/HorairesPage.tsx`, `src/components/parking/ParkingAnalytiqueBoard.tsx`, `ParkingAnalytiqueMoisBoard.tsx`
- `src/lib/planning/keys.ts`, `src/lib/parking/keys.ts` (nouveau)
- `src/lib/queryPersist.ts`, `src/lib/caisse/keys.ts`
- `src/components/facturation/ComptesManager.tsx`
- `CLAUDE.md`, `supabase/README.md`

## Travail à réaliser

### 1. Suppressions avec contrôle

Ajouter `.select('id')` et une erreur si zéro ligne, sur `deleteCaution` et sur les trois suppressions RepJour, sur le modèle de `deleteYearBudget`. Test : une suppression refusée (simulée) remonte une erreur.

### 2. Clés en factory

Créer `planningKeys.absencesParMotif()` et `parkingKeys` (factory). Remplacer les tableaux en dur. Mettre à jour les invalidations. Test : `keys.test.ts` fige les valeurs.

### 3. Feuille de caisse : persistance

Décision à valider : le commentaire de la feuille de caisse doit-il rester sur disque ? Recommandation : non, car le poste est partagé. Si oui, ajouter `['caisse','sheet']` à `PREFIXES_SENSIBLES`, avec un test de `queryPersist`.

### 4. Texte à l'écran

Remplacer « à nommer » par un libellé sans guillemets. Étendre le test de style existant (`AidePlanningContenu.test.tsx`) à `ComptesManager`.

### 5. Documentation

Corriger CLAUDE.md : retirer l'affirmation sur l'abonnement de `DashboardBoard`, et ajouter le fait que seul `parking_reservations` est publié (migration `20261013000001_hors_public.sql`).

Corriger le commentaire de `queryPersist.ts:102`.

### 6. Code mort

Pour chaque fonction de la liste, vérifier par grep qu'aucun appelant hors tests n'existe, puis supprimer la fonction, son test, et le commentaire qui la cite. Ne pas supprimer une fonction utilisée par `supabase/functions`.

## Ordre d'exécution

1. Suppressions avec contrôle (point 1), avec test.
2. Clés en factory (point 2).
3. Texte (point 4) et documentation (point 5).
4. Décision sur la persistance (point 3).
5. Code mort (point 6).

## Critère de validation

- Une suppression refusée est signalée (test).
- `grep -rn "absences-par-motif\|'parking'," src` ne trouve plus de clé en dur hors factory.
- `grep -rn "« " src --include=*.tsx` ne trouve pas de guillemets à l'écran dans les fichiers modifiés.
- `pnpm exec vitest run` vert, `pnpm exec tsc --noEmit` vide.

## Contrôle /borg

Non critique, sauf le point 1 (une suppression qui ne signale pas son échec est une perte silencieuse de données de gestion) : à relire.
