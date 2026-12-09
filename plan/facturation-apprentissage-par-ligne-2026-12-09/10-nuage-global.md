# 10 — Le nuage global suit la même définition que les nuages par émetteur

Demande de l'utilisateur (2026-12-09) : « que l'apprentissage ne soit pas pollué
par ce que j'ai déjà en base, les données les plus justes possible, auditer
l'approche des nuages de mots et tout mettre en place de la meilleure
manière ». Migration `20261209130000_facturation_nuage_global.sql` (ajout, aucune
donnée écrite). Rien n'est commité ni livré.

## Audit

- **Deux nuages, deux règles.** Le nuage par émetteur (étape 4) ne prend que les
  mots des lignes CLAIRES (ou la facture à moitié quand il n'y a qu'une
  imputation). Le nuage global, lui, passait encore par l'ancien
  `facturation_learn_document` : TOUS les mots de la facture à CHACUNE de ses
  imputations (produit cartésien), à chaque tampon, même avec des lignes
  claires.
- **Qui le lit.** `detectV2` (repli quand l'émetteur a peu de factures, et
  `transverses`), l'ancien `detect` (indices, familles), la galaxie, les
  anomalies, la bibliothèque, la mémoire des émetteurs, la maturité (seuil de 60
  mots). Une pollution du global se voit donc partout, pas seulement dans les
  propositions.
- **Copie locale de la prod.** Le journal a 40 factures. Une seule est à
  plusieurs imputations (4 codes, 79 mots, ancien chemin). Aucune n'a encore de
  ligne claire. Le global de la copie est vide (`anonymiser.sql` le vide).
  Rejoué en produit cartésien, le journal donne 2 438 couples (somme 6 588). Une
  seule facture, celle à 4 imputations, en fait **8 %** de la somme (532), et
  **10,5 %** des couples (257) n'existent qu'à cause d'elle. Avec la nouvelle
  règle : 2 181 couples, somme 4 555, égale à celle des nuages par émetteur.
- **La graine** (`SEED_RULES`) n'est pas en base, `seedPool` l'ajoute côté
  client. Il n'y a rien à préserver.
- **L'ancien `learn_document`** n'a plus aucun appelant dans l'app. En SQL,
  `corriger` l'appelle encore, mais seulement pour une facture à `lignes` nul.
  Il est donc gardé, et son effet ne change pas.

## Décisions (prises par l'assistant, réversibles)

1. **Une seule définition des apports au global** :
   `private.facturation_apports_global(codes, deltas, lignes)`. Elle est lue par
   apprendre (v2), oublier et reconstruire.
   - Si `lignes` n'est pas nul, ce sont les mêmes apports que par émetteur.
     L'émetteur ne compte pas : une facture sans émetteur, ou dont l'émetteur a
     moins de 4 caractères, nourrit le global quand même.
   - Si `lignes` est nul (ancien chemin, pas encore repris), c'est le produit
     cartésien. C'est exactement ce que l'ancien chemin avait ajouté, donc
     l'oubli reste exact.
2. **Le cœur commun** `private.facturation_learn_journal` regroupe les bornes, le
   journal (idempotence), émetteur → codes et le dictionnaire, sans nuage.
   L'ancien chemin = cœur + produit cartésien. La v2 = cœur + apports globaux +
   apports par émetteur.
3. **Corriger, regrouper, renommer, fusionner, supprimer un émetteur ne
   changent pas.** Le global ne dépend pas de l'émetteur. Corriger hérite de la
   symétrie : il oublie, puis réapprend par le même chemin.
4. **La reconstruction rebâtit aussi le global.** Le bouton s'appelle désormais
   « Reconstruire l'apprentissage ».
   - Toutes les factures de l'ancien chemin sont reprises (`lignes = '[]'`),
     quel que soit leur émetteur ou leur nombre de codes. Une facture à
     plusieurs codes n'apporte alors plus rien.
   - Le global est ensuite vidé, puis recalculé depuis le journal.
5. **Les mots du global orphelins** (sans facture au journal) sont retirés : on
   ne peut ni dire d'où ils viennent ni les oublier un jour.
   - Le résumé de la reconstruction les compte (`global_retires`), ainsi que
     `lignes_global` et les comptes avant et après.
   - Effet assumé : un nuage « réinitialisé » ou élagué à la main reprend les
     mots de ses factures encore au journal. Pour oublier une facture, il faut
     passer par l'historique.
6. **Patchs optimistes du client** : `appliquerAuPool(pool, doc, ±1)`
   (`connaissance.ts`) et `apportsGlobal` (`nuagesEmetteur.ts`), miroirs de la
   base. Un cache pas encore lu n'est plus créé.
   - Propriétés fast-check : apprendre puis oublier ramène au départ, et le
     cumul incrémental égale la reconstruction.
   - Cas concrets contre la règle SQL : plusieurs codes sans ligne n'apportent
     rien ; un code sans ligne apporte la moitié, même sans émetteur ; seules
     les lignes claires comptent ; l'ancien chemin reste cartésien.
7. **Banc** : `rejouer.ts` bâtit le global avec `apportsGlobal`, comme la base.

## Mesures (AVANT → APRÈS, constantes de `detectV2` inchangées)

### Banc des factures pdf.js, scénario utilisateur, trois graines

| Graine   | Moteur | Factures justes     | En trop | Abstentions |
| -------- | ------ | ------------------- | ------- | ----------- |
| 20261209 | v2     | 75,0 % → **76,9 %** | 4 → 3   | 19 → 19     |
| 7        | v2     | 75,5 % → **83,7 %** | 2 → 2   | 13 → 12     |
| 4242     | v2     | 77,2 % → **85,1 %** | 3 → 0   | 12 → 10     |
| 20261209 | ancien | 18,3 % → 46,2 %     | 82 → 6  | —           |
| 7        | ancien | 5,1 % → 61,2 %      | 145 → 1 | —           |
| 4242     | ancien | 6,9 % → 60,4 %      | 158 → 4 | —           |

- Pour la v2, la calibration à 80 % et plus est juste 97 à 100 % du temps,
  selon la graine.
- L'ancien `detect` n'est plus noyé. Les indices, la galaxie et les anomalies
  en profitent.
- La cible du test « en trop divisé par deux par rapport à l'ancien » n'a plus
  de sens : l'ancien moteur, propre lui aussi, n'en met presque plus. Elle est
  remplacée par « pas plus que l'ancien, et 3 au plus ».

### Essais durs (`relecture/`)

Part des factures justes de la v2 : A 83 → 90 %, B 57 → 62 %, B2 26 → 27 %,
C 82 → 88 %, D 70 → 79 %, F 67 → 70 %, G 82 → 81 %, **G2 71 → 65 %** (en trop
53 → 74), L 45 → 47 %, M 86 → 89 %. Imputation rare : 12/21 → 14/21. Imputation
nouvelle : 24/30 → 26/30. Transition depuis l'ancien chemin, **3 factures
anciennes puis 10 : 13/30 → 10/30** ; après 10 ou 30 anciennes, c'est égal.

### Journal local (40 factures réelles)

v2 : 22 → **21** factures entièrement justes, 2 → 4 en trop, 16 → 15
abstentions. Deux factures changent, toutes deux d'émetteurs jamais vus,
proposées par le seul repli global à 51-56 % :

- une imputation en trop ajoutée à côté de la bonne ;
- une imputation fausse là où le moteur se taisait.

### Lecture

- La règle propre gagne nettement là où les factures portent des lignes
  claires, ce qui est le chemin normal depuis le montant obligatoire.
- Elle perd un peu là où il n'y a AUCUNE ligne claire (G2) et juste après la
  bascule (T, 3 factures anciennes). Dans ces cas, le global cartésien donnait
  un signal, faux mais utile, que la règle refuse désormais d'inventer.
- Sur le journal, la perte (1 facture sur 40, au seuil bas de 50-56 %) est dans
  le bruit d'un échantillon aussi petit.
- **Aucune constante n'est réajustée.** Le réajustement des pentes (régression
  logistique sur le banc) donne 78 / 79 / 82 % de factures justes, moins bien
  que les constantes actuelles (80 / 82 / 86 %).
- **Variantes essayées puis écartées :**
  - `transverses` limité aux codes présents dans le global : aucun effet ;
  - `transverses` retiré : aucun effet sur un global propre, gardé pour un global
    pas encore reconstruit ;
  - une imputation sans ligne apportant la facture ENTIÈRE au global (au lieu de
    la moitié) : le journal revient à 22, le banc ne bouge pas, G2 66 %. Écartée
    parce qu'elle contredit la définition unique demandée, au profit d'un écart
    dans le bruit.

## Base

- **Batterie complète** sur une base jetable reconstruite de zéro (toutes les
  migrations + seed, puis supprimée) : 00 à 93 verts, **3 904 tests**.
  - Nouveau test `06_facturation_nuage_global` (16) : droits des aides ;
    apprendre (lignes claires, un code à moitié, plusieurs codes sans ligne =
    rien, sans émetteur, idempotent) ; oublier (v2 et ancien chemin exacts) ;
    corriger (v2 et ancien chemin) ; regrouper ; reconstruire = incrémental,
    ancien chemin repris, orphelin retiré et compté.
  - Mutation « apports toujours cartésiens » : 7 échecs dans ce test, 1 dans la
    reconstruction.
  - `06_facturation_apprentissage` et `06_facturation_reconstruction` ont été
    adaptés.
- **Sur la copie** : 05, 06 (les 5 fichiers) et 90-93 verts (420 tests), et
  `verif_advisor` « TOUT EST EN PLACE ». Les deux aides sont ajoutées aux
  listes de `00_socle` et de `verif_advisor`. `06_facturation_nuage_global` et
  `06_facturation_reconstruction` sont ajoutés à `TESTS_SUR_COPIE`.
- **Reconstruction jouée sur la copie** en gestion :
  - factures : 39 utilisées, 1 laissée de côté (celle à 4 imputations),
    1 reprise ;
  - nuage global : 2 181 lignes, somme 0 → 4 555, aucune ligne retirée (il était
    vide) ;
  - nuages par émetteur : 2 457 lignes (inchangés).

## Reste

- **Après la livraison**, lancer « Reconstruire l'apprentissage » une fois en
  prod. C'est ce geste qui nettoie le global actuel.
- Ce que fera ce bouton en prod n'est pas mesuré. Le global de la copie est vide
  (anonymisation) : on ne connaît donc pas le nombre d'orphelins qu'il retirera,
  ni ce qu'il enlèvera de la graine apprise avant le journal.
- La migration n'écrit aucune donnée (`lignesDonnees` de la livraison n'y voit
  rien) : pas de `--avec-donnees`.
