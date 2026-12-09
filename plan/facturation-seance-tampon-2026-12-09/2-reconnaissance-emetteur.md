# Étape 2 — Reconnaître l'émetteur plus souvent et sans erreur

## Objectif

Un fournisseur déjà connu est reconnu sur ses factures suivantes, qu'elles
soient natives ou scannées, et le SIREN de l'hôtel n'est jamais pris pour le
sien.

## Fichiers

- `src/lib/facturation/issuers.ts` (`matchIssuer`, `cleEmetteur`), `siret.ts`, `text.ts`
- `src/lib/facturation/test/banc/` (mesure)

## Travail

1. Mesure d'abord : ajouter au banc une mesure de reconnaissance de
   l'émetteur depuis le TEXTE (natif et bruité OCR), avec les pièges : SIREN
   de l'hôtel avant celui du fournisseur, nom sur deux lignes, tiret / « & »,
   SIREN mal lu, clé `siren:` sans SIREN lu.
2. H4 : un émetteur à clé `siren:` est aussi cherché par son nom affiché.
3. H6 : même normalisation des deux côtés, correspondance en mots entiers.
4. H5 / D5 : SIREN de l'hôtel exclu (déduit : vu chez au moins 3
   fournisseurs) ; parmi plusieurs SIREN, préférer celui d'un émetteur connu,
   puis celui proche du nom reconnu.
5. Garder les tests existants de `matchIssuer` / `extractSiren`.

## Critère de validation

- Taux de reconnaissance avant / après chiffré dans ce fichier ; aucun faux
  émetteur de plus.
- tsc, vitest facturation, banc.

## Contrôle /borg

Pas de faux positif (sous-chaîne courte, SIREN au hasard qui passe Luhn) ;
la clé apprise reste stable (pas de dédoublement d'un fournisseur).
