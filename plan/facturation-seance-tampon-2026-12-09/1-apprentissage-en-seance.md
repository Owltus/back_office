# Étape 1 — Émetteur et détection à jour sans rechargement

## Objectif

Après chaque tampon, toutes les factures ouvertes (lues ou encore en file) du
même fournisseur bénéficient de ce qui vient d'être appris : émetteur rempli,
imputations et pourcentages recalculés.

## Fichiers

- `src/components/facturation/FacturationBoard.tsx` (`processInvoice`, effet de re-détection, `addFiles`)
- `src/components/facturation/apprentissageCaches.ts`, `InvoicePanel.tsx` (`handleStamp`)

## Travail

1. Re-détection : mettre aussi à jour `supplierName` (et `siren` retenu)
   quand le champ est vide ou venait de la détection (D6 : marquer
   `emetteurSaisi` à la saisie manuelle) ; ne jamais toucher une facture
   tamponnée, apprise ou éditée.
2. Garder la nouvelle détection même si les codes ne changent pas
   (pourcentages, abstention).
3. Fichiers en file : lire le modèle COURANT au moment où la lecture finit
   (référence vivante, plus le modèle capturé au dépôt), et re-détecter une
   facture qui devient prête si le modèle a changé entre-temps.
4. Tampon d'un émetteur NOUVEAU : poser son savoir en cache (ou invalider sa
   clé) pour que la détection ne lise plus `undefined`.
5. Tests de composant (jsdom) : 2 factures du même fournisseur, la 1re
   tamponnée → la 2e reçoit l'émetteur et ses imputations sans rechargement ;
   facture finie après le tampon ; codes identiques, pourcentages mis à jour ;
   émetteur saisi à la main jamais écrasé.

## Critère de validation

- Les tests ci-dessus échouent sur le code actuel, passent après.
- `npx tsc --noEmit -p .`, `npx vitest run src/lib/facturation src/components/facturation`.

## Contrôle /borg

Aucune écriture de l'utilisateur écrasée ; pas de boucle de re-détection ;
pas de lecture réseau ajoutée en rafale (une lecture par émetteur).
