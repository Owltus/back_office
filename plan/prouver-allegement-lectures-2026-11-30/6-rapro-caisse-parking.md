# Étape 6 — Rapprochement, caisse, Parking

## Objectif

Le Rapprochement lit une plage au lieu d'un jour par requête. La caisse ne lit ni la table entière pour lister les années, ni toute l'année pour un mois. Le Parking reste borné.

## Contexte

Verdicts du rapport par page :

- `/rapro` : à réduire. Sept lectures de jour en parallèle, dans `RaproBoard.tsx:395-398`, au lieu d'une plage. `fetchRoomsRange` existe déjà.
- `/caisse/analytique` : à revoir. `fetchSheetYears` (caisse/service.ts:142) lit toute la table `caisse_sheets` pour lister les années, sans clé unique de tri. Déjà listé dans `connus.ts`.
- `/caisse/analytique/$y/$m` : à réduire. Lit toute l'année pour un mois.
- `/parking` : OK (fenêtre bornée). Une réserve : le clic « imprimer » lit quatre jours de PDJ avec leurs noms (ParkingBoard.tsx:860).
- `/parking/analytique` : OK (RPC `parking_annees_arrivees`).

Logs de référence : timeouts sur `daily_reports_occ` et `rapro_occupancy`, ce qui recoupe les lectures par jour du Rapprochement.

## Fichier(s) impacté(s)

- `src/components/rapro/RaproBoard.tsx` (roulement, lignes 395-398)
- `src/lib/rapro/service.ts` (`fetchRoomsRange`, `fetchDay`)
- `src/lib/caisse/service.ts` (`fetchSheetYears`, `fetchSheetsAnnee`)
- `src/components/caisse/CaisseAnalytiqueMoisBoard.tsx`
- `src/components/parking/ParkingBoard.tsx` (impression, ligne 860)
- Nouveau : `supabase/migrations/2026113014xxxx_caisse_annees.sql` (RPC `caisse_annees()`, sur le modèle de `parking_annees_arrivees`)

## Travail à réaliser

### 1. Rapprochement : roulement en une plage

Remplacer les sept `useQueries` par une seule lecture `fetchRoomsRange(J-6, J)`, puis répartir les lignes par jour côté client (`groupRowsByDay`, déjà écrit par l'audit). Le résultat par jour doit être identique : test d'équivalence entre les deux chemins sur le seed.

Test de comptage : `/rapro` part une seule lecture `rapro_rooms` au montage pour le roulement, au lieu de sept.

### 2. Caisse : années par RPC

Créer `caisse_annees()` (migration), `security invoker`, `search_path` vide, grant `authenticated`, sur le modèle de `parking_annees_arrivees`. Remplacer `fetchSheetYears` par un appel à la RPC.

Test pgTAP : la RPC renvoie les années distinctes de `caisse_sheets` (validées seulement, si c'est ce que l'écran affiche : vérifier avant).

### 3. Caisse analytique mois : lire le mois

Remplacer `fetchSheetsAnnee(année)` par `fetchSheetsMois(année, mois)` dans la vue mensuelle, avec une clé de cache propre au mois. Le total annuel reste sur la clé annuelle.

Décision à prendre : la clé partagée entre annuel et mensuel est un choix assumé (navigation instantanée). Le garder, ou le changer ? Recommandation : changer pour la vue mensuelle, car le coût est modéré et la requête est plus petite.

### 4. Parking : impression

Le clic « imprimer » lit les PDJ de quatre jours avec les noms. Les colonnes nominatives ne sont utiles qu'au rapprochement des chambres. Réduire à `room`, `status`, `service_date` (vérifier les colonnes réellement utilisées dans la fonction d'impression).

### 5. Vérifier les écritures du Rapprochement

`setRoom`, `setStatus`, `materializeCleaned`, `validateSheet` : contrôle 0 ligne. Le rapport de conformité n'a rien relevé ici, mais la vérification se fait à l'étape 8.

## Ordre d'exécution

1. Étape 1 (Rapprochement) : indépendante, petite.
2. Étape 4 (Parking) : petite.
3. Étape 2 (migration caisse années) : migration à tester à l'étape 4 du plan.
4. Étape 3 (caisse mois).

## Critère de validation

- Comptage de `/rapro` : une lecture de plage pour le roulement.
- Équivalence du roulement par jour, entre le chemin d'avant et celui d'après, sur le seed.
- `caisse_annees()` testée en pgTAP.
- `pnpm exec vitest run src/lib/rapro src/lib/caisse src/components/rapro src/components/caisse src/components/parking` vert.

## Contrôle /borg

Critique pour la caisse : une feuille validée est un document de contrôle. Le changement de lecture ne doit modifier aucune feuille, et les RPC ne doivent rien écrire.
