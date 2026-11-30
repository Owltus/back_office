# Étape 5 — RepJour et PDJ : bande, historique, seuil

## Objectif

Les pages RepJour et PDJ ne chargent que ce qu'elles affichent. Les moyennes et seuils se calculent dans la base quand l'écran n'affiche que ce résultat.

## Contexte

Verdicts du rapport par page :

- `/repjour` : à réduire. Le tableau de bord est en une lecture, mais la bande `DayCrossSummary` fait huit lectures, dont quatre fenêtres de 30 jours qui ne rendent que des moyennes. Le PDJ du jour lit 25 colonnes, noms compris, alors que la bande n'affiche que des chiffres.
- `/pdj` : à revoir. `fetchDailyAgg('2000-01-01','2100-12-31')` (BreakfastBoard.tsx:511) charge tout l'historique pour des moyennes de référence et le prix de carte.
- `/pdj/analytique/$y/$m` : à revoir. Relit tout l'historique pour un seul seuil de rupture (PdjAnalytiqueMoisBoard.tsx:98).

Logs de référence : timeouts sur `pdj_service_dates`, `pdj_breakfasts`, `daily_reports_occ`. La liste des dates (`pdj_service_dates`) est affichée en sélecteur : à garder, mais à mesurer.

Divergence à trancher : `fetchBudget` (`select *`) est-il encore utilisé par `AnalytiqueMoisBoard` (rapport de conformité) ou non (rapport par page) ? Vérifier par grep avant de toucher.

## Fichier(s) impacté(s)

- `src/components/repjour/DayCrossSummary.tsx`
- `src/lib/pdj/service.ts` (`fetchDailyAgg`, `fetchDayColumns`)
- `src/components/pdj/BreakfastBoard.tsx`
- `src/components/pdj/PdjAnalytiqueMoisBoard.tsx`
- `supabase/migrations/2026113014xxxx_pdj_moyennes_base.sql` (nouvelle, si la moyenne passe en base)
- `src/lib/pdj/amounts.ts`, `src/lib/pdj/analytics.ts` (calculs à garder identiques)

## Travail à réaliser

### 1. Bande RepJour : colonnes du PDJ du jour

Remplacer `PDJ_DAY_COLUMNS` par une liste réduite aux colonnes de calcul (chambre, statut, inclus, servi, extra, offert, no_show). Les noms (`guest_name`, `company`, `payment_type`) sortent de la bande. Test : le comptage de l'étape 3 vérifie l'absence des colonnes nominatives sur `/repjour`.

### 2. Bande RepJour : moyennes en base

Les fenêtres de 30 jours (`fetchDailyAgg` sur `[J-29, J]`, `parking_daily_occupation`, `rapro_daily_agg`) ne rendent que des moyennes et un CA. Proposition : une RPC `repjour_bande(p_date)` qui renvoie le résultat déjà calculé.

Décision à prendre avant : la moyenne est calculée côté client avec `computeAggBenchmarks(rows, tarifs)`, et dépend des tarifs. La RPC doit recevoir les tarifs ou les lire elle-même. Un test d'équivalence compare les deux chiffres pour un jeu fixe (même écart qu'à l'étape 4).

Si l'équivalence n'est pas exacte au centime, la moyenne reste côté client et on ne réduit que les colonnes.

### 3. Historique PDJ de BreakfastBoard

`fetchDailyAgg('2000-01-01','2100-12-31')` sert à deux choses : le benchmark de moyenne et le prix de carte. Le prix de carte est déjà fourni par `fetchRevenusAddon`. Reste la moyenne.

Proposition : une RPC `pdj_benchmarks()` renvoie les moyennes par jour de la semaine et par code, calculées en base, bornées aux N dernières semaines si l'écran ne montre pas davantage. Décision : N, à valider avec l'utilisateur (défaut : tout l'historique, mais en une seule ligne par code).

Test d'équivalence avec le calcul client sur le seed. Si équivalence exacte, la lecture historique disparaît.

### 4. Seuil de rupture de PdjAnalytiqueMoisBoard

Remplacer la lecture de tout l'historique par la valeur du seuil, calculée en base (`pdj_rupture_seuil(p_annee, p_mois)`), ou par la même RPC que l'étape 3.

### 5. Dates de service

`fetchServiceDates` (vue `pdj_service_dates`, ~235 lignes) alimente le sélecteur. Le rapport le juge acceptable (petite table). Mesure à l'étape 9 : si la page reste lourde, remplacer par une fenêtre autour de la date affichée. Pas de changement avant mesure.

## Ordre d'exécution

1. Vérifier la divergence `fetchBudget` par grep.
2. Étape 1 (colonnes) : petit changement, testé par le comptage.
3. Étape 4 (seuil) : petit, testé à l'équivalence.
4. Étape 3 (benchmarks en base) : après validation de la décision sur N.
5. Étape 2 (bande) : après l'étape 3, car elle partage la logique des moyennes.

## Critère de validation

- Comptage de `/repjour` et `/pdj` conforme au budget de l'étape 3.
- Équivalence des moyennes (client et base) au centime sur le seed, avec un test.
- Aucune colonne nominative sur `/repjour`.
- `pnpm exec vitest run src/lib/pdj src/components/repjour src/components/pdj` vert.

## Contrôle /borg

Critique : les moyennes servent à des décisions de gestion. Relire que la RPC ne change pas le résultat, et que les tarifs sont traités comme avant.
