# Plan — Facturation : apprendre en séance, reconnaître l'émetteur, tampon mémorisé et dépoli

Date : 2026-12-09. Demande utilisateur : « dans les tampons, il n'y a plus le
côté flouté lorsque le PDF est généré, comme dans la présentation » ; « tu
étais censé sauvegarder l'emplacement du tampon en fonction de l'émetteur […]
si je le bouge, ça devient le nouvel emplacement » ; « si je dépose 15
factures et que je les travaille une par une, l'apprentissage réel ne se fait
qu'au rechargement de la page » ; « sur certains PDF tu trouves l'émetteur
rapidement, sur d'autres tu galères ».

> **EXÉCUTÉ le 2026-12-09, NON poussé.** Commits 27f2cc91 (séance), 4d1c9e5a
> (dépoli), 001facf6 (emplacement + reconnaissance), c256d38a (relecture
> adverse). Livraison : une migration d'ajout (`20261209140000`). Restent,
> connus : une fusion d'émetteurs garde l'emplacement de la cible même plus
> ancien ; un montant surligné sous le cartouche n'apparaît pas dans le flou ;
> une facture où l'on a déjà cliqué un montant ne reçoit plus le fournisseur
> appris en séance (re-détection arrêtée par `userEdited`). Non essayé au
> navigateur : pose d'office de l'emplacement et mise à jour en séance.

---

## Contexte (constats des quatre explorations, lecture seule)

1. **Flou du tampon** : jamais fait dans le PDF. L'écran pose un voile blanc à
   33 % + `backdrop-filter: blur` (`StampPreview.tsx` l.596-598) ; le PDF
   (`stamp.ts` l.243-263) ne pose que le voile à 33 % depuis le 19/07. Pas une
   régression : l'écart se voit maintenant. pdf-lib n'a pas de flou vectoriel.
2. **Emplacement par émetteur** : n'a JAMAIS existé (aucune table, aucun
   stockage, aucun commit). La position vit sur la facture en mémoire, défaut
   coin haut droit de la page 1.
3. **Apprentissage en séance** : les caches sont bien patchés au tampon et la
   re-détection se relance, MAIS :
   - H1 (central) : la re-détection ne met jamais à jour le champ Émetteur
     (`supplierName`), fixé une seule fois au dépôt. Une facture du même
     fournisseur déposée avant le premier tampon garde un émetteur vide
     jusqu'au rechargement : c'est le symptôme décrit.
   - H2 : les fichiers en file (2 lus à la fois) détectent avec le modèle
     capturé AU DÉPÔT ; une fois lus, ils ne sont re-détectés qu'au tampon
     suivant.
   - H3 : si les codes ne changent pas, la nouvelle détection (pourcentages)
     est jetée.
   - Le savoir d'un émetteur NOUVEAU n'est pas posé en cache au tampon.
4. **Reconnaissance de l'émetteur** : par SIREN lu, sinon par nom appris
   présent dans le texte ; aucune lecture du nom en tête de facture.
   - H4 : un émetteur appris sous `siren:<n>` n'est plus retrouvé par son
     nom (si l'OCR rate le SIREN, introuvable).
   - H5 : le SIREN pris est le PREMIER valide du texte ; rien n'exclut celui
     de l'hôtel (bloc client), qui peut être appris comme celui du
     fournisseur.
   - H6 : nom comparé sans la même normalisation (tiret, « & », retour à la
     ligne) ; sous-chaîne sans limite de mot.
   - Le banc donne l'émetteur au moteur : la reconnaissance n'est mesurée
     nulle part.

---

## Décisions de l'utilisateur (2026-12-09)

D1 vrai flou ; D2 en base, partagé ; D3 au tampon ; D5 SIREN de l'hôtel
déduit automatiquement (vu chez au moins 3 fournisseurs). D4 et D6 : réponses
par défaut ci-dessous.

## Angles (réponses par défaut proposées)

- **D1 — Flou dans le PDF.** (A, conseillé) vrai flou : la zone de la page
  sous le tampon est rendue par pdf.js, floutée, insérée en image sous le
  cartouche (fidèle à l'écran ; +30 à 200 ko par facture ; le texte dessous
  reste dans le PDF, invisible). (B) voile plus opaque (60-75 %), une ligne,
  dessous net. Repli de A sur B en cas d'échec.
- **D2 — Où mémoriser l'emplacement.** (A, conseillé) dans la base, une
  ligne par fournisseur, partagée entre postes et comptes (migration d'ajout).
  (B) sur le poste seulement.
- **D3 — Quand il est retenu.** (A, conseillé) au tampon : l'emplacement de
  la facture tamponnée devient celui du fournisseur. (B) à chaque lâcher du
  tampon (un essai abandonné apprendrait).
- **D4 — Page.** (A, conseillé) même numéro de page, borné au nombre de pages
  de la facture ; position et taille en proportion de la page.
- **D5 — SIREN de l'hôtel.** (A, conseillé) déduit tout seul : un SIREN lu
  sur les factures d'au moins 3 fournisseurs différents est celui de l'hôtel,
  jamais une clé d'émetteur. (B) saisi une fois dans les réglages.
- **D6 — Champ Émetteur mis à jour en séance.** (A, conseillé) seulement s'il
  est vide ou s'il venait de la détection ; jamais s'il a été saisi à la main.

---

## Phases

| #   | Fichier                                                        | Phase                                              | Dépend de | Priorité | Livrable                                | Critique |
| --- | -------------------------------------------------------------- | -------------------------------------------------- | --------- | -------- | --------------------------------------- | -------- |
| 1   | [1-apprentissage-en-seance.md](./1-apprentissage-en-seance.md) | Émetteur et détection à jour sans rechargement     | —         | P0       | H1, H2, H3, savoir d'un nouvel émetteur | ⚠        |
| 2   | [2-reconnaissance-emetteur.md](./2-reconnaissance-emetteur.md) | Reconnaître l'émetteur plus souvent et sans erreur | 1         | P0       | H4, H5, H6 + mesure                     | ⚠        |
| 3   | [3-emplacement-du-tampon.md](./3-emplacement-du-tampon.md)     | Emplacement du tampon par fournisseur              | 1         | P1       | table + lecture/écriture                | ⚠        |
| 4   | [4-tampon-depoli.md](./4-tampon-depoli.md)                     | Flou du tampon dans le PDF                         | —         | P1       | rendu fidèle à l'écran                  |          |
| 5   | [5-validation-globale.md](./5-validation-globale.md)           | Relecture adverse, tests, bilan                    | 1-4       | P0       | rapport                                 | ⚠        |

## Ordre d'exécution

1 → 2 (même zone de code), 3 et 4 en parallèle de 2, puis 5. Rien n'est
poussé sans « push ».

## Fichiers impactés (résumé)

| Couche | Modifiés                                                                                        | Nouveaux                                            |
| ------ | ----------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Écran  | `FacturationBoard.tsx`, `InvoicePanel.tsx`, `apprentissageCaches.ts`, `StampPreview.tsx`        | tests de composant                                  |
| Métier | `issuers.ts`, `siret.ts`, `text.ts`, `stamp.ts`, `stampLayout.ts`, `cloudService.ts`, `keys.ts` | `emplacementTampon.ts`, `depoli.ts`                 |
| Base   | —                                                                                               | migration `facturation_tampon_emplacements` + pgTAP |
| Banc   | `test/banc/*`                                                                                   | mesure de la reconnaissance de l'émetteur           |
