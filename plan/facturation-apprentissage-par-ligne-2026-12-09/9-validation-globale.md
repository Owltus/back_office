# Étape 9 ⚠ — Validation globale

## Objectif

Prouver, chiffres à l'appui, que le chantier répond à la demande, avant toute
livraison (« push » seulement sur demande).

## Dépend de

Toutes les étapes.

## Travail à réaliser

1. Banc complet : tableau avant / après (journal rejoué, factures générées,
   calibration, temps).
2. Relecture adverse (agents neufs, sans mes conclusions) : symétrie
   apprendre / oublier, idempotence, désignations fausses marquées claires,
   friction du flux.
3. `pnpm build`, `npx tsc --noEmit`, `pnpm test`, `pnpm db:reset` +
   `pnpm test:db`.
4. Bilan dans `00-INDEX.md` et mise à jour de `CLAUDE.md` (section
   Facturation).

## Critère de validation

- Le scénario de l'utilisateur (fournisseur à 6 imputations, 25 factures à 4,
  une à 1) passe sur les factures générées.
- Aucune régression mesurée sur le journal rejoué.

## Contrôle /borg

- Revue de toute la zone touchée ; aucune lecture non bornée ; aucune donnée
  écrite par une migration ; livraison sans `--supprimer`.

## Relectures et correctifs (2026-12-09)

Trois relectures adverses (agents neufs, sans les conclusions de l'étape 8) :
base, écran, moteur. Rien n'est commité.

### Base

Migration `20261209120000_facturation_gardes_emetteurs` (corps redéfinis,
aucune donnée écrite), test `06_facturation_garde` (37 tests, rouges avant
la migration, verts après) :

- `issuer_delete` met `issuer = null` au journal : un émetteur supprimé ne
  revient plus à la reconstruction, et oublier une vieille facture ne
  soustrait plus rien à un émetteur recréé (trou aussi refermé pour l'ancien
  modèle).
- `issuer_rename` / `issuer_merge` : cible de moins de 4 caractères refusée,
  source = cible refusée (elle effaçait tout).
- Bornes : 500 lignes, 2 000 mots par ligne et 10 000 en tout, mots de 64
  caractères au plus ; refus limités à 50 codes du référentiel,
  dédoublonnés ; deltas de l'ancien chemin bornés, comptes entiers (un
  compte fractionnaire faisait échouer l'oubli).
- Gardé tel quel (décision) : une correction qui n'est pas un remplacement
  un pour un perd montants et apprentissage des lignes ; règle écrite.
- Batterie complète 00 à 93 verte dans une base jetable depuis zéro (3 887
  tests) ; sur la copie locale, 05, 06 et 90-93 verts ; `verif_advisor` vert.
  `supabase db diff --local` : seul écart `pg_net`, présent sur la copie,
  absent des migrations, sans lien avec ce chantier.

### Écran — défauts et correctifs

| #   | Défaut trouvé                                                                                                                                                                       | Correctif                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Le pré-remplissage (D2) se rabattait sur `hints.amount`, le plus gros montant de la facture, souvent le TTC.                                                                        | `totalHtLu` ne lit plus que les zones dont la désignation dit HT (jamais TTC) ; sinon rien, l'utilisateur clique. Avoir : le total HT négatif de plus grande valeur absolue, signe gardé.                                                                                                                                                                                                                     |
| E2  | « Annuler l'apprentissage » soustrayait l'instantané du tampon même quand l'entrée avait été corrigée ou regroupée depuis l'historique (le serveur retire l'état corrigé).          | Patch symétrique seulement si la RPC dit avoir oublié (`forgetLearnedDoc` rend `true`) ET que l'entrée du journal en cache correspond encore à l'instantané (`instantaneAJour` : émetteur, codes) ; sinon `relireApresOubli` (nuages globaux et par émetteur, émetteurs, codes, mémoire, journal). La RPC actuelle est `void` : `null`, donc relecture à chaque fois tant que la base ne rend pas de booléen. |
| E3  | Le regroupement d'émetteurs ne relisait pas le savoir par émetteur.                                                                                                                 | `relireSavoirsEmetteurs()` (`[...clouds(), 'emetteur']`) après regrouper, interdire, lever l'interdiction, oublier un couple. Renommer, fusionner, supprimer un émetteur n'ont pas d'appelant dans l'écran.                                                                                                                                                                                                   |
| E4  | Clic puis déclic d'un montant laissait `montants[code] = ''` : le pré-remplissage ne revenait pas.                                                                                  | `basculerZone` retire la clé quand le dernier terme part. Une saisie vidée à la main reste `''`.                                                                                                                                                                                                                                                                                                              |
| E5  | Alt + clic sur un montant basculait la zone.                                                                                                                                        | Alt + clic sur un montant = correction de désignation sur la ligne de ce montant (même chemin qu'Alt + clic sur une ligne).                                                                                                                                                                                                                                                                                   |
| E6  | La re-détection touchait une facture tamponnée non apprise ; un tampon dont la RPC rendait `false` (déjà au journal) laissait la facture « non apprise », sans annulation possible. | Re-détection : factures `stamped` exclues. `false` : facture marquée apprise SANS instantané (`duplicate`, message existant du doublon), caches relus ; l'annulation oublie alors par le hash quoi que dise le journal en cache. L'ancien code ne faisait rien dans ce cas.                                                                                                                                   |
| E7  | Octet NUL littéral dans `useFacturationModel.ts` : git le voyait comme binaire.                                                                                                     | `join('\u0000')` (échappement).                                                                                                                                                                                                                                                                                                                                                                               |

### Moteur — défauts et correctifs

| #   | Défaut trouvé                                                                                                                                                                        | Correctif                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | « Habitude seule » : plusieurs imputations à égalité au-dessus de 80 % (émetteur toujours à 4 imputations), la première au hasard. 25 × 4 puis 1 sans ligne claire : `IMP-A` à 60 %. | Seulement si UNE imputation, et une seule, est à 80 % ou plus ; sinon rien. Même cas : rien proposé.                                                                                                                                                                   |
| M2  | Repli F5 (ancien moteur pour un émetteur de moins de 3 factures) : sur des fournisseurs neufs mêlés, juste 4 fois, faux 15 fois ; +1 facture sur le journal.                         | RETIRÉ : `detectV2` seul (`depuisV2`), `repliPermis`, `depuisRepli`, `detecterCombine`, `REPLI_*` supprimés ; `moteurCombine` du banc remplacé par `moteurEcran` (v2 passé par l'adaptateur de l'écran, vérifié identique à v2).                                       |
| M3  | `facturesCode` > `factures` : parts > 1, habitude NaN, pourcentage 0 en silence.                                                                                                     | Comptes négatifs = 0, une imputation n'a jamais plus de factures que son émetteur, parts bornées à ]0, 1[ avant tout logarithme. Même cas : proposée, % fini.                                                                                                          |
| M4  | Pente des refus trop raide : vue 2 fois, 1 refus → 47 %, plus proposée.                                                                                                              | `retraitRefus` : rien tant que refus ≤ confirmations, puis 4 × ln(1 + refus en trop). Vue 2 fois, 1 refus → 74 %, proposée ; 3 refus → 15 %.                                                                                                                           |
| M5  | `parts()` mélange occurrences (nuages) et factures (dénominateurs).                                                                                                                  | DOCUMENTÉ, pas changé : la présence 0/1 exigerait de compter autrement en base. Borner les occurrences au nombre de factures a été essayé : neutre au banc (+2 factures justes sur la graine 7, +1 en trop sur 20261209), +1 en trop sur le journal réel, donc écarté. |

### Chiffres APRÈS correctifs

Banc officiel (factures lues par pdf.js, `test/banc/detectV2.banc.test.ts`), v2 = écran :

| Graine   | Entièrement justes | En trop | Abstentions | Précision | Rappel | Propositions ≥ 80 % justes |
| -------- | ------------------ | ------- | ----------- | --------- | ------ | -------------------------- |
| 20261209 | 78 (75,0 %)        | 4       | 19          | 97,3 %    | 77,2 % | 127 / 129                  |
| 7        | 74 (75,5 %)        | 2       | 13          | 98,3 %    | 80,4 % | 105 / 106                  |
| 4242     | 78 (77,2 %)        | 3       | 12          | 97,8 %    | 84,6 % | 111 / 113                  |

Identiques à l'étape 6 (aucune régression ; l'ancien « Combiné » valait v2 ici).

Essais durs de la relecture (générateur hors dépôt, 3 graines × 80 factures,
émetteur à 6 imputations), v2 avant → après :

| Scénario                                                       | Justes    | En trop  | Abstentions | ≥ 80 % justes     |
| -------------------------------------------------------------- | --------- | -------- | ----------- | ----------------- |
| A. vocabulaires disjoints, lignes claires                      | 81 → 83 % | 8 → 10   | 23 → 17     | 274/276 → 286/288 |
| B. chevauchants (3 propres + 5 partagés)                       | 56 → 57 % | 18 → 25  | 42 → 38     | 234/243 → 252/262 |
| B2. très chevauchants (1 propre + 6 partagés)                  | 26 → 26 % | 73 → 106 | 74 → 60     | 155/188 → 175/234 |
| G2. aucune ligne claire (montants tapés)                       | 76 → 71 % | 33 → 53  | 14 → 11     | 323/335 → 335/354 |
| L. chevauchants + mots communs + OCR 10 % + apprentissage réel | 42 → 45 % | 37 → 53  | 62 → 43     | 147/164 → 183/203 |

La hausse des « en trop » en B, B2, G2, L vient de M4 : un refus ne retire plus
rien tant que les refus ne dépassent pas les confirmations, or ce sont les refus
qui corrigeaient une imputation proposée à tort de façon répétée. Variante essayée
(retrait 4 × ln(1 + ρ) × min(1, ρ), ρ = refus / (factures + 1)) : en trop B2 90,
G2 41, L 46, mais elle peut faire tomber une imputation à refus = confirmations,
donc contraire à la règle demandée ; gardée hors code, à trancher par
l'utilisateur.

Journal local (40 factures réelles, hors dépôt) :

|                    | Ancien      | Combiné (avant) | v2 = écran (après) |
| ------------------ | ----------- | --------------- | ------------------ |
| Entièrement justes | 22 (55,0 %) | 23 (57,5 %)     | 22 (55,0 %)        |
| En trop            | 30          | 2               | 2                  |
| Abstentions        | 1           | 15              | 16                 |
| Précision          | 45,5 %      | 92,0 %          | 91,7 %             |
| Calibration ≥ 90 % | 3/3         | —               | 21/22              |

La facture perdue est celle que le repli F5 devinait juste ; le même repli
devinait faux 15 fois sur des fournisseurs neufs mêlés.

25 factures à 4 imputations, puis une à une seule :

| Apprentissage                          | Avant                                    | Après                      |
| -------------------------------------- | ---------------------------------------- | -------------------------- |
| Lignes claires (banc officiel, pdf.js) | la seule bonne, 99 % (4/4)               | la seule bonne, 99 % (4/4) |
| Lignes claires (essais durs, 8 cas)    | 8/8                                      | 8/8                        |
| Apprentissage réel (8 cas)             | 8/8                                      | 8/8                        |
| Aucune ligne claire (8 cas)            | 2 justes, 6 × `IMP-A` à 60 % (devinette) | rien proposé 8 fois        |
| Chevauchants + réel (8 cas)            | 5 justes, 3 × `IMP-A` faux               | 4 justes, 4 × rien         |

Bords : comptes incohérents et négatifs, facture vide, denylist totale : 0
pourcentage hors [0, 1], 0 valeur non finie. Temps : ~10 ms par facture sur un
émetteur à 50 imputations et 3 000 couples mot × imputation.

### Ce que valent ces chiffres

- **75-77 % de factures entièrement justes est un plafond de laboratoire** :
  factures générées, vocabulaires DISJOINTS entre imputations, désignations
  claires, un seul fournisseur. C'est la mesure de la méthode, pas une promesse.
- Quand les vocabulaires se chevauchent, ça tombe vite : 57 % avec 3 mots
  propres sur 8 par imputation, **26 %** avec 1 mot propre sur 7 (et alors les
  propositions à 80 % et plus ne sont justes que 3 fois sur 4). Une imputation
  qui ne se distingue des autres par aucun mot ne peut pas être reconnue par les
  mots ; le moteur se tait plus souvent qu'il ne se trompe, mais il se trompe.
- Le journal réel (40 factures) reste à 55 % : 16 abstentions, des émetteurs
  vus 0 ou 1 fois avec une imputation que rien n'annonce. Rien proposé plutôt
  qu'une devinette est un CHOIX (M1, M2) : moins de bonnes réponses gratuites,
  presque plus de mauvaises.

> Suite : le nuage global suit désormais la même définition que les nuages par émetteur, voir `10-nuage-global.md`.
