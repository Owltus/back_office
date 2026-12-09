# Étape 1 — Banc de mesure

## Objectif

Avoir des chiffres AVANT de changer quoi que ce soit, puis les mêmes chiffres
après chaque changement du moteur. Deux sources :

1. **Le journal rejoué** (« une facture à la fois ») : pour chaque facture du
   journal, dans l'ordre des dates, le moteur ne connaît que les factures
   d'avant ; on compare ce qu'il propose à ce qui a été tamponné.
2. **Des factures générées** (pdf-lib), lues par le vrai pdf.js : fournisseur
   fictif à 6 imputations, 25 factures à 4 imputations puis une à une seule,
   désignations sur deux lignes, texte écrit lettre par lettre, colonne des prix
   loin du texte. C'est le scénario de l'utilisateur, absent des vraies données.

## Dépend de

Rien. D1 décide si le journal de la prod est lu (lecture seule, accord
explicite, jamais commité).

## Fichier(s) impacté(s)

- `src/lib/facturation/test/banc/rejouer.ts` (nouveau, pur)
- `src/lib/facturation/test/banc/factures.ts` (générateur pdf-lib, nouveau)
- `src/lib/facturation/test/banc/mesures.ts` (nouveau)
- un script hors dépôt pour lire le journal (local ou prod), dans le scratchpad

## Travail à réaliser

1. Mesures, par moteur : imputations justes, en trop, manquantes ; facture
   entièrement juste ; abstentions ; **calibration** du pourcentage (tranches
   de 10 % : part de propositions justes) ; temps par facture.
2. Rejeu du journal : apprentissage simulé en mémoire avec les mêmes règles
   que la base (sac de mots × codes), sans écrire nulle part.
3. Générateur : vocabulaire fictif par imputation (aucun nom de vrai
   fournisseur), mise en page variable, graine fixe.
4. Lecture des PDF générés par `pdfjs-dist` (build legacy, sans worker) en
   Node : premier test d'extraction sur un VRAI PDF du dépôt.
5. Rapport en tableau, ancien moteur seul pour l'instant : ce sont les
   chiffres de départ, écrits dans ce fichier.

## Phase de test /martin

- Le banc doit voir une mutation grossière (moteur qui propose tout, moteur qui
  ne propose rien) : sinon il ne mesure rien.

## Critère de validation

- Chiffres de départ écrits ici, sur les deux sources.
- `npx vitest run src/lib/facturation` vert.
