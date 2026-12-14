# Étape 8 — Audit par sept agents (2026-12-14)

Demande : « explorer toutes les possibilités », algorithme et mots. Deux agents
connaissant le code, trois sans le code (architecte, comptable, imputation à
l'aveugle), deux de mesure. Rien n'est développé : décisions à prendre.

Mesure principale : 34 vraies factures rejouées dans 20 ordres (360 cas de
fournisseurs connus, 320 d'inconnus). Seulement 16 fournisseurs : des indices.

## Constats

| Sujet                                                | Constat                                                                                                                                                                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Algorithme, connus                                   | 300 exactes sur 360. Naive Bayes, régression logistique, centroïdes, voisins : aucun écart significatif, et moins bons sur les fournisseurs à plusieurs imputations (PDF générés : 109 exactes au mieux contre 159) |
| Algorithme, inconnus                                 | Mots des autres : 14 justes, 83 fausses (les 40 autres justes viennent de la liste livrée)                                                                                                                          |
| À l'aveugle (IA, plan + nom + mots, sans historique) | Première facture : 14 bonnes sur 16, 2 fausses. Petit essai, contexte du projet déjà chargé : à refaire proprement                                                                                                  |
| Pourcentage                                          | Inconnus affichés à 80 % et plus : 1 juste sur 42. Connus à 90 % et plus : 99 % et plus                                                                                                                             |
| Changement d'habitude                                | Après 20 confirmations, 28 à 45 corrections avant que l'ancien poste cesse d'être proposé                                                                                                                           |
| Mots                                                 | Quantité suffisante ; 16 % des lignes claires sont des mentions (« capital », « conditions de règlement ») ; 7 factures sur 33 sans ligne utile                                                                     |
| Normalisation                                        | Apostrophe courbe, œ, ligatures suppriment une lettre ou collent deux mots                                                                                                                                          |
| Journal                                              | Ne garde pas ce qui était proposé : qualité réelle non mesurable                                                                                                                                                    |

## Propositions, par ordre

1. Inconnus : se taire, sauf liste livrée (ou 60 %, 4 mots, 2 fournisseurs d'accord).
2. Mots administratifs ignorés, lignes de mentions refusées, normalisation corrigée
   (−55 gestes sur 470, intervalle −86 à −25 ; liste écrite après lecture des lignes).
3. Deux refus de suite : ne plus proposer ce poste chez ce fournisseur (résultats
   inchangés sur les quatre jeux ; 28-45 corrections → 7-29).
4. Raison à la place du pourcentage ; vert réservé au connu confirmé.
5. Journal : garder proposition, pourcentage, version du moteur.
6. Au choix : règles écrites par fournisseur ; IA sur clic pour un inconnu (service
   externe, lignes filtrées) ; lexique par poste relu par l'utilisateur (57 justes,
   11 fausses chez les inconnus, gain pas encore prouvé).

## Écarté par la mesure

N-grammes, préfixes, racinisation, nombre d'occurrences, mots rares ignorés, facture
entière, oubli des vieilles factures, libellés du plan semés tels quels.

## Fait le 14/12 (points 1 à 4)

Porte des inconnus, vocabulaire administratif et normalisation, deux refus de suite,
raison à la place du pourcentage. Même banc, 20 ordres des 34 factures :

|                                                   | Avant    | Après    |
| ------------------------------------------------- | -------- | -------- |
| Connus : exactes / avec une fausse (360)          | 300 / 18 | 306 / 11 |
| Inconnus : avec une juste / avec une fausse (320) | 54 / 83  | 40 / 0   |
| Générées, inconnus (190)                          | 71 / 30  | 22 / 0   |

Reste : point 5 (journal des propositions, migration) et point 6 (choix de l'utilisateur).
