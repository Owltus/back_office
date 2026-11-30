# Étape 7 — Classeur, planning, facturation, galaxie

## Objectif

Le tableau de bord du Classeur ne charge pas le corps de tous les documents pour des compteurs. Le planning ne relit pas tout à chaque retour d'onglet. La facturation ne lit le journal complet que s'il est affiché.

## Contexte

Verdicts du rapport par page :

- `/classeur/$id` (tableau de bord) : à revoir. `fetchClasseurContent` charge tout le classeur, corps des documents compris, au montage, pour des compteurs et une recherche plein texte.
- `/classeur/$id/$chapitre` : à réduire. Lit les corps pour la liste.
- Détails (document, intercalaire, signature, suivi) : à réduire. `useChapterContent` charge tout le chapitre pour un seul élément, alors que `fetchItem` existe.
- `/planning` : à revoir. `auRetour.ts:24-55` relit toutes les lectures planning actives à chaque retour d'onglet (écart de 2 s), au lieu de la règle d'une relecture par minute.
- `/planning/fiche` : à réduire. `fetchAbsencesSalarie` lit toute la vie du salarié, sans borne de date, `staleTime 0`.
- `/facturation` : à revoir. Huit lectures non bornées au montage, dont le journal complet pour un test de présence de hash (`FacturationBoard.tsx:271`).
- `/facturation/galaxie` : à réduire. Charge les huit lectures, dont quatre inutiles.

## Fichier(s) impacté(s)

- `src/components/classeur/ClasseurDashboard.tsx`, `ChapterBoard.tsx`, `hooks/useDetailPage.ts`, `hooks/useClasseur.ts`
- `src/lib/classeur/service.ts` (`fetchClasseurContent`, `fetchItem`, nouvelle `fetchCompteurs`)
- `src/components/planning/hooks/auRetour.ts`, `auRetour.test.tsx`
- `src/components/planning/parametres/FicheSalarie.tsx`, `src/lib/planning/service.ts`
- `src/components/facturation/FacturationBoard.tsx`, `FacturationGalaxie.tsx`, `FacturationRevue.tsx`, `useFacturationModel.ts`
- `src/lib/facturation/cloudService.ts` (`fetchJournal`, nouvelle `fetchHashesConnus`)

## Travail à réaliser

### 1. Classeur : tableau de bord sans corps

Les compteurs et la liste des éléments se calculent avec des colonnes sans `content`. La recherche plein texte charge le contenu à l'ouverture du champ de recherche, pas au montage. Test : le comptage de `/classeur/$id` ne contient aucun `content`.

Décision à valider : la recherche ouvre-t-elle un chargement du contenu (un clic, un délai court) ? Recommandation : chargement à la première frappe, avec un état d'attente explicite.

### 2. Détails : un seul élément

Les pages de détail appellent `fetchItem(kind, id)` au lieu de `useChapterContent`. Le contenu du chapitre n'est pas nécessaire pour afficher un élément. Vérifier que la navigation entre éléments (précédent, suivant) n'a pas besoin du chapitre entier : si elle en a besoin, lire seulement les identifiants et les titres du chapitre.

### 3. Planning : retour d'onglet

Passer de `refetchQueries(planningKeys.all, active)` à une relecture seulement des données périmées (`staleTime` de 60 s, `refetchQueries` avec `stale: true`). Le référentiel n'est relu qu'après 60 s d'absence.

Décision à valider : la règle CLAUDE.md (une relecture par minute) s'applique-t-elle au planning ? Recommandation : oui. Conséquence : `auRetour.test.tsx` doit être mis à jour (il attend une relecture inconditionnelle).

### 4. Fiche salarié : borner les absences

`fetchAbsencesSalarie` filtre sur l'année affichée par le calendrier d'école. Le diff de sauvegarde (cité dans le rapport comme raison de garder tout l'historique) doit être vérifié : s'il compare des absences hors année, la borne casse la sauvegarde. Vérifier avant de toucher.

### 5. Facturation : journal par hash

`FacturationBoard` lit le journal complet pour un ensemble de hashes. Remplacer par `fetchHashesConnus()` : seule la colonne `hash`, en `in('hash', [...])` sur les fichiers déposés (ou une liste de hashes calculée en base, si le volume le justifie).

La liste par émetteur (`HistoriqueDialog`) reste sur `fetchJournal`, mais avec une limite et un filtre `eq issuer`.

Test : le comptage de `/facturation` ne contient plus de lecture du journal complet.

### 6. Facturation : lectures à la demande

Passer `lire` à chaque composant :

- `FacturationBoard` : galerie et revue seulement (les huit lectures actuelles sont nécessaires à l'écran principal, à vérifier) ;
- `FacturationGalaxie` : `['pool','issuers','issuerCodes','budgetLines']` ;
- `RevueDialog` : lectures utiles seulement.

### 7. Classeur : liste de documents

`fetchStatsClasseurs` : déjà une requête, pas de sous-requête par chapitre (le rapport de conformité le corrige). Pas de changement.

## Ordre d'exécution

1. Étape 6 (facturation lire) : petite, sans risque.
2. Étape 2 (détails classeur) : petite.
3. Étape 1 (tableau de bord classeur) : après validation de la recherche.
4. Étape 3 (planning retour) : après validation de la règle d'une minute.
5. Étape 4 (fiche salarié) : après vérification du diff.
6. Étape 5 (journal hash) : après test sur les fichiers déposés.

## Critère de validation

- Comptage de chaque page conforme au budget de l'étape 3.
- Le planning ne relit pas le référentiel à un retour d'onglet à moins de 60 s.
- Aucune lecture du journal de facturation au montage de `/facturation`.
- `pnpm exec vitest run src/components/classeur src/lib/classeur src/components/planning src/components/facturation src/lib/facturation` vert.

## Contrôle /borg

Critique pour la facturation : le journal sert à détecter les doublons au dépôt. Une régression ici laisse passer un fichier déjà appris. Test obligatoire : déposer deux fois le même fichier et vérifier qu'il est signalé.
