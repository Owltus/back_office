# Suivi d'exécution — prouver l'allègement des lectures

Ce fichier pilote la boucle. Chaque tour : prendre la première case non cochée, la faire, vérifier son critère, cocher, commiter (sans pousser), puis passer à la suivante.

## Décisions prises par défaut (recommandations du plan, révisables)

- Feuille de caisse : commentaire et initiales exclus du cache disque (`PREFIXES_SENSIBLES`).
- Planning : relecture au retour d'onglet seulement si la donnée a plus de 60 s.
- Classeur : contenu chargé à la première frappe dans la recherche.
- Rapprochement : une seule lecture de plage pour le roulement.
- Caisse analytique mensuelle : clé de cache propre au mois.
- Bande RepJour : colonnes réduites d'abord ; moyenne en base seulement si l'équivalence est exacte au centime.
- Livraison en production : jamais sans accord écrit de l'utilisateur.

## Étape 1 — Mesure de référence (avant)

- [x] Créer le worktree de référence : `../back_office-avant` sur `fd8bc0ba` (juste avant le premier changement de lecture, 1f788e6c). Dépendances à installer dans ce worktree avant de mesurer.
- [x] Mise en place faite : dépendances installées dans le worktree, `.env.development.local` copié (local uniquement), serveur de référence sur le port 3001 (répond 200). À faire : serveur courant sur 3000 et mesure des pages.
- [x] Méthode de mesure validée : `supabase/snippets/mesure_requetes.sql` (capture pg_stat_statements avant et après chargement à froid, cache `bo.query*` vidé), différence par queryid. Premier résultat /repjour (version courante, mode dev) : ~10 lectures applicatives, chacune comptée 2 fois, hypothèse du double montage du mode développement INFIRMÉE : l'application n'utilise pas StrictMode (grep). Les doublons sont donc probablement réels : deux lectures de même table avec des paramètres différents sur la même page. À identifier dans le code (étape 5 du plan, RepJour).
- [x] Bruit de fond vérifié : 20 s sans action, zéro lecture PostgREST (le bruit ne vient que des transactions du CLI). Le compte des lectures ne garde que `pgrst_source`. Chargement RepJour : 11 requêtes PostgREST distinctes, 22 appels (tout sauf get_my_access et repjour_dashboard apparaît deux fois). Une seule instance de la bande : la cause n'est pas un double montage de composant.
- [x] Version compilée essayée et ABANDONNÉE : build en mode development réussi (adresse locale présente dans le bundle), mais la page compilée reste vide sans erreur applicative. Non résolu, et inutile : la mesure fiable est celle de la base (`pg_stat_statements`, décrite plus haut), qui ne dépend pas du navigateur. Serveur de test arrêté. Ne jamais compiler avec `pnpm build` seul (lit `.env`, non local).
- [x] Mesure validée : une requête manuelle sur la vue compte bien pour un appel ; le double appel observé dans le navigateur est donc réel. Mécanisme NON identifié : la clé de la bande ne change pas (date initiale stable), une seule instance de la bande. Piste non vérifiée : second observateur d'une même clé, ou clé qui se stabilise après le premier rendu. À reprendre avec un outil qui compte les appels de fetch au premier chargement.
- [x] Expérience de remontage : après 70 s, navigation interne PDJ puis retour RepJour (fetch patché dans la page) : 8 appels REST, chacun UNE fois. Le doublon n'apparaît donc qu'au premier chargement à froid. Le bandeau « Réessayer » ne relance tout qu'au clic (pas au démarrage). Cause du doublon à froid : NON identifiée (reste à reproduire avec un chargement à froid instrumenté).
- [x] Pollution de la mesure corrigée : la bande RepJour part EN RETARD (après le tableau de bord), donc ses lectures tombent après la capture « avant » et sont comptées dans la page suivante (Parking a semblé lire le RepJour). Règle : capturer « avant » seulement une fois la page précédente silencieuse (deux captures à 20 s d'écart, delta vide). Parking à re-mesurer avec cette règle.
- [x] Parking mesuré à froid (page précédente silencieuse) : 12 lectures PostgREST, 26 appels. La page charge la bande RepJour (2 appels chacune) sans l'afficher : cause NON identifiée, à traiter comme anomalie majeure (étape 5 et 6). Consigné dans mesure-avant.md.
- [ ] Cause des doublons (RepJour, PDJ) : éliminés jusqu'ici : StrictMode (absent du code), double montage (une seule instance de la bande), erreurs de requête (console vide), relance « retour du backend » (ne relance que les lectures en erreur). Pistes restantes : une nouvelle tentative silencieuse, ou un second déclenchement de la même lecture après le premier rendu. Vérification à faire : compter les appels sur un seul chargement avec des bornes de temps (note : l'outil réseau du navigateur ne voit pas les requêtes du premier chargement).
- [ ] Mesure faite pour RepJour et PDJ (version courante) : voir `mesure-avant.md`. Restent six pages, plus la version d'avant l'audit.
- [ ] Mesurer les huit pages prioritaires (PDJ, RepJour, Rapprochement, Parking, Caisse, Classeur, Planning, Facturation), à froid, sur les deux versions. Méthode : vider le cache persisté (localStorage) avant chaque page, puis `read_network_requests` après navigation. Compte de test local : `admin@exemple.test` (base locale seulement, voir `supabase/seed/generer.ts`). Première mesure (/repjour, version courante, après chargement sans cache) : get_my_access, pdj_breakfasts (25 colonnes, un jour), rapro_daily_agg (un mois). La deuxième navigation n'a rien montré : le cache persisté masque les requêtes. Mesure à refaire en vidant le cache.
- [ ] Point à signaler : le `.env` de la racine ne pointe pas sur `127.0.0.1` ; le développement utilise `.env.development.local`, qui le remplace. Ne jamais lancer une commande qui lit `.env` seul.
- [ ] Écrire le tableau dans `mesure-avant.md`

## Étape 2 — Garde-fou

- [ ] Clés avec numéro d'occurrence (test d'abord)
- [ ] Constantes et paramètres non résolus signalés (commentaire de dérogation)
- [ ] Extraction jusqu'au point-virgule, commentaires et chaînes ignorés
- [ ] Détection des RPC, `select(CONSTANTE)`, `supabase/functions`
- [ ] Plages de dates de plus de 10 ans signalées
- [ ] Trancher les six `select-etoile` (grep des appelants, suppression ou réduction)
- [ ] Régénérer `connus.ts`

## Étape 3 — Tests de comptage

- [ ] Utilitaire `compteur.ts` et son test
- [ ] Test de `/repjour`
- [ ] Un test par autre page prioritaire

## Étape 4 — Migrations

- [x] `20261130100000` : test individuel (reset, grants vérifiés : authenticated SELECT seul, anon aucun ; idempotente par create or replace)
- [x] `20261130103000` : test individuel et équivalence de `repjour_dashboard` (diff des corps : seule la liste du mois change ; client : lit seulement day_of_month et pm_room_revenue, jours <= date affichée ; base locale, 3 dates : 0 jour au-delà, 2 clés seulement)
- [x] `20261130110000` : test individuel (années RPC = années de la vue, anon sans exécution, authenticated oui, search_path vide)
- [x] `20261130120000` : test individuel (motifs 2 = 2, jours 136 = 136 ; authenticated oui, anon non, service_role retiré)
- [x] Migration de grants : retirer les droits d'écriture de `parking_arrivals_agg` pour `authenticated` (vérifié : SELECT seul)
- [x] `supabase/tests/06_perf_audit_2026_11_30.test.sql` vert (14/14 ; `pnpm test:db` rendu FAIL à cause de 4 tests hérités, voir la case suivante)
- [ ] Échecs hérités de `pnpm test:db` : 01_rls_matrice (tests 941 à 944, fixture server_report_recipients) et 02_rpc_privilegiees (test 1, 25 relais au lieu de 28). Aucune migration de l'audit ne touche ces objets : à investiguer séparément, cause non établie

## Étape 5 — RepJour et PDJ

- [ ] Vérifier la divergence `fetchBudget` par grep
- [ ] Colonnes réduites de la bande (sans noms)
- [ ] Seuil de rupture de `/pdj/analytique/$y/$m` calculé en base
- [ ] Moyennes PDJ en base (si équivalence exacte)
- [ ] Moyennes de la bande (si équivalence exacte)

## Étape 6 — Rapprochement, caisse, Parking

- [ ] Roulement du Rapprochement en une lecture de plage
- [ ] Parking : colonnes de l'impression
- [ ] Caisse : `caisse_annees()` (migration et pgTAP)
- [ ] Caisse analytique mensuelle : lecture du mois

## Étape 7 — Classeur, planning, facturation

- [ ] Détails de classeur : `fetchItem`
- [ ] Tableau de bord du classeur sans corps
- [ ] Planning : relecture au retour d'onglet après 60 s, `auRetour.test.tsx` mis à jour
- [ ] Fiche salarié : absences bornées (après vérification du diff)
- [ ] Facturation : journal remplacé par la liste des hashes (test de doublon)
- [ ] Facturation : lectures à la demande, galaxie réduite

## Étape 8 — Conformité

- [ ] Suppressions avec contrôle (caution et trois suppressions RepJour)
- [ ] Clés en factory (planning, parking)
- [ ] Feuille de caisse exclue du cache disque
- [ ] « à nommer » retiré de `ComptesManager.tsx`
- [ ] CLAUDE.md et commentaires corrigés
- [ ] Code mort retiré

## Étape 9 — Validation finale

- [ ] Mesure après, même tableau que l'étape 1
- [ ] Checklist des logs remplie
- [ ] `tsc`, `vitest`, `test:db`, `build` verts
- [ ] Bilan pour l'utilisateur
- [ ] Livraison : seulement avec accord écrit
