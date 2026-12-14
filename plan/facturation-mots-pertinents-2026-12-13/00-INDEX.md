# Plan — Facturation : ne garder que les mots qui parlent vraiment

Date : 2026-12-13. Demande utilisateur : « j'ai surreprésenté une imputation […]
quand je suis en train de traiter un émetteur que tu ne connais pas […] tu viens
me caler des trucs du genre maintenance » ; « trouver les mots qui soient les
plus pertinents en excluant les mots qui ne le sont pas » ; « un plan d'action
avec audit et mise en place correcte avec des phases de test ».

> **GO de l'utilisateur le 2026-12-13.** Réponses : D1 (A), D2 **(B)**, D3 (A).

## Résultat (2026-12-13, six étapes faites, rien en production)

| Mesure                                          | Avant | Après |
| ----------------------------------------------- | ----- | ----- |
| 34 factures réelles : exactes                   | 15    | 19    |
| Fournisseurs neufs : avec une imputation fausse | 14    | 4     |
| Fournisseurs neufs : fausse à 80 % ou plus      | 12    | 0     |
| Fournisseurs neufs : rien proposé               | 1     | 8     |
| Banc, 190 neufs : avec une imputation fausse    | 137   | 32    |
| Banc, 190 neufs : avec une juste                | 67    | 67    |

Vérifié : trois relectures adverses (leurs défauts prouvés sont corrigés), tests de
l'app et de la base à neuf, SQL et TypeScript égaux sur données aléatoires, essai au
navigateur en local. `pnpm lint` global n'aboutit pas (mémoire) : fichiers neufs
contrôlés à part.

Reste : « push » ; puis, sur accord séparé, « Reconstruire » en production, en
comptant d'abord les factures sans émetteur ou citant un site de réservation hors
des fiches reconnues.

---

## Contexte

Sur la copie locale (34 factures, 16 fournisseurs), `FMMATTECHo` est proposée à
14 des 15 nouveaux fournisseurs, à tort 13 fois, souvent à 90 %. Trois
corrections, acceptées sur le principe par l'utilisateur :

1. **Mots courants ignorés** : vus chez 3 fournisseurs ou plus ET dans plusieurs
   imputations.
2. **Une voix par fournisseur** pour juger un fournisseur inconnu.
3. **Noms de clients exclus** : ils viennent des réservations Expedia.

---

## Ce que l'audit a établi (quatre agents, lecture seule, puis mesure)

1. **Les mots courants se comptent dans le TEXTE ENTIER du journal (`deltas`),
   pas dans les mots appris.** Les mots légaux n'ont été appris que chez deux
   fournisseurs : comptés là, 8 mots seulement sont écartés et rien ne
   s'améliore. Comptés dans le texte, 121 le sont. C'est le point décisif.
2. **Vider les mots des lignes d'Expedia ferait PIRE** : sans ligne claire, la
   règle apprend toute la facture. Il faut garder la ligne `claire: true` avec
   `mots: {}`, et vider `deltas`.
3. **Ne pas remplacer les comptes existants par des voix** : la galaxie, la
   maturité et le contrôle des imputations les lisent, et un mot compté une fois
   y pèse zéro. Les voix se calculent à côté, à la lecture. Oublier, corriger et
   regrouper restent exacts sans rien changer à l'écriture.
4. **Un mot écarté doit l'être des deux côtés** : ni présent, ni absent. Sinon il
   pénalise à tort.
5. **Numérateurs et dénominateurs ensemble** : des voix divisées par des factures
   écraseraient les imputations d'un gros fournisseur.
6. **Reconnaître Expedia par le NOM de l'émetteur**, jamais par le texte : une
   autre facture peut citer « booking » ou « amex ».
7. **Le banc ne pouvait pas voir le défaut** : deux fournisseurs en tout, aucun
   inconnu sur une base mûre, et pas de facture lisible sans ligne claire.

### Mesure (34 factures réelles, en mémoire, sans regarder les suivantes)

| Variante                                   | Neufs, ordre réel (16) : justes / fausses / rien | Connus (18) : justes / fausses / rien |
| ------------------------------------------ | ------------------------------------------------ | ------------------------------------- |
| Aujourd'hui                                | 4 / 14 / 1                                       | 15 / 5 / 2                            |
| Mots courants comptés dans les mots appris | 4 / 14 / 1                                       | 15 / 5 / 2                            |
| Mots courants (texte), 2 fournisseurs      | 4 / 3 / 9                                        | 15 / 0 / 3                            |
| **Mots courants (texte), 3 fournisseurs**  | 4 / 4 / 8                                        | 15 / 2 / 3                            |
| Mots courants (texte), 4 fournisseurs      | 4 / 7 / 7                                        | 15 / 4 / 3                            |
| Une voix seule                             | 4 / 5 / 7                                        | non mesuré                            |
| **3 fournisseurs + une voix**              | 3 / 1 / 12                                       | 15 / 2 / 3                            |

« Juste » : au moins une bonne imputation ; « fausse » : au moins une mauvaise
(une facture peut être les deux). « Une voix » est approchée (une facture gardée
par fournisseur et imputation). La correction 3 n'est pas mesurée. « vis »,
« colle », « tournevis » et « joint » ne sont écartés dans aucune variante.

⚠ 34 factures, c'est peu, et ce sont celles du diagnostic : elles servent de
garde-fou, pas de preuve. La preuve viendra du banc de l'étape 1.

---

## Phases

| #   | Fichier                                                        | Phase                                    | Dépend de | Priorité | Effort | Livrable                                    | Critique |
| --- | -------------------------------------------------------------- | ---------------------------------------- | --------- | -------- | ------ | ------------------------------------------- | -------- |
| 1   | [1-banc-fournisseurs-neufs.md](./1-banc-fournisseurs-neufs.md) | Le banc voit le défaut                   | —         | P0       | 3 h    | Scénario générateur, constat chiffré        |          |
| 2   | [2-moteur.md](./2-moteur.md)                                   | Mots courants et voix dans le moteur     | 1         | P0       | 4 h    | Moteur pur, variantes mesurées              |          |
| 3   | [3-lecture-en-base.md](./3-lecture-en-base.md)                 | Mots courants et voix rendus par la base | 2         | P0       | 2 h    | Migration d'ajout, tests pgTAP              | ⚠        |
| 4   | [4-branchement-ecran.md](./4-branchement-ecran.md)             | L'écran s'en sert, séance comprise       | 2, 3      | P0       | 3 h    | Lecture, mise à jour au tampon, message     | ⚠        |
| 5   | [5-noms-de-clients.md](./5-noms-de-clients.md)                 | Ne plus apprendre ni garder ces noms     | 4         | P0       | 3 h    | Exclusion, effacement de l'existant (local) | ⚠        |
| 6   | [6-validation-globale.md](./6-validation-globale.md)           | Relecture adverse, batterie, navigateur  | 1 à 5     | P0       | 3 h    | Bilan chiffré, prêt pour la mise en ligne   | ⚠        |

## Ordre d'exécution

Séquentiel. Le moteur (2) passe avant la base (3) : on ne fige en SQL que la
variante que la mesure a retenue. Un commit par étape, aucun envoi.

## Architecture cible

```
 journal (deltas, émetteur, codes) ──► mots courants  (3 fournisseurs, 2 imputations)
 nuages par émetteur ────────────────► voix (code × mot = nombre de fournisseurs)
                     UNE fonction de lecture ──► cache écran ──► detectV2
 nuage global (comptes) : inchangé, lu par la galaxie, la maturité et le contrôle
```

Retour arrière : le moteur relit les comptes d'aujourd'hui, toujours à jour. Rien
de stocké à défaire (hors effacement des noms, définitif).

## Critères d'acceptation

- Banc « fournisseurs neufs », 10 graines qui n'ont pas servi au réglage :
  fausses divisées par 2 au moins, justes en baisse de 2 points au plus.
- Banc officiel (3 graines) : une facture exacte perdue au plus par graine, cas
  « 25 puis 1 » intact.
- Factures réelles, fournisseurs connus : aucune bonne imputation perdue, aucune
  fausse de plus.
- Un critère manqué : arrêt, et retour à l'utilisateur avec les chiffres.

## Angles à clarifier

Voir [D-decisions.md](./D-decisions.md) : trois questions pour l'utilisateur, les
autres ont une réponse par défaut.

## Hors de ce plan

- Les **refus** restent propres au fournisseur où ils sont faits. À revoir
  seulement si des fausses propositions persistent.
- Le seuil de 3 factures avant qu'un fournisseur restreigne ses imputations.
- Un fournisseur hors liste dont les lignes citeraient des clients.
- Les réglages de calibration (`REGLAGES_V2`) : mesurés à valeurs constantes.

## Fichiers impactés (résumé)

| Couche     | Modifiés                                                                                                                                            | Nouveaux                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Métier pur | `detectV2.ts`, `connaissance.ts`, `designations.ts`, `constants.ts`, `cloudService.ts`, `keys.ts`                                                   | `motsCourants.ts` et son test      |
| Écran      | `useFacturationModel.ts`, `apprentissageCaches.ts`, `useFacturationCuration.ts`, `FacturationBoard.tsx`, `InvoicePanel.tsx`, `FacturationRevue.tsx` | —                                  |
| Base       | `00_socle`, `02`, `verif_advisor.sql`                                                                                                               | 2 migrations d'ajout, 1 test pgTAP |
| Banc       | `rejouer.ts`, `mesures.ts`, `detectV2.banc.test.ts`                                                                                                 | `scenarioFournisseursNeufs.ts`     |

## Suite du même jour

[7-moteur-simplifie.md](./7-moteur-simplifie.md) : une règle en trois temps, ancien moteur retiré, fournisseur choisi à la main pris en compte.

[8-audit-sept-agents.md](./8-audit-sept-agents.md) : audit du 14/12, algorithmes et mots comparés, décisions à prendre.
