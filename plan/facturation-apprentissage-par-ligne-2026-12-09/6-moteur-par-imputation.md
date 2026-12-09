# Étape 6 ⚠ — Moteur : chaque imputation jugée seule

## Objectif

Un moteur `detectV2`, à côté de l'ancien, qui pose pour CHAQUE imputation
possible la question « ses mots sont-ils dans ce PDF ? » et ne propose que
celles qui passent un seuil, avec un pourcentage calibré.

## Dépend de

Étapes 1 (banc) et 4 (nuages par émetteur, refus).

## Fichier(s) impacté(s)

- `src/lib/facturation/detectV2.ts`, `nuagesEmetteur.ts` (nouveaux, purs)
- `src/lib/facturation/wordpool.ts` (statistiques mises en cache par pool)
- `src/components/facturation/confidence.ts`

## Travail à réaliser

1. **Imputations possibles** : celles déjà vues chez l'émetteur, moins les
   interdites ; émetteur inconnu ou trop jeune → toutes (nuage global).
2. **Score par imputation, indépendant des autres** : ressemblance des mots du
   PDF avec le nuage (émetteur × imputation), repli pondéré sur le nuage
   global tant que le nuage émetteur a peu de factures ; mots ABSENTS qui
   comptent (un mot présent dans presque toutes les factures de l'imputation
   et absent ici fait baisser) ; refus qui font baisser ; montant proche des
   montants habituels de l'imputation chez l'émetteur en appoint (borné, ne
   suffit jamais seul).
3. **Proposition** : chaque imputation au-dessus du seuil (D8, fixé par le
   banc), sans plafond relatif au meilleur ; l'habitude de l'émetteur ne fixe
   jamais le nombre.
4. **Pourcentage calibré** sur le banc (une proposition à 80 % juste environ
   8 fois sur 10) ; jamais 100 % avec moins de N factures pour l'imputation
   chez l'émetteur.
5. **Abstention** : aucun mot parlant → rien n'est proposé, ou la plus
   habituelle avec un % bas (décision déjà prise : plafond 60 %).
6. Corrections de passage : `ISSUER_STRONG_MIN` en factures (pas en couples),
   plus de multiplication de la probabilité au-delà de 1.

## Phase de test /martin

- Banc (étape 1) : `detectV2` contre l'ancien, sur le journal rejoué et les
  factures générées. Le scénario utilisateur : après 25 factures à 4
  imputations APPRISES À LA LIGNE, la facture à une seule imputation reçoit
  cette seule imputation.
- Propriété denylist conservée ; aucune proposition hors des imputations
  possibles ; % dans [0, 1].
- Mutations : seuil ignoré, mots absents ignorés, refus ignorés → le banc
  bouge.

## Critère de validation

- Sur le journal rejoué : pas moins bon que l'ancien moteur (justes et en
  trop).
- Sur les factures générées : imputations en trop divisées par au moins deux,
  scénario utilisateur réussi.
- Calibration écrite dans ce fichier.

## Contrôle /borg

- Aucune lecture non bornée ajoutée ; temps par facture mesuré.
- Ancien moteur intact (tests existants verts).
