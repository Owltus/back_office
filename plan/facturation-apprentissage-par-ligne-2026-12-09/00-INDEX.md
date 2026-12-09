# Plan — Facturation : apprendre l'imputation à la ligne

Date : 2026-12-09. Demande utilisateur : « même si un fournisseur a 6 imputations
probables […] les mots dans le PDF vont plus te dire de faire une fois avec une ou
deux imputations que d'afficher toutes les imputations possibles » ; « tu ne dois
pas pour autant tout mélanger […] sinon tu vas empoisonner ton apprentissage » ;
« mets en place les meilleures pratiques […] fais des tests pour comprendre au
mieux ».

> **EXÉCUTÉ le 2026-12-09, NON poussé.** Commits 9c4b69ef (plan), 31791cb2
> (banc), 1f75d6e1 (base), a4731ad1 (lignes), 9daba64d (moteur), 7646e67a
> (écran, refus), ed2dcee0 (bascule, reconstruction), puis correctifs des
> relectures.
>
> **Bilan.** Sur le banc (factures générées, 3 graines), factures
> entièrement justes 5-18 % → 75-77 %, imputations en trop 82-158 → 2-4 ;
> « 25 factures à 4 puis une à 1 » : la seule bonne à 99 % (avant : les trois
> mêmes à 22 %). Plafond de laboratoire : avec des mots partagés entre
> imputations, 57 % puis 26 % (ancien : 1 à 6 %). Journal réel (40
> factures) : 22 justes comme avant, imputations en trop 30 → 2, mais 16
> factures sans proposition (fournisseurs vus 0 ou 1 fois). Livraison :
> trois migrations d'ajout, sans `--supprimer` ni `--avec-donnees` ; après
> livraison, la gestion lance « Reconstruire l'apprentissage par
> fournisseur » une fois.

---

## Contexte

Aujourd'hui, au tampon, TOUS les mots de la facture vont dans le nuage de CHAQUE
imputation retenue (`facturation_wordpool_learn` : produit cartésien codes ×
mots). Un émetteur qui a toujours 4 imputations ensemble donne 4 nuages
identiques : impossible ensuite de reconnaître une facture qui n'en a qu'une.
Le moteur classe aussi les imputations les unes contre les autres
(`preselect`, « 75 % du meilleur ») au lieu de juger chacune.

Ce qui est retenu en discussion (2026-12-09) :

1. **L'émetteur dit ce qui est possible, les mots disent ce qui est vrai.**
   L'émetteur n'impose jamais le nombre d'imputations.
2. **Apprentissage à la ligne** : les mots de la ligne du montant cliqué ne vont
   qu'à l'imputation de ce montant, chez cet émetteur.
3. **Montant obligatoire** par imputation avant le tampon (clic, ou clavier en
   repli).
4. **Ne pas apprendre quand la ligne est douteuse** ; montrer la désignation
   retenue (surlignée) pour que l'erreur se voie.
5. **Apprendre des refus** (imputation proposée puis retirée).
6. **Montants habituels en appoint**, jamais seuls.
7. **Pourcentage honnête** : 100 % seulement si sûr (fait en partie le
   2026-12-09, commit `c2777ee3`).

Méthode demandée : **mesurer avant de changer**. Un banc rejoue le journal
(une facture à la fois, le reste comme passé) et des factures générées, et
compare l'ancien moteur et le nouveau sur les mêmes chiffres. Aucune bascule
sans gain mesuré.

---

## Ce que l'exploration a établi

- **Le multi-imputation est RARE dans la base locale** : 40 factures, 1,08 code
  par facture, une seule à plusieurs codes. Explication de l'utilisateur
  (2026-12-09) : outil tout juste lancé, une seule imputation choisie jusqu'ici
  faute de comprendre le fonctionnement. La majorité des factures auront une
  imputation, plusieurs arriveront souvent. Le banc repose donc surtout sur des
  factures générées.
- **Le nuage de mots local est VIDE** alors que le journal a 40 factures
  (élagage ou copie) : le journal est la seule source fiable pour reconstruire.
- **Le journal ne garde qu'un sac de mots par facture** (`deltas`), sans ligne :
  les factures passées ne peuvent PAS être découpées par ligne. Les factures à
  un seul code, elles, sont propres et réutilisables par émetteur.
- **Les positions du texte sont calculées puis jetées** (`extract.ts` l.66-105) :
  seules les zones de montants survivent (`ZoneMontant`, sans désignation).
- **Défauts trouvés en passant** (à corriger dans le chantier) :
  - un PDF écrit lettre par lettre n'a AUCUN montant cliquable (fragments
    recollés avec une espace, `zonesMontants.ts` l.108) ;
  - `learned_docs_corriger` PERD les montants (forget puis learn sans
    `montants`) ;
  - `ISSUER_STRONG_MIN` compte les couples (facture × code), pas les factures ;
  - le poids de l'émetteur multiplie la probabilité par 1,15 (dépassement de
    100 % rogné à l'affichage) ;
  - `chiffrerLearnedDoc` est une écriture séparée « au mieux » : si les montants
    deviennent un signal d'apprentissage, ils doivent partir dans la même
    transaction ;
  - l'annulation en séance recalcule les mots depuis le texte : symétrique
    aujourd'hui par hasard, fausse dès que l'on apprend par ligne.
- **Aucun test** ne lit un vrai PDF (pdf.js et Tesseract simulés, `fragmentsNatifs`
  et `fragmentsOcr` jamais exercés) ; aucun test pgTAP de la symétrie
  apprendre / oublier.

---

## Phases

| #   | Fichier                                                          | Phase                                                   | Dépend de | Priorité | Effort | Livrable                           | Critique |
| --- | ---------------------------------------------------------------- | ------------------------------------------------------- | --------- | -------- | ------ | ---------------------------------- | -------- |
| D   | [D-decisions.md](./D-decisions.md)                               | Décisions à trancher                                    | —         | P0       | —      | réponses D1-D9                     |          |
| 1   | [1-banc-de-mesure.md](./1-banc-de-mesure.md)                     | Banc : journal rejoué + factures générées               | —         | P0       | 1 j    | chiffres de départ                 |          |
| 2   | [2-lignes-du-pdf.md](./2-lignes-du-pdf.md)                       | Garder les lignes du PDF, désignation de chaque montant | 1         | P0       | 1,5 j  | `ZoneMontant.designation` + clarté | ⚠        |
| 3   | [3-montant-obligatoire.md](./3-montant-obligatoire.md)           | Montant obligatoire, désignation surlignée              | 2         | P0       | 1 j    | tampon bloqué sans montant         |          |
| 4   | [4-base-apprentissage-ligne.md](./4-base-apprentissage-ligne.md) | Base : journal par ligne, nuages par émetteur, refus    | 1         | P0       | 1,5 j  | migration d'ajout + pgTAP          | ⚠        |
| 5   | [5-refus.md](./5-refus.md)                                       | Capter les refus                                        | 4         | P1       | 0,5 j  | `refuses` figé au tampon           |          |
| 6   | [6-moteur-par-imputation.md](./6-moteur-par-imputation.md)       | Moteur : chaque imputation jugée seule                  | 1, 4      | P0       | 2 j    | `detectV2` mesuré au banc          | ⚠        |
| 7   | [7-reconstruction.md](./7-reconstruction.md)                     | Reconstruire les nuages propres depuis le journal       | 4, 6      | P1       | 0,5 j  | RPC de reconstruction              | ⚠        |
| 8   | [8-bascule.md](./8-bascule.md)                                   | Bascule mesurée, ancien moteur gardé en repli           | 6, 7      | P0       | 0,5 j  | nouveau moteur à l'écran           |          |
| 9   | [9-validation-globale.md](./9-validation-globale.md)             | Validation globale                                      | tout      | P0       | 0,5 j  | bilan chiffré                      | ⚠        |

---

## Ordre d'exécution

1. **D** (réponses de l'utilisateur), puis **1** : rien ne change avant d'avoir
   les chiffres de départ.
2. **2** et **4** en parallèle (PDF côté client, base côté serveur).
3. **3**, **5** (interface), puis **6** (moteur) mesuré au banc à chaque pas.
4. **7**, **8**, **9**.

---

## Architecture cible

```text
PDF ─► extract ─► lignes (texte + boîte) ─► zones de montants + désignation + clarté
                                                    │
                     clic du montant ──────────────►│ (montant obligatoire)
                                                    ▼
Tampon ─► learn_document (UNE transaction) :
            journal { codes, deltas (facture), lignes[{code, montant, mots, claire}], refus }
            nuages globaux (ancien, inchangé)
            nuages émetteur × imputation  ◄── mots des lignes CLAIRES seulement
            refus émetteur × imputation   ◄── imputations proposées puis retirées

Détection (detectV2), pour CHAQUE imputation possible chez l'émetteur :
   « ses mots sont-ils dans ce PDF ? » (nuage émetteur×code, repli nuage global)
   − refus  + montant habituel (appoint)  ─► % calibré, proposée si ≥ seuil
   L'émetteur restreint la liste, ne fixe jamais le nombre.
```

---

## Phases de test /martin

- Banc (étape 1) rejoué à chaque étape du moteur : exactitude, imputations en
  trop, imputations manquantes, calibration du % (une proposition à 80 % doit
  être juste environ 8 fois sur 10).
- Factures GÉNÉRÉES par pdf-lib (fournisseur à 6 imputations, factures à 1 et à
  4 imputations, désignations sur 2 lignes, texte lettre par lettre, colonne prix
  séparée), lues par le vrai pdf.js : c'est le seul moyen de tester le scénario
  de l'utilisateur, absent des données réelles.
- pgTAP : apprendre puis oublier redonne EXACTEMENT l'état de départ ;
  apprendre deux fois la même facture = une fois ; corriger garde les montants.
- Mutations à la main sur chaque règle nouvelle (le test doit la voir).

---

## Angles à clarifier

Voir [D-decisions.md](./D-decisions.md) (D1 à D9). Les trois qui changent le
plan : D1 (le multi-imputation existe-t-il vraiment en prod ?), D2 (montant
d'une facture à une seule imputation), D4 (repartir de zéro ou reconstruire).

---

## Fichiers impactés (résumé)

| Couche     | Fichiers modifiés                                                                                      | Fichiers nouveaux                                               |
| ---------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Extraction | `extract.ts`, `zonesMontants.ts`, `types.ts`                                                           | `lignes.ts`, `lignes.test.ts`                                   |
| Moteur     | `detect.ts`, `wordpool.ts`, `issuerCodes.ts`, `confidence.ts`                                          | `detectV2.ts`, `nuagesEmetteur.ts` + tests                      |
| Interface  | `InvoicePanel.tsx`, `StampPreview.tsx`, `FacturationBoard.tsx`, `atelier.ts`, `CodePicker.tsx`         | —                                                               |
| Service    | `cloudService.ts`, `useFacturationModel.ts`, `useFacturationCuration.ts`, `src/lib/lectures/connus.ts` | —                                                               |
| Base       | —                                                                                                      | 1 migration d'ajout, tests pgTAP `06_facturation_apprentissage` |
| Banc       | —                                                                                                      | `test/banc/` (journal rejoué, générateur pdf-lib)               |
| **Total**  | **≈ 16 modifiés**                                                                                      | **≈ 10 nouveaux**                                               |
