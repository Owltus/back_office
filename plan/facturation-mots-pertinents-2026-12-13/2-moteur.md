# Étape 2 — Mots courants et voix dans le moteur

## Objectif

`detectV2` ignore les mots courants et juge un inconnu par nombre de
FOURNISSEURS, plus par nombre de factures. Logique pure, rien à l'écran.

## Dépend de

Étape 1.

## Fichier(s) impacté(s)

- `src/lib/facturation/motsCourants.ts` (nouveau) et son test
- `src/lib/facturation/detectV2.ts`, `connaissance.ts` et leurs tests
- `src/lib/facturation/test/banc/rejouer.ts`

## Travail à réaliser

1. `motsCourants(factures, seuil)` et `voixParCode(nuages par émetteur)` : miroir
   pur de la fonction SQL de l'étape 3.
2. `NuageGlobal` reçoit `courants` et `voix`. Filtre dans les DEUX boucles
   (présents, absents) et dans le fond ; mots de la liste livrée jamais écartés.
3. Dénominateurs en fournisseurs. Le fond compte les fournisseurs qui ont le mot
   SANS cette imputation (un fournisseur à deux imputations ne compte pas
   double). La graine livrée vaut une voix, pas quatre.
4. Mesurer les variantes sur 3 graines, juger la retenue sur 10 autres : 1 seule,
   2 seule, 1 + 2 ; seuils 2, 3, 4 ; deux imputations ou part dominante ; global
   seul ou partout ; voix pleine ou au prorata. À égalité, la plus simple.

## Phase de test /martin

- Unitaires : 2, 3 et 4 fournisseurs ; 3 fournisseurs et UNE imputation = gardé ;
  mot écarté ni présent ni absent ; 1 ou 10 factures identiques = même jugement
  pour un inconnu ; savoir propre inchangé.
- Propriétés : l'ordre des factures ne change rien ; répéter une facture ne rend
  jamais un mot courant.
- Mutations : seuil décalé, « et » en « ou », compter des factures, oublier le
  côté absents, voix au numérateur seul.

## Critère de validation

- Critères d'acceptation de l'index tenus ; tableau des variantes écrit ici.
- Sinon, arrêt et retour à l'utilisateur.
