# Étape 2 ⚠ — Garder les lignes du PDF, trouver la désignation de chaque montant

## Objectif

Pour chaque montant cliquable, connaître la **désignation** (les mots de la
même ligne, à sa gauche) et dire si elle est **claire**. Une désignation
douteuse n'apprendra rien.

## Dépend de

Étape 1 (factures générées pour tester).

## Faits établis

- `fragmentsNatifs` / `fragmentsOcr` (`extract.ts` l.66-105) calculent les
  positions puis seules les zones de montants sont gardées.
- Un PDF lettre par lettre n'a aucun montant cliquable (recollage avec espace,
  `zonesMontants.ts` l.108).
- L'OCR aplatit les lignes de Tesseract (l.95) : on les regroupe ensuite par
  hauteur, ce qui casse sur un scan penché.
- L'empreinte d'un PDF natif dépend de `readNativeText` : **ne pas toucher au
  texte ni à son ordre**, les nouvelles données vivent à côté.

## Fichier(s) impacté(s)

- `src/lib/facturation/extract.ts`
- `src/lib/facturation/zonesMontants.ts`
- `src/lib/facturation/lignes.ts` (nouveau, pur)
- `src/lib/facturation/types.ts`
- tests : `zonesMontants.test.ts`, `lignes.test.ts`, `extract.test.ts`

## Travail à réaliser

1. Garder, par page, les **lignes** (texte, boîte, mots) : en natif depuis les
   fragments, en OCR depuis les lignes de Tesseract (plus regroupées par
   hauteur), avec la confiance des mots.
2. Recoller sans espace deux fragments très proches (≈ 0,15 × hauteur) :
   répare les PDF lettre par lettre.
3. `ZoneMontant.designation?: { texte, mots, boite, claire, raison? }`.
   Règle (D7) : les mots à gauche du montant sur sa ligne, plus au plus deux
   lignes juste au-dessus sans montant ni quantité. **Claire** seulement si :
   au moins 2 mots utiles (hors mots vides), aucune autre zone de montant sur
   la même ligne à gauche, pas d'ambiguïté de hauteur avec la ligne voisine,
   confiance OCR suffisante.
4. La clé `cleZone(page, rang)` ne doit pas bouger pour un même PDF (tri
   stable, testé).

## Phase de test /martin

- Factures générées : désignation exacte sur tableau simple, désignation sur
  2 lignes, colonne des prix éloignée, lettre par lettre, deux montants sur une
  ligne (quantité × prix = total) → seul le total, et désignation partagée.
- Faux blocs Tesseract (ligne penchée) : la désignation suit la ligne de
  Tesseract.
- Empreinte d'un PDF natif identique avant / après (test).

## Critère de validation

- Sur les factures générées : ≥ 95 % des désignations claires sont justes,
  aucune désignation fausse marquée claire (les cas pièges sont « douteux »).
- `npx tsc --noEmit`, `npx vitest run src/lib/facturation` verts.

## Contrôle /borg

- Empreintes (`hashDocument`) inchangées sur les PDF de test.
- Aucune régression des zones de montants existantes (`zonesMontants.test.ts`).
- Mémoire : taille des lignes gardées par page mesurée (≤ quelques centaines de
  ko pour 30 pages).

## Résultats (2026-12-09)

Fait : `lignes.ts` (pur : `preparerFragments`, `regrouperEnLignes`, `lignesDe`,
`fragmentsOcr` déplacée d'`extract.ts`), `ZoneMontant.designation`
(`zonesMontants.ts`), `PagePreview.lignes` (rempli par `extract.ts`),
`Fragment.ligne` / `confiance` / `interlettre`. `readNativeText` et l'ordre du
texte ne bougent pas.

Mesure (`test/banc/designations.test.ts`, factures générées lues par le VRAI
pdf.js, vérité = `LigneVerite` ; 25 factures par mise en page, 1 à 6 lignes) :

| Mise en page    | Lignes | Cliquables | Claires justes | Claires fausses | Douteuses | Autres montants dits clairs |
| --------------- | ------ | ---------- | -------------- | --------------- | --------- | --------------------------- |
| simple          | 77     | 77         | 77             | 0               | 0         | 0                           |
| deuxLignes      | 79     | 79         | 79             | 0               | 0         | 0                           |
| prixEloignes    | 95     | 95         | 95             | 0               | 0         | 0                           |
| lettreParLettre | 93     | 93         | 93             | 0               | 0         | 0                           |
| lettresEspacees | 93     | 93         | 93             | 0               | 0         | 0                           |
| desordre        | 98     | 98         | 98             | 0               | 0         | 0                           |
| scénarios banc  | 426    | 426        | 426            | 0               | 0         | 0                           |

« Autres montants » = prix unitaires, totaux, TVA : jamais clairs (PU : « un autre
montant est à sa droite » ; totaux : « moins de deux mots »). Le texte interlettré
passe de 0 à 100 % de montants cliquables. Le générateur n'a pas de ligne piège :
les cas douteux (quantité × PU ≠ total, lignes serrées, ligne penchée, confiance
OCR basse, un seul mot, en-tête de tableau, ligne lointaine ou à quantité au-dessus)
sont couverts par `zonesMontants.test.ts`, faux blocs Tesseract compris.

Empreintes : texte de 4 mises en page (dont interlettré et désordre) identique au
hash relevé avant l'étape. Zones des 5 mises en page non interlettrées : mêmes
montants, mêmes boîtes, même ordre qu'avant (donc même `cleZone`).

Mutations à la main, toutes vues : recollage retiré (5 tests rouges), remontée
retirée (3), produit quantité × PU toujours vrai (1), en-tête non filtré (1),
« H T » / « 2 3 » non recollés (1), lignes de Tesseract ignorées (3), confiance
ignorée (1), lignes serrées ignorées (1), montant à droite ignoré (4).

Mémoire : ≈ 470 octets (JSON) par ligne gardée, positions arrondies au centième
de point — 5 ko pour une page de 13 lignes, 11 ko pour 23 lignes ; une facture de
30 pages pleines (40 lignes) ≈ 560 ko.

Réserves :

- Une espace de mot que pdf.js fond DANS un fragment interlettré est perdue
  (« Facture n° … » en 11 pt gras → « Facturen°… ») ; les désignations en 9 pt
  sont bien découpées. Le texte entier d'une facture interlettrée (appris
  aujourd'hui) reste « O m b r e … » : hors périmètre, il touche l'empreinte.
- « Deux caractères isolés » (« H T », « 2 3 ») ne sont recollés qu'à côté d'un
  texte interlettré ; un PDF dont TOUT est en mots de deux lettres resterait espacé.
- Une désignation dans une colonne d'unités (« pcs ») garde ce mot.
- Ligne penchée de plus de 1,2 hauteur de texte : douteuse (seuil prudent, non
  mesuré sur de vrais scans).
