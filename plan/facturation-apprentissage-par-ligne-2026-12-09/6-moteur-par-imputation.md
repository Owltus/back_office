# Étape 6 ⚠ — Moteur : chaque imputation jugée seule

## Objectif

Un moteur `detectV2`, à côté de l'ancien, qui pose pour CHAQUE imputation
possible la question « ses mots sont-ils dans ce PDF ? » et ne propose que
celles qui passent un seuil, avec un pourcentage calibré.

## Dépend de

Étapes 1 (banc) et 4 (nuages par émetteur, refus).

## Fichier(s) impacté(s)

- `src/lib/facturation/detectV2.ts`, `nuagesEmetteur.ts` (nouveaux, purs)
- `src/lib/facturation/wordpool.ts` (statistiques mises en cache par pool)
- `src/components/facturation/confidence.ts`

## Travail à réaliser

1. **Imputations possibles** : celles déjà vues chez l'émetteur, moins les
   interdites ; émetteur inconnu ou trop jeune → toutes (nuage global).
2. **Score par imputation, indépendant des autres** : ressemblance des mots du
   PDF avec le nuage (émetteur × imputation), repli pondéré sur le nuage
   global tant que le nuage émetteur a peu de factures ; mots ABSENTS qui
   comptent (un mot présent dans presque toutes les factures de l'imputation
   et absent ici fait baisser) ; refus qui font baisser ; montant proche des
   montants habituels de l'imputation chez l'émetteur en appoint (borné, ne
   suffit jamais seul).
3. **Proposition** : chaque imputation au-dessus du seuil (D8, fixé par le
   banc), sans plafond relatif au meilleur ; l'habitude de l'émetteur ne fixe
   jamais le nombre.
4. **Pourcentage calibré** sur le banc (une proposition à 80 % juste environ
   8 fois sur 10) ; jamais 100 % avec moins de N factures pour l'imputation
   chez l'émetteur.
5. **Abstention** : aucun mot parlant → rien n'est proposé, ou la plus
   habituelle avec un % bas (décision déjà prise : plafond 60 %).
6. Corrections de passage : `ISSUER_STRONG_MIN` en factures (pas en couples),
   plus de multiplication de la probabilité au-delà de 1.

## Phase de test /martin

- Banc (étape 1) : `detectV2` contre l'ancien, sur le journal rejoué et les
  factures générées. Le scénario utilisateur : après 25 factures à 4
  imputations APPRISES À LA LIGNE, la facture à une seule imputation reçoit
  cette seule imputation.
- Propriété denylist conservée ; aucune proposition hors des imputations
  possibles ; % dans [0, 1].
- Mutations : seuil ignoré, mots absents ignorés, refus ignorés → le banc
  bouge.

## Critère de validation

- Sur le journal rejoué : pas moins bon que l'ancien moteur (justes et en
  trop).
- Sur les factures générées : imputations en trop divisées par au moins deux,
  scénario utilisateur réussi.
- Calibration écrite dans ce fichier.

## Contrôle /borg

- Aucune lecture non bornée ajoutée ; temps par facture mesuré.
- Ancien moteur intact (tests existants verts).

## Résultats (2026-12-09)

Code : `src/lib/facturation/nuagesEmetteur.ts` (état appris par émetteur, miroir de la
base v2) et `src/lib/facturation/detectV2.ts` (moteur), à côté de l'ancien, non
branchés. Banc : `test/banc/detectV2.banc.test.ts` (`--reporter=verbose` pour les
tableaux), factures lues par le vrai pdf.js, apprises à la ligne, refus = imputations
proposées puis retirées.

### Méthode retenue (sans IA)

Pour chaque imputation possible, SEULE : modèle de Bernoulli sur la présence des mots
(q = part de ses factures qui portent le mot, b = part des autres), lu chez l'émetteur
avec repli pondéré n / (n + 2) vers le nuage global. Caractéristiques : ln(1 + présents),
COUVERTURE = présents / (présents − absents) (signal principal, sans échelle : il tient
sur une facture de 10 mots comme de 300), habitude en log-cote, refus rapportés aux
factures, montant habituel (± 3 %, appoint 0,4, seulement si un mot parle déjà), règles
livrées gardées (au moins 60 %). Pourcentage = régression logistique (Platt, Newton)
apprise sur la graine 20261209, plafonnée à 0,9 → 0,99 selon les factures de
l'imputation chez l'émetteur. Proposée si ≥ 50 % et soutenue par un mot ; au plus 6.
Mots « transverses » (rangés par le nuage global, cartésien, sous TOUTES les
imputations de l'émetteur) non lus au global : c'est ce qui a fait passer les factures
entièrement justes de ~45 % à ~75 % (l'en-tête de l'émetteur poussait tout).

Réglages (`REGLAGES_V2`) : ln(1 + présents) 0,17 ; couverture 9,07 ; habitude 0,3 ;
constante −4,78 (appris) ; refus 4 × ln(1 + refus / (factures + 1)), montant 0,4,
habitude (libre, elle sortait négative) : fixés à la main, le banc n'a presque pas de
refus.

### Scénario utilisateur (ancien → v2)

| Graine             | Entièrement justes        | En trop | En trop, factures à 1 imp. | Précision     | Rappel        |
| ------------------ | ------------------------- | ------- | -------------------------- | ------------- | ------------- |
| 20261209 (réglage) | 19 (18,3 %) → 78 (75,0 %) | 82 → 4  | 41 → 2                     | 50,6 → 97,3 % | 45,7 → 77,2 % |
| 7 (contrôle)       | 5 (5,1 %) → 74 (75,5 %)   | 145 → 2 | 100 → 1                    | 41,5 → 98,3 % | 69,6 → 80,4 % |
| 4242 (contrôle)    | 7 (6,9 %) → 78 (77,2 %)   | 158 → 3 | 111 → 1                    | 33,6 → 97,8 % | 51,3 → 84,6 % |

Factures à 4 imputations proposées entières (pas de plafond à 3). Abstentions : 16 → 19,
7 → 13, 6 → 12 (le prix de la précision : des imputations jeunes manquées).

25 × 4 puis 1 : la 26e facture reçoit la SEULE bonne imputation (IMP-A, B, C, D :
99 %) ; l'ancien proposait B, C, D à 22 % les quatre fois. Factures 6 à 25 à 4
imputations entièrement justes : 0/20 → 16/20.

Calibration v2 (propositions justes / proposées) : 90-100 % 102/104, 69/70, 70/72 ;
80-90 % 21/21, 31/31, 33/33 ; 50-80 % 19/21, 19/20, 29/30. Honnête au-dessus de 80 %,
PRUDENTE en dessous (les propositions à 60-80 % sont presque toujours justes).

### Journal local (40 factures, hors dépôt, script du scratchpad)

|                      | Ancien      | v2          |
| -------------------- | ----------- | ----------- |
| Entièrement justes   | 22 (55,0 %) | 22 (55,0 %) |
| En trop              | 30          | 2           |
| Manquantes           | 18          | 21          |
| Précision            | 45,5 %      | 91,7 %      |
| Abstentions          | 1           | 16          |
| Calibration 90-100 % | 3/3         | 21/22       |

Cible « pas sous 55 % » tenue, JUSTE à la limite. Les 16 abstentions sont des émetteurs
vus 0 ou 1 fois avec une imputation que rien n'annonce : v2 se tait là où l'ancien
devinait (et devinait faux 30 fois). Une première version sans couverture tombait à
45 % (sommes brutes saturées sur des factures de 150 mots).

### Temps

0,3 à 0,4 ms par facture au banc (ancien 0,5 à 0,7 ms) ; 1,1 ms sur le journal (max 3,5).

### Mutations à la main (banc graines 20261209 / 7 / 4242)

- seuil ignoré : entièrement justes 75 / 75 / 77 % → 37 / 28 / 33 %, en trop → 85-102 ;
- absents ignorés : → 37 / 33 / 39 %, en trop → 81-86 ;
- refus ignorés : le banc des scénarios NE BOUGE PAS (v2 ne propose presque rien en
  trop, donc presque aucun refus) ; seul le test unitaire « refus répété » l'attrape.

### Réserves

- Réglé sur une graine du scénario généré ; le journal réel n'a que 40 factures.
- Coefficients des refus et du montant fixés à la main, pas mesurés sur données réelles.
- Les mots transverses sont une parade au nuage global cartésien, qui reste à apprendre
  à la ligne lui aussi.
- Plus d'abstentions que l'ancien : à présenter à l'utilisateur comme « rien proposé »
  plutôt qu'une mauvaise suggestion.
