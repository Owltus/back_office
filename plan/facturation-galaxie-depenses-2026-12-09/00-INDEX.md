# Plan — Facturation : la galaxie des dépenses

Date : 2026-12-09. Demande utilisateur : représenter « la quantité d'argent »
à la place des nuages de mots, « mettre davantage en avant les codes
comptables que les codes analytiques » (plusieurs codes analytiques peuvent
avoir le même compte), revoir le rendu qui « lag à mort » et qui est « trop
simple et vraiment dégueulasse », « peut-être une 3e dimension », et plus
tard une dimension temporelle (pas maintenant : la date de facture n'est pas
enregistrée, sujet mis de côté par l'utilisateur).

---

## Contexte (constats des trois explorations, lecture seule)

- **Ce qu'on dessine aujourd'hui** : ECharts (graphe, canvas), codes
  analytiques = soleils, fournisseurs = planètes, une « nébuleuse » de mots
  par code. Le poids est un COMPTE DE MOTS, jamais un montant. Le compte
  comptable n'y figure pas.
- **Pourquoi ça rame** (mesuré) : la mise en place (`buildGalaxy`) est
  quadratique et tourne sur le fil de l'écran : 136 ms pour 80 codes et 150
  fournisseurs, 2,7 s pour 400 / 800, relancée à chaque rafraîchissement des
  données ; chaque image de déplacement ou de zoom repeint toute la nébuleuse
  avec un flou plein écran ; chaque survol reconstruit toute la série ; un flou
  d'ombre par astre.
- **Données disponibles** : chaque facture tamponnée garde, par code
  analytique, son compte comptable (`comptes`) et son montant HT (`montants`,
  depuis le 08/12). Référentiel `facturation_ref_imputations` (code ↔ compte,
  plusieurs dans les deux sens) et `facturation_ref_comptes` (libellés). Base
  locale : 30 factures, 9 comptes, 20 911,50 € HT. Aucune vue d'agrégat : le
  total doit se calculer dans la base (règles « Lectures Supabase »).
- **Technologie** : `three` est déjà installé et chargé à la demande (effets
  d'artefact) : une 3D n'ajoute aucune dépendance. Pas de WebGL dans les
  tests : la logique doit être pure, le rendu chargé à part.
- **Piège de la 3D** : la perspective fausse la comparaison des tailles (un
  astre proche paraît plus gros), donc des montants.

---

## Décisions (posées à l'utilisateur, voir la conversation du 2026-12-09)

- D1 : comptes comptables = soleils, codes analytiques = planètes,
  fournisseurs = lunes (trois niveaux).
- D2 : 3D INCLINÉE (vraie scène 3D, inclinaison et zoom bornés pour que les
  tailles restent comparables), repli plat pour les postes faibles.
- D3 : les mots appris restent visibles dans le panneau de détail d'un code,
  dans une partie repliée.
- D4 : toutes les factures par défaut, sélecteur de période (ce mois, cette
  année, dates libres) sur la date du TAMPON, dite comme telle à l'écran.

Contrat de données entre l'étape 1 et les suivantes :

```ts
export interface LigneDepense {
  compte: string // '' = compte non choisi
  compteLibelle: string
  code: string
  codeLibelle: string
  section: string
  emetteur: string // clé ; '' = sans fournisseur
  emetteurNom: string
  totalHt: number // somme des montants connus
  factures: number // factures distinctes
  sansMontant: number // factures de ce triplet sans montant
}
// fetchDepenses(du: string | null, au: string | null): Promise<LigneDepense[]>
// facturationKeys.depenses(du, au)
```

---

## Phases

| #   | Fichier                                                  | Phase                                             | Dépend de | Priorité | Livrable                                        | Critique |
| --- | -------------------------------------------------------- | ------------------------------------------------- | --------- | -------- | ----------------------------------------------- | -------- |
| 1   | [1-donnees.md](./1-donnees.md)                           | Agrégat des dépenses dans la base                 | —         | P0       | fonction `facturation_depenses(du, au)` + pgTAP | ⚠        |
| 2   | [2-modele.md](./2-modele.md)                             | Modèle pur du système (rayons, orbites)           | 1         | P0       | `systemeDepenses.ts` + tests                    |          |
| 3   | [3-rendu.md](./3-rendu.md)                               | Rendu three.js, repli 2D, tableau accessible      | 2         | P0       | `GalaxieDepenses.render.tsx`                    |          |
| 4   | [4-page.md](./4-page.md)                                 | Page : panneau de détail, période, bouton         | 3         | P1       | route refaite                                   |          |
| 5   | [5-nettoyage-validation.md](./5-nettoyage-validation.md) | Retrait de l'ancienne galaxie, mesures, relecture | 4         | P0       | bilan                                           | ⚠        |

## Architecture cible

```text
facturation_depenses(du, au)  -- base : compte, code, fournisseur, total HT, nb factures, nb sans montant
        |
useQuery(['facturation','depenses', du, au])
        |
systemeDepenses(lignes, référentiel)  -- pur, O(n) : astres, rayons ∝ √montant, orbites fixes
        |
  ┌─────┴───────────────┐
three.js (lazy)      Canvas 2D (repli)      + tableau compte > code > fournisseur (vérité accessible)
```
