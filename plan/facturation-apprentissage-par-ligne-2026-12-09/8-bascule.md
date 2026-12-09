# Étape 8 — Bascule mesurée

## Objectif

Le nouveau moteur décide à l'écran ; l'ancien reste en repli pour un émetteur
sans aucun nuage par émetteur.

## Dépend de

Étapes 6 et 7.

## Fichier(s) impacté(s)

- `src/components/facturation/FacturationBoard.tsx` (`processInvoice`,
  re-détection, `issuerHintFor`)
- `src/components/facturation/useFacturationModel.ts` (lecture des nuages des
  émetteurs ouverts)
- `src/components/facturation/InvoicePanel.tsx` (envoi de `learn_document_v2`)

## Travail à réaliser

1. Lecture des nuages des seuls émetteurs reconnus dans les factures ouvertes.
2. `detectV2` d'abord, repli ancien moteur.
3. Le tampon écrit par `learn_document_v2` (lignes, refus, montants dans la
   même transaction ; `chiffrerLearnedDoc` n'est plus nécessaire).

## Phase de test /martin

- Navigateur (localhost) : factures générées puis réelles de la copie locale,
  sans tampon réel hors local.

## Critère de validation

- Le banc rejoué avec le câblage réel donne les mêmes chiffres qu'à l'étape 6.
