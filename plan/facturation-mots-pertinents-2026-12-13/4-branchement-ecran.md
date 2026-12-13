# Étape 4 — L'écran s'en sert

## Objectif

Les factures déposées ou déjà ouvertes profitent des corrections, y compris après
chaque tampon, sans recharger la page.

## Dépend de

Étapes 2 et 3.

## Fichier(s) impacté(s)

- `src/lib/facturation/cloudService.ts`, `keys.ts`, `connaissance.ts`
- `src/components/facturation/useFacturationModel.ts`, `apprentissageCaches.ts`,
  `useFacturationCuration.ts`, `FacturationBoard.tsx`, `InvoicePanel.tsx`

## Travail à réaliser

1. Lecture `facturation_savoir_global`, clé à part (invalider les nuages relirait
   tous les savoirs). Attendue avant la première détection. En échec : le dire,
   ne pas proposer sur l'ancien calcul en silence.
2. Après un tampon, une annulation, une correction ou un regroupement : relire
   cette seule donnée. Plus simple et plus sûr qu'un calcul local.
3. Un mot devenu courant met à jour les factures ouvertes, sauf celles modifiées à
   la main (règle existante).
4. Message quand rien n'est sûr : « Aucune imputation sûre pour cette facture.
   Choisissez-la. » à la place de « Preuve insuffisante — ajoutez une
   imputation. »

## Phase de test /martin

- Tampon, annulation, correction : la donnée est relue une seule fois.
- Facture modifiée à la main : jamais touchée.
- Lecture en échec ou en cours : aucun faux « aucune imputation sûre ».

## Critère de validation

- Dans Chrome, en local : un fournisseur inconnu fictif n'a plus la maintenance ;
  un fournisseur connu garde sa proposition.
- `garde.test.ts` vert, aucune ligne ajoutée à `connus.ts`.

## Contrôle /borg

- Galaxie, maturité et contrôle des imputations inchangés (mêmes chiffres avant et
  après).
