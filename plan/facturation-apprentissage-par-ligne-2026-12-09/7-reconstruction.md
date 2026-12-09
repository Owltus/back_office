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

## Fait (2026-12-09)

- Migration d'ajout `20261209110000_facturation_reconstruire_emetteurs.sql`
  (aucune donnée écrite) : UNE définition des apports d'une facture,
  `private.facturation_apports_emetteur` et `private.facturation_refus_apports`,
  lue par `learn_document_v2`, `learned_docs_forget` (corps redéfinis sous le
  même nom, règle inchangée) et `private.facturation_reconstruire_emetteurs()`
  (+ relais invoker, garde gestion, verrou des trois tables). La reconstruction
  pose `lignes = '[]'` sur les factures de l'ancien chemin à UN code et à
  émetteur valide (forget les soustraira ensuite exactement), puis vide et
  recalcule nuages par émetteur et refus depuis toutes les factures à `lignes`
  non nul ; plusieurs codes sans lignes : ignorées. Résumé jsonb
  (`factures_utilisees`, `factures_ignorees`, `factures_reprises`,
  `lignes_nuages`, `lignes_refus`). Aides ajoutées aux listes de
  `verif_advisor` (n° 9) et `00_socle`.
- pgTAP `06_facturation_reconstruction` (17) : gardes (écriture, sans profil,
  anon), contenu, deux fois = une fois, reconstruire puis apprendre = apprendre
  puis reconstruire (lignes claires et un code sans ligne), reconstruire puis
  oublier = oublier puis reconstruire (reprise, v2, mélangée). Mutation « pas
  de reprise » attrapée.
- `cloudService.reconstruireEmetteurs()` ; bouton « Reconstruire l'apprentissage
  par fournisseur » en bas du Contrôle des imputations (gestion seule,
  confirmation, résumé inline, `log.warn`), invalide le journal et
  `['facturation','clouds','emetteur']`.
- Joué sur la copie locale : 39 factures utilisées (39 reprises), 1 ignorée,
  2 457 lignes de nuage pour 18 émetteurs, 0 refus.
