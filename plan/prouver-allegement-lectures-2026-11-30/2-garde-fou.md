# Étape 2 — Garde-fou : doublons, constantes, plages, select-etoile

## Objectif

Rendre le garde-fou capable de voir ce qu'il ne voit pas aujourd'hui, pour qu'une régression ne passe pas silencieusement.

## Contexte

Le rapport de tests a relevé huit angles morts :

1. les doublons sont invisibles (clé sans numéro d'occurrence) ;
2. la table `table` (paramètre de `recipients.ts`) n'est pas résolue ;
3. la fenêtre de 700 caractères peut voir un filtre qui n'appartient pas à la requête ;
4. une sous-chaîne (`.or(`, `.is(`) dans un commentaire compte comme filtre ;
5. `.rpc()` n'est pas analysé, ni `select(CONSTANTE)`, ni `supabase/functions` ;
6. une plage de dates trop large (`gte 2000`, `lte 2100`) passe comme bornée ;
7. six `select-etoile` restent listés sans qu'on sache s'ils sont sur un chemin de page ;
8. le garde-fou ne compte pas les requêtes par page.

Les points 6 et 7 sont des décisions de fond. Les points 1 à 5 sont mécaniques.

## Fichier(s) impacté(s)

- `src/lib/lectures/garde.ts`
- `src/lib/lectures/garde.test.ts`
- `src/lib/lectures/connus.ts`
- `src/lib/repjour/services/daily.ts`, `src/lib/repjour/import/orchestrator.ts`, `src/lib/repjour/services/recipients.ts` (pour le point 7 : correction ou retrait du code mort)

## Travail à réaliser

### 1. Clés avec numéro d'occurrence

La clé devient `fichier|table|motif|rang`, avec le rang de la lecture dans le fichier. Le test compare le nombre d'occurrences par clé et non une simple inclusion.

Test à ajouter : un fichier qui contient deux lectures non bornées sur la même table produit deux clés, et l'ajout d'une troisième est détecté.

### 2. Résoudre les constantes et les paramètres

- Une constante non résolue (variable, paramètre) devient une erreur explicite, sauf si la ligne porte un commentaire `// lecture-generique: <raison>`.
- `recipients.ts` reçoit ce commentaire, avec sa raison (table fournie par l'appelant, liste blanche des tables dans le même module).

### 3. Analyser jusqu'au point-virgule, avec parenthèses équilibrées

Remplacer la fenêtre fixe de 700 caractères par l'extraction de l'expression complète : depuis `.from(` jusqu'au premier `;` au même niveau de parenthèses, ou jusqu'à la fin du bloc.

Tests : un filtre placé après 700 caractères est vu ; un `.or(` dans une chaîne de commentaire n'est pas compté.

### 4. Ignorer les commentaires et les chaînes

Retirer les commentaires `//` et `/* */` avant l'analyse, et ignorer le contenu des chaînes de colonnes.

### 5. Étendre la détection

- `.rpc('nom', …)` : signaler les RPC appelées sans paramètre de période quand le nom est dans une liste de RPC « agrégat sans borne » (à définir avec la liste des RPC de l'audit).
- `.select(CONSTANTE)` : résoudre la constante et appliquer la règle `select-etoile`.
- `supabase/functions/**/*.ts` : analyser aussi (même règle).

### 6. Plage trop large

Signaler `gte`/`lte` dont les bornes couvrent plus de 10 ans (détection par dates littérales). Cas réel : `fetchDailyAgg('2000-01-01', '2100-12-31')`.

Ce cas reste à traiter à l'étape 5 ; ici on le fait apparaître.

### 7. Trancher les six `select-etoile`

Pour chacun de `daily.ts` (fetchBudget, fetchLatestReport, fetchReportByDate, fetchMonthReports, fetchLatestReportOfMonth), `orchestrator.ts` (lignes 91, 241, 255, 430), `recipients.ts` (ligne 47) :

- si la fonction n'a aucun appelant hors tests, la supprimer (et son test) ;
- si elle a un appelant sur un chemin de page, réduire les colonnes à celles lues.

Vérifier avant par grep, et lister chaque appelant dans le commentaire de la PR.

### 8. Mettre à jour connus.ts

Régénérer la liste depuis l'état réel du code, avec le même script qu'aujourd'hui, et vérifier que chaque retrait correspond à une correction réelle.

## Ordre d'exécution

1. Écrire les tests des points 1 à 4 (échouent d'abord).
2. Implémenter les points 1 à 4.
3. Étendre (point 5), puis les plages (point 6).
4. Trancher les six `select-etoile` (point 7) avec grep et tests.
5. Régénérer `connus.ts` (point 8).

## Critère de validation

- `pnpm exec vitest run src/lib/lectures` passe.
- Un fichier de test de l'étape injecte deux lectures sans borne sur la même table et le garde signale les deux.
- `connus.ts` ne contient plus que des cas réels, chacun avec un commentaire ou un lien vers la correction prévue.
- `pnpm exec tsc --noEmit` vide.

## Contrôle /borg

Non critique : le garde-fou n'écrit rien. Mais il doit être relu, car un garde trop lâche donne une fausse sécurité.
