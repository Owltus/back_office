# Décisions — ne garder que les mots qui parlent vraiment

## A. Questions pour l'utilisateur

Réponse par défaut en **gras**, appliquée si l'utilisateur dit simplement « go ».

| #   | Question                                                      | Choix                                                                                                                                                              | Étape |
| --- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| D1  | Quand l'outil n'est pas sûr, que propose-t-il ?               | **(A)** rien, avec une phrase claire / (B) ses pistes, même douteuses                                                                                              | 2, 4  |
| D2  | Noms de clients : quels fournisseurs ?                        | **(A)** les sites de réservation seulement (Expedia, Booking, Dayuse, Bnetwork) / (B) toute la liste livrée : Coriolis, KPMG, Castalie… perdraient des mots utiles | 5     |
| D3  | Noms déjà retenus : effacer aussi le texte gardé au journal ? | **(A)** oui, mots effacés partout ; montants, imputations, dates et nom de fichier restent / (B) seulement dans l'apprentissage : les noms resteraient en base     | 5     |

D3 : l'effacement en PRODUCTION demandera un accord séparé, après la mise en ligne.

**Réponses du 2026-12-13** : D1 **(A)** ne rien proposer ; D2 **(B)** TOUS les
fournisseurs de la liste livrée (`SEED_RULES`) ; D3 **(A)** effacer partout.

## B. Réglées par l'assistant (réversibles)

| #   | Question                                                             | Choix retenu                                                          | Pourquoi                                                                                         |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| D4  | Seuil des mots courants                                              | 3 fournisseurs et 2 imputations ; 2 et 4 mesurés au banc              | 2 filtre un peu mieux sur nos 34 factures, mais risque davantage d'écarter un bon mot            |
| D5  | Où compter les mots courants                                         | Texte entier du journal                                               | Les mots appris n'en montrent que 8                                                              |
| D6  | Où calculer                                                          | En base, à la lecture                                                 | Le navigateur n'a pas les émetteurs de chaque mot ; rien de stocké à défaire                     |
| D7  | Savoir propre au fournisseur                                         | Filtré aussi, sous réserve du banc (variante « global seul » mesurée) | Connus : fausses 5 → 2, aucune bonne perdue                                                      |
| D8  | Facture sans émetteur                                                | Ne compte ni comme voix ni pour un mot courant                        | 0 cas en local                                                                                   |
| D9  | Mots de la liste livrée                                              | Jamais écartés                                                        | Sinon « Booking » pourrait disparaître                                                           |
| D10 | Garder « toute la facture à moitié » quand aucune ligne n'est claire | Oui                                                                   | Le retirer perd 2 bonnes réponses chez les connus, pour un gain faible une fois les mots écartés |

## C. Divergences entre agents (non lissées)

- **Filtrer le savoir propre du fournisseur ?** L'agent moteur penche pour le
  nuage global seul (un mot courant peut départager deux imputations d'un même
  fournisseur) ; la mesure sur factures réelles va dans l'autre sens. Tranché au
  banc, étape 2.
- **« Plusieurs imputations » : 2 suffisent-elles ?** L'agent moteur préfère une
  part dominante (une seule facture rangée ailleurs suffit à écarter « vis »).
  Sur factures réelles, la part à 60 % laisse 8 fausses contre 4. Les deux au
  banc.
- **Voix : un mot compte-t-il 1 dès une facture sur dix, ou au prorata ?** Ouvert,
  étape 2.
- **Le seuil de 3 ne sert à rien sur une base très jeune** (agents moteur et
  tests) : vrai, le défaut peut revenir tant que 1 ou 2 fournisseurs seulement
  sont connus, et « une voix » ne suffit pas seule. Limite assumée et mesurée.
