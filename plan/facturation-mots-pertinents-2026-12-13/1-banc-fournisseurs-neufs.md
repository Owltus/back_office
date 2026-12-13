# Étape 1 — Le banc voit le défaut

## Objectif

Reproduire sur des factures générées ce que l'utilisateur constate, AVANT de
corriger. Sans ce constat, aucune correction ne peut être prouvée.

## Dépend de

Rien.

## Fichier(s) impacté(s)

- `src/lib/facturation/test/banc/scenarioFournisseursNeufs.ts` (nouveau)
- `src/lib/facturation/test/banc/mesures.ts`, `detectV2.banc.test.ts`

## Travail à réaliser

1. Scénario à graine, entièrement fictif (aucun fournisseur ni nom réel) :
   - 15 à 20 fournisseurs, 8 à 12 imputations, un fournisseur répété 10 fois ;
   - un socle de mentions légales commun, avec des variantes ;
   - 30 à 50 % de factures lisibles SANS ligne claire ;
   - des imputations partagées par plusieurs fournisseurs, dont 3 qui vendent les
     mêmes produits (cas « vis »), d'autres tenues par un seul ;
   - des inconnus qui arrivent tard, certains avec une imputation jamais vue
     (bonne réponse : rien) ;
   - un site de réservation, avec des noms inventés dans ses lignes.
2. Mesures découpées par âge du fournisseur : neuf, jeune (1 ou 2 factures), mûr ;
   et nombre de fausses affichées à 80 % ou plus.
3. Constat du moteur actuel écrit dans un test, à retourner à l'étape 2.

## Phase de test /martin

- Même graine = mêmes factures ; chaque propriété du scénario est vérifiée.
- Le rejeu n'utilise jamais une facture future (mutation posée et attrapée).

## Critère de validation

- Le moteur actuel propose à tort l'imputation surreprésentée à la majorité des
  inconnus. Sinon le scénario est faux : le revoir, ne pas passer à la suite.
- `npx vitest run src/lib/facturation`, `npx tsc --noEmit`.
