# Étape 4 — Dédoublonnage et rangement

## Objectif

Supprimer les copies entre application et fonctions Edge, harmoniser les noms restants, et ranger les scripts SQL.

## Fichier(s) impacté(s)

- `src/lib/businessDay.ts` et `supabase/functions/_shared/businessDay.ts`
- `src/lib/environnement.ts` et `supabase/functions/_shared/environnement.ts`
- `src/lib/repjour/format.ts` et `supabase/functions/_shared/repjour/format.ts` (identiques)
- `src/lib/shared/dates.ts` et `supabase/functions/_shared/repjour/dates.ts` (mêmes constantes)
- `supabase/*.sql` racine (148 fichiers) : scripts `verif_`, `diag_`, datés
- `supabase/functions/create-user`, `delete-user` : autorisation admin commune (`_shared/`)
- Renommages facultatifs (décision à valider) : `invoice` vers `facture`, `repjour` vers `report`

## Travail à réaliser

### 4.1 Copies protégées par test de non-dérive

Deno ne peut pas importer `src/`. Pas de suppression possible : ajouter un test qui compare les fichiers (constantes, fonctions exportées) et échoue en cas de divergence. Corriger d'abord la divergence de `businessDay` et d'`environnement` (à décider, car elles diffèrent déjà).

### 4.2 Autorisation admin commune

Extraire dans `_shared/` le code commun de `create-user` et `delete-user` (JWT, rôle admin, réponses). Les tests Deno existants doivent rester verts sans modification.

### 4.3 Rangement des scripts SQL

Déplacer les scripts `verif_*`, `diag_*` vers `supabase/snippets/`. Ne jamais déplacer ni rejouer un script daté `*_YYYY-MM-DD.sql` sans vérifier s'il est appliqué (ils sont l'historique). Décision à valider.

### 4.4 Renommages facultatifs

`invoice` vers `facture` (environ 170 occurrences), `repjour` vers `report` pour les fonctions Edge uniquement. Seulement si validés, car ils demandent une reprise de déploiement.

## Ordre d'exécution

1. 4.1 (test de non-dérive) avant toute modification.
2. 4.2 (autorisation commune), tests Deno verts.
3. 4.3 (rangement SQL), sans toucher aux scripts datés.
4. 4.4 seulement si validé.

## Critère de validation

- Test de non-dérive vert, et échec prouvé en cas de divergence.
- Tests Deno verts (étape 0 établie).
- Aucun script SQL appliqué n'est déplacé ni modifié.

## Changements de comportement

Aucun pour 4.1 et 4.2. 4.4 demande une reprise de déploiement des fonctions Edge, à valider séparément. Toute modification d'une fonction Edge passe par la livraison (`--worker-deploye` pour le Worker, déploiement des fonctions pour le reste).
