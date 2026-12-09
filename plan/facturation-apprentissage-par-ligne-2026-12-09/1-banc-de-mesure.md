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

## Chiffres de départ (2026-12-09)

Ancien moteur (`detect` + graine + nuages appris en produit cartésien + indice
émetteur comme `issuerHintFor`), rejoué « une facture à la fois ». Pourcentages
= ceux que l'écran affiche. Banc : `src/lib/facturation/test/banc/`
(`mesures.ts`, `rejouer.ts`, `factures.ts`, `lirePdf.ts`, `banc.test.ts` ; les
tableaux sortent en console de `npx vitest run src/lib/facturation/test/banc
--reporter=verbose`).

### Lecture des PDF générés par le vrai pdf.js (Node, build legacy, sans worker)

Aucun blocage : pdf.js 6.4.299 tourne en Node (il faut seulement
`standardFontDataUrl` avec des « / », même sous Windows). Sur une facture à
2 lignes, par mise en page :

| Mise en page                                 | Mots perdus | Montants de ligne cliquables |
| -------------------------------------------- | ----------- | ---------------------------- |
| simple, deux lignes, prix éloignés, désordre | 0 / 34      | 2 / 2                        |
| lettre par lettre, à la chasse exacte        | 0 / 34      | 2 / 2 (pdf.js recolle)       |
| lettre par lettre, interlettrage de 1,5 pt   | **34 / 34** | **0 / 2**                    |

Un PDF écrit lettre par lettre n'est un problème QUE s'il est interlettré : pdf.js
insère alors une espace entre chaque lettre (« O m b r e l u n e »). La facture
entière devient sans mot (abstention assurée) et sans montant cliquable — le
défaut supposé dans l'index est confirmé pour ce cas, pas pour l'écriture à la
chasse exacte. L'étape 2 doit recoller ces lettres (fragments d'un caractère
séparés de moins d'une demi-chasse).

### Factures générées — scénario utilisateur (104 factures, graine 20261209)

Fournisseur fictif à 6 imputations (80 factures : 41 à 1 imputation, 16 à 2,
12 à 3, 11 à 4), plus un second fournisseur qui partage une imputation (24).

|                             | Toutes      | 1 imp.     | 2 imp.     | 3 imp.  | 4 imp.  |
| --------------------------- | ----------- | ---------- | ---------- | ------- | ------- |
| Attendues / proposées       | 184 / 166   | 41 / 65    | 32 / 24    | 36 / 20 | 44 / 17 |
| Justes                      | 84          | 24         | 15         | 13      | 14      |
| En trop                     | 82          | 41         | 9          | 7       | 3       |
| Manquantes                  | 100         | 17         | 17         | 23      | 30      |
| Précision                   | 50,6 %      | 36,9 %     | 62,5 %     | 65,0 %  | 82,4 %  |
| Rappel                      | 45,7 %      | 58,5 %     | 46,9 %     | 36,1 %  | 31,8 %  |
| Factures entièrement justes | 19 (18,3 %) | 8 (19,5 %) | 3 (18,8 %) | 0       | 0       |
| Abstentions                 | 16          | 6          | 4          | 2       | 2       |

Calibration (toutes) : 20-30 % → 45 % justes (104 propositions), 30-40 % → 58 %,
40-50 % → 91 %, 80-90 % → 20 % (1 sur 5). Temps : 0,6 ms par facture (1,1 ms au
pire). Sans les 20 premières factures (apprentissage fait) : précision 52,5 %,
rappel 48,1 %, 16,7 % de factures entièrement justes — **l'ancien moteur ne
progresse pas avec l'expérience** sur ce fournisseur.

### Factures générées — 25 factures aux 4 mêmes imputations, puis une seule

- Factures 6 à 25 (4 imputations) : 100 % de précision mais au plus 3 codes
  proposés (`CLOUD_MAX`) : **aucune facture entièrement juste**, 32 imputations
  manquantes sur 80, 4 abstentions (les PDF interlettrés).
- 26e facture, une seule imputation : quelle qu'elle soit (A, B, C ou D), le
  moteur propose **toujours les trois mêmes, B, C, D à 22 %** (nuages
  identiques, départage arbitraire). Facture A : 0 juste, 3 en trop ; B, C, D :
  1 juste, 2 en trop. C'est exactement le défaut décrit par l'utilisateur.

### Journal local (40 factures réelles, rejouées hors dépôt)

Script dans le scratchpad de la session (jamais commité). 18 émetteurs (10, 7, 6
factures pour les trois plus fréquents, 13 vus une seule fois), 13 imputations,
1 seule facture à plusieurs imputations.

|                             | Ancien          | Propose tout    | Rien       |
| --------------------------- | --------------- | --------------- | ---------- |
| Attendues / proposées       | 43 / 55         | 43 / 206        | 43 / 0     |
| Justes / en trop / manq.    | 25 / 30 / 18    | 30 / 176 / 13   | 0 / 0 / 43 |
| Précision / rappel          | 45,5 % / 58,1 % | 14,6 % / 69,8 % | — / 0 %    |
| Factures entièrement justes | 22 (55 %)       | 5 (12,5 %)      | 0          |
| Abstentions                 | 1               | 1               | 40         |

Limitées aux 29 factures dont toutes les imputations avaient déjà été vues :
précision 64,9 %, rappel 82,8 %, **72,4 % de factures entièrement justes**.
Calibration : sous 50 %, 3 justes sur 30 propositions (10 %) ; à 60 % et plus,
21 sur 25 (84 %). Temps 1,5 ms par facture (3,3 ms au pire).

### Ce que révèlent ces chiffres

1. **Sur le réel d'aujourd'hui (une imputation par facture), l'ancien moteur
   s'en sort honnêtement** dès que l'imputation a déjà été vue (72 % de factures
   exactes). Ses erreurs sont des imputations EN TROP proposées à bas
   pourcentage : sous 50 %, une proposition est juste 1 fois sur 10.
2. **Sur le scénario de l'utilisateur, il s'effondre** : 18 % de factures
   entièrement justes, et il ne s'améliore pas en apprenant. Les factures à une
   imputation reçoivent 1,6 proposition en moyenne (41 en trop pour 41 factures)
   parce que le produit cartésien a mélangé les nuages ; les factures à 3 ou 4
   imputations ne sont JAMAIS entièrement justes (plafond de 3, `preselect`
   relatif au meilleur).
3. **Le cas « 25 à 4 puis 1 » est perdu par construction** : quatre nuages
   identiques, la proposition ne dépend plus du contenu de la facture.
4. **La calibration est fausse** : des propositions à 80-90 % justes 1 fois sur
   5 sur le scénario (cause non isolée ; piste : le poids émetteur, jusqu’à × 1,15), et la masse des
   propositions à 20-30 % est juste moins d'une fois sur deux.
5. Un PDF interlettré n'a ni mot ni montant : 14 abstentions de plus sur 104.

Cibles pour l'étape 6 : sur le scénario, factures entièrement justes nettement
au-dessus de 18 %, en trop divisé au moins par deux sur les factures à une
imputation, 26e facture = la seule bonne imputation ; sur le journal, ne pas
descendre sous 55 % de factures entièrement justes ; une proposition à X % juste
environ X fois sur 100.
