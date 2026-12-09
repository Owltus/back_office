# Étape 7 ⚠ — Reconstruire des nuages propres depuis le journal

## Objectif

Démarrer le nouveau moteur avec ce qui est sûr (D4) : les factures du journal
à UNE seule imputation donnent des nuages (émetteur × imputation) sans
mélange. Les factures à plusieurs imputations sans lignes ne sont pas
utilisées.

## Dépend de

Étapes 4 et 6.

## Fichier(s) impacté(s)

- migration d'ajout : fonction privée de reconstruction réservée à la gestion
  - relais
- `src/components/facturation/` : bouton dans la Revue (gestion seule), ou
  lancement unique après livraison (à décider)

## Travail à réaliser

1. Fonction idempotente : vide puis remplit `facturation_wordpool_emetteur`
   depuis le journal (factures à un code, et lignes claires des factures
   récentes).
2. Rien dans la migration n'écrit de données (la reconstruction est un geste,
   pas un `insert … select` livré).

## Phase de test /martin

- pgTAP : reconstruire deux fois = même état ; reconstruire puis apprendre une
  facture = apprendre puis reconstruire.

## Critère de validation

- Banc : moteur nouveau avec nuages reconstruits au moins aussi bon que
  l'ancien sur le journal rejoué.

## Contrôle /borg

- Garde « gestion » ; aucune donnée écrite par la migration.
