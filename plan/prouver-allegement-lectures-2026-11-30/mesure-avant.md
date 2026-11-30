# Mesure des pages — version courante (après l'audit, avant les corrections du plan)

Méthode : `supabase/snippets/mesure_requetes.sql` (pg_stat_statements), capture avant et après
chaque chargement, cache de requêtes du navigateur (clés `bo.query*`) vidé avant la page. Seules
les lectures PostgREST (`pgrst_source`) sont comptées. Base locale, jeu de données du seed,
compte `admin@exemple.test`.

Limite : cette mesure n'est pas encore comparée à la version d'avant l'audit (worktree
`../back_office-avant` sur `fd8bc0ba`, serveur sur le port 3001, même méthode à faire).

## Résultats

| Page     | Lectures PostgREST | Appels | Constats                                                                                                                                                                                                                                                 |
| -------- | ------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| /repjour | 11                 | 22     | Chaque lecture compte deux fois sauf `get_my_access` et `repjour_dashboard`. Une seule instance de la bande : cause à identifier dans le code.                                                                                                           |
| /pdj     | 14                 | 19     | Écriture au chargement : purge RGPD des noms (UPDATE sur `pdj_breakfasts`), une fois par jour et par poste. Deux lectures doublées (`pdj_daily_agg`, `pdj_breakfasts`, `pdj_externals`, `pdj_addon_revenus_distincts`). `easter_eggs` lue à chaque page. |

| /parking | 12 | 26 | Chargement à froid, page précédente silencieuse. Lectures propres à la page : `parking_reservations` (3 appels, fenêtre paginée). Lectures NON attendues sur cette page : toute la bande RepJour (`pdj_daily_agg`, `pdj_breakfasts`, `pdj_externals`, `pdj_addon_revenus_distincts`, `rapro_rooms`, `rapro_daily_agg`, `parking_daily_occupation`), deux appels chacune, alors que la page n'affiche pas la bande. Cause NON identifiée (aucun préchauffage trouvé dans le code, ParkingBoard n'importe pas la bande). `get_my_access` : 3 appels au démarrage. |

## À faire

- Mesurer les six autres pages prioritaires (Parking, Rapprochement, Caisse, Classeur, Planning, Facturation).
- Mesurer les deux pages en version d'avant l'audit, pour l'avant/après.
- Identifier la cause des lectures doublées (même requête, deux appels, une seule instance de composant).
