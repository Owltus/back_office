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

## Fait (2026-12-09)

- `raisonBlocageTampon` : « Indiquez le montant de chaque imputation. » après
  émetteur, imputation, compte ; 0 et négatif acceptés (D5).
- D2 (`imputations.ts`) : une seule imputation sans saisie reçoit le total HT
  lu. Le pré-remplissage n'est PAS écrit dans la facture, il se calcule
  (`montantsEffectifs`, utilisé par le blocage, le champ, le tampon) : un 2e code
  le fait disparaître, une saisie (même vidée) n'est jamais écrasée. Total HT =
  le plus grand montant dont la désignation dit total / montant / net HT (jamais
  TTC), à défaut `hints.amount` (qui est souvent le TTC : repli seulement).
- Provenance (`designations.ts`, `lignesApprises`, pour l'étape 8) : déduite de
  la saisie, sans champ de plus. Chaque montant cliqué (`choixMontants`) retire
  un terme de même valeur → `clique` (mots et clarté de sa désignation) ; le
  reste → `tape` ; le total pré-rempli → `facture`.
- Surlignage des désignations CLAIRES dans `StampPreview` (couleur de
  l'imputation à 30 %, `pointer-events-none`) ; une douteuse n'est pas
  surlignée, l'infobulle du montant dit pourquoi.
- D9, geste retenu : **Alt + clic** sur une ligne du PDF. Il corrige la
  désignation du DERNIER montant cliqué de l'imputation active (même page), et
  ne déplace jamais le tampon (le clic simple le pose toujours). Correction
  gardée dans `designationsCorrigees`, toujours claire ; l'infobulle du montant
  concerné l'annonce.
- Retrait d'une imputation : montants, clics, corrections et refus remis
  d'accord par `accorderAuxCodes`, appliqué par `patchInvoice` (store) à chaque
  changement des codes ou des clics, quel que soit le chemin.
- Couleurs stables : `couleursCodes` (rang posé à l'arrivée, gardé), lu par la
  carte, les montants, les désignations et le PDF tamponné.
- Vérifié sur localhost (facture générée, base locale, AUCUN tampon apposé) :
  247,00 pré-rempli (Total HT, pas les 296,40 TTC), blocage avec 2 imputations,
  surlignages, Alt + clic, couleur gardée après retrait.
