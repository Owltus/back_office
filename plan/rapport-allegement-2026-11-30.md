# Rapport : les modifications de l'allègement sont-elles utiles ?

Date : 30/11/2026. Périmètre : les commits de la série « allègement des lectures »,
livrés en production le 30/11 (étiquette `prod` sur `5019e39f`).

## En une phrase

Une grande partie des changements réduit réellement ce que le navigateur télécharge
ou ce que le serveur calcule. Quelques-uns sont marginaux. La complexité ajoutée est
réelle, surtout dans les migrations SQL, et il faut la surveiller.

## Ce que nous avons vérifié

- **Aucune donnée supprimée.** Les seuls retraits concernent des fonctions créées le
  même jour et jamais livrées en production.
- **Mêmes résultats.** Les calculs SQL ont été comparés aux calculs TypeScript sur la
  base locale : prix de la carte, totaux, taux, seuil de rupture. Les écarts sont
  nuls, à 1e-9 près sur les taux.
- **Tests.** Tests unitaires : 6 090 verts. Tests de la base : verts. Build : OK.
- **Production (lecture seule).** Parking, Rapprochement, RepJour et Caisse s'affichent
  et répondent en 200.

Limite : je n'ai pas de mesure « avant / après » du temps de chargement en production.
Les gains ci-dessous sont des volumes (lignes, jours lus), pas des secondes gagnées.

## Verdict par modification

| Modification                                                                      | Gain réel                                        | Verdict                                                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| **Parking : fenêtre à la semaine** (au lieu d'environ 315 jours arrondis au mois) | Élevé : 84 jours lus au lieu d'environ 315       | Bonne. Simple.                                                                                |
| **PDJ : repères du tableau de bord en base** (historique complet → une ligne)     | Élevé, et croissant avec les années              | Bonne. Le gain augmente avec l'historique.                                                    |
| **PDJ : vue mensuelle, mois seul, seuil et prix par jour en base**                | Élevé : plus d'année ni d'historique             | Bonne.                                                                                        |
| **Caisse : années par RPC, cautions du mois, feuilles du mois**                   | Moyen                                            | Bonne.                                                                                        |
| **Caisse : invalidations ciblées, suppression de caution contrôlée**              | Faible en volume                                 | Bonne, surtout pour la fiabilité : une suppression refusée n'est plus affichée comme réussie. |
| **Classeur : détail d'un seul élément**                                           | Élevé sur les gros classeurs                     | Bonne.                                                                                        |
| **Planning : retour d'onglet borné à 60 s**                                       | Moyen                                            | Bonne. Surveiller la fraîcheur à l'écran.                                                     |
| **Facturation : doublon vérifié par hash, journal non lu à l'écran principal**    | Élevé : le journal complet n'est plus téléchargé | Bonne.                                                                                        |
| **Bande RepJour : colonnes réduites**                                             | Faible à moyen                                   | Bonne.                                                                                        |
| **Bande RepJour : fenêtre de 30 jours en base (PDJ, Parking, Rapprochement)**     | Faible : une centaine de lignes au total         | Utile mais marginale. Elle ajoute trois fonctions SQL pour un gain modeste. À ne pas étendre. |
| **Rapprochement : roulement de 7 jours**                                          | Déjà fait avant ce chantier                      | Rien à changer.                                                                               |
| **Clés de cache, garde-fou des lectures, tests**                                  | Aucun gain direct                                | Nécessaire pour que la règle tienne dans le temps.                                            |

## La complexité ajoutée, à surveiller

1. **La règle des prix existe en deux versions.** Le calcul TypeScript et les fonctions
   SQL doivent rester identiques. Les tests les comparent, mais toute évolution de la
   règle demande de modifier les deux. C'est le coût le plus important du chantier.
2. **La chaîne de migrations est plus longue qu'elle ne devrait l'être.** Trois
   migrations du même jour se redéfinissent (une fonction est créée, puis remplacée
   avec une autre signature). Le résultat final est correct, mais l'historique se lit
   mal. Une fusion en une seule migration serait plus propre, avant toute nouvelle
   livraison.
3. **Une vingtaine de commits de documentation de plan.** Ils n'ont aucun effet en
   production, mais ils alourdissent l'historique.
4. **Le Parking garde une marge de 52 jours en arrière.** C'est un compromis : la
   requête filtre sur la date d'arrivée, donc il faut lire les séjours commencés avant
   la vue. Une vraie correction demanderait une colonne de date de départ en base.

## Ce qui n'a pas été fait, volontairement

- **Fiche salarié** : la lecture reste complète, car l'écran affiche tout l'historique.
- **Caisse, cautions du mois** : la lecture reste liée à l'année pour certains calculs.
- **Trois décisions produit** : recherche du classeur, cache disque de la caisse,
  historique des factures par émetteur. Elles changent l'interface, donc elles
  attendent votre accord.
- **Cause de la bande RepJour** sur les autres pages : elle a disparu dans la version
  actuelle, sans que nous sachions pourquoi.

## Recommandation

1. **Garder** les modifications qui réduisent des historiques entiers (Parking, PDJ,
   Classeur, Facturation) : ce sont les gains qui comptent.
2. **Ne pas étendre** les résumés de 30 jours : ils marchent, mais le gain est faible.
3. **Avant de livrer davantage de SQL** : fusionner les migrations du PDJ et tenir une
   seule source pour la règle des prix.
4. **Mesurer en production** le temps de chargement avant et après, sur les pages
   qui comptent, pour avoir des secondes et non plus des volumes.
