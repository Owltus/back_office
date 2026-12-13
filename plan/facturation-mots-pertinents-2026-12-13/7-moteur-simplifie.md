# Étape 7 — Moteur simplifié

Demande de l'utilisateur : « les mécanismes les plus simples et les mieux pensés
pour imputer les nouvelles factures, connues comme inconnues, en fonction des
émetteurs ».

## La règle

1. **Fournisseur connu** : son histoire. Ses mots d'abord ; s'ils ne désignent rien,
   son imputation habituelle (une seule, sur au moins 80 % de ses factures), à 60 %.
   Dès trois factures, des mots qui parlent sans suffire valent un doute : rien.
   Un fournisseur dont on ne retient aucun mot (Expedia) : son habitude d'abord, les
   mots des autres ne disent rien de lui (trouvé par la relecture).
2. **Inconnu, mais de la liste livrée** (`SEED_RULES`) : son imputation, à 90 %.
   Jamais pour un fournisseur déjà vu : l'utilisateur a raison.
3. **Inconnu** : les mots appris chez les autres fournisseurs (50 % au moins), sinon
   rien.

## Défauts corrigés

- Choisir le fournisseur à la main ne servait à rien (et figeait les propositions).
  Il décide désormais (`emetteurDeFacture`, même clé que l'apprentissage).
- « AMEX, ANCV acceptés » au bas d'une facture préremplissait le fournisseur et
  l'imputation. Un moyen de paiement n'est plus lu dans le texte ; « booking »
  seul non plus (« booking reference »), « Booking.com » oui (`dansTexte`).
- La liste livrée parlait aussi pour des fournisseurs rangés ailleurs.
- Une espace insécable collait deux mots : le nom n'était pas reconnu.

## Retiré

Ancien moteur `detect` et son banc, montant habituel, graine des nuages, score par
cosinus (`scoreInvoice`…), lecture des montants par émetteur.

## Mesures (avant → après)

Fournisseurs connus, factures exactes / avec une fausse / sans proposition :

| Jeu                      | Avant         | Après         |
| ------------------------ | ------------- | ------------- |
| 18 factures réelles      | 15 / 0 / 3    | 16 / 0 / 1    |
| 276 (fournisseurs neufs) | 263 / 7 / 4   | 265 / 8 / 1   |
| 393 PDF, toutes lignes   | 323 / 13 / 47 | 324 / 17 / 41 |
| 293 PDF, parcours réel   | 223 / 14 / 45 | 225 / 15 / 42 |

Fournisseurs jamais vus, avec une juste / avec une fausse / rien : réel 4 / 4 / 8,
inchangé ; neufs 67 / 32 / 104 → 67 / 25 / 104. Peu de factures réelles (34) : à
remesurer quand l'historique aura grandi.

## Essayé et écarté

Plan analytique comme premier savoir (deux fois plus de fausses), facture la plus
ressemblante (187 exactes contre 323), seuil plus haut pour les inconnus (autant de
justes perdues que de fausses évitées), deux mots au minimum.

## Connu et laissé

Un SIREN déjà appris prime sur le nom choisi à la main, pour la proposition comme
pour l'apprentissage : même entreprise, même clé.
