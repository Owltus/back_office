# Étape 6 — Validation globale

## Objectif

Vérifier que l'ensemble répond à la demande et n'a rien cassé.

## Dépend de

Étapes 1 à 5.

## Travail à réaliser

1. **Relecture adverse**, trois agents en parallèle qui n'ont pas écrit le code :
   moteur et mesure, base et confidentialité, écran et séance. Chaque défaut est
   reproduit avant d'être corrigé.
2. **Batterie** : `npx vitest run`, `npx tsc --noEmit`, `pnpm lint`,
   `pnpm build`, `pnpm db:reset` + `pnpm test:db`.
3. **Rejeu des factures réelles** de la copie locale, en mémoire : tableau avant et
   après, changements listés un par un. Rien de nominatif dans le dépôt. À faire
   AVANT le `db:reset`.
4. **Navigateur, en local** : déposer des factures fictives (inconnu, connu, site
   de réservation), tamponner, annuler, corriger.
5. Mettre à jour `CLAUDE.md` (section Facturation), la mémoire et l'index.

## Critère de validation

- Critères d'acceptation de l'index tenus.
- « Répond-il à la demande ? » : un fournisseur alimentaire inconnu ne reçoit plus
  la maintenance ; « vis » et « colle » comptent toujours.

## Contrôle /borg

- Retour arrière essayé ; `git status` propre ; aucun envoi.

## Ensuite, seulement sur demande de l'utilisateur

1. « push » : mise en ligne complète habituelle.
2. Accord séparé : « Reconstruire » en production pour effacer les noms de
   clients.
