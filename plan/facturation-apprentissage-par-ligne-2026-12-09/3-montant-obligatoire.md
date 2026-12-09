# Étape 3 — Montant obligatoire, désignation surlignée

## Objectif

Le tampon exige un montant lisible pour chaque imputation. Au clic d'un
montant, la désignation retenue se surligne (couleur de l'imputation, plus
pâle) ; une désignation douteuse ne se surligne pas.

## Dépend de

Étape 2.

## Fichier(s) impacté(s)

- `src/lib/facturation/atelier.ts` (`raisonBlocageTampon`) et `atelier.test.ts`
- `src/components/facturation/StampPreview.tsx` (calque de désignation)
- `src/components/facturation/InvoicePanel.tsx`, `FacturationBoard.tsx`
- `src/lib/facturation/types.ts` (`InvoiceRecord`)

## Travail à réaliser

1. `raisonBlocageTampon` reçoit `montants` : après émetteur, imputation,
   compte, « Indiquez le montant de chaque imputation. ». Lecture par
   `lireMontant` (tapé ou cliqué).
2. D2 : une seule imputation → pré-remplie avec le total HT lu
   (`detection.hints.amount`), modifiable.
3. D3 : sans zone cliquable, saisie clavier (déjà là) ; noter la provenance
   (`cliqué` / `tapé`) par terme, pour l'apprentissage.
4. Surlignage de la désignation sous les montants, `pointer-events-none` ;
   D9 : clic sur une autre ligne pour la remplacer (si (A)).
5. Retirer une imputation nettoie ses montants et ses choix de zones (montants
   orphelins aujourd'hui).
6. Couleurs stables : liées au code, plus au rang (un retrait décalait les
   couleurs).

## Phase de test /martin

- `atelier.test.ts` : ordre des messages, saisie illisible bloque, 0 et
  négatif selon D5.
- Test de rendu `StampPreview` (jsdom) : la désignation surlignée a la couleur
  de l'imputation ; une douteuse n'est pas surlignée.
- Navigateur (localhost) : facture générée à 3 imputations, flux complet sans
  rien tamponner pour de vrai.

## Critère de validation

- Bouton « Apposer » désactivé tant qu'un montant manque, avec la phrase.
- Aucune friction ajoutée sur une facture à une imputation (D2).
