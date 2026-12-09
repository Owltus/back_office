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

## Fait (2026-12-09)

- **Lecture** : `optionsSavoirEmetteur(e)` (clé `facturationKeys.savoirEmetteur(e)`,
  sous `clouds()` : les invalidations de la revue la relisent), une lecture
  bornée par émetteur (`fetchSavoirEmetteur` : nuages, refus, montants du
  journal, tous filtrés par `in('issuer', …)`). `useFacturationModel({ emetteurs })`
  ne lit que les émetteurs reconnus dans les factures ouvertes
  (`InvoiceRecord.emetteurDetecte`) ; `chargement.savoirs` = `isPending`. Une clé
  par émetteur plutôt qu'une liste triée : `processInvoice` lit la même clé
  (`ensureQueryData`) AVANT de détecter, et un nouvel émetteur ne relit pas les autres.
- **Détection** : `connaissance.ts` (pur) construit `EtatEmetteurs`
  (`facturesCode` = `issuerCodes`, `factures` = `issuers.count`) et adapte
  `DetectionV2` à `Detection` (`depuisV2` : indices, famille et fournisseur
  gardés de l'ancienne détection). La re-détection ne touche toujours pas une
  facture `userEdited` ni apprise.
- **Règle de repli retenue (F5)** : v2 d'abord ; l'ancien moteur seulement si
  v2 ne propose rien ET l'émetteur a moins de 3 factures (`EMETTEUR_MUR`), et
  alors sa seule meilleure imputation, à 50 % au moins. La règle du plan
  (« repli si aucun nuage ») a été ÉCARTÉE : tant que les nuages par émetteur
  ne sont pas reconstruits, elle rend l'ancien moteur partout (journal : 30
  imputations en trop, comme l'ancien).
- **Chiffres du moteur combiné** (en trop / factures entièrement justes) :

  | Banc                        | Ancien       | v2                | Combiné           |
  | --------------------------- | ------------ | ----------------- | ----------------- |
  | Journal local (40 factures) | 30 / 22      | 2 / 22 (16 abst.) | 2 / 23 (15 abst.) |
  | Scénario 20261209 (104)     | 82 / 19      | 4 / 78            | 4 / 78            |
  | Scénario 7 (98)             | 145 / 5      | 2 / 74            | 2 / 74            |
  | Scénario 4242 (101)         | 158 / 7      | 3 / 78            | 3 / 78            |
  | 25 × 4 puis 1               | les 4 à 22 % | la seule, 99 %    | la seule, 99 %    |

  Précision du combiné sur le journal 92,0 %, rappel 53,5 % (ancien 45,5 % /
  58,1 %). `moteurCombine` est dans `rejouer.ts`, colonne « Combiné » du banc.

- **Apprentissage** : `handleStamp` appelle `learnInvoiceDocumentV2` (lignes
  `lignesApprises`, refus, montants `montantsDes(…, montantsEffectifs)`) ;
  `chiffrerLearnedDoc` retiré. Patchs optimistes (`apprentissageCaches.ts`) :
  nuage global, émetteurs, émetteur → codes, savoir de l'émetteur
  (`appliquerAuSavoir` = règle de la base, propriété fast-check), journal avec
  montants, lignes, refus. Instantané `learnedDoc` gardé sur la facture.
- **Annulation en séance** : RPC atomique `learned_docs_forget`
  (`forgetLearnedDoc`), patch symétrique depuis l'instantané (sans lui : relecture).
  `unlearnClouds`, `unlearnIssuer`, `unlearnIssuerCodes`, `recordLearnedDoc`,
  `deleteLearnedDoc`, `chiffrerLearnedDoc` retirés du client ; les fonctions SQL
  restent.
- **Abstention** : rien de pré-coché, texte existant (« Preuve insuffisante »).
- **Navigateur (localhost, base locale)** : quatre factures fictives Brumaval à
  4 imputations tamponnées (montants cliqués : 9 lignes apprises par facture),
  la 2e ne recevait qu'une imputation (repli, émetteur à 1 facture), la 3e et la
  4e les quatre bonnes (84 à 94 %) ; la facture à une seule imputation n'en a
  proposé qu'UNE, la bonne, à 95 %. Tampon puis « Annuler l'apprentissage » :
  `facturation_wordpool_emetteur`, codes, émetteur, journal, nuage global
  identiques à avant (diff vide). Nettoyage : les 4 factures oubliées par leur
  hash, plus rien de Brumaval en base (journal 40, nuages par émetteur 2 457,
  comme au départ), PDF de `public/` et tampons téléchargés supprimés.
