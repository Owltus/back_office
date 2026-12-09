# 11 — Départ à zéro de l'apprentissage (2026-12-09)

L'utilisateur vide tout l'apprentissage de la prod puis réimporte les factures
une à une par le nouveau parcours. Plus aucune donnée de l'ancien chemin.

## 1. Audit : ce qui n'existait que pour composer avec l'ancien

| Endroit                                                                                                                                         | Rôle                                                                                | Décision                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `detectV2.ts` `transverses`                                                                                                                     | coupait le repli global sur les mots d'en-tête rangés par le produit cartésien      | RETIRÉ (banc mesuré identique au caractère près sans lui, 6 graines + 14 scénarios durs)                                         |
| `cloudService.ts` `learnClouds`, `learnIssuer`, `learnIssuerCodes`, `learnInvoiceDocument`                                                      | anciens chemins d'écriture, aucun appelant                                          | RETIRÉS                                                                                                                          |
| `nuagesEmetteur.apportsGlobal` branche `lignes === null` (cartésien)                                                                            | miroir de `private.facturation_apports_global` pour les factures de l'ancien chemin | GARDÉE : miroir exact de la base, qui la garde (oubli exact d'une ligne ancienne). Sans objet après le vidage                    |
| `rejouer.ts` `ancienChemin`, tests `lignes: null`                                                                                               | prouvent la transition                                                              | GARDÉS (même raison)                                                                                                             |
| Base : `public.facturation_learn_document` (relais), `facturation_wordpool_learn`, `facturation_issuer_learn`, `facturation_issuer_codes_learn` | anciens chemins ; plus d'appelant dans l'app (encore cités par pgTAP 02, 06, 90)    | NON retirés (retrait = accord à part). `private.facturation_learn_document` reste : c'est le cœur appelé par `learn_document_v2` |
| `corriger` et `reconstruire_emetteurs` : cas `lignes is null`                                                                                   | rattrapage de l'ancien chemin                                                       | sans objet après le vidage, gardés                                                                                               |
| `detectV2.test.ts` : global construit en produit cartésien                                                                                      | supposait l'ancien global                                                           | réécrit avec les apports actuels (base repartie de zéro)                                                                         |

Aucune migration : rien de mesuré ne l'exige.

## 2. Mesures (harnais hors dépôt : vrais PDF générés lus par pdf.js, 6 graines × 120 factures, 14 scénarios durs × 3-6 graines, journal réel de 40 factures, « 25 × 4 puis 1 »)

Constat principal : le banc officiel suppose que toutes les lignes sont
cliquées. Dans le VRAI parcours, une facture à une imputation part sans clic
(total HT pré-rempli, D2) et n'apprend que son texte entier à moitié (en-tête,
adresse, conditions de paiement) : **70,0 % de factures justes, 100
imputations en trop**, contre 80,0 % et 9 avec ses lignes.

| Piste                                                                                                                                           | Résultat                                                                                                                                        | Décision                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) une imputation : texte entier en poids plein au lieu de moitié                                                                              | 70,0 → 70,5 %, en trop 100 → 94 ; journal 52,5 → 55 % ; L 47,1 → 46,3 %                                                                         | rejeté : gain marginal, l'auto-lecture fait mieux                                                                                                   |
| **(a') une imputation : apprendre ses lignes CLAIRES lues sur le PDF, sans clic, hors récapitulatifs (total, TVA, TTC, net à payer, acompte…)** | **70,0 → 80,0 %, en trop 100 → 9** (= parcours tout cliqué) ; durs et 25 × 4 + 1 inchangés ; graines 63/77/79/69/63/69 → 76/85/85/76/81/77      | **APPLIQUÉ** (`designations.ts`, `lignesLues`)                                                                                                      |
| (b) lignes douteuses : leurs mots appris (tous / quand aucune claire)                                                                           | aucun gain hors G (81,3 → 84,2 %) et L (+1,7) ; journal et banc identiques                                                                      | rejeté (pas de gain net)                                                                                                                            |
| (b') présence 0/1 au lieu des occurrences (lignes + une imputation)                                                                             | oracle 80,0 → 81,3 % mais en trop 9 → 12, B2 en trop 112 → 126, G2 −1,2 ; exige une migration avant le vidage                                   | rejeté                                                                                                                                              |
| (c) recalage Platt (`aPresents`, `aCouverture`, `constante`) sur le parcours réel, 3 graines d'apprentissage                                    | contrôle : scen 80,0 → 80,8 %, durs mêlés (B, D, G2, L mieux ; F, B2 pire ; ocr+reel 8/8 → 6/8), **journal réel 52,5 → 42,5 %, en trop 4 → 93** | rejeté (s'effondre sur les vraies factures)                                                                                                         |
| (d) base vide                                                                                                                                   | `possibles` venait du nuage global : base vide = règles livrées (`SEED_RULES`) mortes jusqu'à ce que leur code soit appris                      | **CORRIGÉ** : une règle livrée trouvée dans le texte rend son imputation possible (hors mur de l'émetteur) ; test « KPMG à base vide → FACOMPTooo » |
| (e) code mort                                                                                                                                   | voir §1                                                                                                                                         | appliqué côté client                                                                                                                                |

Base vide, à l'écran (lecture du code) : historique « Aucune facture apprise »,
revue « Rien d'appris pour cet émetteur », galaxie vide, gardés par `isPending`
(vrais à base vide) ; détection sans erreur et sans rien de proposé hors règle
livrée (testé) ; rien de pré-coché.

Banc officiel (`test/banc`) : 21 tests verts, nouveau test « une imputation,
parcours réel » : justes 66/71/80 → 79/82/86, en trop 21/16/12 → 4/2/0
(graines 20261209, 7, 4242).

## 3. Remise à zéro (vérifiée en local dans une transaction ANNULÉE)

Aucune clé étrangère entre ces tables ni vers elles, aucun trigger (ni
`log_delete`, ni journal) : `audit_log` inchangé (195 → 195), aucune écriture
annexe. `facturation_budget_lines` (55) et `facturation_ref_*` intacts.

```sql
begin;
delete from public.facturation_refus;
delete from public.facturation_wordpool_emetteur;
delete from public.facturation_wordpool;
delete from public.facturation_issuer_codes;
delete from public.facturation_issuer_denylist;
delete from public.facturation_issuers;
delete from public.facturation_learned_docs;
commit;
```

Ordre : LIVRER d'abord ce code (sans `transverses`, le moteur se trompe sur un
global encore cartésien), vider aussitôt, puis recharger l'onglet Facturation
(cache en mémoire seulement : `facturation` n'est jamais écrit sur disque).
`facturation_reconstruire_emetteurs` n'est plus à lancer. ⚠ La liste des
imputations interdites par émetteur (`issuer_denylist`) part aussi : 0 ligne en
copie locale, à vérifier en prod avant.
