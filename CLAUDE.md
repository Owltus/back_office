# Back Office — contexte projet

Application web interne de gestion opérationnelle hôtelière (OKKO Nantes).
Onglets : **RepJour** (reporting journalier, la seule feature aboutie),
Parking, PDJ, Affichage, Rapprochement/Caisse (à venir).

## Stack

- **TanStack Start** (SSR) + **TanStack Router** (routing par fichier) + TanStack Query
- **React 19**, TypeScript, **Tailwind CSS v4**, **shadcn/ui** (thème dark navy forcé sur `<html>`)
- **Supabase** (Auth + PostgreSQL + RLS + Storage)
- Recharts, papaparse. ⚠ html2canvas (1.4.1) n'est PLUS installé : elle ne
  lisait pas les couleurs `oklch` de Tailwind v4, ne pas la réintroduire.
  **html2canvas-pro** (fork MIT qui lit `oklch`), ajoutée le 2026-10-04 pour
  « Télécharger le PDF » du Classeur, a été RETIRÉE le 2026-10-08 avec cette
  fonction (décision utilisateur). (jspdf tire encore un chunk html2canvas
  facultatif à lui, jamais chargé par l'app.)

## Environnements — dev LOCAL, prod intouchable (depuis le 2026-10-13)

Plan `plan/environnement-dev-docker-2026-10-12/`. Deux applications ÉTANCHES ;
la prod se met à jour en UNE commande.

|         | Dev (poste)                                                                                                                                                                                                                   | Prod                              |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Base    | Supabase locale dans Docker (`pnpm db:start`) : API `127.0.0.1:54321`, Postgres `:54322`, Studio `:54323`, Mailpit `:54324`                                                                                                   | projet `ozpavwghrmmkrnmkxodg`     |
| App     | `pnpm dev` / `start.bat` → `localhost:3000`, bandeau ambre « DEV · base locale »                                                                                                                                              | Vercel, `backoffice.naostack.com` |
| Données | fictives (`pnpm db:reset`, seed généré par `supabase/seed/generer.ts`, comptes `*@exemple.test` / `DevLocal2026x`) OU copie de la prod (`start.bat` réponse O, ou `node scripts/copier-prod.mjs` ; noms de clients remplacés) | réelles                           |

`start.bat` = LE script de démarrage (2026-10-14, demande utilisateur : un
seul script) : Docker Desktop → base locale (réessais, fonctions relancées
après une coupure) → copie de la prod (O/N, OUI par défaut au bout de
10 s ; `copier-prod.mjs --confirme` ; un échec n'empêche pas de démarrer ;
seul un changement non commité sous `supabase/` l'empêche, depuis le
2026-12-17 : une image supprimée sous `design/` la bloquait sans bruit) →
`pnpm dev`. `copier-prod.bat` est supprimé ; `livrer.bat` reste À PART
(sens inverse, geste volontaire). ⚠ Le hook refuse que l'assistant lance
`start.bat` (il lit la prod, et son « oui » part tout seul) : l'assistant
démarre avec `pnpm db:start` puis `pnpm dev`.
| E-mails | Mailpit, par construction (`supabase/functions/_shared/environnement.ts`) | Resend |

- **Schéma** : la vérité est `supabase/migrations/` (baseline du 2026-10-13 =
  dump exact de la prod). Les ~150 `supabase/*.sql` à plat sont de
  l'HISTORIQUE, jamais rejoués. Un changement = une migration (`supabase
migration new`, ou essais dans Studio puis `supabase db diff --local -f
<nom>`), essayée en local (`pnpm db:reset`), livrée par `livrer.bat`.
  Discipline sans exception, même en urgence (décision utilisateur R4).
- **Livrer** = `livrer.bat`, lancé par l'UTILISATEUR, ou par l'assistant
  quand l'utilisateur demande « push » (protocole ci-dessous) : contrôles, dérive,
  résumé, `LIVRER`, puis base → fonctions → site → étiquette git `prod`.
  `--essai` s'arrête au résumé. Seuls code et schéma partent, JAMAIS de
  données. Une migration qui retire (`drop`, `rename`) exige `SUPPRIMER` :
  ajouter d'abord, retirer à la livraison suivante. Ne comptent PAS comme
  retrait (décision utilisateur du 2026-10-17, « pour que tout soit
  fluide ») : le corps d'un `create function`, une policy ou un trigger
  retiré puis recréé sous le même nom sur la même table, un `revoke` sur une
  fonction créée par la même migration, un fichier de test sous `cloudflare/`,
  une contrainte CHECK retirée puis recréée sous le même nom sur la même table
  (décision utilisateur du 2026-10-27, page Planning).
- **PROTOCOLE DE L'ASSISTANT (décision utilisateur du 2026-10-14, « je veux
  que ce soit solide »)** :
  1. **Toute demande de modifier la base** (« change la table X », « corrige
     les données », « ajoute une colonne », même formulée comme visant la
     prod) se fait D'ABORD en local : migration dans `supabase/migrations/`,
     jouée sur la base locale (`supabase migration up --local` ou
     `pnpm db:reset`), app et tests vérifiés, commit. Jamais de SQL écrit
     directement en prod. Une correction de DONNÉES réelles (pas de schéma)
     n'a pas de chemin par migration : la dire à l'utilisateur et passer par
     l'app, ou demander son accord explicite pour ce SQL précis.
  2. **« Push » = LIVRAISON COMPLÈTE**, jamais un `git push` seul (Vercel
     déploierait le code SANS le schéma ni les fonctions → app cassée). Sur
     demande explicite (« push », « pousse », « mets en ligne », « livre »),
     l'assistant lance lui-même DEUX commandes (méthode du 2026-10-15) :
     `PROD_CONFIRME=1 node scripts/livrer.mjs --essai` (contrôles, dérive,
     résumé, `Empreinte : xxxxxxxx` ; rien ne part), résumé à l'utilisateur,
     puis `PROD_CONFIRME=1 node scripts/livrer.mjs --confirme=<empreinte>`
     (base → fonctions → site → étiquette `prod`, sans clavier). Le script
     REFUSE lui-même ce qui exige l'utilisateur — empreinte changée,
     migration qui retire (`SUPPRIMER` au clavier seulement, `livrer.bat`),
     `config.toml` ou Worker modifiés, dérive, secret manquant, contrôle en
     échec — et sans clavier ni `--confirme` (plus de `printf | node`).
     Tout refus : s'arrêter et le dire. Les contrôles passés à l'essai ne
     sont pas rejoués (`~/.back-office/controles-ok`) ; sur une copie de la
     prod en local, `test:db` est sauté SAUF si une migration part (alors
     `pnpm db:reset`). Après : bilan. L'accord vaut pour CE push seulement.
     Hook git `.githooks/pre-push` (activé par `prepare`) : un envoi de
     main hors livraison est refusé, pour l'utilisateur aussi.
     **STRUCTURE oui, CONTENU jamais** (décision utilisateur du 2026-10-15) :
     seules les migrations partent ; les données de la base de dev
     (fictives, copiées ou saisies) restent sur le poste, et la prod garde
     les siennes. Garanties : la livraison et la copie de la prod refusent
     si la structure locale a changé SANS migration (`supabase db diff
--local`, schémas public/private/storage — une table changée dans
     Studio ne partirait pas, et la copie l'effacerait) → la capturer
     (`supabase db diff --local -f <nom>`) ; une migration qui écrit du
     contenu (`insert`/`update`/`delete`/`copy`) est signalée au résumé et
     ne part sans clavier qu'avec `--avec-donnees`, après accord explicite.
     **ASSOUPLI le 2026-10-31 (demande utilisateur : « plus souple, moins
     bloquant »)** : (a) une migration qui retire part aussi sans clavier
     avec `--supprimer` (accord explicite dans le chat après le résumé) ;
     (b) une prod modifiée hors livraison (dérive) n'arrête plus : l'écart
     est montré à l'essai, puis accepté par `--accepter-derive` (accord) ou
     ACCEPTER au clavier ; la référence est reprise après l'envoi ; (c) un
     fichier NON SUIVI hors de `supabase/` ne bloque plus
     (`lignesQuiBloquent`) ; un non suivi sous `supabase/` (migration,
     fonction) bloque toujours, il partirait ; (d) sur une copie de la prod
     en local, une migration qui part ne demande plus `pnpm db:reset` : les
     tests pgTAP qui tournent sur une copie (`TESTS_SUR_COPIE` : planning,
     audits) sont joués. **ASSOUPLI le 2026-11-17 (accord explicite de
     l'utilisateur : « je te donne tout droit et tout accord »)** : un
     `config.toml` modifié part sans clavier avec `--reglages-reportes`
     (réglages déjà reportés dans le dashboard), un Worker modifié avec
     `--worker-deploye` (déjà déployé et vérifié) ; chacun seulement après
     accord dans le chat, comme `--supprimer`.
  3. **Commit = `pnpm commit <fichier-message> [fichiers…]`** : message
     écrit avec Write dans le scratchpad (sujet Conventional Commits, ligne
     vide, corps, puis Co-Authored-By et Claude-Session — exigés quand
     `CLAUDECODE` est posé) ; le script indexe, formate (prettier), lance
     `tsc` si un fichier typé ou un script change et `vitest related` sur
     les fichiers touchés, puis commite. Jamais de `git commit -m` avec un
     long message (le garde lit la ligne). Sans demande de push : jamais
     d'envoi. Batterie complète (build, pgTAP) : une fois, à la livraison.
- **Garde de l'assistant** : poste DÉLIÉ ; hook `scripts/garde-prod.mjs`
  (PreToolUse Bash/PowerShell, `.claude/settings.local.json`) qui refuse toute
  commande visant la prod (ref, `--linked`, `--project-ref`, `--db-url`
  distant, `link`, `db push`, `functions deploy`, `secrets set`, `wrangler
deploy`, `vercel`, `git push`, lancement de `livrer`/`copier-prod`) sans
  `PROD_CONFIRME=1`, posé UNIQUEMENT sur demande explicite de l'utilisateur
  dans le chat. Il refuse aussi une commande qui ne fait que CITER ces mots
  (heredoc, message de commit) : écrire ces fichiers avec Write/Edit.
- **Navigateur de l'assistant** : essais et écritures UNIQUEMENT sur
  `localhost:3000` ; `backoffice.naostack.com` en lecture seule, sur demande
  (le hook ne voit pas les clics ; le classeur n° 24 a été créé en prod par
  ce chemin le 2026-10-03).
- **Étanchéité du navigateur** : `lib/environnement.ts` ; `pnpm dev` refuse
  de démarrer vers une base non locale ; les sessions `sb-<ref>-auth-token`
  d'une autre base sont effacées au démarrage ; le cache persisté est marqué
  `<base>:<compte>`.
- **L'assistant teste les écritures EN LOCAL, toujours** (plus de « l'utilisateur
  teste en prod à sa place »).

## Backend Supabase — DÉDIÉ à cette app (prod live)

Le projet Supabase est désormais **dédié à cette application** : il n'est **plus
partagé** avec `repjour-okko-nantes` (le partage a pris fin). L'ancien principe
« tout en LECTURE SEULE parce qu'une autre app en dépend » **ne s'applique plus**.

Mais c'est **toujours une base de PRODUCTION avec de vrais utilisateurs** (l'app
tourne dessus) : la prudence reste de mise.

- **Écritures et migrations désormais légitimes** sur les tables de l'app
  (`profiles`, `daily_reports`, `forecast_days`, `budget`, `email_recipients`,
  `hotel_config`, `audit_log`, `facturation_*`, `rapro_*`, `caisse_*`, `pms_*`…).
- **Opérations destructrices = confirmation explicite à chaque fois** : `DROP`,
  `TRUNCATE`, `DELETE`/`UPDATE` de masse (sans `WHERE` ciblé), suppression de
  colonnes, réécriture de données. Ne jamais les lancer par réflexe.
- **Exécution du SQL (révisé le 2026-10-13)** : l'assistant travaille sur la
  base LOCALE (`supabase db query --local`, skill `bob-assistant-supabase`).
  La prod ne reçoit plus de SQL « à la main » : migration dans
  `supabase/migrations/`, livrée par `livrer.bat`. Lecture d'enquête en prod
  (panne, mesure) : seulement sur demande explicite, `PROD_CONFIRME=1`,
  liaison temporaire puis `supabase unlink`. La règle destructif =
  confirmation explicite reste entière.
- Les écritures via l'app (RPC `SECURITY DEFINER` à garde de rôle + RLS) restent
  le canal normal pour les features.

## Clés Supabase (`.env`, jamais committé, gitignoré)

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` : **publiques** (embarquées dans le
  bundle navigateur, protégées par les RLS).
- `SUPABASE_SERVICE_ROLE_KEY` : **SECRÈTE**, contourne toute la RLS (accès total).
  - **Jamais** de préfixe `VITE_` (sinon fuite dans le bundle = faille critique).
  - **Jamais** committée, **jamais** en code client. (Ces deux règles restent
    absolues, indépendamment de la fin du partage.)
  - Usage : inspection / maintenance en local, ou fonction serveur (Edge Function).
    Pour supprimer un `auth.users` (suppression totale d'un compte) → Edge Function
    serveur, jamais le client.

## Authentification (applicative, globale)

- `AuthProvider` monté à la racine (`src/routes/__root.tsx`) + garde globale
  `src/components/auth/AppAuthGate.tsx` : toute page exige une session, sinon
  redirection vers `/login`. Auth 100 % client (localStorage) → l'app est de fait
  rendue côté client (spinner puis contenu ; le SSR ne rend que le spinner).
- Rôles : `utilisateur` (lecture), `super_utilisateur` (+ import), `admin`
  (+ gestion, comptes). Gating par rôle via `components/repjour/ProtectedRoute.tsx`.
  **La sécurité réelle des données = RLS Supabase** ; la garde UI est ergonomique.
- Menu utilisateur (dans la Navbar) : Profil (`/profil`), Gestion budgétaire
  (`/gestion`), Gestion des comptes (`/comptes`, admin), Déconnexion.
- **Ordre des pages et page d'accueil PAR COMPTE (2026-09-09)** : colonne
  `profiles.page_order text[]` nullable (`supabase/nav_page_order_2026-09-09.sql`).
  La TÊTE de cet ordre est la page d'accueil du compte — c'est vers elle que `/`,
  les deux redirections de `/login` et le logo pointent (plus aucun `/repjour` en
  dur). `null` = aucune préférence → ordre du registre `PAGES`, dont l'ordre
  n'est donc plus qu'un REPLI. Autorité unique de l'ordre affiché :
  `orderedPages` / `homePage` (`lib/permissions/navigation.ts`), qui filtrent sur
  les droits puis COMPLÈTENT avec les pages accordées absentes de la préférence —
  une préférence partielle ou périmée ne masque jamais une page, et rien n'est à
  réécrire quand un droit change. Aucun repli ne relit la préférence brute :
  c'est ce qui interdit la boucle de redirection. Réglage ouvert à l'admin
  (`/comptes`, tout compte) ET à chacun sur le sien (`/profil`), via un `update`
  direct — aucune RPC, aucune policy modifiée (`Users update own profile` ne fige
  que `role` et `email` ; `Admin manages profiles` couvre l'écriture croisée).
  `get_my_access()` est INCHANGÉE : son `to_jsonb(p)` remonte la colonne seul.
  Le `beforeLoad` de `/` lit le cache local (`lib/auth/cache.ts`,
  `lib/auth/homeTarget.ts`) : aucune lecture réseau ajoutée au démarrage — ce qui
  n'est possible que parce que l'app est une SPA (`spa: { enabled: true }`,
  rewrite Vercel vers `_shell.html`, aucune page prérendue). ⚠ Une nouvelle page
  doit désormais être déclarée à TROIS endroits : le CHECK de
  `user_page_permissions`, celui de `profiles.page_order`, et `pages.ts`.
  Précédent à suivre : **page `classeur` (2026-09-25)**, ajoutée VIDE le matin (remplie le jour même, voir la section Classeur) —
  `pages.ts` + `routes/classeur.tsx` + `routes/classeur/index.tsx`
  (`PageGuard page="classeur"`) + `components/classeur/ClasseurBoard.tsx`,
  script `supabase/page_classeur_2026-09-25.sql` (les deux CHECK, borne
  `page_order` à 9), tests recopiés à la main (`registres.test.ts`,
  `navigation*.test.ts`, `authorization.property.test.ts`). Pas de squelette
  dédié tant qu'elle n'a pas de forme. Quand elle aura des tables : policies
  sur `private.get_page_level('classeur')`, RPC privilégiées dans `private`.
  **Page `planning` (2026-10-27, demande utilisateur : « prépare les choses,
  une page vide »)**, même geste : `pages.ts` (icône `CalendarDays`),
  `routes/planning.tsx` (`PageGuard page="planning"`),
  `components/planning/PlanningBoard.tsx` (vide), migration
  `20261027100000_page_planning.sql` (les deux CHECK, borne `page_order` à
  10), seed `generer.ts`, tests `registres` / `navigation` à 10 pages.
  Squelette = repli `board`. Pas encore de table.
- **Expiration par inactivité (2026-09-06)** : 24 h sans ouvrir l'app →
  déconnexion, appliquée par l'app (`lib/auth/inactivity.ts`, horodatage
  `bo.auth.lastActive.v1`, contrôle au démarrage et à chaque retour d'onglet
  dans `AuthContext`). GoTrue Free ne borne pas les sessions ; révocation
  serveur = `delete from auth.sessions` (fait le 2026-09-06, 17 sessions).
- **Passe red team 2026-09-06** (mémoire `securite-blindage-2026-09-06`) :
  anon sans aucun privilège sur `public`, TRUNCATE retiré à authenticated,
  audit_log append-only + journal des droits/comptes (`private.log_row_change`),
  `daily_reports.imported_by` estampillé, SSL imposé sur Postgres (⚠ toute
  commande `ssl-enforcement`/`postgres-config` REDÉMARRE la base ~1 min),
  Edge Function orpheline `smart-handler` supprimée, Edge Functions
  redéployées avec versions épinglées et sans repli service_role, Worker
  Cloudflare à domaine exact + SPF/DKIM/DMARC (`ALLOWED_SENDER_DOMAINS`,
  `REQUIRE_SENDER_AUTH`, à redéployer par l'utilisateur), pdf.js ≥ 6.2.108,
  bornes de taille sur tous les imports (`lib/shared/files.ts`), filet
  d'erreur global (`shared/RouteError.tsx`). Dashboard vérifié : mot de passe
  12 + complexité, aucune URL de redirection, MFA refusée par l'utilisateur.
  CSP `script-src` sans `'unsafe-inline'` : essayée par meta d'empreintes,
  incompatible avec l'hydratation du shell TanStack → NE PAS retenter sans
  preview Vercel ; `'unsafe-inline'` reste.

## Architecture / conventions

- **Métier pur** (sans React ni Tailwind) → `src/lib/<domaine>/`
  (`lib/repjour/{calc,parse,services,import,constants,format,...}`).
- Composants d'une feature → `src/components/<feature>/` ; auth →
  `src/components/auth/` ; réutilisables transverses → `src/components/shared/` ;
  primitives shadcn (vendored, **jamais retouchées à la main**) → `src/components/ui/`.
- Intégrations tierces → `src/lib/` (`supabase.ts`, `query.ts`). Styles par feature
  → `src/styles/<feature>.css` (préfixe `.<feature>-*`), chaînés par `@import`
  depuis `src/styles.css`.
- **Named exports uniquement** (jamais `export default`), alias `#/` **avec
  extension explicite** (`.ts` / `.tsx`), simple quotes, pas de point-virgule final.
- `/repjour` est en **`ssr: false`** (recharts/html2canvas client-only).
  `/` redirige vers `/repjour` (pas de page Dashboard pour l'instant).

## Conventions de code

- Journal : `log.error('scope', …)` / `log.warn('scope', …)` de `src/lib/log.ts`, jamais `console.*` ; exemple : `src/components/parking/ParkingBoard.tsx` (`log.error('parking', err)`).
- Message d'erreur affichable : `messageErreur(err, action, regle)` de `src/lib/errors.ts`, jamais le message brut de la base ; exemple de règle de domaine : `src/lib/planning/erreurs.ts`.
- Clés TanStack Query : une factory `xKeys` par module, premier élément = nom du module ; exemple : `src/lib/caisse/keys.ts` (`caisseKeys`).
- Métier pur dans `src/lib/<domaine>/` (sans React ni Tailwind), rendu dans `src/components/<feature>/` ; exemple : `src/lib/repjour/calc/kpi.ts`.
- Validation d'un e-mail : `emailValide(value)` de `src/lib/shared/email.ts` (rend l'adresse sans espaces en bordure, ou `null`) ; exemple : `src/lib/repjour/services/recipients.ts`.

## Lectures Supabase (règles, 2026-11-30)

Une page charge seulement ce qu'elle affiche. Ces règles s'appliquent à toute
nouvelle lecture ; le test `src/lib/lectures/garde.test.ts` les fait respecter.

- **Une période, jamais l'historique.** Une lecture a un filtre (`eq`, `gte`/`lte`,
  `in`) ou une limite (`limit`). Une pagination `range` seule ne borne rien : elle
  parcourt toute la table.
- **Un total se calcule dans la base** (vue ou fonction `security invoker`), et
  seul le résultat voyage. Pas de téléchargement de milliers de lignes pour un
  chiffre.
- **Pas de `select('*')`** : lister les colonnes utiles.
- **Une plage, pas une boucle.** Une requête pour sept jours, pas sept requêtes.
- **Une pagination se trie** (`order` sur une clé unique), sinon une page peut
  répéter ou sauter des lignes.
- **Après une écriture, mettre à jour la ligne localement** (ou relire seulement
  la ligne renvoyée), au lieu d'invalider tout le cache de la page.
- **Pas de relecture au simple retour sur l'onglet** sauf donnée réellement
  périmée, et au plus une fois par minute.
- **Le test `garde.test.ts` échoue** sur une lecture nouvelle non bornée. Les cas
  existants sont listés dans `src/lib/lectures/connus.ts` : chaque correction en
  retire une ligne (le test l'exige).

## Performance / chargement (bonnes pratiques)

Le temps de chargement perçu vient surtout de l'auth cliente + du mode SPA. Règles :

- **Auth non bloquante** : la garde ne bloque QUE sur la session (`getSession`,
  lecture `localStorage`, quasi instantanée), jamais sur un aller-retour réseau.
  Le profil/rôle se charge EN ARRIÈRE-PLAN, avec cache `localStorage` + un signal
  `profileLoading` distinct (voir `components/auth/AuthContext.tsx`). Ne JAMAIS
  remettre un `await fetchProfile` bloquant avant de lever `loading`.
- **Cache de données = TanStack Query** : toute nouvelle lecture Supabase passe par
  `useQuery` (jamais `useEffect` + `useState` + fetch manuel). Réglages par défaut
  dans `lib/query.ts` (`staleTime` 60 s, `gcTime` 5 min, `refetchOnWindowFocus:false`,
  `retry:1`). `queryKey` en tableau versionné `['<feature>', '<vue>', ...params]`.
  Le router précharge au survol (`defaultPreload:'intent'` + `defaultPreloadStaleTime`
  60 s dans `router.tsx`).
- **Realtime + cache, pas realtime SEUL** : `DashboardBoard` et `ParkingBoard`
  ont un abonnement `postgres_changes`. Le temps réel garantit la FRAÎCHEUR tant
  que la page est montée, mais pas la latence AU MONTAGE : sans cache, chaque
  visite repayait tout le réseau (c'était la première cause de lenteur perçue).
  Les deux passent donc par `useQuery` :
  - `DashboardBoard` : **UNE** lecture depuis le 2026-09-23
    (`public.repjour_dashboard(date)`), qui en remplace huit — 13,8 ms de SQL,
    17 ko. Il n'a PAS d'abonnement Realtime : refetch au retour d'onglet.
  - `ParkingBoard` : seul le chargement INITIAL est mis en cache (lignes brutes,
    `staleTime: 0` → stale-while-revalidate au retour). Le canal continue de
    patcher l'état LOCAL ligne à ligne : dériver l'affichage du cache effacerait
    les mises à jour optimistes encore en vol (drag, copie).
    **Veille (2026-12-15)** : le canal n'existe que tant que la page est
    UTILISÉE (`useAttention` : onglet affiché + geste depuis moins de 5 min).
    Sinon, plus de canal (donc plus de sondage `realtime.list_changes`) et,
    onglet affiché, une relecture complète toutes les 30 s ; onglet caché :
    rien ; au premier geste, canal rétabli + rattrapage. Durées dans
    `lib/parking/attention.ts`. Optimisation de charge, PAS un remède aux
    gels de l'instance (le sondage pèse ~1 % du processeur).
- **Lazy-load des grosses libs client-only** : `html2canvas` (et tout poids lourd
  non nécessaire au premier rendu) est chargé par `import()` DYNAMIQUE au moment de
  l'usage, jamais en import statique de haut de module (voir `lib/repjour/email.ts`).
  Le découpage par route est déjà automatique (TanStack Router).
- **Polices : jamais d'`@import url(…)` dans le CSS.** Un `@import` ne se
  parallélise pas — le navigateur doit recevoir la feuille, y découvrir la ligne,
  puis ouvrir une connexion tierce, texte invisible pendant ce temps. Inter est
  chargée par `<link>` + `preconnect` dans `routes/__root.tsx` ; Poppins, qui ne
  sert qu'à l'affiche A3, uniquement par `routes/affichage.tsx`.
- **Chargement perçu** : préférer un squelette (`components/repjour/BoardSkeleton.tsx`,
  primitive `ui/skeleton`) à un spinner plein écran pour les états de chargement.
- **Résilience backend (panne du 2026-09-05, plan `perf-resilience-2026-09-05`)** :
  toute requête Supabase passe par le `global.fetch` de `lib/supabase.ts`
  (timeout 20 s) qui alimente le disjoncteur pur `lib/backendHealth.ts`
  (`up`/`down`, backoff exponentiel avec jitter 1 s → 30 s, `shouldSkip()`,
  `createSingleFlight`). `lib/query.ts` réessaie 3 fois une PANNE
  (`isOutageError`), 1 fois une erreur métier. Le bandeau
  `shared/BackendStatusBanner.tsx` (monté par `AppAuthGate`) est la SEULE
  restitution d'une panne : jamais de renvoi sur `/login`, jamais de faux
  « Aucune page accessible » (`PageGuard` lit `backendDown` + `permsResolved`).
  Règles à ne pas casser : relecture profil/droits en single-flight, cadence
  3 min onglet visible + 60 s minimum, JAMAIS de relecture sur
  `TOKEN_REFRESHED`, une erreur réseau n'efface JAMAIS le cache local, le chemin
  d'éjection (`profiles` renvoie 0 ligne → `signOut`) reste intact.
- **Lectures sobres** : `select` de colonnes explicites (jamais `select *` sur une
  table à PII) ; `queryKey` STABLE d'un jour à l'autre (arrondir une fenêtre
  glissante, cf. `snapRangeToMonths`) ; bornes historiques (« première date »)
  en `staleTime: Infinity` ; un seul refetch par retour d'onglet (coalescer
  visibility/focus/online) ; invalidations Realtime avec debounce ; la liste des
  dates PDJ vient de la vue `pdj_service_dates` (jamais de l'agrégat).
- **Depuis l'audit du 2026-09-06** (plan `correctifs-audit-2026-09-06`) : le
  boot auth lit UNE RPC `get_my_access()` (profil + droits ; réponse vide =
  erreur réseau, JAMAIS une éjection — seul `profile === null` éjecte, voir
  `lib/auth/access.ts`) ; la purge RGPD des noms PDJ passe par `purgeGate`
  (`lib/pdj/purgeGate.ts`, une fois par jour hôtelier et par poste, jamais par
  un `useRef` remis à zéro au montage) ; `DashboardBoard` n'a PAS d'abonnement
  Realtime (`daily_reports` n'est pas publiée) : refetch au retour d'onglet
  avec écart minimal 30 s. Toujours re-mesurer par `explain analyze` avant
  d'optimiser sur des statistiques cumulées (les 300 ms de `pdj_daily_agg`
  dataient de la saturation d'avant la panne ; à froid : 5 ms).
- **Audit du chargement, 2026-09-20** (plan `perf-chargement-2026-09-20`) — trois
  règles nées de faits mesurés, qui en corrigent d'autres :
  - **`getSession()` n'est PAS une lecture locale** quand le jeton approche de
    son expiration : auth-js part le renouveler (marge de 90 s sur un jeton
    d'une heure), donc chaque première ouverture de la journée passait par le
    réseau, écran bloqué, jusqu'à ~40 s. La règle « auth non bloquante » tient
    toujours, mais l'attente est désormais **bornée** (`BOOT_AUTH_MAX_WAIT_MS`
    = 3 s, `AuthContext.tsx`) — jamais supposée nulle. Ne pas retirer ce filet.
  - **Une feuille de style tierce bloque le rendu**, même chargée par `<link>`
    avec `preconnect`. « Polices hors du CSS » était nécessaire, pas suffisant :
    Inter et Poppins sont **auto-hébergées** depuis ce jour (paquets
    `@fontsource*`, inlinés au build), et la CSP ne mentionne plus Google. Ne
    pas réintroduire de `<link>` vers `fonts.googleapis.com`.
  - **Distinguer une requête lente d'une base affamée.** Signature d'une
    famine : `stddev ≥ mean`, un `min_exec_time` sous la milliseconde, et un
    `max_exec_time` qui plafonne au même endroit sur des familles de requêtes
    indépendantes. Quand elle est là, `explain analyze` **à froid** est le seul
    juge — complément de la leçon du 2026-09-06. Repère : `set_config()`, appel
    purement mémoire, mettait 5,13 ms de moyenne pour 0,019 au mieux.
  - **Temps réel réduit à `parking_reservations`** (décision utilisateur du
    2026-09-20, révise celle du 2026-09-06) : son poller consommait **71,1 % du
    CPU** de la base, en continu et sans utilisateur connecté, pour 3 tables.
    PDJ et lits bébé rafraîchissent au retour d'onglet. Autorité :
    `supabase/realtime_reduction_2026-09-20.sql`, retour arrière en deux lignes.
  - **`pdj_daily_agg` réécrite** (`pdj_daily_agg_pushdown_2026-09-20.sql`) :
    `UNION ALL` + CTE `not materialized` à la place du `FULL JOIN`, pour que le
    filtre de date descende sous l'agrégat. 98 ms → 11 ms. Les trois anciens
    fichiers portent « REMPLACÉ — NE PLUS REJOUER ».
  - **Retour visuel de navigation** : `defaultPendingComponent` dans
    `router.tsx`. L'angle D1 de `squelette-chargement-global` l'avait écarté
    comme « inutile sans `loader` » — vrai pour les DONNÉES, faux pour le
    téléchargement du CODE d'une route.
  - **Cache des fichiers statiques** : `/assets/*` en `immutable` dans
    `vercel.json` (ils étaient servis en `max-age=0, must-revalidate`, mesuré en
    production). ⚠ Ne JAMAIS étendre cette règle à `/_shell.html`.
    ⚠ **Effet de bord constaté le 2026-09-30** : Vercel applique cet en-tête
    aussi aux 404 (impossible de conditionner un en-tête au code de réponse
    dans `vercel.json`). Un navigateur qui demande le point d'entrée PENDANT
    une mise en ligne reçoit un 404 et le garde un an : page blanche sur ce
    poste seulement (PC de travail de l'utilisateur ; Ctrl + Maj + R répare).
    Parade : `lib/autoReparationAssets.ts`, script autonome en tête de
    `<head>` (comme celui du thème) — sur l'échec d'un `<script>`/`<link>`
    `/assets/` du site, re-téléchargement `cache: 'reload'` (remplace l'entrée
    en cache) puis UN rechargement si le fichier existe, au plus 1 / min ;
    rien si le fichier est vraiment absent (vieil onglet → `vite:preloadError`).
    Alternative écartée faute de préversion : réécrire `vercel.json` en
    `routes` (ancien format) avec un 404 `no-store` après `handle: filesystem`.
  - Trois suppositions de l'audit **démenties par la mesure**, à ne pas
    ressusciter : la simulation de la galaxie (22 nœuds actifs, pas 200), les
    colonnes du planning parking (`days` ne contient déjà que le visible), et la
    mémoïsation de `RaproBoard` (~100 opérations par rendu).
- **La base sature, elle n'est pas lente — mesuré le 2026-09-22.** C'est la
  règle qui CORRIGE l'instinct « tout paralléliser » du 2026-09-20, lequel avait
  rendu inconditionnelles les dix lectures de `DayCrossSummary` :
  - au repos, PostgREST répond en **106 ms** (240 sondes `curl` espacées d'une
    seconde ; p90 165 ms, p99 497 ms, une seule au-dessus d'une seconde) ;
  - **pendant** l'ouverture de `/repjour`, la MÊME sonde — un `curl` anonyme,
    extérieur à l'app — passe à **3,6 s puis 9,9 s**. Ce n'est donc ni le
    navigateur, ni le thread principal (zéro `longtask`), ni le client Supabase ;
  - la concurrence seule est INNOCENTE : 40 requêtes triviales en parallèle sont
    servies en 1,9 s. C'est le **coût** qui compte, pas le nombre
    (`pdj_service_dates` 1 057 ms de moyenne, `pdj_daily_agg` 684 ms,
    `rapro_daily_agg` 541 ms — relevés `pg_stat_statements`).
    Conséquence : sur cette instance, **N requêtes chères simultanées ne se
    parallélisent pas, elles se font concurrence**. Scinder une salve en deux
    vagues n'ajoute pas une attente, elle en retire une pour le contenu regardé.
    `DayCrossSummary` a donc un prop `armed` (`armed={!reportPending}` dans
    `DashboardBoard`) : médiane du rapport du jour **5 906 → ~1 700 ms**, tout
    prêt **6 461 → ~4 000 ms** (6 chargements de production). Avant d'ajouter une
    lecture à une page, se demander dans QUELLE vague elle tombe.
- ⚠ **`duration` d'un `fetch()` n'est pas un temps serveur.** Sans
  `Timing-Allow-Origin`, `connectStart`/`requestStart` valent 0 et `duration`
  court jusqu'à la lecture du corps. Vingt requêtes qui finissent toutes dans la
  même fenêtre de 80 ms se lisent donc de deux façons opposées (blocage serveur
  OU thread principal occupé) : seule une sonde EXTÉRIEURE au navigateur
  tranche. Ne jamais conclure sur le seul Resource Timing.
- **Plafond global de 6 requêtes simultanées** (`lib/requestQueue.ts`, branché
  dans le `global.fetch` de `lib/supabase.ts`). C'est le SEUL endroit où ce
  réglage existe : toute page, présente ou future, en bénéficie sans rien faire.
  GoTrue est HORS file (sinon un renouvellement attendrait derrière six lectures
  qui l'attendent toutes) et le minuteur de 20 s ne démarre qu'APRÈS l'obtention
  du jeton de file. Ne pas relever le plafond sans refaire la mesure de débit :
  le sommet est à 9, l'effondrement à 14, et le plafond est PAR ONGLET.
- **`select distinct` nu = scan complet.** `pdj_service_dates` (`select distinct
service_date from pdj_breakfasts`) coûtait 1 057 ms de moyenne alors que
  l'index sur `service_date` EXISTAIT : le planificateur ne saute pas tout seul.
  Réécrite en CTE récursive (« loose index scan », `Index Only Scan`, 251 sondes
  au lieu de 13 601 lignes) : **317,9 → 27,7 ms**, autorité
  `supabase/pdj_service_dates_loose_index_2026-09-22.sql`. ⚠ Une vue réécrite
  doit REPOSER `security_invoker = true` explicitement, sinon elle
  court-circuite les RLS. Effet de bord mesuré et instructif : les cinq AUTRES
  requêtes de `/pdj` ont accéléré de 4 à 7× sans être touchées — une requête
  gourmande affame toutes les autres, donc corriger la pire les corrige toutes.
- **Consolider des requêtes ne sert QUE si elles se font concurrence**
  (mesuré le 2026-09-23, chantier `rpc-analytiques-2026-09-23`). Le tableau de
  bord lançait vingt lectures d'un coup sur une instance qui s'effondre à
  quatorze : les fusionner en une RPC l'a fait passer de **5 906 à 1 112 ms**.
  Les pages analytiques en lancent quatre, parallèles, sous le plafond de six :
  les fusionner n'a RIEN donné, parce que le temps d'une page vaut alors
  `max(durées)` et non leur somme. **Avant de consolider, lire le
  chronogramme** — si les requêtes partent ensemble et finissent étalées, il y a
  concurrence et le gain est réel ; si elles finissent groupées, il n'y en a pas.
- **~~Préchauffage~~ → SONDE DE SANTÉ (révisé le 2026-09-24, après la panne).**
  La règle précédente (« rafale de trois pings par minute pour garder la base
  chaude ») était FAUSSE sur trois points, tous mesurés :
  - un `permission denied` est tranché AVANT tout accès aux données : ces pings
    revenaient en 300 ms pendant que la base ne servait plus rien. Ils ne
    prouvaient rien de ce qu'ils prétendaient ;
  - chaque refus écrivait une ligne ERROR dans Postgres, PostgREST et l'API
    Gateway : ~8 000/jour, le dashboard noyé sous notre propre bruit ;
  - la pratique documentée est UN ping tous les 3 jours (pause à 7 j
    d'inactivité), dont cette app n'a même pas besoin (usage quotidien + import
    nocturne). Le gain de chaleur (1,37 → 0,17 s) exigeait une charge continue
    qui ne laissait qu'une heure de repos par 24 h.
    Désormais : `sonder()` dans le Worker, UNE requête `/auth/v1/health` toutes
    les 10 min (cron `*/10 4-22 * * *`), 200 = silence, échec = `console.error`
    visible comme ERREUR dans Cloudflare. Elle a répondu 504 pendant toute la
    panne : elle l'aurait vue. ⚠ Elle ne prouve PAS que Postgres sert : une vraie
    sonde de lecture exigerait `public.ping()` exécutable par `anon`, ce qui
    contredit `supabase/snippets/verif_advisor.sql` n° 2 — décision de sécurité, pas de plomberie.
- **Planificateur Cloudflare : le calendrier ACTIF n'est pas celui que le
  dashboard affiche** (constaté le 13/09, puis à nouveau le 24/09 avec preuves).
  Après `deploy` + `triggers deploy` annonçant `*/10 4-22`, l'ancien
  `* 4-22 * * *` a continué de tirer **chaque minute pendant ~19 minutes**,
  alors que la page Déclencheurs ne le listait plus ; il s'est éteint seul
  ~7 min après le second `triggers deploy`. Deux règles : (1) **le Worker
  ignore tout cron qu'il ne connaît pas** (`VEILLE_CRON` / `SONDE_CRON`
  explicites, `console.warn` sinon) — un calendrier fantôme ne doit rien
  pouvoir déclencher, or l'ancien code traitait tout inconnu comme la veille et
  a appelé l'Edge Function d'import une fois par minute pendant onze minutes ;
  (2) **constater dans les logs**, pas déduire du déploiement : `wrangler
tail --format json > fichier` pendant un tick complet, puis compter
  `[sonde]` et `cron inconnu`. Ne pas redéployer en rafale pour « réveiller »
  le planificateur : c'est ce qui l'avait figé le 13/09.
- **Le mécanisme de la panne du 2026-09-24 est un BUG SUPABASE CONNU, non
  corrigé** : `supabase/supabase#50043` — la maintenance quotidienne des
  partitions `realtime.messages` exécute ~90 `ALTER TABLE … OWNER TO` par jour,
  chacun déclenche `pgrst_ddl_watch` → `NOTIFY pgrst` → PostgREST reconstruit
  TOUT son cache et répond 503 pendant ce temps (371 s d'indisponibilité en
  28 h chez le rapporteur). Correctif `supabase/postgres#2464` en BROUILLON.
  `pgrst_ddl_watch` appartient à `supabase_admin` : aucun contournement côté
  projet. Ce que nous contrôlons : ne pas aggraver (sonde sobre, disjoncteur,
  cache persisté), la taille de l'instance (Nano = 0,5 Go, Supabase
  recommande textuellement Micro pour la production), et la surface Realtime
  (`parking_reservations` seule publiée).
- **`pg_stat_statements` n'enregistre PAS les requêtes refusées en permission.**
  Démontré par témoin le 2026-09-23 : cinq requêtes réelles, dont on voyait les
  réponses, n'ont pas bougé le compteur d'une unité. Valider l'instrument avant
  de croire la mesure.
- **`jsonb` n'a pas de type flottant** : il range les nombres en `numeric`, donc
  un `double precision` calculé en SQL y perd ses derniers bits. Une RPC de
  consolidation doit rendre les **valeurs brutes** et laisser l'arithmétique au
  TypeScript — sinon l'équivalence est impossible à prouver (31 écarts de 1e-13
  mesurés sur une première version qui calculait en SQL). Bénéfice secondaire :
  les formules, donc `TOTAL_ROOMS`, restent à un seul endroit.
- **Le `staleTime` de TanStack Query est évalué PAR OBSERVATEUR.** Deux
  composants qui montent la même clé avec des seuils différents : le plus court
  décide pour tout le monde. Quatre clés étaient dans ce cas avant le
  2026-09-23, et c'était toujours la page analytique qui périmait le cache que
  le board protégeait. Répéter le réglage à chaque site d'appel, avec un
  commentaire — une constante partagée donnerait l'illusion d'une source unique.
- **L'invalidation compare la clé ÉLÉMENT PAR ÉLÉMENT.** `['rapro','daily-agg']`
  n'attrape PAS `['rapro','daily-agg-range', …]` : « daily-agg » n'est pas un
  préfixe de « daily-agg-range » au sens du filtrage, c'est une autre chaîne.
- ⚠ **MESURER DÉGRADE CE QU'ON MESURE.** Constaté le 2026-09-23, en fin de
  chantier : après une session entière d'`explain analyze` sur des agrégats de
  13 000 lignes, de rechargements de page en boucle et de sondes en rafale,
  l'instance s'est retrouvée BRIDÉE — PostgREST à 1 079 ms pour un simple refus
  de permission, la couche edge à 1 350 ms par-dessus, et un chargement de page
  dont TOUTES les requêtes ont été abandonnées au bout de 20 s. La base
  Postgres, elle, était au repos (1 connexion active sur 10) : ce n'était donc
  ni une requête lente ni une saturation applicative.

  Sur cette offre, le budget d'entrées-sorties se consomme sous charge soutenue
  et **ne se recharge qu'au repos**. Vérifié : 13,9 s au pire, puis retour à
  0,16-0,33 s après **moins de deux minutes sans aucune sollicitation**.

  Conséquences pratiques, à respecter avant de juger une mesure :
  - **laisser l'instance tranquille 2 à 3 minutes** avant tout relevé qui compte ;
  - **espacer les chargements de page** d'au moins 60 s, jamais en boucle ;
  - se méfier de tout chiffre aberrant (plusieurs secondes, abandons à 20 s)
    relevé après une salve de mesures : c'est probablement l'observateur qui l'a
    causé. Plusieurs chiffres catastrophiques de ce chantier viennent de là ;
  - `x-envoy-upstream-service-time` dans les en-têtes de réponse sépare le temps
    PostgREST du temps de la couche edge : c'est l'outil qui tranche entre
    « la base rame » et « la plateforme rame ».

- **Squelettes de chargement — chantier du 2026-09-23/24** (`components/shared/
skeleton/PageShapes.tsx`). Quatre règles nées d'erreurs commises pendant ce
  chantier même, toutes vérifiées par une passe d'agents adverses :
  - **UNE seule silhouette par page.** Chaque board avait son squelette local ET
    recevait celui de la route ; les deux dérivaient en silence. Sur /pdj,
    4 cellules par ligne contre 5 (215 px) ; sur /repjour, 3 cartes sur
    `sm:grid-cols-3` contre 4 sur `sm:grid-cols-4`, si bien que la rangée
    passait de 4 à 3 puis à 4 colonnes et que la page s'effondrait de ~500 px
    avant de regrandir. Les boards DÉLÈGUENT tous à `PageShapes` ; ne jamais
    réécrire une silhouette dans un board.
  - **Relever la forme sur le DOM réel, jamais à l'œil sur une capture.** Les
    silhouettes écrites de mémoire décrivaient des pages inexistantes :
    /literie dessinait des cartes de stock et un tableau que la page n'a pas
    (elle a `literie-floors` + le planning des lits bébé), /caisse un bandeau
    d'état qui n'existe pas, /repjour une « barre de date » qui est en fait le
    `title` du PageHeader. Réutiliser les VRAIES classes CSS (elles sont dans la
    feuille globale, donc disponibles sans importer de code de board).
  - **Un test qui ne peut pas échouer n'est pas un garde-fou.** Le premier
    vérifiait qu'une partition d'`ALL_ROOMS` par étage a pour somme
    `ALL_ROOMS.length` (vrai par construction) et qu'aucune classe n'est vide
    (impossible par construction) — et, étant un `.ts`, il ne pouvait pas rendre
    de JSX. `PageShapes.test.tsx` REND les silhouettes et les compte ; toute
    modification doit être validée en posant une mutation à la main et en
    vérifiant qu'elle est attrapée. ⚠ `jsdom` ne démarrait pas (override de
    sécurité `undici` résolu en v8, API changée) : aucun test de rendu n'était
    possible dans ce dépôt avant le 2026-09-24. L'override est borné à `<8`.
  - **Un état vide affirmé pendant un chargement est un MENSONGE, pas un saut.**
    `useFacturationModel` exposait huit lectures sans aucun drapeau : la page
    affirmait « Aucune facture apprise », « 0 émetteurs · 0 postes · 0 mots »,
    et « Rien d'appris pour cet émetteur — aucune imputation à corriger » avec
    une coche verte. Même famille : le fond de caisse affiché à 150 € avant que
    les cautions n'arrivent. Toute lecture qui alimente un état vide, un
    compteur ou un montant doit exposer son `isPending` (jamais `isFetching` :
    un rafraîchissement d'arrière-plan ne doit rien masquer), et toute garde de
    chargement doit utiliser `isPending` et non `isSuccess` — sinon une erreur
    laisse la page en squelette pour toujours.
- **Désamorçage de la panne du 2026-09-24** (commits `ac9e64a`, `259e0d9`).
  On ne sait pas empêcher la panne ; on a supprimé ce qu'elle coûtait.
  - **Le cache de données est PERSISTÉ sur disque** (`lib/queryPersist.ts`,
    `localStorage`, 24 h). Pendant une coupure, l'app continue de LIRE les
    dernières données connues au lieu d'un écran vide. ⚠ `gcTime` est passé à
    **24 h** pour cette raison précise : une entrée évincée de la mémoire n'est
    plus écrite sur disque, donc un `gcTime` court annulerait le cache de
    secours. `staleTime` est inchangé (60 s) — la fraîcheur, elle, ne se
    négocie pas.
  - ⚠ **CE QUI NE DOIT JAMAIS TOUCHER LE DISQUE** : le poste de la réception
    est PARTAGÉ. `PREFIXES_SENSIBLES` exclut `pdj/day` (noms clients, qui font
    l'objet d'une purge RGPD serveur — les recopier l'annulerait),
    `parking/reservations` (noms clients ; ⚠ clé construite par une FONCTION,
    invisible à une recherche de `queryKey:` — elle a failli être oubliée),
    `comptes`, `facturation`, `caisse/cautions` (`select(*)` + commentaire
    libre). Toute nouvelle lecture nominative doit y être ajoutée ;
    `queryPersist.test.ts` échoue si on retire une entrée.
  - ⚠ **CE QUI NE SURVIT PAS AU JSON N'EST PAS ÉCRIT** (bug du 2026-09-25,
    trouvé par l'utilisateur en local : « carriedManual is not iterable »).
    Le persister écrit du JSON, et un `Set`/`Map` y devient `{}` ; restauré
    au démarrage suivant, `RaproDay` faisait planter `/repjour` (bande de
    synthèse) et `/rapro` au lieu de les aider — l'écran planté est PIRE que
    l'écran vide que le cache devait éviter. `doitPersister` passe désormais
    la DONNÉE au crible de `survitAuJson` (primitives finies, tableaux,
    objets nus, à toute profondeur ; Set, Map, Date, instances refusés) :
    une `queryFn` qui rend un `Set` n'est pas persistée, et repart en réseau
    comme avant. Version de cache passée à `v2`, clé `v1` effacée au
    branchement (`CLES_PERIMEES`). Réflexe pour toute nouvelle `queryFn` :
    rendre des objets nus si on veut qu'elle serve hors ligne.
  - ⚠ **Ne jamais poser une mutation de test sur un fichier que le serveur
    Vite sert à un navigateur en cours de vérification.** Le 2026-09-25, la
    mutation `return true` de `survitAuJson` a été servie à chaud pendant le
    rechargement de contrôle : l'instance mutée a écrit un cache v2 corrompu,
    puis le rechargement à chaud l'a restauré — la page « réparée » a
    replanté sous mes yeux. Vérifier la mutation par vitest seul, PUIS
    recharger le navigateur, jamais les deux en parallèle.
  - **Les ÉCRITURES ne sont pas mises en file** et ne repartent pas toutes
    seules. Décision explicite : rejouer des écritures différées sur une caisse
    ou un rapprochement demanderait une résolution de conflits que personne n'a
    demandée.
  - **Le disjoncteur coupe enfin le trafic.** `fetchWithTimeout`
    (`lib/supabase.ts`, passage unique de TOUT le trafic Supabase) consulte
    `backendHealth.shouldSkip()` AVANT d'émettre. Avant, rien ne le consultait
    sur le chemin des données : chaque lecture partait, attendait 20 s,
    échouait, était réessayée deux fois — une vingtaine de lectures par page.
    ⚠ `/auth/v1/` en est EXEMPTÉ délibérément (un disjoncteur ouvert à tort
    enfermerait tout le monde dehors) ; c'est figé par un test.
  - **Le préchauffage s'arrête au premier échec.** Il enchaînait 7 tirs à 15 s
    même sur une base morte, soit jusqu'à 135 s pour une minuterie à 60 s : les
    invocations se chevauchaient et la pression montait quand la base
    ralentissait. Désormais : arrêt au premier échec, délai par tir à 5 s, pire
    cas 5 s. ⚠ **Le Worker n'est pas déployé automatiquement** — `wrangler
deploy` PUIS `wrangler triggers deploy`, et CONSTATER un déclenchement.
- **Panne du 2026-09-24 — trois règles payées cher** (post-mortem complet :
  `plan/panne-supabase-2026-09-24/00-INDEX.md`). Toute la couche de service est
  tombée (PostgREST en boucle de redémarrage, Auth à 100 % d'échecs, Storage et
  pooler muets) pendant que **Postgres tournait** sans servir les requêtes. Un
  redémarrage du projet a tout rétabli en trois minutes.
  - **SEULE UNE REQUÊTE QUI LIT DES DONNÉES PROUVE QU'UNE BASE SERT.** J'ai
    conclu deux fois « la base va bien » sur des signaux vides : un
    `permission denied` est tranché à l'analyse, AVANT tout accès aux données
    (une base incapable de lire refuse instantanément), et `/auth/v1/health`
    ne touche pas la base. La sonde valable, sans identifiants, est un
    `POST /auth/v1/token?grant_type=password` avec une adresse volontairement
    inexistante : un `400 invalid_credentials` prouve que GoTrue a bien lu
    `auth.users`. C'est elle qui a montré 7,32 s puis 0,09 s. Même famille que
    le `pg_stat_statements` aveugle du 2026-09-23 : l'instrument répondait,
    mais ne mesurait pas ce qu'on croyait.
  - **CAPTURER AVANT DE REDÉMARRER.** Le redémarrage relance Postgres et remet
    à zéro `pg_stat_database`, `pg_stat_statements` et `pg_stat_activity`
    (`pg_postmaster_start_time()` le confirme). La base inspectée ensuite était
    fraîche — 100 % de cache, zéro verrou — donc inexploitable, et la cause
    première n'a JAMAIS pu être établie. Premier réflexe désormais :
    `supabase/snippets/diagnostic_panne.sql` (lecture seule intégrale). Ces vues sont
    servies depuis la MÉMOIRE : une base qui ne lit plus ses tables a de bonnes
    chances d'y répondre quand même.
  - **UNE SONDE QUI AVALE SES ERREURS N'EST PAS UNE SURVEILLANCE.** La panne
    n'a été détectée que parce qu'un humain a ouvert l'application. Le
    préchauffage Cloudflare tournait toutes les minutes, a très probablement
    observé la panne de bout en bout, et n'en a rien dit — il journalise mais
    n'alerte pas, et ses pings en refus de permission auraient « réussi »
    quoi qu'il arrive. Un vendredi soir, l'hôtel serait resté sans application
    jusqu'au lundi. Rien ne remplace une sonde qui LIT et qui ALERTE.
  - Éliminés et vérifiés, à ne pas re-suspecter sans preuve neuve : taille
    (27 Mo), gonflement, verrous, slots de réplication (616 octets de retard),
    WAL (128 Mo), index de `pdj_breakfasts` (valides), CTE récursive du 22/09
    (terminaison prouvée), `pg_cron` (pas même installé), planificateur caché
    (balayage exhaustif), incident de plateforme.
  - ⚠ Le préchauffage `* 4-22 * * *` ne laisse **qu'une heure de repos par
    24 h** (la veille du rapport couvre 0h-4h59). Or le budget d'E/S ne se
    recharge qu'au repos. Chaque invocation vit au moins 30 s, la suivante part
    60 s après : la fenêtre de deux minutes nécessaire est structurellement
    impossible. Et sans disjoncteur, une invocation sur base malade dure
    jusqu'à 135 s pour une minuterie à 60 s — les invocations se chevauchent et
    la pression AUGMENTE à mesure que la base souffre.
- Valider toute modif perf : `pnpm build` (vérifier le découpage des chunks) +
  `npx tsc --noEmit` ; côté base `supabase/snippets/verif_perf.sql` (lecture seule).

## Classeur — portage de Registre (2026-09-25)

La page `/classeur` est le portage de l'application de bureau **Registre**
(`github.com/Owltus/Registre`, Tauri v2 + SQLite + Rust) dans NOTRE stack,
sans Rust : classeurs réglementaires (registre de sécurité, carnet
sanitaire) structurés par chapitres, prêts à imprimer. Plan et décisions :
`plan/page-classeur/00-INDEX.md`. Ce qu'il faut savoir pour y toucher :

- **Base** : 8 tables `classeur_*` (autorité unique
  `supabase/classeur_2026-09-25.sql`, rejouable) — classeurs, chapitres,
  périodicités (référentiel seedé, lecture seule), documents Markdown,
  feuilles de suivi, feuilles de signature, intercalaires, historique de
  fusion (`snapshot jsonb`). Identifiants `bigint identity`, colonne `uuid`
  (CLÉ DE FUSION, jamais réécrite), **suppression douce** partout
  (`deleted_at`) ; la seule suppression physique (classeur, entrée
  d'historique) est réservée à `gestion` par la RLS et n'est pas exposée
  par l'app. Trigger unique `classeur_stamp` (via `private.keep_author`).
  RLS : lecture rang ≥ 1, insert/update rang ≥ 2, aucune fenêtre de grâce.
- **Métier pur** dans `lib/classeur/` : `service.ts` (colonnes explicites,
  toute lecture filtre `deleted_at is null` sauf les `*AvecSupprimes` de la
  fusion), `keys.ts` (`classeurKeys`, préfixe `classeur` — persistable :
  aucune donnée nominative), `slug.ts` (`slugify` = miroir EXACT du Rust,
  clé d'appariement des exports existants : ne pas modifier), `ordre.ts`,
  `sommaire.ts`, `importFichiers.ts`, exports (`download`, `exportMarkdown`
  ZIP via `jszip` dynamique, `exportJson` format v2 de Registre —
  interopérable dans les deux sens avec l'application de bureau).
- **Impression** : moteur A4 pur DOM porté tel quel (`lib/classeur/print/`,
  `paginate` avec mesure injectable pour jsdom), rendu Markdown
  `react-markdown` + GFM + KaTeX + Mermaid (`mermaid` chargé par `import()`
  au premier diagramme, prouvé hors du chunk d'entrée). PDF = dialogue
  d'impression du navigateur sur l'iframe (`printViaIframe`), jamais jsPDF
  ici : le contenu est mis en page par le DOM. Pages A4 TOUJOURS blanches
  (pas de variante thématique). Classes `.a4-page`, `.pdf-prose`,
  `.tracking-table` dans `styles/classeur.css` : le moteur en dépend.
  ⚠ **Budget de pagination d'un document (corrigé le 2026-09-27)** :
  `A4Page` réserve la ligne de sous-titre (7 mm) dès que `subtitle` est
  défini, même vide — donc TOUJOURS pour un document (sa description).
  `usePagination` calculait avec `CONTENT_HEIGHT_MM` (sans sous-titre) :
  une page pleine débordait jusqu'à 7 mm et rognait le pied de page à
  l'impression (`overflow: hidden`). Défaut hérité de Registre.
  `DocumentPages` passe désormais `DOCUMENT_CONTENT_HEIGHT_WITH_SUBTITLE_MM`
  et la hauteur fait partie de la clé de re-mesure. Même famille :
  l'espacement d'une image est un PADDING (une marge fusionnait avec le
  paragraphe parent et échappait à la mesure, ~20 px par capture). Trouvés
  en contrôlant les 31 documents du classeur « Procédures de la réception »
  (id 5, 2026-09-27). ⚠ Pour mesurer une page, l'onglet doit être au premier
  plan : Chrome y suspend `requestAnimationFrame`, donc la pagination.
  ⚠ **Pagination RÉVISÉE le 2026-09-30** (retour utilisateur : « le contenu
  saute trop vite d'une page à l'autre ») — `print/paginate.ts`, cinq
  rigidités héritées de Registre corrigées : (1) paragraphes et encadrés
  COUPÉS entre deux lignes (`couperTexteDom`, lignes lues NŒUD DE TEXTE par
  nœud — un Range sur tout le bloc inclut la boîte entière du `<p>` d'un
  encadré ; 2 lignes min. de chaque côté ; images, blocs de code, diagrammes
  restent insécables) ; (2) un titre n'exige plus 15 % de page libre mais le
  DÉBUT MINIMAL de ce qui suit (2 lignes, 2 items, en-tête + 2 lignes, ou le
  bloc insécable entier) ; (3) listes et tableaux coupables dès 4 éléments,
  dernier morceau RÉÉQUILIBRÉ (2+2) au lieu d'être recollé ; (4) un grand
  bloc remplit d'abord la place restante au lieu d'ouvrir une page neuve ;
  (5) marges FUSIONNÉES comme le navigateur, sans la marge haute du 1er bloc
  (annulée par le CSS) ni la basse du dernier. Tout ce qui demande un
  navigateur est injectable (`OutilsPagination`), 15 tests jsdom. Mesuré en
  navigateur sur les 86 documents réels (banc temporaire, lecture seule) :
  252 → 231 pages, 20 documents raccourcis, AUCUN allongé, AUCUN débordement,
  AUCUN mot perdu ni dupliqué (en-têtes de tableau répétés exclus de la
  comparaison), pages non finales remplies à 89 % en moyenne ; les pages
  encore peu remplies s'expliquent toutes par un `===` ou une capture qui ne
  tient pas. ⚠ Mesurer en onglet caché : Chrome suspend
  `requestAnimationFrame` et ralentit `setTimeout` à 1/min — remplacer les
  deux par `MessageChannel` le temps d'un banc.
  ⚠ **Le document imprimé doit être stylé EXACTEMENT comme la page**
  (défaut trouvé par l'utilisateur le 2026-09-26 : « très grosse différence
  entre l'aperçu et l'impression, liens colorés, mise en page différente »).
  Cause : `buildPrintHtml` (porté de Registre) inlinait les `<link>` par
  `fetch()`, et en dev Vite répond à un `fetch()` de `/src/styles.css` par
  un MODULE JAVASCRIPT (`text/javascript`, « import { createHotContext }
  … »), pas par du CSS : l'iframe n'avait AUCUN style de l'app. Désormais
  les feuilles sont réémises en `<link>` (demandées par le navigateur
  comme feuilles, donc servies comme telles, dev comme prod) et attendues
  (`attendreFeuilles`) avant `fonts.ready` et `print()` ; `<html>` reprend
  la classe `dark` et les `data-*` de la page (mêmes tokens) ; le bloc
  `@page { margin: 0 }` du classeur est émis EN DERNIER parce que RepJour,
  PDJ, Rapro et Analytique déclarent chacun un `@page` à 10-12 mm dans la
  même feuille globale. Contrôle fait par import du module compilé par
  Vite dans la page et comparaison des styles calculés page/iframe
  (`buildPrintHtml.test.ts` fige les trois garanties). Règle générale :
  ne JAMAIS `fetch()` une ressource servie par Vite pour en lire le
  contenu — demander au navigateur de la charger dans son rôle.
- **Fusion JSON** (`lib/classeur/merge/`) : `planifierFusion` est PURE et
  reproduit les 12 règles de `do_merge` côté Rust (documentées en tête du
  fichier, tests R1…R12), avec 5 écarts assumés (E1…E5) qui corrigent des
  défauts de la source. `appliquerFusion` écrit l'INSTANTANÉ AVANT toute
  écriture, puis les actions séquentiellement (pas de RPC, pas de
  transaction : un échec au milieu laisse un état partiel restaurable) ;
  élagage à 10 entrées, 42501 ignoré. Restauration = fusion en
  remplacement avec instantané de sécurité, jamais de purge physique.
  **Audit adverse du 2026-09-25** (`merge/audit.property.test.ts`, 27 tests
  de propriétés fast-check sur un simulateur en mémoire) : 7 défauts rouges,
  tous corrigés (E6…E8 en tête de `merge.ts`). Les trois qui comptent :
  (1) le trigger `classeur_stamp` réestampillait `updated_at = now()` à
  chaque écriture, donc « dernier écrit gagne » était cassé dès la deuxième
  fusion — il RESPECTE désormais un `updated_at` fourni
  (`classeur_stamp_updated_at_2026-09-25.sql`), et la fusion passe celui du
  fichier ; (2) un élément apparié n'était jamais déplacé ni réordonné, et un
  supprimé était restauré sans ses champs — la restauration d'un instantané
  n'était donc PAS exacte (Registre purgeait et réinsérait) ; quand le
  fichier gagne, chapitre, ordre, uuid et horodatage suivent ; (3) les
  fichiers v1 à titres ou slugs en doublon écrasaient/dupliquaient
  (appariement par titre désormais consommé un à un). Règle de méthode :
  « fidèle au Rust » n'est pas « correct » — le Rust avait ces défauts.
- **JSON d'un chapitre ou d'un document pour une IA (2026-09-29, demande
  utilisateur ; refait le 2026-10-19, voir « Échange avec un LLM » plus
  bas)** : bouton accolades `{}` « Échange avec un LLM » (libellé « JSON
  pour un LLM » jusqu'au 2026-10-20) sur la page d'un chapitre (et menu
  « ⋯ ») et d'un document → `dialogs/EchangeJsonDialog.tsx` :
  1. exporter (Copier / Télécharger, aucun choix), 2) réimporter (coller la
     réponse de l'IA, même entourée de texte ou de ```json — `extraireJson` —,
     ou choisir un fichier), aperçu, Importer (droit d'écriture). MÊME format v2 que le
     classeur complet : un classeur à UN chapitre (ou un chapitre contenant ce
     seul document), `_metadata` enrichi de `portee` (uuid) et `instructions`
     (mode d'emploi pour l'IA, voir plus bas). Validation V1-V8 avant le
     plan. Logique pure `lib/classeur/merge/portee.ts`
     (14 tests, mutations vérifiées) : `planifierFusion` en REMPLACEMENT
     (le LLM ne met pas `updated_at` à jour : en fusion « le plus récent
     gagne », ses modifications seraient ignorées) puis FILTRÉ à la portée —
     jamais d'autre chapitre, position du chapitre conservée, AUCUN absent
     supprimé (depuis le 2026-10-20 ; seul `"supprimer": true` met à la
     corbeille), chapitre ignoré pour un document ; `updated_at` du fichier
     RETIRÉ (sinon le document reprendrait sa date d'export et un éditeur
     ouvert avant écraserait le travail sans conflit). Un fichier d'un autre
     chapitre ou document du classeur s'applique à lui (portée déduite, voir
     « Échange avec un LLM »).
     Application : `appliquerFusionPortee` = même circuit que la fusion
     (point `fusion` AVANT toute écriture, élagage). Vérifié navigateur sans
     écrire (aperçus chapitre, option de suppression, mauvais chapitre,
     document) ; base inchangée.
     ⚠ **Consignes pour l'IA : UNE source, TROIS exports** (retour
     utilisateur du 2026-09-30 ; réécrites en MODE D'EMPLOI le 2026-10-19) —
     `lib/classeur/merge/consignes.ts` (`consignesClasseur` /
     `consignesChapitre` / `consignesDocument`, même socle : champs
     modifiables, `uuid` intouchable, Markdown de la page, images
     légende/taille, blocs `:::photos`/`:::etape`, `===`). `construireExport`
     pose `_metadata.instructions` pour un export destiné à une personne
     (défaut) et JAMAIS dans un point de restauration (`{ pourIa: false }`,
     depuis le 2026-10-19) ; `lireMetadata` le relit (aller-retour
     identique). Registre accepte la clé (serde sans `deny_unknown_fields`,
     vérifié dans `files.rs`). Test « les TROIS exports » : toute convention
     ajoutée à la page doit l'être ici, et le test la réclame. Le libellé du
     bouton `{}` est CITÉ dans les consignes (où importer) : le changer, c'est
     changer `consignes.ts` aussi.
- **Échange avec un LLM (2026-10-19, plan `plan/classeur-echange-ia-2026-10-19/`,
  exécuté avec les réponses par défaut de `D-decisions.md` partie B, à revoir
  avec l'utilisateur)**. ⚠ **Décision utilisateur du 2026-10-20 : « LLM » et
  non « IA » dans l'UI** (« IA est trop un abus de langage ») : titre et bouton
  `{}` « Échange avec un LLM », « Copier pour un LLM », aide, messages de
  relecture, nom des points de restauration ; figé par des tests (aucun mot
  « IA » dans les dialogues d'export et d'import). Le filet du quatrième mur
  détecte « LLM » comme « IA ». Saisie d'un import en DEUX zones côte à côte
  (même demande) : Coller (vrai champ + bouton Coller) et Déposer (zone
  pointillée, clic pour choisir). Demande : exporter SIMPLEMENT (cases « Demandes au
  LLM » retirées), un fichier qui dit à l'IA tout ce qu'elle doit savoir pour
  guider du personnel non initié, retour par un fichier réimportable, jamais
  plusieurs classeurs.
  - **RÉPONSE EN CHANGEMENTS BALISÉS (décision utilisateur du 2026-10-23 ; REMPLACE
    l'import d'un fichier complet et les marques `"supprimer": true` décrits
    plus bas : « bien tagué à supprimer et où déplacer… tu n'as pas besoin
    de tout me renvoyer »)**. Le LLM écrit d'abord EN CLAIR la liste groupée
    À SUPPRIMER / À DÉPLACER / À MODIFIER / À AJOUTER, puis un bloc
    `{ "_metadata": { portee, periodicites, generated_at }, "changements": [...] }`,
    chaque entrée avec son `action` (`modifier` = champs changés seulement ;
    `supprimer` / `deplacer` exigent `uuid` ET le titre actuel ; `ajouter`
    sans uuid, `ref` pour un chapitre ajouté ; place par `apres` = l'élément
    qui précède, `null` en tête, jamais un numéro). Moteur PUR
    `lib/classeur/merge/changements.ts` (règles C1-C9 en tête) : sans action =
    IGNORÉ avec avertissement (décision utilisateur) ; ce qui n'est pas listé
    ne change pas ; portée = borne (export d'un autre classeur, ou d'un
    chapitre / document absent : refusé) ; refus appliqués AU CHANGEMENT
    avant le calcul des places ; numéros gardés quand il y a la place, sinon
    renumérotation 1..n par actions `ordonnerItem` / `ordonnerChapitre` (sans
    ligne d'aperçu, `causes` pour `filtrerPlan`). Un classeur entier collé
    dans Importer est REFUSÉ (`MESSAGE_CLASSEUR_COMPLET` : passer par les
    points de restauration) ; l'import en NOUVEAU classeur depuis la liste
    garde le fichier complet. RETIRÉS : `importIa.ts`, `planifierFusionPortee`,
    `planSuppressionsDemandees`, `planAvecValidation`, `ItemJson.supprimer`.
    Consignes ≤ 9 000 octets (8 679) depuis l'ajout, le même jour, de
    QUESTIONS ET CONTRÔLE (décision utilisateur : « tu dois pouvoir auditer
    et contrôler… gauche / droite ») : sept parties, dont 4. COHÉRENCE
    (relire comme un contrôleur, contradictions, doublons, étapes,
    rangement, ne jamais trancher seul, audit complet sur demande sans bloc,
    une règle changée = tous les endroits qui la citent) ; une question à la
    fois quand c'est flou ; aucun fait inventé (horaire, numéro, règle
    légale) ; « faites directement » encadré ; suppression non nommée
    confirmée à part. Essai à blanc sur un classeur piégé (gauche / droite) :
    5 réponses sur 5 conformes (audit, demande floue, règle citée deux fois).
    IMAGES (même jour, décision utilisateur : « mettre en place des images
    vides… de manière logique et cohérente », et remettre en page les images
    existantes par leurs chemins) : le LLM ne voit pas les images ; il place
    des images À VENIR (`a-inserer`) là où elles aident (geste, repérage,
    réglage, écran, avant / après ; jamais pour décorer) et choisit la MISE
    EN PAGE, la même pour une image réelle ou à venir : consigne + photo →
    `:::etape`, photos à comparer → `:::photos`, capture à lire → `"pleine"`,
    sinon image seule sans taille ; légende gardée sauf texte explicite.
    Consignes ≤ 11 000 octets (~9 700). SANS FRICTION (2026-10-25,
    demande utilisateur : « mes utilisateurs ne vont pas savoir comment ça
    fonctionne ») : chaque question passe par l'outil de questions à choix
    cliquables s'il existe (Claude), sinon des choix numérotés, conseillé en
    premier, jamais de consigne à écrire ; dès sa première réponse, le LLM
    compte les points à corriger et propose « tout corriger, voir la liste,
    ou plus tard », et après une modification ce qui reste (10 726 octets).
    FORME DES DOCUMENTS (2026-11-13, audit multi-agents demandé par
    l'utilisateur : « réponses pas jolies, jamais de grand titre, abus de
    puces ») : les consignes excluaient `#` et ne donnaient que la syntaxe
    (116 documents réels sans un `#`, moitié des lignes en puces, 77
    IMPORTANT pour 11 WARNING, « Le principe » et un tableau-frise recopiés
    dans 23 documents). Elles disent désormais ce que la page imprime et
    QUAND choisir chaque forme et chaque nature d'élément (périodicité qui
    fixe les lignes d'une feuille de suivi) ; GRAMMAIRE décidée par
    l'assistant à la demande de l'utilisateur : ouverture en phrases (jamais
    un titre), `#` grande partie d'un long document, `##` section ou étape
    numérotée, `###` sous-partie, rien en dessous ; gras rare (bouton, mot
    qui change l'action, pas les montants, décision utilisateur) ; un ou deux
    encadrés, trois au plus. Remettre en forme = toutes les règles, titres et
    tableaux compris (des rubriques répétées = un tableau récapitulatif).
    Points ajoutés par l'utilisateur le même jour : actions à l'infinitif,
    sigle expliqué à sa première apparition, feuille de suivi PROPOSÉE pour
    un contrôle périodique, donnée personnelle signalée (remplacer par une
    fonction), un document = un sujet (couper, regrouper), photos à venir aux
    étapes clés, titre vague signalé. GÉNÉRALISTE (décision utilisateur du
    même jour : « tu es un outil généraliste, pas de trame en lien avec
    l'hôtel ») : ni établissement, ni métier, ni logiciel, ni exemple tiré
    des classeurs réels dans le mode d'emploi ; figé par le test
    « généraliste » de `consignes.test.ts`. Audit suivant (même jour,
    « un outil pour tous les sujets ») : plus de « procédures, registres »
    ni de « geste de métier » ; « n'invente jamais un fait » vise les faits
    PROPRES à la personne ou à son organisation, les connaissances
    générales du sujet servent à rédiger ; classeur ou chapitre VIDE :
    demander sujet, public, usage, proposer un plan, puis ajouter. Essais à
    blanc (association de randonnée, classeur vide) : une question à choix
    puis un plan ; avec « faites directement », 15 ajouts importables sans
    avertissement. 12 833 octets. Plafond relevé à 13 000 octets (12 502
    mesurés). Miroir dans `relecture.ts` : gras → titre borné à `###`,
    « Élément de liste long » pour une puce (« Étape longue » pour `1.`),
    `alertesForme` (plus de 3 encadrés typés, tableau d'étapes numérotées,
    section `##` non numérotée d'une ligne), et dans l'aide de mise en forme.
    `_metadata.periodicites` trié par `sort_order` et RELU à chaque
    ouverture d'un export (`usePeriodicites(open)`, `aJour`).
    Essai à blanc (sonnet, haiku ×
    placer / remettre en page) : 4 sur 4 importés sans avertissement, aucun
    mot perdu, aucun chemin inventé, rendu réel conforme (chaque étape a sa
    photo, aucun bloc imbriqué). Vérifié : 3 020 tests, simulateur
    (`changements.simulateur.test.ts`), propriété d'ordre (1 000 cas), et un
    ESSAI À BLANC : deux LLM (sonnet, haiku) n'ayant que l'export ont rendu
    une réponse importée exactement comme demandé, sans avertissement. Non
    fait : un essai avec un vrai LLM grand public par l'utilisateur.
  - **Mode d'emploi** `_metadata.instructions` (`consignes.ts`) : portée en
    tête (« un seul classeur par fichier »), puis 6 parties — à qui tu parles
    (proposer 4 choix), répondre à une question depuis le contenu seul en
    citant chapitre et élément (sans JSON), modifier (plan, accord, PUIS le
    fichier complet et où l'importer), proposer des idées (feuilles de suivi,
    de signature, intercalaires, `a-inserer`, `[!WARNING]`), l'application (4
    natures, `periodicite_id` pris dans `_metadata.periodicites`, `nombre` 1 à
    60, ajout d'élément et de chapitre), limites. ≤ 6 000 octets par export,
    figé par `consignes.test.ts` (marge ~100 octets : tout ajout se paie).
  - **Quatrième mur** (décision utilisateur) : l'IA rappelle ses limites
    DANS LA CONVERSATION, jamais dans un titre, une description ou un contenu
    (tout est imprimé). Filet : `relecture.ts`, liste FERMÉE `EXPRESSIONS_IA`
    (27 tournures, texte normalisé, mots entiers, code ignoré ; « à vérifier »
    seul jamais visé — 0 alerte sur les 107 documents de la base locale),
    message « Phrase sur le LLM dans le texte. Elle serait imprimée. », non
    bloquant, à l'import (titres et descriptions de toutes les natures) comme
    dans l'éditeur.
  - **Export** : Copier / Télécharger partout (`texteExportClasseur`,
    `copierOuTelecharger` : refus du presse-papiers = téléchargement),
    « Copier pour un LLM » au clic droit d'une ligne de la liste. D3 : Copier
    met TOUT (mode d'emploi compris) ; D5 : l'export d'un document reste au
    document. Chaque feuille de suivi exportée porte le LIBELLÉ `periodicite`
    (D8), relu par `lireItem` et contrôlé (V4), ignoré par Registre.
    `_metadata.portee` de type `classeur` (uuid, nom) sur l'export d'un
    classeur complet, pas dans les instantanés.
  - **Instantanés** sans consignes : `construireExport(..., { pourIa: false })`
    sur les trois chemins (`restauration.ts`, `apply.ts`, `history.ts`) ; les
    cinq clés de Registre restent. Leur téléchargement depuis l'Historique est
    une sauvegarde (infobulle « Télécharger cette sauvegarde »).
  - ⚠ HISTORIQUE, remplacé le 2026-10-23 par les changements balisés (voir
    plus haut) pour ce qui touche au fichier complet et à `"supprimer": true` ;
    l'écran (deux zones, aperçu, refus) reste valable.
    **IMPORT SIMPLIFIÉ (décision utilisateur du 2026-10-20 : aucun choix de
    provenance, aucune case de suppression, portée déduite ; ne pas les
    réintroduire)** — retour : « très complexe pour rien… fichier de
    Registre c'est quoi ce terme… supprimer ce qui n'est pas dans le
    fichier, très destructeur… sois logique, sans friction ». Étape 9 du
    plan. UN comportement pour tout import dans un classeur existant
    (`MergePreviewDialog` ligne « Importer » de l'accueil, ET
    `EchangeJsonDialog` d'un chapitre ou d'un document) : coller ou
    choisir / déposer un fichier → aperçu → Importer.
    **Frontend refait le 2026-10-20** (« vraiment mal fait ») : saisie
    PARTAGÉE `dialogs/SaisieImport.tsx` (DEUX zones depuis le même jour :
    champ Coller visible + bouton Coller par `clipboard.readText`, focus sur
    le champ sans message si refusé, Ctrl + V hors champ ; zone Déposer,
    clic pour choisir ; repliée ensuite en une ligne
    avec Changer) et corps partagé `dialogs/EtatImport.tsx` à DEUX états
    (saisie ; aperçu = squelette pendant le calcul, résumé en compteurs,
    note de portée, avertissements repliés s'ils sont plusieurs, liste seule
    à défiler ; erreur de lecture = la zone revient). Bouton « Importer » au
    libellé STABLE (compte en badge, nom accessible « Importer 3 documents »),
    raison ou point de restauration dessous ; refus par pastille
    « À importer / Ignoré » (case `Importer <titre>` gardée).
    Source = `lib/classeur/sourceImport.ts`. Logique métier inchangée.
    - Le fichier fait foi pour ce qu'il contient, sans dépendre des dates
      (`planifierImportIa` : `sansHorodatage` puis remplacement).
    - Ce qui est ABSENT du fichier est TOUJOURS gardé. Une suppression n'a
      lieu que si le fichier la demande : élément (ou chapitre) GARDÉ et
      marqué `"supprimer": true` (`ItemJson.supprimer`, `ChapterJson.supprimer`,
      relus par `lireItem`/`lireChapitre` seulement s'ils valent `true`,
      jamais écrits par un export, ignorés par Registre et par la
      restauration et l'import en nouveau classeur).
      `planSuppressionsDemandees` (`portee.ts`) calcule le plan BRUT deux
      fois (fichier sans les marqués, fichier complet) : une suppression du
      premier absente du second vise exactement ce qu'un marqué appariait
      (mêmes règles R1/R5/E7/E9, aucune seconde version de l'appariement) ;
      toutes les autres sont retirées. Suppression DOUCE (corbeille), ligne
      « mis à la corbeille » dans l'aperçu, refusable (clé `kind:id` ;
      `chapitre:id` pour un chapitre, désormais refusable) ; un élément d'un
      chapitre mis à la corbeille le suit sans action à part. Un marqué
      n'est pas validé (V6 ne le touche pas).
    - Portée DÉDUITE (`destinationImport`, `importIa.ts`), jamais d'erreur :
      fichier de chapitre ou de document de CE classeur → appliqué à lui
      (`planifierFusionPortee`), d'où qu'on l'importe, avec la ligne « Ce
      fichier concerne le chapitre X. Le reste du classeur ne change pas. » ;
      fichier sans portée → classeur complet (sans danger : rien d'absent
      n'est supprimé) ; autre classeur → avertissement (D10) ; chapitre ou
      document introuvable ici → classeur complet + avertissement.
    - Couche AU-DESSUS de `planifierFusion` : R7, R8, R11 et les oracles
      intacts (`porteeAvantRefus.oracle.ts` garde son `OptionsPortee`, les
      comparaisons se font sans la case). Circuit `apply.ts::planImport` →
      `previsualiserImport` / `appliquerImport` → `appliquerPlanifie` : plan
      recalculé, validation V1-V8, refus filtrés, point `fusion` AVANT la
      première écriture ; tout refuser = rien d'écrit. RETIRÉS :
      `previsualiserFusionComplete`, `previsualiserImportIa`,
      `appliquerImportIa`, `previsualiserFusionPortee`,
      `appliquerFusionPortee`, `controlerPorteeClasseur`, `verrousFusion`,
      `ProvenanceImport`, `useAppliquerFusion(Portee)` (→ `useAppliquerImport`).
      `appliquerFusion` (fusion / remplacement) reste pour les tests et
      l'audit P1-P10, plus aucun appelant à l'écran ; la restauration d'un
      point garde son circuit (`history.ts`).
    - Écrans : aucun mot « Registre », « JSON », « LLM », « fusion »,
      « remplacement », « uuid » (tests de rendu) ; ligne « Importer » sur
      l'accueil (le libellé « Exporter en JSON » reste : il nomme le
      format) ; résumé `resumerImport` (« N mis à la corbeille ») ; message
      d'un texte illisible : « Collez toute la réponse de l'IA ». Points de
      restauration nommés « Import dans le chapitre X ».
    - Consignes : « Ne retire JAMAIS un élément du fichier ; pour en
      supprimer un, garde-le et ajoute `"supprimer": true` », et ce qui est
      créé à partir du contenu reste dans la conversation sauf ajout voulu
      (5 890 octets au plus, sur 6 000). `_metadata.schema.rules.no_deletion`
      dit la même règle.
  - **Validation V1-V8** (`merge/validationImport.ts`, pure) AVANT le plan,
    donc avant le point de restauration : `nombre` borné 1..60, uuid non UUID
    retiré (22P02), `periodicite_id` inconnu retiré, libellé différent averti,
    feuille de suivi créée sans périodicité avertie, titre vidé = élément
    ignoré (jamais supprimé), `_metadata.periodicites` retouché remplacé,
    `sort_order` borné à int4. Fichier valide = même objet, plan identique.
    Réglages en clair dans l'aperçu (« Mensuel → Annuel », « 14 → 20
    lignes »).
  - **D7** : l'import en NOUVEAU classeur depuis la liste valide puis relit ;
    s'il y a quelque chose à dire, `dialogs/RelectureImportDialog.tsx`
    (Créer le classeur / Annuler) avant de créer ; fichier propre = créé
    aussitôt.
  - **Écarts assumés** : `importerCommeNouveauClasseur` ne valide pas
    lui-même (c'est l'appelant, `ClasseurListActions`) ; un `nombre` non entier est déjà refusé
    à la lecture (`parseImportJson`), la branche « non entier » de V1 ne sert
    que d'appoint ; à l'import, un élément supprimé localement que le fichier
    contient encore (avec son uuid) est RESTAURÉ (le fichier fait foi).
  - Libellés visibles « LLM » remplacés par « IA » le 2026-10-20 (bouton
    `{}`, dialogue, message d'image inventée, aide de la mise en forme) ;
    aide de la liste (« Travailler avec une IA »). Non fait : un vrai
    aller-retour avec une IA (à faire par l'utilisateur) ; un fichier qui
    MÉLANGE deux classeurs n'est pas détecté à l'import (seuls la consigne et
    l'avertissement D10 sur `portee` le couvrent).
- **UI** : TanStack Query partout (`useClasseur.ts`, `useMerge.ts`,
  invalidation de `classeurKeys.all`, optimistes pour le réordonnancement),
  `isPending` pour les gardes, pas de toasts (alertes inline,
  `messageErreur` rend un 42501 lisible), `can('classeur','ecriture')`
  masque toute écriture, `gestion` la suppression d'un classeur et la
  purge d'historique. Glisser-déposer `@dnd-kit` : la colonne des chapitres
  est cible de dépôt (`chapterDropId`), les cartes posent `ItemDragData`.
  Routes minces : la logique vit dans `ClasseurListActions` /
  `ClasseurDashboardActions`.
- **Images dans les documents (2026-09-26, « un truc de très simple »)** :
  `lib/classeur/images.ts` convertit DANS LE NAVIGATEUR (`createImageBitmap`
  avec orientation EXIF, plus long côté 1600 px, `canvas.toBlob` WebP 0,8,
  seconde passe 1280 px / 0,65 si > 2 Mo) puis envoie dans le bucket
  Storage `classeur-images` sous `<classeurId>/<uuid>.webp`. Le Markdown
  reçoit le CHEMIN, jamais une URL : `![nom](2/uuid.webp)`.
  - **Bucket PRIVÉ, aucune URL publique** (l'utilisateur a REFUSÉ la
    première version publique : « exposées sur le web sans RLS, pensé
    sécurité »). Lecture par `storage.download` (API authentifiée, policy
    select rang ≥ 1) dans `print/ImageDocument.tsx`, affichage par une URL
    `blob:` locale (`urlObjetImage`, une par chemin, gardée pour la
    session : les pages A4 sont des COPIES HTML du conteneur de mesure) —
    à l'écran comme dans l'iframe d'impression (même origine). Blob en
    cache TanStack (`classeurKeys.image`, `staleTime: Infinity`, jamais
    persisté : `survitAuJson` refuse une instance). Vérifié : URL publique
    et API sans session → 400 ; avec session → 6 ko en 3 ms.
  - Bucket créé par l'assistant dans le dashboard à la demande de
    l'utilisateur (2 Mo, `image/webp` seul — le serveur refuse tout autre
    format), puis rendu privé par `supabase/classeur_images_2026-09-26.sql`
    (JOUÉ, idempotent) qui porte aussi 3 policies `storage.objects` :
    select rang ≥ 1, insert/delete par `private.classeur_write_ok(dossier)`.
    `create policy on storage.objects` passe par le CLI sans souci
    d'ownership. CSP `img-src 'self' data: blob:` inchangée.
  - Éditeur : `detail/InsertionImage.tsx` (bouton Image, collage, dépôt
    sur le textarea, insertion au curseur relevé AU DÉPART, état inline
    « 3,2 Mo → 106 ko »). `usePagination` ATTEND `data-image-status=
"pending"` puis le décodage des `<img>` (sinon hauteur 0 et page qui
    déborde ; 8 s max). ⚠ `img.decode()` sur une `Image` DÉTACHÉE avec une
    URL `blob:` ne résout pas toujours dans Chrome : n'attendre que
    `load`/`error` sur un `<img>` du DOM.
  - **Médiathèque (même jour, demande utilisateur : « si elles sont dans
    le bucket je ne les vois pas… rangement à plusieurs niveaux »)** :
    table `classeur_images` (fiche par image : chemin unique, nom, taille,
    dimensions ; suppression douce ; RLS lecture ≥ 1, insert/update par
    propriétaire, pas de delete ; `classeur_images_table_2026-09-26.sql`
    JOUÉ, autorité à 9 tables / 26 policies / trigger × 8). Une image
    appartient au CLASSEUR ; son USAGE est CALCULÉ (`imagesReferencees`,
    `usagesImages`) depuis les contenus déjà chargés, jamais stocké — le
    Markdown en cours de frappe fait foi pour le document ouvert. Dialogue
    `dialogs/ImagesDialog.tsx` : vues Tout le classeur / Ce document /
    Non utilisées (= les fichiers morts), renommer, supprimer (prévient si
    utilisée ; fichier retiré PUIS fiche marquée), ajouter ; depuis
    l'éditeur, bouton Médiathèque + « Insérer » au curseur ; depuis
    l'accueil, carte « Images du classeur ». L'envoi crée la fiche et
    retire le fichier si elle échoue (jamais d'orphelin). ⚠ La requête de
    la liste est conditionnée à l'ouverture du dialogue (`useImages(id,
open)`) : un dialogue fermé mais monté ne se rafraîchirait jamais, et
    le cache persisté (préfixe `classeur`) restaurait une liste vide.
    Vérifié navigateur : ajout, carte « Non utilisée », suppression avec
    confirmation, bucket vide et fiche `deleted_at` en base.
    **Suppression PROPRE (même jour, demande utilisateur)** :
    `supprimerImage(image, documents)` réécrit D'ABORD les documents qui
    la référencent (`retirerImageDuMarkdown`, testé : ligne seule retirée
    sans double vide, jeton en milieu de ligne ôté seul, idempotent) par
    `updateItem` (garde des points de restauration), PUIS retire le
    fichier, PUIS marque la fiche. `dialogs/SuppressionImageDialog.tsx`
    liste les documents et l'ordre des opérations. ⚠ L'usage qui fonde la
    décision est relu FRAIS (refetch à l'ouverture, `fetchQuery` staleTime
    0 à la confirmation) : trouvé au contrôle, le cache de 60 s manquait
    un document créé hors de l'onglet, qui serait resté avec « Image
    indisponible ». L'éditeur ouvert retire aussi la référence de son
    texte non sauvegardé (`onImageSupprimee`).
  - **Préparation avant envoi et mise en page (même jour, demande
    utilisateur : « centrées automatiquement, option de crop, UX »)** :
    `dialogs/ImagePreparationDialog.tsx` (`react-easy-crop`) s'ouvre pour
    TOUT ajout (bouton, collage, dépôt, médiathèque) : cadre à ratio et
    zoom, « Utiliser telle quelle » saute le cadre. **Rotation et largeur
    RETIRÉES du dialogue le jour même à la demande de l'utilisateur**
    (« toujours 0° et pleine largeur ») : `PreparationImage` ne porte
    qu'un `recadrage` ; `convertirEnWebp` garde l'option `rotation`
    (pure, testée : `boiteTournee`, `recadrageBorne`) sans UI, et
    `largeurDepuisTitre` lit encore un `"largeur=NN"` écrit à la main
    dans le Markdown — ne pas les réexposer sans demande. ⚠ **LARGEUR
    RÉEXPOSÉE le 2026-09-30 à la demande de l'utilisateur** (« une image a
    vite fait de prendre toute la place ; recadrer plus simplement ; pouvoir
    la toucher ») : `ImagePreparationDialog` refait — recadrage LIBRE à
    poignées (`react-image-crop`, souris et doigt ; formats Libre / Original
    / Carré / 4:3 / 16:9 ; « Image entière »), taille sur la page (Petite 33
    / Moyenne 50 / Grande 75 / Pleine largeur + curseur 20-100 %, hauteur
    toujours proportionnelle) et page A4 miniature qui montre le résultat.
    RETOUCHE d'une image placée : en édition, un clic sur l'image dans
    l'aperçu (`img[data-chemin]`, contour au survol) rouvre le dialogue ;
    la taille ne fait que réécrire la ligne (`trouverImage` sur la ligne
    cliquée puis 1re occurrence, `jetonImage`), un recadrage envoie une
    NOUVELLE version (l'originale reste en médiathèque, elle peut servir
    ailleurs) ; ligne réécrite par `appliquerQuandLibre` (Ctrl + Z). Rotation
    toujours non exposée. Vérifié navigateur sans rien écrire (retouche 50 %
    → seule la ligne changée, aperçu à 50 %, collage d'une image, format
    Carré, abandon) ; le recadrage d'une image placée (qui envoie) n'a pas
    été exercé contre la prod — et il ÉCHOUAIT en production (« Recadrage
    impossible : Failed to fetch », trouvé par l'utilisateur le même jour) :
    il relisait l'image par `fetch(<url blob:>)`, que la CSP `connect-src`
    interdit (rien en local : pas de CSP en dev). Il lit désormais le cache
    TanStack de l'image (`ensureQueryData` sur `classeurKeys.image`, repli
    API Storage). ⚠ Règle : ne JAMAIS `fetch()` une URL `blob:` ni `data:`
    non prévue — et tout parcours qui touche le réseau se vérifie SOUS CSP
    (la production), pas seulement en local.
    **POSITION et `+++` (2026-09-30) : RETIRÉS le 2026-10-01** — voir
    « Images en trois blocs » ci-dessous. Ce qu'il en reste : LECTURE
    tolérante (`largeur=NN` → taille la plus proche, `position=` ignoré,
    une ligne `+++` devient une ligne vide, même nombre de lignes).
    ⚠ Serveur Vite sous Windows : une écriture rapide en deux temps d'un
    même fichier (script puis prettier) a été servie dans sa version
    INTERMÉDIAIRE, et le resta après rechargement (transformation en
    cache) — `touch` du fichier la force à relire ; ne pas conclure à un
    défaut du code avant d'avoir comparé le module SERVI (`curl` du chemin
    `/src/…`) au fichier. ⚠ Leçon de méthode (patchs Python rejoués) : un
    guard « déjà appliqué » qui compare le texte APRÈS prettier ne détecte
    rien — ne rejouer un patch qu'après `git diff`, jamais à l'aveugle.
    ⚠ Un script Python passé en heredoc par l'outil Bash a vu ses `\n`
    réduits en vrais retours : écrire le script dans un fichier (Write)
    puis l'exécuter.
  - **IMAGES EN TROIS BLOCS ÉTABLIS (2026-10-01, plan
    `plan/classeur-images-blocs/`, retour utilisateur : « la mise en place
    des images, une vraie catastrophe… je ne veux pas réinventer la roue…
    c'est l'humain qui pose souci, il faut le guider »)**. Audit par quatre
    agents (données réelles, pratiques établies, code, genres de
    documents) : l'HABILLAGE est le mauvais modèle pour une procédure
    (iFixit, Dozuki, gabarits Word « Action | Photo », Word et Google Docs
    insèrent « aligné sur le texte ») ; avec des phrases courtes, une photo
    flottante laissait 20 à 45 mm de vide.
    - **Figure** : une image seule SUR SA LIGNE — dans un paragraphe OU en
      continuation d'une étape de liste (44 captures réelles sont écrites
      `- Cliquer…` puis `![…]` à la ligne, rangées DANS l'étape par
      Markdown) — devient `figure > img + figcaption` (convention Pandoc
      `implicit_figures`, `print/rehypeFigures.ts` ; le paragraphe est coupé
      en deux, une figure ne vit pas dans un `<p>`). ⚠ Bord du parent :
      jamais `enfants.at(i - 1)` (`at(-1)` lit le DERNIER enfant), mutation
      attrapée par un test.
    - **Légende** = le texte entre crochets ; les textes GÉNÉRIQUES ne sont
      pas imprimés (`legende.ts` : « – capture N » des 93 captures
      importées, noms de fichiers `PXL_…`). Décision utilisateur : rien
      n'est réécrit en base, la relecture signale « N images sans légende ».
    - **Taille** décidée par l'app : automatique (aucun titre) / `"petite"`
      / `"moyenne"` / `"pleine"` dans le titre de l'image ; plus de curseur
      ni de position. Hauteurs (`classeur.css`, MIROIR dans
      `miseEnPageImage.ts`) : automatique 9 cm pour une PHOTO, 15 cm pour
      une CAPTURE (son texte doit rester lisible) ; petite 33 % / 5,5 cm,
      moyenne 50 % / 8,5 cm, pleine 100 % / 17 cm ; `object-fit: contain`
      dès qu'une largeur est imposée. Photo ou capture = `data-genre`, lu
      par `ImageDocument` dans la fiche de la médiathèque (`estPhoto` : nom
      d'origine `PXL_`, `IMG_`, `DSC`…) — la pagination attend cette
      lecture comme celle de l'image.
    - **`:::photos`** (planche) : grille régulière, cases 4:3 en `contain`
      (rien rogné), colonnes posées par `rehypeBlocs` (1, 2, 3, 2 × 2,
      puis 3), texte éventuel sur une rangée entière (`photos-hors`) ;
      `paginate` la coupe ENTRE deux rangées (une rangée minimum).
    - **`:::etape`** (étape illustrée) : texte à gauche (`etape-texte`),
      photos à droite (`etape-photos`, 32 %, 6 cm) ; insécable, DÉROULÉE si
      plus haute qu'une page (`paginate` mesure une copie `data-deroule`
      posée à côté puis la RETIRE : le conteneur appartient à React).
    - **Directives** : `remark-directive` (plugin officiel) filtré par
      `remarkBlocs` en LISTE BLANCHE ; toute autre directive est remise en
      texte À L'IDENTIQUE depuis la source — sans cela « 10:30 » et
      « code:4400 » perdaient leur fin en silence (vérifié au banc).
      `::: photos` (avec espace) n'est pas reconnu : la relecture le dit.
    - **UN pipeline** (`print/pipeline.ts`) pour la page, l'impression et
      l'aide (l'aide n'avait que `remark-gfm`).
    - **Éditeur** : dialogue Légende / Cadre / Taille avec CONSEILS tirés
      de l'image (capture trop large, bandeau, image haute) et page
      miniature À L'ÉCHELLE ; boutons « Planche de photos » (plusieurs
      fichiers, bloc écrit d'un coup) et « Étape illustrée »
      (`entourerDeBloc` : la ligne ou la sélection entourée, titre laissé
      AU-DESSUS, curseur dans le bloc, puis choix de la photo) ; retouche au
      clic consciente du contexte (dans une planche, pas de taille).
    - **Relecture** : capture trop large, bandeau, capture ou image très
      haute, images sans légende (UNE alerte), bloc mal écrit / inconnu /
      jamais fermé, texte dans une planche, page remplie à moins de 50 %
      à cause d'un `===` (la pagination remonte `remplissage` et le numéro
      du saut, `PageData.saut`, via `onPagination`).
    - Aide et consignes LLM (trois exports) à jour ; le test des trois
      exports REFUSE `position=gauche|droite`.
    - Vérifié : banc des 86 documents réels (lecture seule) — 102 images
      sur 102 en figures, texte identique ; doc 89 refait en blocs par
      l'éditeur (4 pages au lieu de 7, aucun débordement) ; doc 38 :
      captures à 141-150 mm.
    - Même jour, hors images : après « Sauvegarder », l'éditeur RELIT le
      document avant de se fermer (`useEditionDocument`) — avant,
      l'ancienne version restait affichée le temps de la relecture.
    - **RECADRAGE NON DESTRUCTIF + ORIGINAL CONSERVÉ (même jour, demande
      utilisateur : « si je la recadre je perds les données de base ; garder
      le brut compressé et pouvoir remettre en forme comme je veux »)**.
      Chaque envoi écrit DEUX fichiers : la copie d'AFFICHAGE (image
      ENTIÈRE, 1600 px, WebP 0,8 — `chemin`, celle que les documents
      référencent) et l'ORIGINAL (résolution d'origine, WebP 0,85,
      `<classeur>/<uuid>.original.webp`, colonnes `original_*` de
      `classeur_images`, jamais retouché ; bucket relevé à 20 Mo —
      `supabase/classeur_images_original_2026-10-01.sql`, JOUÉ). Plus aucun
      fichier n'est coupé : le cadre est un RÉGLAGE du document,
      `cadre=x,y,l,h` (en % de l'image entière) dans le titre de l'image à
      côté de la taille (`titreImage`, `cadreDepuisTitre`, `cadreBorne`).
      `ImageDocument` enveloppe l'image : `.classeur-image` (conteneur,
      variables `--r`, `--nat`, `--cx/--cy/--cl/--ch`) >
      `.classeur-image-cadre` (fenêtre aux proportions du cadre,
      `overflow: hidden`) > `img` agrandie et décalée ; TOUTES les tailles
      en CSS par requêtes de conteneur (`cqw`/`cqh` : planche 4:3 en
      `container-type: size`), donc identiques dans la mesure, les pages
      copiées et l'impression. La retouche n'envoie plus RIEN : elle
      réécrit la ligne ; le dialogue se rouvre sur l'image entière avec le
      cadre en place (« Image entière » le retire). Médiathèque : taille de
      l'original affichée, poids total compté avec. Images envoyées AVANT
      ce jour : pas d'original (`original_* = null`), et celles déjà
      recadrées sont restées coupées. Vérifié navigateur sans enregistrer :
      fenêtre 61 × 54 mm sur une image entière de 76 × 108 mm décalée de
      −8 / −27 mm, 0 débordement ; dialogue rouvert sur le cadre. Envoi
      réel (deux fichiers) NON exercé contre la prod : à tester par
      l'utilisateur.
    - **Emplacements à remplir et cases pleines (même jour, demande
      utilisateur)**. (1) `![description](a-inserer)` (`IMAGE_A_INSERER`) :
      cadre gris clair pointillé « Image à insérer », 4:3, même structure
      que l'image (`ImageAInserer`, tailles / planche / étape sans règle de
      plus), description en légende — un PRÉ-RENDU sans les photos, rédigé
      par une personne ou par un LLM (consignes des trois exports JSON) ;
      un clic dessus dans l'éditeur ouvre l'ajout et l'image REMPLACE
      l'emplacement (légende et taille reprises) ; la relecture compte les
      emplacements vides (une alerte). (2) Dans une planche, la photo
      REMPLIT sa case par défaut (couverture centrée de la zone cadrée :
      `--wd: max(100cqw, 100cqh × r)`, ce qui dépasse est masqué, jamais
      coupé) ; le mot `entiere` dans le titre la garde entière (bandes) —
      réglage « Dans la case » du dialogue en contexte planche.
    - **DISPOSITION et interface d'image refaites (même jour, demande
      utilisateur : « repense, plus simple, une bonne UI/UX ; regarde
      comment font les autres »)** — étude de Word, Google Docs, Notion,
      Confluence, WordPress Gutenberg, Medium, Canva. UNE question « où va
      l'image ? » : au centre / à gauche du texte / à droite du texte (deux
      colonnes, jamais un habillage). `lib/classeur/disposition.ts` (PUR,
      testé) écrit la structure : centrée → côté = l'image ET le texte qui
      la précède jusqu'au titre de l'étape (sans traverser titre, bloc,
      autre image, `===`) entourés de `:::etape` / `:::etape{photo=gauche}`
      ; côté → autre côté = la seule ligne d'ouverture ; côté → centrée = le
      bloc défait (aller-retour exact, testé) ; `editionEntre` = une seule
      plage, donc un seul Ctrl + Z. Taille `grande` ajoutée (75 % / 13 cm ;
      à côté du texte : colonne petite 25 % / moyenne 33 % / grande 45 %,
      `data-largeur` posé par `rehypeBlocs`, `data-cote` par `remarkBlocs`).
      Interface à DEUX niveaux : un clic sur une image de l'aperçu ouvre la
      BARRE FLOTTANTE (`detail/BarreImage.tsx` : 3 dispositions dessinées,
      paliers de taille, Recadrer, « Mise en page… », appliqués d'un clic,
      barre qui suit l'image, Échap / clic ailleurs) ; le DIALOGUE « Mise
      en page de l'image » (ajout et « Mise en page… ») : aperçu A4 en direct
      à gauche (ou l'outil de recadrage), à droite Disposition en vignettes
      dessinées (comme Word), Taille en paliers à barre (comme Medium),
      Recadrage (« Recadrer… » / « Image entière »), Légende, « Dans la
      case » en planche ; réglage sans objet masqué ou grisé avec sa raison
      (pleine largeur → pas de côté). Le bouton « Étape illustrée » est
      RETIRÉ (la disposition le remplace). Vérifié navigateur sans
      enregistrer : centrée → gauche → petite → droite → moyenne, rendu
      `data-cote=gauche data-largeur=petite`, retour au texte d'origine
      (au mot `"moyenne"` près), dialogue ouvert sur l'état de l'image.
    - **Encadrés TYPÉS (même jour, décision utilisateur)** : syntaxe des
      alertes GitHub, `> [!WARNING]` / `[!IMPORTANT]` / `[!TIP]` /
      `[!NOTE]` en 1re ligne (`CAUTION` = attention) — Markdown standard,
      Registre y voit un encadré ordinaire. `rehypeEncadres` pose
      `data-encadre` et le mot en tête (Attention, Important, Astuce,
      Note) ; noir et blanc : Attention = cadre complet, Important = trait
      épais, Astuce / Note = trait fin gris. Bouton Encadré = MENU
      (`encadrer` dans `markdownEdition.ts`, reprend un encadré existant
      sans doubler `>` ni le type) ; l'encadré simple reste.
    - **Relecture de l'ÉCRITURE (même jour, décision utilisateur)** : ligne
      en gras seule qui joue le titre (pas une introduction finie par
      « : »), étape de liste de plus de 35 mots, émoji, case « null ».
    - **Refusé par l'utilisateur** : modèles / gabarits de document à la
      création (« pas de nouveau modèle de document »), ne pas re-proposer.
    - Doc 89 : code de la boîte à clés RETIRÉ du texte, de ses anciennes
      versions (14 supprimées, `classeur_doc89_purge_code_2026-10-01.sql`)
      et des 11 points de restauration qui le portaient (code remplacé par
      « (retiré) », `classeur_points_purge_code_2026-10-01.sql`) — JOUÉS le
      2026-10-01 sur demande explicite de l'utilisateur. Contrôle : plus
      aucun « 4400 » en base hors le code postal 44000 du Registre de
      Sécurité.
    - **Classeur d'ESSAI n° 24 « Essai mise en page (lorem ipsum) »
      (2026-10-03, demande utilisateur)** : 3 chapitres (31, 32, 33),
      documents 90 à 99, 15 images fictives dessinées (photos `PXL_…`,
      captures) envoyées par `televerserImage`. Créé par l'assistant dans
      Chrome avec la session de l'utilisateur ; à supprimer sur demande
      (ce classeur et ses images seulement). Emplacement vide = silhouette
      d'image (soleil + montagnes) sur fond gris.
      Chapitre 34 « Tout ce qu'un document sait faire » (même jour,
      demande utilisateur) : VITRINE en 10 documents (100 à 109) — titres et
      texte, listes et cases, encadrés, tableaux, images seules, images à
      côté du texte, planches, code/formules/diagrammes, mise en page
      automatique, modèle de procédure complète ; chacun montre la syntaxe
      (bloc de code) puis le rendu, photos en emplacements « Image à
      insérer ». À tenir à jour quand une fonction de document s'ajoute.
    - **SCHÉMAS Mermaid longs (même jour, demande utilisateur : « voir
      comment l'app encaisse »)** — doc 107 enrichi (horizontal/vertical,
      simple/complexe). Mesuré AVANT : horizontal chargé à 190 × 23 mm
      (illisible), vertical chargé à 164 × 941 mm (débordait, rogné).
      `lib/classeur/mermaidMiseEnPage.ts` (pur, testé) + `MermaidBlock`
      (conteneur `.classeur-mermaid`, `--l` largeur naturelle, `--r`
      proportions) + `renderMermaid` : (1) tenu dans la colonne ET 205 mm
      de haut, jamais agrandi ; (2) organigramme trop réduit (< 60 %)
      essayé dans l'AUTRE sens LR ↔ TD, le plus lisible gardé
      (`data-retourne`) ; (3) trop haut mais lisible en largeur → DÉCOUPÉ
      par `paginate` (type `schema`, `splitSchema`) en tranches = copies
      décalées sous `overflow: hidden`, coupées ENTRE deux cases
      (`coupesSchema`, boîtes `g.node` / étiquettes ; une case plus haute
      que la place est coupée sous elle), affiché à 70 %
      (`ECHELLE_DECOUPE`, miroir CSS). Doc 107 : 10 → 7 pages, aucun
      débordement. RÉVISÉ le 2026-10-04 après revue des pages par
      l'utilisateur (« sur plusieurs pages, pas très beau ») : DESSIN
      COMPACT (`mermaid.initialize` : texte 12 px ≈ 9 pt comme le
      document — Mermaid écrivait en 16 px —, espacements resserrés ;
      mesuré : l'espacement ne gagne presque rien, ce sont les losanges à
      deux lignes qui prennent la hauteur) ; seuil de lisibilité 0,67
      (≈ 6 pt) ; découpé à 75 % (≈ 7 pt) ; coupe au MILIEU du plus grand
      vide du dernier quart de la place ; mentions « Suite page suivante ▼
      » / « ▲ Suite du schéma » de hauteur fixe (`HAUTEUR_SUITE_PX`,
      comptées) ; jamais un bout de schéma sous 40 % de page en bas, ni une
      queue sous un quart de page (la coupe remonte juste assez — un
      partage à parts égales, essayé, vidait la moitié de la page) ; un
      schéma « page » qui dépasse de peu se RÉDUIT (≥ 70 %, toujours
      lisible) pour finir la page (`--hmax`, `schemaReduit`, connu de la
      règle des titres via `reductionMinimale`) ; relecture : « schéma
      découpé, coupez-le en deux » (`InfoPage.schemas`). Fait établi : un
      organigramme de 33 étapes ne tient PAS lisiblement sur une page A4
      (≈ 3 pt) ; découper ou le scinder sont les seules voies.
    - **AUDIT du 2026-10-04 (3 agents : versionnage, mise en page, rendu
      vu par un utilisateur)** — corrigé (`12a2184` + suivant) :
      versionnage (document neuf qui passait en 2.0, étapes comparées par
      texte et ordre, négations, marqueurs/uuid hors décompte, plancher de
      10 mots, écriture gardée par `updated_at` — `ecrireDocumentVersionne`),
      remplacement d'image STRICT sur la ligne visée, pagination
      (introduction emportée seulement si elle tient, schéma réduit aussi
      sur la page neuve, réduction limitée au schéma direct d'un `pre`,
      tranche jamais plus haute que la place, bandes = tout libellé),
      pastilles (mesure « 2.5 tonnes » exclue, reste du titre en
      `.titre-texte` sinon le `##` en flex perdait ses espaces), cache v3.
      Deux DÉBORDEMENTS ANCIENS trouvés par un contrôle plus strict (hauteur
      RÉELLE de `.pdf-prose` ≤ 236,6 mm et bas du pied ≤ 287,2 mm — le
      contrôle « éléments sous le haut du pied » ne les voyait pas, le pied
      étant poussé avec le contenu) : (1) la marge basse du DERNIER bloc
      n'était pas annulée (zone de contenu en flex, pas de fusion) alors que
      `paginate` ne la compte pas → `.pdf-prose > :last-child { margin-bottom:
0 !important }` ; (2) une étape qui tient seule sur une page mais pas
      avec son titre était posée entière → déroulée. Contrôle strict : 22
      documents (89, 79, 90-109) conformes. Remarques de l'audit visuel
      NON appliquées (décisions utilisateur antérieures ou contenu) : V 1.0
      pâle (opacité 0,3 demandée), pied de page (gardé), six niveaux de
      titre, étapes du doc 89 à deux niveaux (`##`/`###` mélangés : contenu,
      pas moteur), tableau de contrôle à remplir au stylo (lignes basses).
    - **REMPLACER une image (2026-10-03, « aussi simple que changer un
      texte »)** : barre de l'image → « Remplacer » (fichier de
      l'ordinateur ou image de la médiathèque, `ImagesDialog` en mode
      `remplacement`), ou fichier DÉPOSÉ sur l'image de l'aperçu (sur un
      emplacement gris : il le remplit). `remplacementImage` : seul le
      chemin change, légende/taille/ajustement/disposition gardés, cadre
      retiré ; Ctrl + Z ; l'ancienne reste en médiathèque.
    - **Revue visuelle par 5 agents (2026-10-03)** sur les 31 pages du
      classeur d'essai (captures PNG assemblées, zoom CSS 2,2 + `zoom`
      d'outil en deux moitiés) : verdict 6-7/10 « propre mais outil
      maison ». Corrigé : titres gras NON soulignés ; corps 10 pt /
      interligne 1,45 (`PAGE_FONT_SIZE`/`PAGE_LINE_HEIGHT`, UNE source pour
      la page et la mesure) ; cases à cocher vides (le contrôle natif
      s'imprimait en carré NOIR, lu coché) ; pas de ligature dans le code ;
      tableaux à filets horizontaux, plus serrés, colonnes FIGÉES entre
      morceaux (`colgroup` mesuré + `table-layout: fixed`), 3 lignes min.
      par morceau ; encadré simple plus léger que les typés, Note en
      pointillé, ⚠ devant Attention ; capture bordée d'un filet gris ;
      image d'une étape de liste alignée sur son texte ; panorama / photo
      très haute gardés ENTIERS dans une case (`ajustementApplique`, hors
      [0,6 ; 2,4]) ; fonds imprimés (`print-color-adjust: exact`) ; Mermaid
      en noir et blanc sans cadre ; pagination : un paragraphe court
      (≤ 3 lignes ou fini par « : ») qui ANNONCE une figure, une planche ou
      une étape la suit sur la page suivante ; relecture : page remplie à
      moins de 60 % sans `===`, pointée sur le bloc qui a sauté.
      **Refusé par l'utilisateur** (pochettes plastique, pas de
      perforation) : marge de reliure, en-tête réduit après la page 1, pied
      de page refait — ne pas re-proposer. Écartés faute de source établie :
      réduction automatique d'une image pour la faire tenir (aucun outil de
      référence ne le fait), échelle constante des captures (à rediscuter).
    - **Même jour, décisions utilisateur** : (1) CADRE NOIR 0,75 pt autour
      de TOUTE image (« propre et pro ») — `outline` sur la fenêtre de
      l'image (n'entre pas dans la mesure), trait de CASE en planche,
      pointillé gardé pour un emplacement ; (2) un EMPLACEMENT gris ouvre la
      MÊME barre qu'une image (disposition, taille) avec « Insérer une
      image » (ordinateur ou médiathèque) qui le remplit SANS dialogue,
      légende/taille/place gardées (`remplacerParFichier` avec
      `IMAGE_A_INSERER`) — l'ancien circuit `remplirEmplacement` est
      retiré ; la barre d'un emplacement le retrouve par sa LIGNE (chemin
      partagé), et `ajusterImage` rend la nouvelle ligne quand un bloc
      `:::etape` l'a décalé ; (3) NUMÉROS EN PASTILLE
      (`print/rehypePastilles.ts` : TOUT niveau de titre `#` à `######`,
      élargi le même jour ; « 1. », « 1) », « 1.2 », « 1.2.3. », numéro en
      gras « **4.** » compris — le titre est lu comme un seul texte ;
      Markdown inchangé ; « 3 vannes » sans point exclu). Style
      PAR NIVEAU (demande utilisateur : « le rond ne correspond pas à tous
      les modes », puis retouches du même jour) : `#` case GRISE chiffre
      noir collée à gauche du bandeau, séparée par un filet blanc ; `##`
      CARRÉ à bordures ouvert en bas, posé sur le trait de section qui le
      ferme (`h2[data-etape]` en flex, carré étiré jusqu'au trait) ; `###`
      CARRÉ à bordure, élargi pour un numéro long (le rond, essayé deux
      fois, est refusé : ne pas le reproposer) ; `####`+ chiffre suivi
      d'un point. Numéros jusqu'à 6 chiffres par niveau (« 1991 »,
      « 123456 », décision utilisateur) : les cases s'élargissent
      (`white-space: nowrap`) ; une année suivie d'un point devient donc un
      numéro ; (4) classeur
      d'essai : TOUTES les images fictives remplacées par des emplacements
      (les 15 fichiers restent en médiathèque, « Non utilisées »).
      L'en-tête de page sera retravaillé plus tard À L'INITIATIVE de
      l'utilisateur : ne pas y toucher d'ici là.
    - **Titres : un style par niveau (même jour, demande utilisateur)** —
      `#` capitales espacées 13 pt sur BANDEAU gris #e2e2e2 pleine largeur
      (« surlignage », sans trait, révisé le même jour) ; `##` 12,5 pt gras
      - trait noir 0,75 pt ; `###` 11 pt gras sans trait ;
        `####` petites capitales 8,5 pt gris foncé ; `#####` 9 pt gras gris ;
        `######` 8,5 pt italique gris (sans style, ils dépassaient `####`). Usage réel mesuré :
        `##` 330, `###` 190, `#` 40, `####` 1. Doc 89 : 4 pages, aucun
        débordement.
    - **CARTOUCHE + VERSION X.Y des documents (même jour, décision
      utilisateur)** : l'en-tête d'une page de DOCUMENT devient
      `print/CartoucheDocument.tsx` — version SOBRE (la première, encadrée
      avec une case grise, refusée : « très moche, version trop importante,
      cartouche trop fort ») : titre et description CENTRÉS comme avant,
      filet gris fin dessous, « V 1.0 » (décision utilisateur : « juste un V »)
      en 7 pt gris dans le coin haut droit — dans EXACTEMENT les 19 mm de
      l'ancien en-tête + sous-titre (`A4Page` prop `version`) — pagination
      inchangée ; les autres pages gardent `PageHeader`. Classeur, chapitre,
      établissement et date restent au pied (refus du doublon). Numéro
      calculé SANS IA par `lib/classeur/versionDocument.ts` (forme ≤ 3 mots
      = inchangé ; contenu, image, titre, description, CHIFFRE changé =
      +0.1 ; étape, partie, encadré Attention/Important, > 30 % des mots =
      X+1.0), appliqué par `avecVersion` dans `service.ts` à TOUTE écriture
      d'un document (updateItem, restaurerItem, sauvegarde) depuis l'état en
      base : il part toujours du numéro actuel, une reprise donne un NOUVEAU
      numéro. Base (`classeur_version_documents_2026-10-03.sql`, JOUÉ par
      l'utilisateur, 5/5) : colonnes `version_majeure/mineure/raison`,
      `version/raison` figées dans l'historique, trigger
      `classeur_version_monotone` (un numéro ne recule jamais). Aperçu
      d'édition = numéro que prendra l'enregistrement ; Historique = « v2.0
      · étape ajoutée ». Vérifié Chrome sans enregistrer (doc 89 : forme
      1.0, 55 → 57 °C 1.1, étape ajoutée 2.0, base inchangée). ⚠ Le
      vérificateur de débordement compte à tort une image RECADRÉE (l'img
      dépasse sa fenêtre masquée) : regarder `overflow` du parent.
  - Mesuré : PNG 3,2 Mo → WebP 106 ko en 610 ms. Non couvert, à dire si
    demandé : les points de restauration et la fusion JSON ignorent les
    fiches d'images ; les exports Markdown/JSON portent des chemins que
    Registre (bureau) ne saura pas afficher.
- **Éditeur des documents pour non-initiés (2026-09-27, demande
  utilisateur : « le Markdown n'est pas inné, simplifier au maximum »)** :
  barre `detail/BarreMiseEnForme.tsx` (titres 1-3, gras/italique/barré,
  puces/numéros/cases/encadré, lien, tableau, séparateur, saut de page,
  puis Image/Médiathèque) qui ÉCRIT le Markdown ; logique PURE dans
  `lib/classeur/markdownEdition.ts` (chaque action rend une `Edition` :
  plage, texte, sélection ; boutons en BASCULE ; un bloc est isolé par des
  lignes vides — un `---` collé sous du texte en ferait un titre).
  Raccourcis Ctrl + B / I / K, Entrée qui continue une liste (sort sur un
  élément vide), Tab/Maj + Tab qui décale une liste (hors liste, Tab garde
  son rôle d'accessibilité). ⚠ L'édition passe par
  `execCommand('insertText')` pour que Ctrl + Z annule un clic de la barre ;
  `setRangeText` n'est qu'un repli (jsdom). Bouton « ? » dans l'en-tête en
  édition → `dialogs/AideMiseEnFormeDialog.tsx` : chaque exemple « vous
  tapez / sur la page » est rendu par le vrai moteur et `.pdf-prose`
  (figé par un test de rendu). Le rendu Markdown est INCHANGÉ : un retour
  simple colle toujours les lignes (le tuto l'explique) — `remark-breaks`
  changerait la mise en page des documents existants et l'interop Registre.
  Titre et description d'un document en édition : plus d'encart au-dessus
  de l'éditeur, crayon de l'en-tête (à côté du « ? ») →
  `dialogs/TitreDocumentDialog.tsx`, qui ne fait que reporter dans le
  brouillon (écrit par Sauvegarder). Les trois autres pages de détail
  gardent leur encart `DetailFields`.
  Zone d'édition NON redimensionnable (`resize-none`, `[field-sizing:fixed]`
  contre le `field-sizing-content` du `Textarea` shadcn) : à partir de
  `xl`, la grille éditeur + aperçu REMPLIT la zone qui défile (flex
  `min-h-0`, 360 px au moins ; `useHauteurJusquEnBas` retiré le
  2026-10-04), chaque colonne défile en interne ; en dessous, 60 dvh.
- **En-tête FIXE + contenu qui défile (décision utilisateur du
  2026-10-04, remplace l'en-tête collant essayé le même jour, « pas
  beau »)** : accueil d'un classeur (même jour), page d'un chapitre et
  quatre pages de détail dans
  `components/classeur/PageAvecEnTete.tsx` — en-tête (titre, recherche,
  boutons) hors défilement, zone `overflow-y-auto` dessous (messages,
  grille, aperçu), barre au bord droit SOUS l'en-tête, gouttière stable des
  deux côtés (boutons alignés). Rangée de `ClasseurShell` en `min-h-0` : le
  `<main>` ne défile plus sous `/classeur/$id` (routes en `PageContainer
fillHeight`), la colonne des chapitres à hauteur de fenêtre.
- **Éditeur : ne plus perdre de travail (2026-09-27, points 1 à 5 de la
  liste NUMÉROTÉE `plan/classeur-editeur-ameliorations/00-INDEX.md` —
  l'utilisateur demande par numéro, ne jamais renuméroter)**. Tout vit dans
  `detail/useEditionDocument.ts` :
  - (1) quitter avec des modifications = confirmation
    (`dialogs/AbandonModificationsDialog.tsx`, défaut = continuer) : bouton
    Annuler, navigation (`useBlocker` + `withResolver`), onglet fermé
    (`enableBeforeUnload`). « Modifié » se mesure contre l'état AU DÉBUT de
    l'édition, jamais contre le cache (un refetch ne doit rien inventer).
    Sauvegarder sans modification sort sans écrire (ni point de restauration).
  - (2) `sauvegarderDocumentSiInchange` (service) : `update … eq(updated_at,
base)` ; 0 ligne → relecture pour départager conflit / supprimé / refus
    RLS (un `update` refusé par la RLS ne lève PAS d'erreur). Conflit →
    `dialogs/ConflitDocumentDialog.tsx` (revenir, garder ma version = écrase
    via `updateItem`, voir la sienne ; « Copier mon texte »). Pas de nom de
    l'auteur : les tables n'ont pas d'`updated_by`. Testé par simulateur
    (`sauvegardeDocument.test.ts`, mutation « sans filtre » attrapée).
  - (3) brouillon de secours `lib/classeur/brouillon.ts` : `localStorage`,
    clé PAR COMPTE et par document (poste partagé), 7 jours, écrit 500 ms
    après la frappe et aussitôt sur `pagehide`/onglet caché, effacé à la
    sauvegarde ou à l'abandon ; proposé (jamais appliqué d'office) par un
    bandeau à la réouverture ; il garde SA `base`, donc reprendre un
    brouillon périmé mène au dialogue de conflit, pas à un écrasement.
  - (4) insertion d'image par `appliquerQuandLibre` (`detail/
editionTextarea.ts`) : `execCommand('insertText')` une fois le dialogue
    d'origine FERMÉ (`[data-state="open"]` seulement ; minuterie, pas
    `requestAnimationFrame`, suspendu fenêtre masquée) → Ctrl + Z la retire.
    Le retrait d'une image SUPPRIMÉE reste hors historique, volontairement.
  - (5) indicateur « Non enregistré » / « Aucune modification » à gauche
    d'Annuler (`statut` de `DetailActions`).
    Point 13 (même jour) : l'éditeur est en police NORMALE de l'app (plus
    de `font-mono`, décision utilisateur). Décisions sur la suite, notées
    dans le plan : 6, 9, 10 refusés (rester en noir et blanc, Markdown
    officiel), 7 refusé sauf outil qui n'écrit que du tableau Markdown
    standard, 8 en attente.
    Point 7 FAIT (même jour, « fais ton truc avec le tableau ») : le bouton
    Tableau ouvre `dialogs/TableauDialog.tsx`, grille vide ou PRÉ-REMPLIE
    avec le tableau sous le curseur (`trouverTableau`) ; la validation écrit
    du tableau GFM standard (`lib/classeur/tableauMarkdown.ts` :
    `ecrireTableau` protège `|`, aplatit les retours, CONSERVE les
    alignements `:---:` ; lecture tolérante, lignes courtes complétées, jamais
    tronquées) via `insererTexteEnBloc` + `appliquerQuandLibre` (Ctrl + Z).
    Vérifié sur « Dégradations constatées – prix » (20 lignes) : relire puis
    remplacer sans rien changer ne modifie QUE le séparateur (`|----|` →
    `| --- |`). Refusés le même jour : 11, 14, 15.
    Points 16 à 19 FAITS (même jour). 16 : `rehypeLignesSource`
    (`lib/classeur/print/lignesSource.ts`) pose `data-ligne` sur chaque
    élément rendu — les pages A4 étant des COPIES HTML, l'attribut les suit ;
    ⚠ tout composant Markdown surchargé doit transmettre ses props (`p` le
    fait) ; chaque `===` devient 3 lignes rendues (`ligneRendueVersSource` /
    `ligneSourceVersRendue` compensent). Clic dans l'aperçu → `allerALigne`
    (défilement du textarea MESURÉ sur un miroir invisible) ; curseur → bloc
    de l'aperçu montré s'il est hors vue (`selectionchange`) ; la synchro
    proportionnelle se tait 400 ms après un défilement piloté. 17 : bouton
    masquer/afficher l'aperçu (≥ lg). 18 : `lib/classeur/relecture.ts`
    (image supprimée, lien vide, tableau aux cases en trop ou au séparateur
    invalide, titre sauté ; blocs de code ignorés), repliable sous la barre,
    clic = aller à la ligne, jamais bloquant.
    CORRECTIONS MÉCANIQUES (2026-10-24, demande utilisateur : « si elle sait
    reconnaître un souci, elle peut sûrement le corriger ») : un point qui n'a
    qu'une bonne réponse porte `Alerte.correction` (lignes `avant` gardées
    comme garde, `apres`), bouton à côté du point et « Corriger les N points
    simples » en tête, appliqués par `appliquerCorrections` en UNE édition
    (Ctrl + Z) : gras → titre, titre sauté, émoji, lien vide, bloc mal écrit
    ou mal nommé, texte sorti d'une planche, `===` inutile, image disparue →
    emplacement, image très haute → taille auto, tableaux (séparateur, null,
    ligne courte). Jamais à l'import. Ce qui demande le sens (étape longue,
    légende, recadrage, phrase sur le LLM) n'en a pas : c'est le LLM, à qui
    les RÈGLES D'ÉCRITURE de `consignes.ts` (miroir, 35 mots par étape)
    demandent de les respecter et de les signaler à l'audit. 19 : « N pages » discret
    (`onPageCount` de `DocumentPages`). 23 refusé.
    Point 22 FAIT : `mentionVersion` = LA DATE SEULE « jj/mm/aaaa » (fuseau
    de Paris ; l'utilisateur a refusé tout texte et l'heure) ; date du jour
    dans l'aperçu d'édition → prop `mention` de
    `A4Page`, positionnée en ABSOLU dans la marge basse (sous le pied de
    page, centrée, opacité 0,2, à 6,5 mm du bord — à 3,5 mm les
    imprimantes la coupaient, 2026-09-28) : hors flux, la pagination ne la
    voit pas ;
    posée par `DocumentPages` depuis `ItemPages`, `DocumentCard` et
    `DocumentDetail`. Refusés aussi : 8 (retour à la ligne simple), 12
    (menu « / »).
    Points 20-21 FAITS : table `classeur_document_versions`
    (`supabase/classeur_versions_documents_2026-09-27.sql`, JOUÉ, 5/5 ;
    bloc identique en §7 de l'autorité) écrite par le trigger definer
    `private.classeur_document_version` après tout changement de titre,
    description ou texte, quel que soit le chemin ; état d'avant conservé
    au 1er enregistrement (`etat_initial`) ; auteur FIGÉ en clair (prénom
    nom / nom affiché, jamais l'e-mail : les lecteurs ne lisent pas les
    profils des autres) ; 50 versions par document ; lecture rang ≥ 1, AUCUN
    grant d'écriture (insert direct → 42501, testé en transaction annulée).
    Clé `classeurKeys.versions` EXCLUE du cache disque (noms de collègues,
    `PREFIXES_SENSIBLES`). UI `dialogs/HistoriqueDocumentDialog.tsx` +
    `lib/classeur/diff.ts` (LCS ligne à ligne, préfixe/suffixe communs
    retirés, repli des parties inchangées, propriété « le diff reconstitue
    les deux versions » testée) ; « Reprendre cette version » = l'éditeur
    s'ouvre dessus avec la base ACTUELLE, rien n'est écrit avant
    Sauvegarder. ⚠ Doublons de patchs rejoués retirés ce jour : interface
    `DbImage` (types.ts) et bloc Médiathèque de `classeur_2026-09-25.sql`.
    Vérifié navigateur sans rien écrire (base et points de restauration
    inchangés). ⚠ Fenêtre Chrome non affichée = captures en échec et
    animations de sortie figées (`data-state="closed"` reste dans le DOM) :
    contrôler par script, ne pas conclure à un défaut de l'app.
- **TYPES DE CLASSEURS (2026-11-16, REMPLACE l'accès par classeur ci-dessous ;
  migration `20261116120000_classeur_visibilite`, décisions utilisateur)** :
  colonne `visibilite` = public (la page décide : lecture lit, écriture modifie
  TOUS les publics, gestion gère) / privé (son AUTEUR seul ; la gestion NON
  admin ne voit PAS les privés des autres) / gestion (gestion de la page
  seule) ; l'admin voit et gère tout. Exceptions par personne et `acces_tous`
  NE SONT PLUS LUS (table et colonne gardées) ; bouclier Accès et
  `AccesClasseurDialog` retirés. Type et auteur changés par l'auteur et la
  gestion, vers ou depuis Gestion par la gestion seule ; auteur = tout compte
  qui a la page, MÊME EN LECTURE (il lit sans modifier, décision utilisateur),
  sauf un classeur de gestion : quelqu'un qui a la gestion (`classeur_garde`, 23514 / 42501 ;
  `classeur_stamp` ne fige plus l'auteur d'un CLASSEUR). La RLS refuse qu'un
  compte se cache un classeur (lecture de la ligne neuve) : déposé dans « Mes
  privés », un classeur devient privé ET à soi. Niveau `gestion` sur un
  classeur = le gérer (supprimer, réordonner, restaurer) : admin, gestion de
  la page sur public/gestion, auteur d'un privé. Miroir exact :
  `lib/classeur/droits.ts` (`niveauEffectif(moi, classeur)`, `rangementVers`,
  `sectionsVisibles`). Liste `/classeur` : un tableau par type (Publics, Mes
  privés, Privés des autres pour l'admin, Gestion), colonne Auteur
  (`classeur_personnes` ouverte à tout compte de la page, jamais sur disque),
  glisser une ligne vers un autre tableau = la ranger. « Modifier le
  classeur » porte Type et Auteur. ⚠ `classeur_niveau_de(id, uuid, text)` :
  le 3e paramètre, nommé `p_acces_tous`, porte la VISIBILITÉ. Tests :
  `04_classeur_acces` (1 524), `supabase/snippets/verif_classeur_acces.sql` (40/40).
- **ACCÈS PAR CLASSEUR (2026-09-28, remplace le modèle « Affichage » du
  26/09 ; plan `plan/classeur-acces-par-classeur/`)**. Règle validée par
  l'utilisateur : **niveau effectif = le plus petit de (droit sur la PAGE,
  droit sur le CLASSEUR)** ; gestion de la page et admin : tout. Droit sur
  le classeur, par priorité : exception de la personne (`classeur_acces`,
  aucun/lecture/ecriture, dans les DEUX sens — y compris retirer le
  créateur), sinon créateur → écriture, sinon `classeur_classeurs.acces_tous`
  (défaut `lecture` = bascule ; `aucun` = « Privé »). Source de vérité
  UNIQUE en base : `private.classeur_niveau_de(id, created_by, acces_tous)`
  (⚠ la policy de lecture de `classeur_classeurs` l'appelle avec les
  COLONNES de la ligne : une recherche par `id` rendait invisible la ligne
  en cours d'insertion et refusait toute création — trouvé à la
  répétition) ; `classeur_niveau(id)`, `classeur_lecture_ok`,
  `classeur_write_ok` (même nom qu'avant : les policies d'écriture suivent),
  `classeur_chapter_read_ok`, `classeur_gestion_ok`. Lecture filtrée sur
  TOUT le contenu : classeurs, chapitres, 4 familles d'éléments,
  médiathèque, points de restauration (copies complètes), versions,
  fichiers du stockage (sinon un classeur masqué reste lisible par ses
  à-côtés). Trigger `private.classeur_garde` : `acces_tous`, `deleted_at`,
  `sort_order` du classeur = gestion seule (42501), « privé » à la création
  forcé à `lecture` hors gestion. Journal : `log_row_change` sur
  `classeur_acces` et sur `acces_tous`. RPC `classeur_personnes` (gestion,
  prénom/nom/droit de page, JAMAIS l'e-mail). Réservé gestion côté UI (la
  base ne peut pas distinguer une restauration d'une saisie) : restaurer
  un point, supprimer un point. Autorité : `classeur_acces_2026-09-28.sql`
  (JOUÉ) = §8 de `classeur_2026-09-25.sql` (EN DERNIER : il remplace les
  lectures « rang ≥ 1 ») ; les fichiers images et versions sont alignés
  (ne jamais y remettre « rang ≥ 1 »). Matrice `supabase/snippets/verif_classeur_acces.sql` :
  25/25, rejouable, s'annule toute seule (exception finale), 3 mutations
  vérifiées détectées ; `supabase/snippets/verif_advisor` 11/11 (13 aides), `supabase/snippets/verif_complet`
  20/20. Côté app : `lib/classeur/droits.ts` = miroir exact
  (`niveauEffectif`, `capacites`, propriétés fast-check),
  `useDroitsClasseur` (tout `false` tant que classeur ET `useMesAcces` ne
  sont pas chargés), `useDroitsPageClasseur` ; `dialogs/
AccesClasseurDialog.tsx` (bouclier dans la barre du haut de l'accueil,
  à côté du crayon « Modifier le classeur », gestion) ; option Privé à la création (gestion) ; liste : suppression et
  ordre = gestion, cadenas « lecture seule », icône « Privé ». Clés
  `['classeur','acces',…]` exclues du disque. ⚠ **Cache PAR COMPTE**
  (`lib/queryPersist.ts`, `changerDeCompte` appelé par `applyUser`) : le
  cache n'est restauré que pour le compte qui l'a écrit
  (`bo.query.cache.proprietaire`, lu face à la session `sb-*-auth-token`),
  vidé (mémoire + disque) à chaque changement de compte et à la
  déconnexion — jamais sur une panne (même compte). Avant ce jour, B
  pouvait voir depuis le cache ce que A avait lu sur le poste partagé.
- **Liste des classeurs `/classeur` EN TABLEAU (décision utilisateur du
  2026-10-19, « genre tableau, avec le style de l'app » ; remplace la colonne
  de cartes de Registre du 2026-09-26)** : `ClasseurList`, grammaire des
  tableaux de RepJour (carte `rounded-xl border bg-card`, en-tête
  `bg-muted/50`, classes partagées avec la silhouette par
  `TABLEAU_CLASSEURS` de `PageShapes.tsx`). Pas de titre de page. En-tête
  à droite comme Caisse / Lits bébé (`PageHeader actionsAlign="end"`) :
  Nouveau classeur (outline sm, libellé, écriture), puis `ButtonGroup`
  d'icônes : « ? » (« Comment ça marche », POUR TOUS, contenu
  `ClasseurListHelpPanel` selon les droits) et Importer (icône seule,
  reçoit aussi un .json déposé). Colonnes :
  classeur (icône, nom = vrai lien, établissement), Modifié le (jj/mm/aa,
  ≥ 640 px), Accès (gestion :
  Privé / Tous en lecture / Tous en écriture ; compte en écriture : son
  niveau ; absente en lecture seule ; ICÔNE seule, intitulé de colonne
  vide, libellé en infobulle et pour les lecteurs d'écran — Privé œil
  barré, Tous en lecture œil, Tous en écriture personnes, Modification
  crayon, Lecture cadenas), Exporter / Supprimer (gestion). La
  LIGNE entière ouvre le classeur au clic et SE GLISSE pour réordonner (gestion ; souris 5 px, doigt appui long ; aucune poignée, demande du même jour). Le clic qui termine un glisser est arrêté par dnd-kit lui-même (testé).
  Colonnes Chapitres et Documents RETIRÉES le même jour (décision
  utilisateur : un document compte 1 qu'il fasse 1 ou 50 pages, les
  feuilles ne comptent pas — le chiffre trompait). Date : `fetchStatsClasseurs`
  (UNE lecture sur `classeur_chapters` avec le `classeur_documents` le plus
  récent) agrégée par `agregerStats` (pur, testé), clé `classeurKeys.stats()`,
  lue APRÈS la liste ; place réservée pendant la lecture.
  `ActionCard` est SUPPRIMÉE (plus aucun usage).
  HAUTEUR (même jour, « comme les pages analytiques ») : bornage
  d'`AnalytiqueTable` — à partir de `lg` la carte descend jusqu'au bas de la
  fenêtre et son corps défile, en-tête collant opaque (trait en ombre) ; sous
  `lg`, flux naturel. Les lignes gardent leur hauteur (pas d'étirement comme
  les 12 mois). Chaîne `lg:min-h-0` : route, `ClasseurList`, carte ; classes
  dans `TABLEAU_CLASSEURS` (carte, defilement, thead), partagées avec la
  silhouette. La silhouette de route de la liste n'a plus de titre.
  MENU D'UN CLASSEUR (même jour, demande utilisateur) : clic droit sur la
  ligne SEULEMENT (bouton « ⋯ » refusé : « je veux juste le clic droit » ;
  plus de colonne Actions, Exporter et Supprimer sont dans le menu) — Ouvrir, Modifier le classeur, Accès,
  Copier pour une IA (2026-10-19), Exporter en JSON, Supprimer. Tout est TOUJOURS listé, grisé avec sa raison
  (« Lecture seule », « Gestion seule ») selon `capacites(niveauEffectif)`,
  miroir des RLS ; droits pas encore lus = grisé. Au doigt : appui long =
  menu, sauf sur une ligne qui se glisse (gestion), où il reste au glisser
  (`pointerType`) — la gestion n'a donc pas ce menu au doigt.
- **Accueil d'un classeur (décision utilisateur du 2026-10-04, remplace la
  colonne de 28 rem de Registre du 2026-09-26)** : les chapitres ne sont PAS
  répétés dans la page (ils vivent dans la colonne de gauche, pleine
  hauteur, 20 rem — « trop petite » à 16 rem). En-tête FIXE
  (`PageAvecEnTete` : titre, sous-titre, recherche, Modifier / Accès /
  Supprimer), zone qui défile dessous (alertes de `ClasseurDashboardActions`
  passées par le prop `messages`, puis le contenu) ; en-tête, alertes et
  panneau sur la MÊME largeur `max-w-3xl` centrée (bords alignés).
  **PANNEAU EN LISTE, façon page de réglages (même jour, décision
  utilisateur : la grille de tuiles 2, 2, 3, 2 était « éclatée », hauteurs
  inégales, tuile pointillée qui détonnait — ABANDONNÉE, ne pas la
  reproposer)** : ⚠ RÉVISÉ le 2026-10-05 (demande utilisateur : « un gap
  entre les parties au lieu de tout fusionner ») — UNE CARTE PAR SECTION,
  séparées par `gap-6` (`SECTIONS_ACCUEIL_CLASSEUR`), intitulé AU-DESSUS de
  sa carte (`LIGNES_SECTION_CLASSEUR` porte la carte) ;
  `PANNEAU_ACCUEIL_CLASSEUR` ne sert plus qu'aux résultats de recherche ;
  quatre sections à intitulé en capitales SANS phrase
  d'aide : **Contenu** (Nouveau chapitre si écriture, carré d'icône teinté
  `primary`, pas de pointillé ; Images du classeur) ; **Imprimer** (Classeur
  complet = aperçu couverture + sommaire + chapitres, puis Télécharger le
  PDF / Imprimer ; Sommaire, lui aussi un aperçu) ; **Échanger et
  sauvegarder** (Exporter en JSON, Importer (libellé « Importer un JSON » jusqu'au 2026-10-20) avec dépôt de fichier :
  fond `primary/10` et « Déposez le fichier ici », Exporter en Markdown) ;
  **Historique et sécurité** (Points de restauration, Corbeille si
  écriture). `LigneAction` : `h-14` (`h-16` au doigt) pour TOUTES, carré
  d'icône 32 px, titre et description sur une ligne (descriptions COURTES,
  sans troncature à 1100 px ; sous `sm` la description passe sur deux
  lignes dans la même hauteur au lieu d'être coupée), chevron à droite,
  `Loader2` pendant l'action. Résultats de recherche dans la même carte, en
  lignes de même forme. Places réservées (`LigneActionSquelette`, même
  hauteur) dans LEUR section tant que les droits ne sont pas lus ; la
  silhouette `FormeClasseurDashboard` dessine le même panneau (9 lignes).
  Libellés de Registre
  conservés (« Export en cours... »).
- **Points de restauration (2026-09-26, demande de l'utilisateur : « de
  vraies sauvegardes, faciles, une dizaine, mineures et majeures »)** :
  `classeur_merge_history` n'est plus l'historique des seules fusions mais
  la table des points de restauration, typés par `kind`
  (`supabase/classeur_points_restauration_2026-09-26.sql`, JOUÉ ; autorité
  `classeur_2026-09-25.sql` à jour). Un point = l'export JSON v2 complet
  (~43 ko pour le Registre de Sécurité, colonne `taille` posée par trigger),
  restauré par `restaurerInstantane` (fusion en remplacement).
  - `auto` (mineur) : pris AVANT la première écriture d'une session, au plus
    un par quart d'heure et par classeur, par la garde `definirGardeEcriture`
    posée dans `service.ts` — TOUTE écriture du service l'appelle
    (`avantEcriture(ref)`), quel que soit l'écran ; résolution
    élément → chapitre → classeur mémorisée ; jamais bloquante
    (`console.warn`). Suspendue par `sansPointsAuto` pendant une fusion ou
    une restauration (`pointsAutoGarde.ts`, compteur : réentrant).
  - `manuel` (majeur) : nommé par l'utilisateur dans le dialogue ; toujours
    écrit. `fusion` et `securite` (majeurs) : inchangés, typés.
  - Quotas `QUOTAS = {auto: 10, majeur: 10}` (`entreesAElaguerParGenre`) ;
    à quota majeur atteint, les `securite` partent avant les jalons. La RLS
    delete autorise le rang `ecriture` sur les SEULS points `auto` (sinon
    l'historique d'un compte écriture grandirait sans borne) ; un 42501
    arrête l'élagage sans erreur.
  - Dédoublonnage : un point non manuel n'est pas écrit s'il est égal au
    DERNIER point, tous genres confondus (`instantaneEgal`, `updated_at`
    ignorés). Leçon du contrôle navigateur : comparer au dernier point du
    même genre laissait passer un auto identique au manuel pris 40 s avant.
  - Choix assumé « avant la session » plutôt qu'« après chaque écriture » :
    l'état d'arrivée est l'état courant, figé par le prochain point ; un
    point par frappe coûterait un instantané complet à chaque sauvegarde.
  - ⚠ `SOURCE_SAUVEGARDE` vit dans `merge/history.ts` (seul). Le simulateur
    de `audit.property.test.ts` porte `kind`/`label`/`taille`.
- **Menu contextuel des chapitres + suppression avec sauvegarde
  (2026-09-28, demande utilisateur)** : clic droit sur un chapitre de la
  colonne (`ChapterSidebar`, droit d'écriture seulement — sinon le menu du
  navigateur reste) → Modifier (`ChapterDialog`, celui de la barre de la
  page chapitre) / Supprimer. `dialogs/SuppressionChapitreDialog.tsx` sert
  AUSSI au bouton de la barre (l'ancien `ConfirmDialog` est retiré) :
  point de restauration `manuel` « Avant suppression du chapitre « … » »
  coché par défaut et pris AVANT `softDeleteChapter` — s'il échoue, rien
  n'est supprimé (testé) ; copie ZIP Markdown téléchargeable à la demande ;
  avertissement si la sauvegarde est décochée. Supprimer depuis la colonne
  le chapitre ouvert ramène à l'accueil du classeur.
- **Tactile / téléphone / tablette (audit par 3 agents, 2026-09-28 ;
  signalement utilisateur : « en faisant défiler un chapitre au doigt,
  j'attrape un document »)**. Cause : un seul `PointerSensor` à 5 px (il
  capte AUSSI le doigt) + `touch-none` sur les cartes ENTIÈRES. Désormais
  `dnd/useCapteursClasseur.ts` : `MouseSensor` 5 px + `TouchSensor` appui
  long 250 ms / tolérance 8 px + clavier, partagé par `DndProvider` et
  `ClasseurList` ; cartes en `CLASSES_CARTE_GLISSABLE` (touch-manipulation,
  pas de loupe iOS) ; ⚠ un bouton DANS une carte glissable arrête
  `onMouseDown`/`onTouchStart` (`neDemarrePasDeGlisser`), plus
  `onPointerDown` que ces capteurs n'écoutent pas ; `touch-none` gardé sur
  la seule poignée des chapitres (qui arrête `pointerdown` pour ne pas
  ouvrir le menu contextuel Radix, appui long 700 ms). Tailwind v4 met
  `hover:` sous `@media (hover: hover)` : les actions `opacity-0
group-hover:` étaient INVISIBLES mais CLIQUABLES au doigt →
  `pointer-coarse:opacity-100` partout (cartes, liste, poignée, case de
  sélection agrandie). Voies au doigt ajoutées : bouton « Sélectionner »
  (`useSelection.commencer`, mode ouvert sans élément coché ; Échap ne vide
  pas la sélection si un menu/dialogue est ouvert), « Déplacer vers… »
  (menu des autres chapitres, seule voie sous 1024 px où la colonne est un
  tiroir), « Importer des fichiers .md/.txt » (`useDropZone().importer`),
  « Supprimer le classeur » dans la barre de l'accueil (gestion), boutons
  Décaler/Ramener (sous-listes) au doigt (légendes souris / doigt sous la
  grille d'un chapitre RETIRÉES le 2026-09-30, demande utilisateur : « c'est
  de trop »), « Privé »/« Lecture » en texte au doigt. Écran : éditeur
  en deux colonnes à partir de `xl` (1280) seulement, bouton de l'aperçu à
  toute largeur ; aperçu d'impression `items-center-safe` (page plus large
  que l'écran atteignable) ; préparation d'image et 10 dialogues bornés en
  `dvh` avec défilement ; cartes d'action sur 2 lignes sous `sm` ;
  squelettes sans débordement ; tiroir `w-[85vw] max-w-80`. Rien de ce qui
  S'IMPRIME n'a changé. Garde-fou : `useCapteursClasseur.test.tsx`.
  En-têtes (même jour, « boutons à droite, bien en responsive ») :
  `actionsAlign="end"` sur les `PageHeader` du chapitre et des détails
  (le repli par défaut écartait les groupes aux deux bords sous 640 px au
  doigt, un groupe tombait à GAUCHE) ; accueil d'un classeur : recherche à
  gauche + boutons (Modifier, Accès, Supprimer) à droite sur UNE ligne,
  plus de boutons dans l'en-tête ; sous 640 px, chapitre = créer +
  sélectionner + menu « ⋯ » (le reste), document en édition = Sauvegarder
  en icône, « Non enregistré » en point, flèche Retour masquée — avant, à
  la souris (une seule ligne imposée par `PageHeader`), « Nouvel élément »
  et le tiroir sortaient de l'écran par la gauche. Mesuré à 309 px : tout
  entre 16 et 293 px.
  Bouton du tiroir des chapitres (même jour) : sur la LIGNE DU TITRE à
  toute largeur (`PageHeader` range `leading` avec le bloc titre dans une
  rangée `items-stretch` ; seules les pages du Classeur passent `leading`,
  rendu inchangé ailleurs), en `outline`, 48 px de large, aussi haut que
  titre + sous-titre (`self-stretch`).
  Page d'un chapitre (même jour) : comme l'accueil, recherche à gauche et
  boutons à droite sur UNE ligne (plus d'actions dans le `PageHeader`) ;
  sous 640 px en mode sélection, le compteur est retiré de l'écran
  (`max-sm:sr-only`, toujours annoncé aux lecteurs d'écran).
  Non fait (à rediscuter) : `PageHeader` partagé (tiroir sur sa propre
  ligne sous `sm`), zoom de grille au doigt, croix des dialogues, pages A4
  petites sur téléphone (pincement du navigateur), clavier virtuel.
- **Audit de sécurité du 2026-09-28** (agent catalogue + agent code + tests
  d'attaque en transaction annulée) : aucune faille critique. Base :
  `supabase/classeur_securite_2026-09-28.sql` (autorité §9, APRÈS §8) —
  `id` en `generated always` (un `id` choisi reprenait un classeur supprimé
  physiquement et ses fichiers), horodatages bornés à now()+5 min, création
  hors gestion forcée non supprimée et en fin de liste, CHECK chemin d'image
  ↔ `classeur_id`, versions qui suivent un document ou un chapitre déplacé,
  `search_path` vide ; ⚠ `classeur_images_table`, `classeur_points_restauration`
  et `classeur_proprietaire` (2026-09-26) portent « NE PLUS REJOUER » :
  chacun rouvrirait l'accès, et `supabase/snippets/verif_classeur_acces.sql` (33 contrôles)
  échoue désormais s'ils ont été rejoués. Client : `messageErreur` ne montre
  plus JAMAIS le message brut d'une erreur de la base (tables, contraintes),
  image Markdown externe remplacée par un encart (la CSP la bloquait déjà),
  SVG Mermaid assaini par DOMPurify (chargé à la demande, `foreignObject`
  gardé, vérifié identique au brut dans Chrome), `getIcon` par `Object.hasOwn`.
  Écartés sciemment : iframe d'impression non « sandboxée » (même origine,
  contenu déjà rendu dans la page, risque de casser l'impression), brouillons
  gardés à la déconnexion (c'est leur raison d'être, clé par compte).
  Questions de conception laissées ouvertes : un classeur supprimé
  doucement reste lisible et modifiable par ses ayants droit (seule
  l'interface le masque) ; déplacer un chapitre vers son propre classeur
  en garde l'écriture après un retrait de droits.
- **FONCTIONS DU 2026-10-04** (plan `plan/classeur-fonctions-2026-10-04/`,
  exécuté en autonomie à la demande de l'utilisateur ; décisions D6-D27 PRISES
  PAR L'ASSISTANT et listées dans `D-decisions.md`, toutes réversibles — à
  revoir avec l'utilisateur). Aucun SQL joué, aucune écriture en base.
  - **Import LLM** (`EchangeJsonDialog`, `ApercuImport.tsx`, `detail/DiffTexte.tsx`
    extrait de l'Historique, noir et blanc) : diff par document, case pour
    refuser, « version prévue », « N ignorés à votre demande ». Refus par clé
    stable (`cleAction` : `kind:id`, création `nouveau:kind:position:titre#n`),
    filtré DANS le planificateur (`filtrerPlan`) avant le test « aucune
    action » et avant le point de restauration : tout refuser = aucune
    écriture ni point. Relecture avant import (`alertesRelecture(…, 'import')`,
    image hors médiathèque = « inventée par l'IA ? », `a-inserer` jamais,
    aucune alerte d'image tant que la médiathèque charge). ~~Demandes toutes
    prêtes (`llmDemandes.ts`, `_metadata.demande`)~~ **RETIRÉES le
    2026-10-19** à la demande de l'utilisateur (« pénibles ») : fichiers
    supprimés, une clé `demande` d'un ancien fichier est ignorée (voir
    « Échange avec un LLM »).
  - **Fusion — E9 à E11** (en tête de `merge.ts`) : un élément ou un chapitre
    local n'est apparié qu'UNE fois (un LLM qui coupe un document en deux
    gardait l'uuid sur les deux moitiés : la 2e écrasait la 1re, moitié
    perdue) ; un apparié par titre n'adopte plus l'uuid du fichier ; en
    portée chapitre, un uuid d'un élément d'un AUTRE chapitre est retiré
    (créé comme nouveau + avertissement) — avant, il était déplacé et écrasé.
    ⚠ **`uuid` est UNIQUE sur TOUTE la table** (4 familles, chapitres,
    images), pas par classeur : « Importer classeur » écrit désormais ses
    créations SANS uuid (il échouait en 23505 sur l'export d'un classeur
    existant), un élément déplacé vers un autre classeur reçoit un uuid NEUF
    (sinon le point de restauration de l'origine ne se restaurait plus : 23505) — la règle « uuid jamais réécrit » a donc UNE exception, le
    transfert entre classeurs. Filet général (`executerPlan`,
    `estDoublonUuid`) : une CRÉATION refusée pour un uuid déjà pris ailleurs
    (export d'un autre classeur fusionné, restauration) est réessayée UNE
    fois sans uuid, avec « N éléments ont reçu un nouvel identifiant » ;
    jamais pour une autre contrainte ni un 42501.
  - **Impression** : sélection d'un chapitre (`selectionImpression.ts`,
    ordre du chapitre) ; « Imprimer les modifications » depuis une date
    (étape 5) **RETIRÉE le 2026-10-04 à la demande de l'utilisateur (trop
    complexe à utiliser), ne pas reproposer** — carte, dialogue,
    `modifiesDepuis`, `fetchVersionsDepuis`, clé `['classeur','modifies']`
    supprimés, aucun SQL n'avait été créé ⚠ REVENU le 2026-11-13 À LA
    DEMANDE de l'utilisateur sous une forme SANS DATE : « Documents
    modifiés » (accueil du classeur, barre et menu d'un chapitre) imprime ce
    dont l'EMPREINTE imprimée a changé depuis la dernière impression sur ce
    poste et ce compte (`impressionsSuivies.ts`, `useImpressionsSuivies`,
    `localStorage`, jamais `updated_at` qui bouge au réordonnancement) ;
    toute impression d'un chapitre, d'une sélection, d'un élément ou du
    classeur complet la retient (`PrintPreview onImprime`), « Déjà à jour,
    ne pas imprimer » aussi. Même jour : UN SEUL export Markdown, par une
    fenêtre de choix (`ExportMarkdownDialog`, accueil et chapitre) : un
    seul fichier ou un par document, avec ou sans images ; `exporterMarkdown`
    rend un `.md` nu quand il n'y a qu'un fichier sans image à joindre,
    sinon un ZIP (`images/`, `../images/` par chapitres) ; sans images,
    chaque image devient sa légende (`retirerImages`). Fabriquer de VRAIS fichiers PDF (ZIP de
    PDF par dossiers) a été ABANDONNÉ par l'utilisateur le même jour
    (« si trop chiant, abandonne ») : l'impression du navigateur reste la
    seule sortie PDF ; nom de fichier PDF « Classeur - Titre »
    (`nomFichierImpression`, noms réservés Windows avec extension).
    ⚠ **« Télécharger le PDF » RETIRÉ le 2026-10-08 à la demande de
    l'utilisateur (« trop complexe »)** : bouton de l'aperçu, accès directs
    (document, chapitre, sélection, `autoTelecharger`), `pdfDirect.ts`,
    `estimationPdf.ts` et la dépendance html2canvas-pro supprimés ;
    « Imprimer » redevient le bouton PRINCIPAL de `PrintPreview`, avec une
    aide d'une ligne (Enregistrer au format PDF comme imprimante = vrai PDF
    vectoriel). NE PAS reproposer de PDF en images ; la voie serveur (Chrome
    sans écran) a été présentée et jugée trop complexe. Gardés :
    `nomFichierImpression` / `<title>`, l'attente de la pagination, le zoom.
    Historique de la fonction retirée, pour mémoire —
    **« Télécharger le PDF »** (D19 RENVERSÉE par l'utilisateur le
    2026-10-04 → voie B navigateur) : bouton outline à côté d'Imprimer dans
    `PrintPreview`, « Création du PDF… (3 / 12) » ; `pdfDirect.ts` (import
    dynamique, html2canvas-pro + jspdf eux aussi) attend la pagination et
    les polices, capture chaque `.a4-page` À PART dans le clone (sortie de
    l'aperçu, `fixed` en haut à gauche, sans `transform`/`zoom`, autres
    pages exclues), échelle 2 (densité de l'écran, ≤ 3), JPEG 0,92 pleine
    page A4, `pdf.save(« Classeur - Titre.pdf »)`. Texte EN IMAGE (l'aide le
    dit : texte sélectionnable = Imprimer puis « Enregistrer au format
    PDF »). Images privées : rechargées par `new Image(blob:)`, jamais par
    `fetch` (vérifié dans le code de la librairie). ⚠ html2canvas-pro 2.5.1
    rogne l'`outline` d'un élément en `overflow: hidden` (le cadre noir des
    images disparaissait) : `redessinerContoursMasques` le redessine par un
    calque en `border` dans le clone. Mesuré Chrome : doc 104 4 p. 565 ko
    4,3 s ; doc 107 (Mermaid, libellés présents, tranches correctes) 8 p.
    1,1 Mo ; doc 38 (captures réelles) 8 p. 1,9 Mo 7-8 s. ⚠ On
    n'imprime plus pendant la pagination : `data-pagination="en-cours"` posé
    par `DocumentPages`, bouton « Préparation… », `attendrePagination` (15 s),
    `waitForMermaid` borné à 10 s — avant, un document dont les images ou le
    schéma n'étaient pas prêts MANQUAIT à l'impression sans message.
  - **Zoom de l'aperçu** (éditeur seulement) : `lib/classeur/zoom.ts`,
    `useZoomApercu` (`ZoomApercu.tsx` SUPPRIMÉ le 2026-10-08) ; Ctrl + molette / Ctrl + 0 / = / −
    seulement au-dessus de l'aperçu, ⚠ jamais avec Alt (AltGr = Ctrl + Alt
    sous Windows : le « @ » AZERTY était avalé) ; mémorisé par poste.
  - **Corbeille** (`corbeille.ts`, `CorbeilleDialog`, carte avec le droit
    d'écriture) : restauration en FIN de chapitre, orphelin avec son
    chapitre ou un autre (`OptionsCorbeille`, `restaurerAvecChapitre`).
    ⚠ `avantEcriture` passait par `fetchItem`, qui exclut les supprimés : le
    point auto d'une restauration était SAUTÉ en silence.
  - **Transfert vers un autre classeur** (`transfert.ts` pur,
    `transfertExecution.ts`, `TransfertDialog`, `MenuDeplacerVers`) :
    déplacer (update `chapter_id`, historique suivi) ou copier (version 1.0) ;
    écriture exigée des DEUX côtés ; images copiées par `storage.copy`
    (affichage + original, jamais `upsert`), chemins réécrits SANS toucher au
    cadre (pas `remplacementImage`) ; points des deux classeurs ; retour
    arrière des copies sur échec. La garde des points oublie la résolution
    élément → classeur après un déplacement.
  - **Fiabilité** : TOUTES les écritures du service sont relues (0 ligne =
    42501), y compris `moveItems`, `updateItem`, `ecrireDocumentVersionne`,
    suppressions douces (`supprimerDoucement` : déjà supprimé = succès, date
    du collègue gardée), réordonnancements, restaurations de la fusion.
    `useDroitsClasseur` est tout `false` tant que les exceptions d'accès ne
    sont pas lues (avant : erreur de lecture = droits ouverts).
  - Tests : simulateur PostgREST partagé `lib/classeur/test/simulateurSupabase.ts`
    (RLS ligne à ligne, unicité émulable par `check`, stockage, pannes) ;
    Stryker étendu à `lib/classeur` (départ 71,9 %). À faire par
    l'UTILISATEUR (écritures réelles) : un import avec refus, une
    restauration depuis la corbeille, un déplacement et une copie vers un
    autre classeur, un vrai « Enregistrer au format PDF ».
  - **AUDIT « répond-il à la demande ? » (même jour, après le signalement
    de l'utilisateur « je ne vois que Imprimer, pas Générer le PDF »)** —
    leçon : trancher à la place de l'utilisateur dans le sens le plus
    PRUDENT a produit des fonctions plus PETITES que ce qu'il avait accepté.
    Renversés : D19 (RETIRÉ ensuite le 2026-10-08, voir plus haut ; bouton « Télécharger le PDF » PRINCIPAL, html2canvas-pro
    - jsPDF, `pdfDirect.ts` ; accès en 1 clic depuis un document, un
      chapitre, une sélection via `PrintPreview autoTelecharger` ; Annuler,
      `rendreLaMain` entre deux pages, avertissement au-delà de 40 pages ;
      `filtreClone` : html2canvas-pro clonait TOUT le document à chaque page —
      64 pages : gel de ~3 min → 14-21 s, 0 pixel de différence), D25 (import
      du classeur COMPLET avec comparaison, refus, relecture —
      `MergePreviewDialog` sur `ApercuImport`, `appliquerFusion({exclus})` ;
      demandes LLM à l'export complet, `ExportJsonClasseurDialog`,
      `DemandesLlm.tsx` — demandes et `DemandesLlm.tsx` RETIRÉS le
      2026-10-19, l'import du classeur complet a désormais un mode « Fichier
      rendu par une IA », voir « Échange avec un LLM »), D27 (zoom aussi en lecture et dans l'aperçu
      d'impression, ajusté à la largeur sur téléphone). ⚠ Page d'un document :
      AUCUN contrôle de zoom à l'écran (barre retirée à la demande de
      l'utilisateur), Ctrl + molette et Ctrl + 0 seulement, comme la grille
      d'un chapitre ; « N pages » revenu dans l'en-tête en édition. Le
      aperçu d'impression : plus AUCUN bouton de zoom (retirés le 2026-10-08 à la demande de l'utilisateur), pages seulement ajustées à la largeur sur écran étroit. « Copier vers un autre classeur »
      est une entrée VISIBLE du menu (plus caché derrière Déplacer). Échap
      dans un dialogue ne vide plus la sélection (`useSelection` en capture).
      Gestion de la page jamais bloquée par une lecture d'exceptions en échec.
      Images exclues de l'invalidation après écriture (`invaliderClasseur` :
      ~93 téléchargements évités). Messages des nouveautés sans « » ni tiret
      cadratin (l'ancien Classeur en garde : harmonisation à décider).
- **Squelettes** : variante `classeur` de `RouteSkeleton`, forme choisie par
  `paramsClasseur(pathname)` (liste, tableau de bord, chapitre, détail) ;
  silhouettes `FormeClasseurListe`, `FormeClasseurDashboard`, `FormeChapitre`,
  `FormeDetail` dans `PageShapes.tsx`, relevées sur le DOM des boards, qui y
  DÉLÈGUENT (le chapitre transmet son `gridStyle` de zoom).
- **UI alignée le 2026-09-25 soir** sur la grammaire des autres pages
  (retour utilisateur « les boutons n'ont pas le style des autres pages ») :
  `PageHeader` + `ButtonGroup` de boutons icône outline avec `Tip`
  (`IconAction`), création en outline sm avec `Plus` + libellé, aucun bouton
  plein dans un en-tête, états vides en carte compacte, tiroir des chapitres
  ouvert depuis le `leading` du PageHeader sous `lg` et nom du classeur en
  sous-titre de Navbar (`useNavbarSubtitle`), pages A4 encadrées `bg-card`.

## Planning du staff — portage du prototype (2026-10-27)

Page `/planning` : portage du prototype `C:\Users\Pierre-Louis\Desktop\planning`
(FastAPI + OR-Tools CP-SAT + SQLite, convention HCR). Plan, décisions D1-D11 et
spécification du front : `plan/planning-portage-2026-10-27/` (00-INDEX, A-spec,
B-conventions-ui). Fait en binôme avec la session du prototype, qui reste la
référence des règles (`docs/regles-hcr.md` là-bas).

- **Moteur** (`lib/planning/`, pur) : `temps.ts` (minutes RÉELLES depuis le lundi,
  Europe/Paris codée à la main, règle UE, comme Python `fold=0`), `regles.ts` (SEUL
  endroit des chiffres HCR), `verificateur.ts` (oracle indépendant), `semaine.ts`
  (`analyser`, `preparerGeneration`, `aPoserFixes` ; sorties aux noms de l'API du
  prototype), `generateur.ts` = le modèle CP-SAT traduit en MIP (mêmes contraintes,
  mêmes poids) résolu par **HiGHS** (`highs@1.15.3` exact, WebAssembly 3,5 Mo) dans
  `solveur.worker.ts`. ⚠ Une règle changée = `regles.ts` + `generateur.ts` +
  `verificateur.ts` + un test accepté ET refusé, comme dans le prototype.
- **Preuves** : 134 tests portés de pytest ; oracle différentiel HORS DÉPÔT (il lit
  la vraie base) : `analyser` rend exactement ce que rend le Python sur 7 semaines
  réelles, et trois semaines générées à la suite ont la même couverture (35/35),
  0 infraction, un écart aux contrats pas plus grand. Pour le rejouer : copier
  `planning.db`, `PLANNING_DB=<copie> python -m uv run python <script>` côté
  prototype, comparer au TypeScript (scripts dans le scratchpad de la session du
  2026-10-27, à réécrire au besoin ; ne JAMAIS commiter ce qui lit les vraies données).
- **Base** (migrations `20261027110000_planning_schema`, `…120000_planning_import`) :
  9 tables `planning_*`, absences UNE LIGNE PAR JOUR. Droits de la page `planning` :
  lecture = voir ; écriture = faire le planning (shifts, jours d'absence, générer,
  valider, vider) ; gestion = + paramétrage et verrous. Semaine verrouillée figée
  par trigger pour TOUS (PL423), passé refusé (PL409), un shift par personne et par
  jour (contrainte différable : échange en une transaction), un jour d'absence
  retire le shift du jour, un code horaire modifié fait suivre les shifts à venir.
  Opérations multi-lignes en RPC `security invoker`. Erreurs PL400/409/423 écrites
  en clair pour être montrées telles quelles (`lib/planning/erreurs.ts`). Tests
  pgTAP `05_planning` (35) ; les aides `private.planning_*` sont listées dans
  `00_socle` et `supabase/snippets/verif_advisor` (n° 9).
- **Données** : les VRAIS NOMS ne vont jamais dans le dépôt (seed = hôtel fictif de
  `demo.py` ; tests = pseudonymes). L'import du prototype (`planning_importer`,
  scripts d'export, « Importer le prototype ») est RETIRÉ le 2026-11-01 : la
  prod est la référence depuis le 27/10.
- **Copie de la prod en dev** : le planning est copié TEL QUEL, vrais noms compris
  (décision utilisateur du 2026-10-27 : « sinon c'est confusant »). `anonymiser.sql`
  ne touche jamais une table `planning_*` (figé par `copier-prod-plan.test.ts`).
  Depuis la livraison du 2026-10-27, la PROD est la référence du planning.
- **Cache** : `['planning']` dans `PREFIXES_SENSIBLES` (noms, absences dont maladie).
- **Écrans** (`components/planning/`) : vue mois (défaut, comme le prototype), vue
  semaine, paramètres en sous-routes (`/planning/equipe|postes|horaires|besoins`),
  fil de messages propre à la page (`Messages.tsx`, le back office n'a pas de
  toasts). Horaires fixes posés à l'ouverture d'une semaine à venir (écriture) :
  personnel à jours fixes sans shift dans la semaine, OU avec un jour
  « Travaille » à venir resté vide (`joursFixesManquants`, demande
  utilisateur du 2026-10-31 : une semaine commencée par un ancien calcul est
  complétée ; ajoute sans rien retirer). Un shift retiré exprès sur un jour
  « Travaille » revient donc à la réouverture : y poser un repos ou une
  absence.
- **Paramètres (audit UI/UX du 2026-10-28, « des scroll bars dans tous les sens »)** :
  les quatre écrans sont dans `PageAvecEnTete` (déplacé du Classeur vers
  `components/shared/`) : en-tête fixe, UNE zone qui défile, barre au bord droit,
  gouttière stable. Codes, motifs et postes = listes compactes
  (`reglages/ListeCompacte.tsx`), le réglage s'ouvre dans un VOLET ; codes à
  choisir par `ChoixCodes` (rangés par famille) ; fiche d'une personne avec un
  sommaire collant (`SommaireFiche`) ; Besoins (refait le même jour, « utile mais
  mal présenté ») : deux vues « Par poste » / « Matin et soir », et on choisit CE
  QU'ON RÈGLE (personnes nécessaires / apprentis et stagiaires / en plus si besoin ;
  au moins / au plus) : UN compteur par case, jamais trois empilés ; Équipe en
  tableau par catégorie.
  Mesuré : Horaires 9 300 → 2 700 px. Ne pas revenir à des cartes toujours ouvertes.
  **Besoins REFAITE le 2026-10-31** (retour utilisateur : « imbitable, je ne
  sais pas ce que tu attends de moi » ; un clic sur l'ancien bouton « » »
  avait recopié le lundi sur le week-end dans trois réglages dont deux
  invisibles, sans retour possible). Modèle des logiciels RH (Skello,
  Planday) : UN poste à la fois en onglets, grille semaine type (horaires ×
  jours), UN chiffre par case (personnes nécessaires) ; un clic ouvre le
  panneau de la case : compteur, « Options » (places apprentis ou
  stagiaires, en plus si besoin, repérées « +1 app. » / « +1 si besoin »
  dans la case), « Appliquer à : toute la semaine / lundi au vendredi /
  samedi et dimanche » (copie EXPLICITE) ; menu « ⋯ » d'une ligne (vider) ;
  **Annuler / Rétablir** (en-tête, Ctrl + Z / Ctrl + Y,
  `parametres/besoins/historique.ts`) ; « Présence minimum » sous la grille
  (matin / soir / nuit × jours, repère vert ou orange). RETIRÉS, ne pas les
  remettre : sélecteur « Vous réglez » (trois couches), « Par poste / Par
  cycle », bouton recopier le lundi, barre collée, `ConsignesPresence.tsx`.
  `PageAvecEnTete` : zone `relative` (un `sr-only` absolu allongeait la page,
  deux barres de défilement).
- **École des apprentis** (2026-10-27, décision utilisateur : « pas toujours une
  semaine sur deux, pas toujours stable ») : calendrier JOUR PAR JOUR sur l'année
  scolaire dans la fiche (`equipe/ecole.ts`, `CalendrierEcole.tsx`), samedi compris ;
  « Dates du CFA » colle le document de l'école (`lireDatesCfa`), qui fait foi sur la
  plage qu'il couvre ; le rythme N/M qui écrasait tout est RETIRÉ (ne pas le remettre) ;
  un shift posé sur un nouveau jour d'école est annoncé puis signalé à l'enregistrement.
  Repos des apprentis et stagiaires (décisions utilisateur du 2026-10-27) : leur
  ligne est vide sauf l'école tant que la semaine n'est pas REMPLIE
  (`semaineRemplie` : un shift qui n'est pas un horaire fixe de la semaine type,
  posé par la génération ou à la main ; après une purge, il ne reste que les
  fixes) ; une fois remplie, leurs jours libres sont des repos comme pour les
  autres, week-end d'une semaine entière d'école compris. Le week-end entre deux semaines d'école n'est plus un repos
  fixe du moteur (règle du prototype retirée). Un extra n'a jamais de repos
  déduits. Une case vide n'est « Repos » que si c'est posé dans la fiche ou déduit.
- **Consignes de présence matin / soir** (2026-10-27, demande utilisateur :
  « lundi 2 et 2… samedi 3 ou 4 le matin ») : table `planning_consignes`
  (jour, période, minimum, maximum), `planning_horaires.periode`
  (matin / soir / nuit / null) (`code_rouge` RETIRÉ le 2026-10-31 : plus de rouge), `planning_postes.presence`
  (Réception et Club). Compte les personnes AUTONOMES (pas les soutiens) des
  postes cochés, selon la période du code (sans code : heure de début,
  `presence.ts`). Générateur : contrainte souple des deux côtés,
  `POIDS_PRESENCE_MINUTE` par minute, `coutConsigne` plafonné sous le coût des
  heures dues (un CDI dû reste placé, au pire en trop) ; depuis le 2026-10-29
  les consignes sont un CONTRÔLE de la somme des besoins (D1, voir plus bas),
  pas un second système de besoins. Écrans : carte « Présence du matin et
  du soir » en tête des Besoins, pastilles sous chaque jour (semaine), points
  sous chaque jour (mois), section dans « Points d'attention ». Données de
  l'hôtel (33 codes, consignes, adjoints sur M6 / M9, historique juillet →
  25/10 tiré des PDF) injectées en DEV seulement : une copie de la prod ou un
  `db:reset` les efface ; rien n'est en prod tant que l'utilisateur ne l'a pas
  décidé.
- **Réglages cohérents (2026-10-28/29, plan `plan/planning-coherence-2026-10-28/`,
  décisions D1-D19 de l'utilisateur dans `D-decisions.md`)** : chaque réglage a
  UN endroit et un sens écrit, l'app dit elle-même ce qui ne colle pas.
  - **Codes permis** : UNE fonction, `eligibilite.ts` (`codesPermis`), pour le
    moteur, le vérificateur, les menus, la fiche et la semaine type ; poste ∩
    fiche, SANS repli. Liste vide = « Tous » (`TousOuCertains` : « Tous » /
    « Seulement ceux-ci », jamais un vide implicite ; pas de migration). La
    fiche ne choisit que parmi l'union des codes de ses postes. Code fixé =
    strict et signalé (D12).
  - **Contrôle** : `coherence.ts` (`verifierReglages` → points { gravité,
    écran, texte, lien }), pastille + panneau « À vérifier » groupé par écran
    (`ControleReglages`, `PanneauControle`), liens `?ouvrir=` vers le volet et
    `salarie-<id>.<partie>` vers la partie de la fiche. Menu des paramètres
    dans l'ordre de réglage, numéroté et coché ; « Prêt à générer ».
  - **Places à pourvoir** : `raisonsPlaces.ts` (une phrase + un lien par
    règle), « Placer quelqu'un » sur le poste et le code de la place.
  - **Données à ranger** : `donneesARanger.ts`, shifts qui contredisent les
    réglages (aperçu puis Confirmer, semaines verrouillées exclues, jamais un
    poste tenu en soutien).
  - **École** (décision utilisateur du 2026-10-29 : « les heures d'école sont
    considérées comme des journées de travail complètes ») : un jour d'école
    vaut UNE JOURNÉE DE CONTRAT, `journeeContrat` (`regles.ts`, seule
    source) = 8 h pour un contrat à journée étoile (> 35 h), contrat / 5
    sinon (35 h : 7 h), au moins 8 h pour un forfait jours ou un extra
    (valeur prudente). Dans `heuresDues`, il est décompté comme un jour
    d'absence (même calcul que le prototype : 39 h + 2 jours = 3 × 8 h, moins
    1 h si l'étoile tombe sur un jour qui reste ; 35 h + 2 jours = 21 h) ;
    dans R-SEMAINE-MAX (vérificateur ET générateur, L6222-24), il compte la
    même journée (écart voulu avec le prototype) : dues et plafond restent
    d'accord. École + absences sur les 5 jours du contrat = rien de dû. Plus
    AUCUNE durée réglable par personne : la colonne `heures_ecole_jour`
    (migration jamais livrée) est retirée, ne pas la remettre.
  - **Ordre de décision du générateur** (en tête de `generateur.ts`, écrit à
    l'écran) : loi (dur) > place nécessaire (`coutPlaceVide`, DÉRIVÉ des
    autres poids) > matin / soir > contrats (heures dues > 6e jour > heures en
    plus) > titulaire avant dépannage (`coutDepannage` = par minute +
    `PART_FIXE_DEPANNAGE` au-dessus de tout le confort, aucune prime de jour
    habituel sur un dépannage) > confort (équité week-ends, soirs, matins
    tôt ; repos accolés). Équité sur les 4 dernières semaines à poids égal
    (`SEMAINES_EQUITE`, `equitesAvant`, lues en une fois par
    `fetchSemainePourGeneration` ; semaine hors contrat ou en congés = sa
    part ; soirs et matins tôt ramenés à la part de contrat ; décision
    utilisateur du 2026-10-29). Soutien jamais seul (D13-D14). Un poids changé :
    relire `coutPlaceVide` et les tests de paliers. Repos de 35 h lu avec la
    semaine d'avant-avant (`avantAvant`) ; non chargée = borne prudente
    (lundi 0 h de la semaine d'avant). Écart voulu avec le prototype : le
    différentiel ne tient plus sur l'école et les paliers.
  - **Mode manuel (décisions utilisateur du 2026-10-30, révise D16)** : clic
    droit (mois, semaine) et volet « Modifier le shift » montrent TOUS les
    codes de la personne en UNE liste, chaque code une seule fois (« sinon
    c'est confusant » : les rubriques par poste, essayées le même jour,
    répétaient les mêmes codes ; ne pas y revenir), rangée par moment
    (`grouperHoraires`). Liste = union des postes de la fiche
    (`rubriquesDeLaCase` = `codesPermis` par poste, brique interne ;
    `codesUniques`, `codesCase.ts`). Poste DÉDUIT par `posteDeduit` : celui du
    shift (ou de la place à pourvoir) s'il permet le code, sinon le meilleur
    niveau de la fiche (titulaire, dépannage, soutien), puis le poste du
    shift à niveau égal. Le poste n'est JAMAIS affiché dans les listes de
    codes (code et horaires seulement, décision utilisateur du 2026-10-30 :
    « certains employés ont plusieurs postes, pourquoi afficher l'un plus
    que l'autre » ; l'étiquette essayée le même jour est retirée, ne pas la
    remettre). Exception (décision utilisateur du même jour) : un code qui
    ferait CHANGER de poste un shift existant le dit sur sa ligne, « Passe en
    Supervision » (`changePoste`), et le volet « Ce shift passe de Club à
    Supervision. » ; jamais en silence. Repos et absences posés d'un clic
    comme un code (demande utilisateur du 2026-10-31, `motifsDuJour`) :
    le REPOS posé à une date est un motif de nature `repos` (migration
    `20261031100000_planning_motif_repos`, motif « R · Repos », sans
    décompte : aucune heure due retirée), montré EXACTEMENT comme le repos
    de la semaine type (tasse, « Repos ») mais retirable ; « Repos
    exceptionnel » reste une absence. **Un repos se valide comme un shift**
    (demande utilisateur du même jour, migration
    `20261031140000_planning_repos_valides`) : repos FIXE = toujours validé
    (rien à basculer) ; repos DÉDUIT = proposition (pointillés), « Valider »
    l'écrit en base (motif repos, validé) ; repos POSÉ = colonne
    `planning_absences.epinglee` (posé à la main : validé). Un repos en
    proposition part avec les shifts proposés (génération,
    `preparerGeneration`, et Effacer) ; il compte dans les propositions.
    RPC `planning_valider_avec_repos` (l'ancienne `planning_valider` y
    renvoie). Semaine verrouillée : rien en pointillés. Groupe « Repos » en tête du clic
    droit, « Absences » en bas, même ordre dans le volet ; l'école jamais
    (fiche) ; un motif « forfait » seulement pour le forfait jours
    (cadres) ; rien sur un jour figé par la semaine type. Volet : code permis sur plusieurs postes = choix
    segmenté « Réception | Club » sous la liste ; section Poste pour
    l'horaire spécifique seulement. Jamais un poste hors fiche, sauf celui du
    shift existant. La coupure de 11 h (12 h mineur) est permise à la main
    AVEC son alerte sur la ligne, jamais choisie d'office ; jamais en
    automatique (générateur inchangé, le vérificateur signale le shift posé).
    Les autres raisons restent bloquantes. La génération propose,
    l'utilisateur valide (D18).
- **Cycles et codes remplaçants (2026-10-30, plan `plan/planning-cycles-2026-10-30/`,
  décisions D1-D16 de l'utilisateur, exécuté en essaim de 5 vagues)** : « je
  t'impose des besoins et des codes, tu dois jouer avec les outils ; si tu ne
  trouves pas, laisse vide, à l'impossible nul n'est tenu ». Les besoins par
  code RESTENT. Cycle d'un code = sa famille (`cycles.ts`, `cycleDe`, seule
  source). Un shift posé compte pour le besoin de son cycle, même poste, même
  jour (`correspondances` en deux passes : code exact puis cycle ;
  `code_demande` → survol « M6 au lieu de M3 »). Le moteur crée des créneaux
  REMPLAÇANTS `r<besoin>-<code>` (`place = b…`, autres codes du poste du même
  cycle, middle seulement pour un middle, code sans famille jamais) ; ordre
  D13 figé par paliers : titulaire code exact < titulaire autre code
  (`POIDS_REMPLACANT` 2 000, option A) < dépannage code exact < dépannage
  autre code < place vide ; un remplaçant d'une autre durée ne compte que les
  heures du besoin face au contrat (jamais choisi pour des heures). Minimum
  par cycle (consignes matin / soir / NUIT, migration
  `20261030100000_planning_consigne_nuit`) au niveau d'une place nécessaire
  (P1), avant les contrats ; la nuit compte sur les postes qui LISTENT un code
  de nuit (`posteADesCodesDeNuit`, un poste « Tous » ne compte pas) ; un
  middle ne compte dans aucun minimum mais compte comme présent pour les
  trous (D11). TROU entre équipes : quart d'heure (grille absolue, couvert en
  entier par une personne autonome) sans personne entre le premier et le
  dernier besoin d'un poste de présence ; coût P2, jamais bloquant ;
  `trousDuJour` (oracle) = variables de trou du générateur, propriété qui les
  compare. Calcul en DEUX TEMPS dans `generer` : sans remplaçants d'abord,
  avec seulement s'il reste un manque, un minimum, un trou, ou une place à
  remplaçants tenue en dépannage ; contraintes impliquées par « un shift par
  jour » non écrites (82 000 → 7 300 par semaine réelle, même optimum).
  Mesuré sur 8 semaines réelles : 0 infraction, 0 place vide, minimums tenus,
  0 trou ; 0,36 s avant le chantier, 1,3 s en moyenne après (2,1 s au pire).
  Deux temps : premier temps plafonné à la moitié du budget ; second temps
  aussi sur un manque d'heures dues qu'un remplaçant comblerait ; une
  solution sans objectif fini (temps limite) n'est jamais retenue.
  Place impossible : « Je ne peux pas remplir ce M3. » + raison commune
  bloquante + « Prenez un extra ou changez un shift. ». `Creneau.raccourciDebut`
  place la version courte à ses vraies heures (défaut ancien corrigé).
- **PLUS DE CODE HORAIRE (décision utilisateur du 2026-10-31 : « issu d'une
  vieille application ; ce qui importe, ce sont les horaires, et savoir si
  c'est du matin, du soir, de la nuit ou du middle »)**. Migration
  `20261031110000_planning_horaires_sans_code` : colonne `code` SUPPRIMÉE
  (SUPPRIMER au clavier à la livraison), index unique
  `planning_horaires_heures_unique` (debut, fin), Direction et Supervision en
  middle, 08:00-15:45 et 14:00-22:45 ajoutés (pause 45, postes qui ont des
  matins ET des soirs), `planning_importer` et `planning_supprimer_horaire`
  repris sans code. Un horaire se lit par `libelleHoraire` (« 07:00–15:45 »)
  et son moment (`libelleMoment`) ; `momentPropose` (règles en tête, relevées
  sur les 35 horaires réels, test qui les rejoue) CALCULE le moment ; depuis le
  2026-11-05 (décision d'une responsable : « que matin, nuit… soient des
  notions abstraites, que le moteur se concentre sur les horaires ») il n'est
  plus modifiable : `lib/planning/moment.ts`, `avecMomentCalcule` à la
  lecture (`fetchReferentiel`) et à l'enregistrement, volet en lecture seule
  (les 37 horaires de la base locale avaient déjà le moment de leurs heures) ; `nomHoraire` écrit la colonne `nom`, jamais saisie. Tests :
  code d'essai HORS du type (`lib/planning/test/codesTest.ts`, `horaireTest`,
  `codeTest`). Les codes des MOTIFS (CP, MA, R…) restent. La règle ancienne
  « ne jamais changer ni ajouter de codes horaires » ne s'applique plus : on
  ajoute des HORAIRES quand l'utilisateur le demande.
  **Plus de moment « court »** (même jour, migration
  `20261031120000_planning_sans_court`) : un horaire court se range au
  matin, au middle ou au soir d'après son début (« s'il commence à 17 h,
  c'est du soir ») ; `momentPropose` range au soir ce qui commence à 15 h ou
  plus tard. Sa LONGUEUR reste une règle des remplaçants : moins de 7 h de
  travail (`estCourt`, cycles.ts), il ne remplace qu'un court et n'est
  remplacé que par un court (comme quand « court » était son propre cycle).
- **Audit RH du 2026-11-01** (`plan/planning-audit-rh-2026-11-01/00-AUDIT.md`,
  décisions utilisateur U1-U10) : l'accueil est surveillé d'un veilleur à
  l'autre quand la nuit est demandée (`plageAccueil` + `nuitDeLaVeille`, mêmes
  règles moteur / vérificateur / écran) ; « À vérifier » signale un moment
  vide et les heures de l'accueil. Un poste a UN choix « Accueil : non / matin
  et soir / nuit » (`presence`, `accueil_nuit`, jamais les deux ; la nuit ne
  se déduit plus de la catégorie HCR, `tientLaNuit`) et peut être FERMÉ
  (`ferme` : plus proposé, aucun horaire permis, historique gardé). `a_part`
  retiré (fiche : l'accueil d'abord, puis « Autres postes »). Fiche : fin de
  contrat obligatoire pour CDD, apprenti, stagiaire ; interrupteur Actif pour
  les extras seuls (jamais de fin) ; 0 h refusé hors extra et forfait ; mineur
  35 h. Semaine type : Libre, Travaille, Repos (mode Absence retiré de
  l'écran). Code d'un motif proposé d'après le nom. Un manque de l'accueil
  n'est dit qu'une fois (Places à pourvoir). Semaine fermée = passée ou
  verrouillée. Vocabulaire : Accueil (jamais « cycle »), Places à pourvoir,
  Vider la case, Tout recalculer, Veilleur, journée étoile, Compléter.
- **Tenir l'hôtel (2026-11-01, demandes utilisateur après essai de
  décembre)** — vérifiées par un oracle indépendant sur décembre réel (copie
  locale) : 0 quart d'heure sans personne, 0 ouverture manquée, 0 jour sans
  relève, 0 place vide, personne sous contrat, 5 jours pour tous.
  - La journée de l'accueil est tenue d'un veilleur à l'autre : jusqu'à son
    arrivée la PLUS TARDIVE (nuit étoile à 00:00), dès son départ le plus tôt
    (`arriveeAuPlusTard`, `departAuPlusTot`, `cycles.ts`).
  - Rythme : un contrat de 35 h ou plus se fait en 5 jours
    (`POIDS_JOUR_MANQUANT`, au-dessus d'une personne en trop à l'accueil),
    plus jamais 39 h en 4 jours de 10 h.
  - Ouverture (réglage du POSTE, `planning_postes.ouverture`, 07:00 pour
    Réception et Club) : quelqu'un sur ce poste la première heure
    (`DUREE_OUVERTURE`), `POIDS_OUVERTURE_QUART` ; signalée comme un trou du
    poste.
  - Relève (réglage `planning_reglages.releve_minutes`, 30 par défaut, page
    Besoins) : une personne d'un horaire du matin et une du soir ensemble ce
    temps-là chaque jour (`zonesReleve`, oracle `relevesManquantes`),
    `POIDS_RELEVE`.
  - Repos accolés : `POIDS_REPOS_SEPARES` 8 000 (au-dessus du confort, sous
    le 6e jour), hors de la part fixe du dépannage.
  - Budget du solveur : 40 s par semaine (10 s ne suffisaient pas pour
    l'optimum).
- **Journée étoile sur de VRAIS horaires (2026-11-02, migration
  `20261102100000_planning_journee_etoile_horaires`, décisions utilisateur :
  « utiliser seulement les horaires déjà disponibles », le bouton qui retirait
  une heure disparaît)**. Plus de raccourci : colonnes `raccourci`,
  `raccourci_debut`, `planning_affectations.court` SUPPRIMÉES ; TOUS les shifts
  effacés (historique et semaines verrouillées compris, décision utilisateur
  « Tout, historique compris ») ; livraison = `--supprimer` + `--avec-donnees`.
  Version étoile d'un horaire de 8 h EXACTEMENT = un horaire existant de 7 h à
  moins de 8 h CONTENU dans ses heures, moment libre (09:00–16:45 middle est
  celle de 08:00–16:45 matin) ; une seule source `lib/planning/etoile.ts`, même
  calcul en SQL dans la migration (qui ajoute les versions aux listes non vides
  des postes et des fiches). L'étoile se CALCULE (contrat > 35 h, horaire de
  moins de 8 h), ★ et mot « Journée étoile » gardés. Moteur : un créneau
  `r<besoin>-<horaire>` par version étoile permise, place pourvue sans coût de
  remplaçant, dès le premier temps ; jamais pour un forfait jours ni un extra
  (décision utilisateur). Écrans : rubrique « Journée étoile » du clic droit et
  du volet (versions, ou « Journée normale »), « Déjà une journée étoile le
  … » ; une version n'est jamais choisie d'office. Un horaire à 00:00 s'écrit
  24:00 sur son jour (`horaireDe`).
- **Pas de case vide qui ressemble à un trou (2026-11-02, demandes
  utilisateur après essai de novembre)** : (1) DEUX REPOS PAR SEMAINE,
  toujours, congés en JOURS OUVRÉS (5 par semaine, décision utilisateur) :
  `placerRepos` (pur) choisit les jours — un jour libre avant un congé, repos
  qui se suivent, jamais un jour de travail isolé, collés au bloc d'absence,
  samedi-dimanche à égalité ; `reposDeduits` les pose sur une semaine remplie,
  couverte ou à 5 jours pris (shift, école, absence décomptée), plus les
  autres jours libres quand les heures sont faites. Un congé posé 7 jours :
  2 des jours montrent « Repos » (proposition), « Valider » les écrit à la
  place du congé (migration `20261102110000_planning_repos_sur_conge` : garde
  6 absences décomptées dans la semaine, jamais l'école). **CONGÉ SUR UN
  REPOS FIXE (décision utilisateur du 2026-11-09 : « tu peux le faire, mais
  c'est ignoré et remplacé par les jours de repos classiques »)** : R1, une
  absence décomptée (pas l'école, pas un motif sans décompte ou de nature
  repos) posée un jour « Repos » de la semaine type est IGNORÉE
  (`absenceIgnoree`, seule définition, appliquée une fois dans `contexte` par
  `avecFeriesDuJour`, donc moteur, vérificateur, heures dues, rythme, repos
  obligés et affichage) : le jour reste le repos fixe, ni heures dues ni
  jours pris ; la fiche, le clic droit et le volet SAUTENT ces jours
  (`joursSautesReposFixes`, phrase `phraseReposFixes` : « Les vendredis et
  samedis sont ses repos : ils restent des repos. ») ; rien n'est effacé en
  base, une absence déjà enregistrée est relue puis ignorée. R2, sans repos
  fixes (ou avec un seul, qui compte dans les 2) : au plus `7 - 2 repos dus`
  absences décomptées par semaine civile (`reposDusSemaine`,
  `absencesDecompteesMax`, hors contrat compris), les jours en trop sont les
  repos sur congé ci-dessus. Cas réel (veilleur 39 h, repos fixes vendredi
  et samedi, congé du dimanche au samedi) : 4 congés, 8 h dues, la nuit du
  dimanche posée, puis 5 nuits. Moteur :
  `POIDS_JOUR_ISOLE` (4 000) sur un jour travaillé voisin d'un jour sans
  travail possible et sans travail de l'autre côté (bord, école, hors
  contrat = travail ; partout, il doublait le temps de calcul). Au plus
  6 JOURS D'AFFILÉE, semaines voisines comprises (`JOURS_AFFILES_MAX`,
  demande utilisateur : « 9 jours d'affilée… il faut les laisser se
  reposer ») : `serieAvant` / `serieApres` (jours enchaînés au bord des
  semaines voisines), fenêtres de 7 jours qui traversent une semaine
  voisine au moteur (`POIDS_JOUR_AFFILE` 12 000 par jour en trop, 7 × dans
  le pire coût d'une place), alerte JOURS-AFFILES au vérificateur (non
  bloquante ; une semaine civile de 7 jours reste R-SIX-JOURS-MAX) ; (2) fin ou début de contrat en cours de semaine : seuls les jours
  de contrat manquants sont décomptés (`joursContratManquants` : départ le
  jeudi = 32 h sur 4 jours, le week-end d'après ne réduit rien), même règle
  pour le rythme de 5 jours du générateur ; (3) un poste tenu SEULEMENT par
  des cadres au forfait jours (la Direction) n'a pas de place à pourvoir le
  jour où aucun d'eux n'est là (`sansSonCadre`) : « si elle n'est pas là,
  elle n'est pas là ».
- **JOURS FÉRIÉS (2026-11-02, décisions utilisateur ; remplace « jours
  fériés non portés »)** : les 11 jours fériés français (`feries.ts`, Pâques
  calculée). Première année : aucun jour férié ; après un an (date d'entrée ;
  vide = moins d'un an), un jour férié TRAVAILLÉ ouvre un JOUR FÉRIÉ RATTRAPÉ
  (motif JFR, décompté, migration `20261102120000_planning_jour_ferie_rattrape`,
  `--avec-donnees` à la livraison). Le moteur le propose dans les 4 semaines
  (`FERIE_RATTRAPAGE_JOURS`), un par semaine, jamais le jour de l'étoile
  fixée (`POIDS_JFR_EN_ATTENTE`), écrit en absence PROPOSÉE (part avec les
  propositions, se valide comme un repos) ; un JFR ne rattrape qu'un jour
  férié, le plus ancien d'abord ; alerte JOUR-FERIE tant qu'il manque ; les
  vues lisent 8 semaines en arrière. STAGIAIRES : tous leurs jours fériés
  (provisoire), ajoutés au calcul en absence JF sans rien écrire en base
  (`avecFeriesStagiaires`). MINEURS : évités un jour férié
  (`POIDS_MINEUR_FERIE`), alerte MINEUR-FERIE. En-tête « Férié » dans les
  vues. AIDE du planning = bouton « ? » des vues mois et semaine
  (`AideGestes`, fenêtre comme Rapprochement / Parking : les gestes de la
  vue, puis tout le fonctionnement, `AidePlanningContenu` ; la page
  `/planning/fonctionnement` du menu des paramètres est RETIRÉE le même jour,
  demande utilisateur) et PRD des bonnes pratiques
  `plan/planning-bonnes-pratiques/PRD.md` (16 règles morales et
  professionnelles, statut en place / à faire, questions ouvertes Q1-Q14) :
  À TENIR À JOUR à chaque règle ajoutée.
- **RÈGLES MORALES DU PRD (2026-11-03, demande utilisateur : « aligne-toi
  sur le PRD… tu ne dois pas être inhumain »)** : ordre de décision (Q1) loi
  > places > heures dues > règles morales > confort ; chaque règle coûte
  > moins que 4 h d'heures dues, jamais une place vide pour elle. En place,
  > avec une alerte chacune (`alertesMorales`, `REGLES_MORALES`, « à
  > éviter » sur une place à pourvoir) : 1 paire de repos DANS la semaine
  > (REPOS-SEPARES) ; 3 12 h entre deux services (13 h jusqu'au 2026-11-03),
  > 11 h restent dures (REPOS-COURT) ; 4 un week-end libre sur 4 semaines,
  > maladie / formation / sans solde / école ne comptent pas comme libres
  > (WEEKEND-LIBRE) ; 6 au plus un changement de moment, pas de matin
  > dans les 2 jours après un soir (MOMENTS) ; 7 au plus 5 nuits puis 2 jours
  > (NUITS) ; 8 mêmes repos lundi-vendredi, neutre après un week-end travaillé
  > (MEMES-REPOS) ; 9 alerte JOUR-ISOLE (le moteur ne l'évite que contre une
  > absence ou un repos fixe : le coût partout faisait exploser la durée) ;
  > 12 heures en plus à qui en a fait le moins (HEURES-PLUS) ; 13 retour d'un
  > congé de 5 jours DÉCOMPTÉS (repos font le pont sans compter) adouci
  > (RETOUR-CONGE) ; 14 pas de fin après 21 h la veille d'école ni de début
  > avant 8 h le lendemain (ECOLE-ABORDS). JFR posable sur un jour
  > « Travaille » de la semaine type. Lecture des semaines d'avant :
  > `avecHistoire` (semaine.ts), testée par `historique.test.ts` ; règles :
  > `reglesMorales.test.ts`. Mesuré sur un banc de 7 scénarios réels (hors
  > dépôt) : repos < 13 h 17 → 0, semaines heurtées 26 → 9, aucune
  > infraction ni place vide de plus ; mais le week-end libre ne progresse
  > pas (manque de monde : Q12, Q17) et quelques vraies semaines atteignent
  > le plafond de 40 s. Règle 11 (fêtes) reportée.
- **DÉCISIONS DE L'UTILISATEUR DU 2026-11-03 (questions du PRD fermées)** :
  Q1 confirmée (« toujours respecter les besoins de la page Besoins ; au
  mieux les bonnes pratiques ; s'il n'y a pas le choix, le meilleur
  compromis ») ; règle 3 à 12 h ; PARTAGE D'ABORD : une semaine type qui
  fixe le week-end ne l'exempte plus, la semaine où la personne n'a eu aucun
  week-end libre depuis 3 semaines elle cède (`weekendLibere` dans
  `avecHistoire` : samedi et dimanche plus habituels ;
  pas posés d'office, `weekendsLiberes` dans `aPoserFixes` ; alerte
  WEEKEND-LIBERE). ⚠ SAUF des REPOS FIXES (décision utilisateur du même
  jour : « les repos fixes sont nécessairement prioritaires ») : une
  personne qui a un repos dans sa semaine type sort de la règle 4
  (`aDesReposFixes` : ni coût, ni alerte, ni libération), ses repos restent
  affichés et respectés — les lever les effaçait de l'écran ; Q12 pas de case, la semaine type suffit ; Q15 la nuit du
  dimanche au lundi (posée le dimanche, 23:00 ou 24:00) rend le week-end
  travaillé ; Q16 équité sur TOUT l'accueil (titulaires et soutiens des
  postes `presence`, groupe `POSTE_ID_ACCUEIL`, `posteEquite(x, postes)`),
  la Veille garde son groupe ; Q17 JAMAIS d'extra pour un week-end ou la
  répartition (`partMoraleExtra` ajouté à `coutExtra`, toujours sous la
  place vide) ; Q9/Q14 le JFR reste dû avec son alerte jusqu'à ce qu'il
  soit rendu (`FERIE_RATTRAPAGE_JOURS` = 91 jours, vues sur 26 semaines,
  ⚠ `fetchShifts` lit PAR PAGES de 1 000 : PostgREST tronquait sans erreur) ;
  la direction au forfait jours seule sur son poste reçoit son JFR avant le
  calcul (`jfrDesCadresSeuls`), sa place disparaît ce jour-là ; veilleur
  gardé tel quel ; 60 s de calcul par semaine (40 s avant). Empreinte
  `generateur.test.ts` 98d3081a. Banc (9 scénarios hors dépôt, dont 3 et 4
  départs simulés) : 0 infraction, 0 place vide, week-ends libres en
  hausse, apprentis rééquilibrés ; en sous-effectif, 6e jours et 47 h
  plutôt qu'un extra (à 3 départs) ; 4 semaines sur 81 au plafond de 60 s.
- **JOUR PASSÉ (décision utilisateur du 2026-11-03, « même règle pour
  tous »)** : le calcul ne remplit JAMAIS un jour passé de la semaine en
  cours, pour aucun poste (indisponibilités `depuis` dans
  `preparerGeneration`, candidats de l'accueil, fixes, JFR) ; ce qui y est
  posé reste un fait. Ses places vides ne comptent plus comme places à
  pourvoir (`trous(s, aujourdhui)`) : elles sont dites à part
  (`joursPassesVides`, `noteJoursPasses` : « Lundi 2 : jour passé, 6 places
  sans personne… »), dans le message de fin de génération et la famille
  « Jours passés » du panneau, hors du total. Constaté sur la simulation de
  novembre : des fixes posés le lundi soir (lundi = aujourd'hui), puis une
  génération le mardi, laissaient l'accueil du lundi vide. Pas de REPOS
  déduit non plus sur un jour passé vide (`analyser(d, aujourdhui)` →
  `reposDeduits(…, passes)`) : la case reste vide, « Valider » n'y écrit
  rien ; repos fixes et repos posés restent montrés. Ce jour sort de la
  semaine comme un jour hors contrat (6 jours à venir : 1 repos, rythme de
  5 jours) et compte comme le bord de la semaine pour placer les repos.
- **Fenêtre du calcul (2026-11-03, demande utilisateur : « une barre de
  progression, un modal statique au milieu avec un bouton pour stop »)** :
  `FenetreCalcul.tsx`, montée par le mois (Compléter le mois) et la semaine
  (Compléter, Tout recalculer) ; ni Échap ni clic dehors ne la ferment ;
  barre = semaines faites, temps écoulé de la semaine face aux 60 s (le
  solveur ne donne aucun pourcentage : n'en inventer aucun) ; « Arrêter le
  calcul » appelle l'arrêt existant. L'horloge passe par une référence (une
  fonction neuve à chaque rendu figeait le compteur à 0:00).
- **RÈGLE 17, ÉQUIPE ENSEMBLE (2026-11-03, demande utilisateur : « éviter
  des hôteliers seuls le soir ; ensemble à trente minutes près ; synchro
  comme le matin ; un changement de shift parfait »)** : à l'accueil
  (`equipesAccueil`, matin pur et soir pur, autonomes), `equipesSynchro`
  dans `generateur.ts` : arrivées du soir étalées de plus de
  `EQUIPE_TOLERANCE` (30 min, `regles.ts`) = `POIDS_EQUIPE_ARRIVEE` une fois
  par jour (y_t 0/1 par heure prise, w >= y_t + y_u - 1), départs du soir
  idem (`POIDS_EQUIPE_DEPART`), et RELÈVE DE CHACUN : chaque personne du
  soir croise une personne du matin le temps réglé (`POIDS_RELEVE_CHACUN`
  par personne, linéaire sans 0/1) ; les trois dans `pireMoral`. Le MATIN
  n'a pas de coût (l'ouverture le regroupe) : ⚠ une fenêtre CHOISIE par le
  calcul (0/1 par début) ou un coût sur les arrivées du matin rendait la
  semaine de démo dix fois plus longue (6 s -> 60 s) ; une fenêtre FIXE
  (premier début possible) faisait payer une personne seule et passait
  devant un trou. Ne pas y revenir sans mesurer. Oracle `equipesDesynchro`
  (matin compris) → `SemaineOut.equipes` → points d'attention
  (`phraseEquipe`, « Soir jeudi 5 : arrivées étalées de 14 h 30 à
  16 h 15… »). Tests `equipes.test.ts` (7 mutations attrapées). Empreinte
  `generateur.test.ts` 6e510457. Banc (6 scénarios réels hors dépôt) :
  écart moyen des arrivées du soir ~50 → ~20 min, des départs ~55 → ~22,
  soirs étalés 13-15 → 0, personnes du soir sans relève 7-11 → 0, sans
  infraction, place vide ni heures dues perdues ; un peu plus de semaines
  à 2 changements de moment dans deux scénarios.
- **UN SEUL VEILLEUR (décision utilisateur du 2026-11-03 : « toujours un
  seul night ; un deuxième en cas de formation, fait à la main »)** : la
  nuit n'a jamais de surplus au calcul, plafond DUR au chiffre de la nuit
  (`generateur.ts`, boucle des consignes), relevé seulement par les shifts
  posés à la main. Avant, le surplus souple (D8) ajoutait un deuxième
  veilleur pour lui donner ses heures dues. Le jour garde D8.
- **JAMAIS D'EXTRA AU CALCUL (décision utilisateur du 2026-11-03 : « les
  extras, c'est des gens qu'il faut d'abord contacter avant de shifter,
  laisse les cases vides »)** : `compatible` exclut tout `placementManuel`
  (remplace D7 « extra avant vide » et Q17) ; posés à la main, ils sont
  gardés. Une place que l'équipe ne peut pas tenir reste vide, raison
  EXTRA « à appeler et poser à la main » (`raisonsBlocage` et
  `raisonsBlocageAccueil`).
- **LA FATIGUE AVANT LES HEURES (décision utilisateur du 2026-11-03 : « le
  plus humain possible, l'efficacité et non la fatigue »)** : repos de moins
  de 12 h, reprise de jour moins de 2 jours après des nuits et aucun
  week-end libre sur 4 semaines au poids `POIDS_FATIGUE` (290 000, plus que
  les heures d'un shift de 12 h, sous les places) ; plus de 6 jours
  d'affilée DUR au calcul (posés exceptés ; au poids, il doublait le temps
  d'une semaine). La nuit du vendredi au samedi rend le week-end travaillé
  (comme Q15). Empreinte `generateur.test.ts` 69dca6e4.
- **CHANGEMENT DE POSTE DATÉ (promotion, demande utilisateur du
  2026-11-03)** : le bouton de la fiche « Changer de poste ou de contrat »
  (ex « Faire évoluer le contrat ») garde le mécanisme `suite_de` (fiche
  fermée la veille, nouvelle fiche à la date, congés répartis, historique
  et équité suivis par `racine`) et règle en plus les POSTES
  (`Evolution.competences`, même `SectionCompetences` que la fiche, filtrés
  au groupe choisi) et le FORFAIT JOURS (`Evolution.forfait_jours`) à
  partir de la date. Aucune migration. Un poste qui n'est plus tenu
  (ex. plus d'adjoint) : ses besoins restent, à retirer ou fermer le poste.
- **ORGANIGRAMME (demande utilisateur du 2026-11-03)** : colonne
  `planning_postes.ordre` (migration `20261103100000_planning_postes_ordre`,
  ajout seul, tous à 0, l'id départage), réglée par Monter / Descendre dans
  la page Postes (`ordonnerPostes` réécrit 0..n : jamais de rang partagé ni
  de chiffre saisi). Les postes se lisent dans cet ordre partout. Lignes du
  planning : groupe (son ordre) puis `rangOrganigramme` (poste le plus haut
  tenu en titulaire, puis les autres niveaux, puis sans poste), puis l'ordre
  reçu.
- **CONTRATS D'UNE PERSONNE (2026-11-03, « applique les bonnes pratiques
  RH »)** : une personne = des fiches liées par `suite_de` (`parcours.ts`),
  une ligne dans l'Équipe, la liste « Contrats » dans la fiche (ouvrir,
  « Ajouter un contrat » à n'importe quelles dates, corbeille par ligne).
  Deux contrats actifs ne se recouvrent jamais (`chevauche`, à l'ajout, à
  l'enregistrement, à l'évolution). On ne SUPPRIME pas l'historique de
  quelqu'un qui a travaillé : `planning_supprimer_salarie` refuse tout
  contrat qui a un shift ou une absence (migration
  `20261103110000_planning_supprimer_contrat`, qui garde aussi le parcours
  d'un seul tenant) ; le bas de la fiche n'offre que « Supprimer la fiche
  créée par erreur » (jamais servie). Un extra qu'on n'appelle plus se
  désactive ; un extra embauché : son contrat d'extra s'arrête la veille du
  nouveau contrat, tout seul.
- **LES REPOS SE POSENT, ILS NE SE DEVINENT PLUS (décision utilisateur du
  2026-11-03 : « en temps normal, leur planning est censé être vide »)** :
  une case vide n'affiche plus de repos déduit (`jourDeRepos` = la semaine
  type seulement) ; une génération COMPLÈTE (jamais la pose des fixes,
  `seulement`) enregistre ses repos en proposition (`reposAProposer`,
  second appel de `planning_appliquer_generation`, qui accepte un motif de
  nature repos depuis la migration `20261103120000_planning_generation_repos`),
  validables, effacés par un nouveau calcul ou Effacer, retirés par « Vider
  la case ». Seul reste déduit à l'écran le repos sur un congé en trop.
- **REPOS OBLIGÉ (2026-11-04, décision utilisateur)** : un jour à venir sans
  shift qu'aucun service ne peut tenir est montré « Repos » en proposition,
  raison au survol (`reposObliges`, `BilanOut.repos_obliges`) : plus de 6 jours
  d'affilée (semaines voisines comprises, école travaillée), plafond de jours
  de la semaine atteint (mineur : 5), ou aucun des horaires de la personne
  (`horairesPermis` : ses postes ouverts ∩ sa fiche) ne tient avec le repos
  quotidien des deux côtés. Se valide comme un repos (`reposAValider`), posé
  par la génération (`reposAProposer`). Rien sur une semaine verrouillée, un
  extra, un placé à la main.
- **HORIZON GLISSANT (2026-11-04, décision utilisateur : « mets en place
  l'horizon glissant »)** : la semaine k est calculée avec la semaine k+1
  ESQUISSÉE dans le même modèle (`Probleme.suivante`, `esquisseSuivante` dans
  semaine.ts, `esquisserSuivante` + groupes dans generateur.ts) : un jour
  travaillé ou non par personne, sans horaire. Règles : fenêtres de 7 jours
  qui traversent k/k+1 (dures), plafond et 6e jour de k+1, jours attendus
  (rythme de 5, école et absences décomptées), règle 4 couplée (sans week-end
  libre les 2 semaines d'avant, celui de k OU de k+1 ; maladie, formation,
  sans solde, école ne libèrent pas ; nuit du vendredi = travaillé), groupes
  (accueil, chaque poste à part) avec leurs personnes par jour — un jour de
  présence ne tient qu'UNE place (parts continues), l'école n'est pas une
  présence, un shift gardé compte pour son poste. `pireHorizon` entre dans
  `presenceLaPlusChere` (les places de k restent avant). Rien de k+1 n'est
  écrit ; sans `suivante`, le modèle est identique au caractère près.
  « Compléter le mois » : `suivanteRecalculee` quand k+1 est aussi visée (ses
  propositions et repos proposés ne comptent plus) ; arrêt ou erreur sur k+1
  après k → ses propositions sont RETIRÉES (`vider`), message à l'appui. Vue
  semaine : k+1 gardée telle quelle. Jamais pour la pose des fixes. Banc sur
  décembre (copie locale, en mémoire, hors dépôt) : week-ends libres manqués
  4 → 0, jours isolés 3 → 1, repos séparés 18 → 15, pour 15 h de moins sur le
  mois (2 semaines courtes de plus) — l'ordre voulu (fatigue avant heures) ;
  41 s au lieu de 49 s pour le mois. Non fait : une personne qui change de
  fiche (`suite_de`) au lundi de k+1 n'a pas ses jours d'affilée reliés.
- **LES HEURES AVANT LA FATIGUE + PASSATION AVEC LE VEILLEUR (2026-11-04,
  décisions utilisateur : « si on ne respecte pas les heures, on les paye
  quand même » ; « la passation du soir, à la minute près, très
  importante »)** : renverse « la fatigue avant les heures » du 2026-11-03.
  `POIDS_FATIGUE` 20 000 (sous une heure due, 24 000 ; au-dessus des autres
  règles morales), 6 jours d'affilée toujours dur, `POIDS_PREVISION_MANQUE`
  gardé à 300 000 (places de k+1). Passation (`passationsVeilleur`,
  `zonesPassation`, `POIDS_PASSATION` 300 000 par zone, plus que les heures
  d'un shift de 12 h) : le dernier du soir part à l'arrivée du PREMIER
  veilleur ou après, le premier du matin arrive au départ du DERNIER ou
  avant (une présence par nuit, binaire « tenu », jamais un compte de
  personnes) ; le lundi matin face à `Probleme.veilleDuLundi` (nuit du
  dimanche d'avant) ; zone seulement si le moment de jour qui relaie est
  demandé ; même définition que `transmissions` (oracle, déjà affiché par
  les liens du mois) ; un veilleur ajouté en compte deux dans `pireMoral`.
  Limite assumée : la fatigue (20 000) vaut 50 min dues, un horaire plus
  court de 45 min peut être préféré pour éviter UN repos court. `ResultatGeneration.passationsManquantes`.
  Banc décembre (copie locale, en mémoire, hors dépôt) : heures manquantes
  36 h → 0, semaines courtes 6 → 0, passations du soir 5 → 1 (jour validé),
  toutes les semaines à l'optimum prouvé ; en contrepartie WEEKEND-LIBRE
  0 → 18 (choix réel, vérifié par un essai inverse). Empreinte
  `generateur.test.ts` 30e32394. Pas de passe de réparation : chaque
  semaine atteint l'optimum, les incohérences venaient de l'ordre des
  priorités et de la règle absente.
- **JOURS FÉRIÉS DE L'ENCADREMENT (2026-11-04, décisions utilisateur)** :
  case du POSTE `planning_postes.feries_chomes` (migration
  `20261104100000_planning_postes_feries_chomes`, ajout seul, page Postes).
  Qui a ce poste en PREMIER poste de titulaire (`feriesChomes`) prend ses
  jours fériés le jour même, sans JFR : un jour de travail de sa semaine
  type = absence JF ajoutée au calcul sans rien écrire (`avecFeriesDuJour`,
  ex `avecFeriesStagiaires`) ; un jour de repos habituel = rien ; sans jour
  « Travaille » = tous ; un an d'ancienneté quoi qu'il arrive
  (`ferieDuJour`) ; jamais de rattrapage (`feriesEnAttente` les saute).
  L'encadrement n'a pas de besoins à tenir (« c'est pas une question de
  planning comme les hôteliers »).
- **PREMIER JOUR DU CONTRAT TRAVAILLÉ (2026-11-04, demande d'une
  responsable, collègue de l'utilisateur : « mes stagiaires commencent leur
  stage par deux jours de repos »)** : rien ne retenait le calcul de poser
  les deux repos sur l'arrivée. La semaine où le contrat commence, prime
  `POIDS_PREMIER_JOUR` (10 000, au-dessus des repos accolés et du jour
  isolé, sous la fatigue) sur le premier jour sur place
  (`premierJourSurPlace` : le jour d'entrée, ou le suivant s'il est pris par
  une absence, l'école ou un repos fixe) ; annulée sur un shift en
  dépannage, comme le jour habituel. Tests `premierJour.test.ts`. Banc
  décembre (copie locale, en mémoire) : le stagiaire du 21/12 passe de
  repos lundi-mardi à lundi travaillé, mêmes places, trous et heures.
  Empreinte de `generateur.test.ts` inchangée (aucun contrat ne commence
  dans la semaine de démo).
- **DEUX REPOS DE SUITE AVANT LES PLACES (2026-11-04, décision d'une
  responsable, collègue de l'utilisateur : « 90 % du temps, les hôteliers
  doivent avoir deux jours de repos consécutifs ; fais au mieux pour les
  personnes présentes, et si je dois avoir des trous dans mes besoins, tu
  me dis »)** : renverse « repos accolés au confort » (8 000, sacrifié dès
  qu'une heure, une passation ou une fatigue était en jeu). Contrainte DURE
  du calcul sur une semaine complète (même bloc que le mineur,
  `generer`) : une paire de jours libres, jours posés et école exclus ; sans
  paire possible, rien (jamais de modèle impossible). Le dimanche et le
  lundi d'à côté font la paire quand ce jour voisin est connu libre
  (`joursSemainePrecedente`/`serieAvant`, `joursSemaineSuivante`/
  `serieApres`), ce qui renverse la relecture du 2026-11-03. Une semaine
  type qui fixe deux repos ou plus décide seule (pas de règle, pas
  d'alerte). Plus de 6e jour par le calcul. Vérificateur : REPOS-SEPARES
  aussi pour une semaine de 6 jours (pas 7 : la loi le dit), même
  définition ; c'est la SEULE règle morale qui bloque une place
  (`raisonCommune`, mention « règle de l'hôtel », « Chacun perdrait ses
  deux jours de repos de suite. »). `POIDS_REPOS_SEPARES` ne sert plus
  qu'au pire coût d'une place. Empreinte `generateur.test.ts` 887b8ecd. Une
  semaine de l'hôtel de démo : 27 s → 57 s (second temps des remplaçants,
  places vides). Banc décembre (copie locale, en mémoire) : semaines sans
  paire 25 → 15 (toutes expliquées), 6e jours 4 → 1, aucune place vide de
  plus, 6 h dues de moins sur le mois, 17 s pour le mois comme avant.
- **SEMAINES HUMAINES (2026-11-04, même responsable : « tu ne peux pas
  donner des jours et redonner des jours ensuite » ; « privilégie vraiment
  les semaines de 5 jours »)** : pour un contrat de 35 h et plus
  (`rythmeHumain`, regles.ts, sur `minutesContrat` = le CONTRAT, jamais
  les heures dues de la semaine), jamais un jour de travail seul entre deux
  jours sans travail et au plus 5 jours d'affilée (semaines voisines ET
  dans la semaine) : contraintes DURES du calcul, jamais sur un jour posé
  (le modèle reste toujours possible). Lecture des voisins, UNE définition
  pour le moteur, le vérificateur (`libre`, `pourUnePlace`) et les repos
  obligés : école et jours après le contrat (`apresContrat`) = travail,
  jours avant l'arrivée = repos, semaine voisine inconnue = rien demandé,
  JAMAIS le lundi esquissé de k+1. `POIDS_DIMANCHE_SEUL` (souple) pousse le
  lundi après un dimanche travaillé et un samedi libre. Écran : JOUR-ISOLE
  porte `JOUR_ISOLE_INTERDIT` (35 h et plus, bloque une place,
  `moraleQuiBloque`) ou `JOUR_ISOLE_A_EVITER` (petits contrats) ; une
  semaine de moins de 3 jours n'est dite que pour juger une place ;
  `cleViolation` distingue deux jours isolés. JOURS-AFFILES : 5 pour un
  35 h, mention « règle de l'hôtel ». Relecture adverse (3 agents + un
  vérificateur par constat) : 6 défauts reproduits puis corrigés, tests de
  non-régression dans `rythmeHumain.test.ts`, 6 mutants tués. Empreinte
  `generateur.test.ts` 8874c146 (à relever si le modèle bouge). Banc
  décembre (copie locale, en mémoire) : séries de 6 jours 6 → 0, jours
  isolés 6 → 1 (dernier jour de la période), aucune place vide de plus,
  14 h de contrat en moins sur le mois. L'école compte dans les 5 jours :
  un apprenti ne tient plus le dimanche avant une semaine pleine de CFA.
- **JOURNÉES DU CALCUL (2026-11-04, même responsable : « en 35 h,
  uniquement des horaires de 7 h ; en 39 h, des journées de 8 h sauf une à
  7 h ; les autres ne seront placés que manuellement »)** :
  `journeesDuCalcul` (regles.ts) = 7 h pour un 35 h, 8 h et 7 h (une
  seule) pour un 39 h, null pour tout autre contrat, forfait jours, extra,
  ou semaine type qui fixe un horaire ni de 7 h ni de 8 h
  (`journeesFixees`). DUR au calcul (`compatible`) avec un PLAFOND aux
  heures dues (jamais d'heures en plus ; le surplus d'un shift posé au-delà
  de la plus longue journée s'y ajoute). La semaine d'une absence, de
  l'école ou d'un JFR pris, la journée étoile d'un 39 h SAUTE
  (`etoileSacrifiee`, 39 h seulement) : 39 h + un congé = 32 h dues ; le
  JFR peut alors prendre le jour de l'étoile fixée. Jugé sur l'heure murale
  (`Creneau.travailMural`, `journeeDe`) : changement d'heure sans effet.
  Raisons de place JOURNEE-TYPE et HEURES-FAITES (pour juger une place
  seulement, clé par créneau). Middle : seulement s'il reste des heures,
  rien à changer. Relecture adverse : 13 défauts réels corrigés, tests
  `journeesCalcul.test.ts`, 13 mutants tués. Banc décembre : hors 7/8 h
  3 → 0, heures en plus 9 → 0 h, contrat non fait 16 → 15 h, la même nuit
  vide qu'avant (lundi 21/12), désormais expliquée, 43 → 31 s. ⚠ Un banc
  de génération doit passer `horizon` comme l'app (VueMois, VueSemaine) :
  sans lui, une apprentie semblait perdre 7 h sur deux semaines.
- **NUIT DU 2026-11-05 : LE MOTEUR FACE AUX PLANNINGS FAITS À LA MAIN**
  (demande d'une responsable : « regarde comment les plannings ont été
  construits, avec un œil critique, et améliore le moteur »). Banc hors
  dépôt : les 18 semaines saisies d'après les PDF (29/06 au 26/10, copie
  locale) recalculées EN MÉMOIRE à la suite, comme « Compléter le mois »,
  et comparées aux vraies sur les mêmes mesures (présence à l'accueil heure
  par heure, jours par semaine, repos, moments, horaires). Faits établis
  sur les plannings humains : 5 jours et deux repos de suite presque
  toujours, peu de changements de moment (0,6 par semaine), 4 horaires
  pour 85 % de l'accueil (07:00-14:45, 07:00-15:45, 14:30-23:15,
  15:00-22:45), tout le matin à 07:00 ; jugés sur les règles de l'app,
  190 places à pourvoir, 98 trous, 11 infractions. Changements (règle 19
  du PRD) : moment calculé d'après les heures (`moment.ts`, plus de choix à
  la main), middle hors du tableau de l'accueil mais toujours posable
  (révise D11), heures libres lues par leurs heures (`momentLibre`),
  arrivée du matin à l'ouverture (`coutArriveeMatin`, linéaire, dans
  `pireMoral`). Résultat : personne seule à 21 h 69 → 12 jours sur 126
  (21 à la main), 3 places à pourvoir sur 855, 0 infraction ; décembre :
  10 places à pourvoir annoncées au lieu d'être masquées par des middles
  comptés deux fois. ⚠ Un banc de l'historique doit remettre `actif` aux
  contrats finis depuis (CDD, stagiaires de l'été), sinon l'été manque de
  monde. Suite de la nuit (relances du but) : PERSONNE SEULE à l'accueil
  (`POIDS_SEUL_QUART`, variable à côté du trou, jusqu'à l'arrivée possible
  la plus tôt du veilleur, `finSeul`) : le manque se partage (« 2 et 2 »
  plutôt que « 3 et 1 ») ; moments seuls 121 → 99 en moyenne sur 3
  graines. Écartés après mesure : « même horaire toute la semaine » (temps
  de calcul × 3), HABITUDES de chacun (comptées d'un moment à l'autre, elles
  s'auto-entretiennent et vident les soirs ; par moment, aucun gain).
  ⚠ Un banc doit tourner sur PLUSIEURS GRAINES : d'une graine à l'autre, les
  soirs avec une personne seule allaient de 6 à 30 (beaucoup de plannings
  de même coût) ; une seule graine fait conclure à tort. Mode « passé
  réel » (chaque semaine recalculée seule sur les vraies semaines d'avant,
  comme dans l'app) : 81 % des jours travaillés ou libres comme à la main,
  64 % au même moment. ALGORITHME étudié et gardé : le MIP HiGHS prouve
  l'optimum en quelques secondes sur presque toutes les semaines (la
  première sans historique atteint parfois 60 s) ; une recherche locale ou
  un recuit ne peuvent pas battre un optimum prouvé sur le même objectif,
  CP-SAT n'existe pas dans le navigateur, et les écarts aux humains
  venaient des RÈGLES de l'objectif, pas de la résolution. ALGORITHME
  AJOUTÉ : AFFINAGE en deux temps (« fixer puis optimiser », `affiner`,
  generateur.ts) : après l'optimum, qui / quel jour / quel poste / quel
  moment figés, un second calcul minuscule ne choisit plus que l'horaire
  précis à l'accueil pour garder les mêmes horaires dans la semaine
  (`POIDS_AFFINAGE_HORAIRE`), objectif d'origine borné à l'optimum +
  `AFFINAGE_TOLERANCE` (600), gardé seulement s'il est prouvé optimal,
  plafonné à `AFFINAGE_PLAFOND_S` ; heure d'arrivée changée 34 → 28 % (23 %
  à la main), même couverture et même temps ; il peut aussi échanger la
  Réception et le Club (26 %). Le reste suit des règles voulues (relève de
  chacun, ouverture de chaque poste). ESSAYÉ ET ÉCARTÉ : un PORTEFEUILLE de 3
  résolutions par semaine (graines différentes, la meilleure sur places,
  heures, personne seule, horaires) : temps × 3 pour moments seuls 101 → 96
  et changements d'heure 26 → 25 % ; les plannings de même coût se valent
  presque, donc les proposer au choix (décision produit) apporterait peu.
  SOLVEURS COMPARÉS sur le MÊME modèle (14 semaines réelles exportées par
  `construire(...).modele.lp()`, lues par un lecteur maison dans OR-Tools
  9.15, venv du prototype) : SCIP retrouve EXACTEMENT l'optimum de HiGHS sur
  les 14 (126 s au total contre 80 s, jusqu'à 46 s une semaine) ; CP-SAT est
  plus rapide (44 s) mais 150 à 620 au-dessus chaque semaine (il arrondit
  les coefficients et les variables continues) et n'existe pas dans le
  navigateur. HiGHS reste : optimum confirmé par un solveur indépendant.
- **RÈGLES DE L'ÉTABLISSEMENT (2026-11-05, plan `plan/planning-moteur-configurable-2026-11-05/`,
  étapes 2 à 4)** : tout ce que l'hôtel a choisi (journées par contrat, deux repos de suite, jour
  isolé, jours d'affilée, repos conseillé, moments, nuits, passations, tolérance de l'équipe,
  ouverture, école, congé long, heures en plus, limites des moments, modèles de contrat) vit dans
  `RegleEtablissement` (`reglesEtablissement.ts`, `lireRegles` seule fabrique, défauts = l'hôtel),
  rangé en base (`planning_reglages`, `planning_modeles_contrat`). Le moteur la lit :
  `Contexte.regles` → `Fiche.regles` et `Probleme.regles`, lus par le générateur ET le
  vérificateur (une règle désactivée disparaît des deux côtés, testé dans
  `reglesEtablissementMoteur.test.ts`). Plus de test sur le type de contrat dans le moteur : le
  modèle du contrat (`modeleDe`). La loi reste dans `regles.ts`, les poids restent internes.
  `accueil.personnesNuit` n'est PAS lu : le chiffre de la nuit du tableau dit déjà combien de
  veilleurs (un plafond à part le contredirait). D8 : continuité entre équipes OBLIGATOIRE par
  défaut (migration `20261105110000`, `--avec-donnees`) : trou entre deux équipes et passation
  avec le veilleur au prix d'une place nécessaire (P1), jamais dur ; mesuré dans le PRD.
- **IMPORTANCE DES POSTES ET BESOINS RÉGLÉS (2026-11-05, étape 7 du même plan, D4 et D11)** :
  `planning_postes.importance` (⚠ OUI / NON depuis la décision utilisateur du 2026-11-05, voir
  « Importance oui / non » plus bas ; les trois niveaux de ce paragraphe sont l'historique), `fermeture` (accueil,
  symétrique de l'ouverture : `fermeturesAccueil`, `Probleme.fermetures`, même oracle
  `ouverturesManquees`), `planning_besoins.obligatoire` (souhaité = tenu si possible, jamais une
  place à pourvoir ni une plage de poste) et `niveau_min` (« titulaire » : jamais un dépannage,
  `compatible`, `correspondances`, raison TITULAIRE-DEMANDE). Créneau : `importance`, `souhaite`,
  `titulaireSeul`. Le calcul range les places en PALIERS (`paliersPlaces`, en tête de
  generateur.ts) : prix dérivé inchangé + un pas par palier présent ; un seul palier = modèle
  d'avant au caractère près (empreinte inchangée). Une passation n'est décalée que si ses nuits
  sont au palier le plus haut (sinon une nuit dépasserait son palier). « À vérifier » : ouverture
  ou fermeture qu'aucun horaire ne tient, titulaire demandé sans titulaire. Banc décembre : mêmes
  résultats avant / après (PRD). ÉCRAN : Postes = Importance (Segmente, phrase de ce que ça
  change) et Fermeture à côté de l'Ouverture ; Besoins = panneau de case « Obligatoire /
  Souhaité » et « Niveau demandé » (repères « souhaité », « titulaire », Annuler / Rétablir comme
  le reste), « Ouverture et fermeture » des postes de l'accueil sous le tableau
  (`HeuresAccueil`, bouton Enregistrer, `reglerHeuresPoste`, mêmes colonnes que Postes),
  « Passation entre les équipes » (continuité) avec la relève (RETIRÉE le 2026-11-06 : passation fixe), importance rappelée en tête de
  l'onglet d'un poste, repli « Dans quel ordre… » ÉCRIT d'après l'importance
  (`besoins/ordreDecision.ts`).
- **IMPORTANCE OUI / NON + PAGE BESOINS EN SECTIONS (décision utilisateur du 2026-11-05 : « soit
  un poste est important, soit il ne l'est pas… je voudrais que l'application fonctionne au
  maximum par la configuration… si je crée des nouveaux postes, je n'ai pas envie de devoir
  refabriquer un moteur » ; D11 révisée)**. Un seul réglage par poste, « Indispensable au
  fonctionnement » (interrupteur de Postes). Base : migration d'AJOUT
  `20261105130000_planning_importance_oui_non` (le CHECK à trois valeurs reste ; 'important' →
  'si_possible', défaut 'si_possible' ; livraison `--avec-donnees`). Indispensables : Réception,
  Club, Veille de nuit ; non : Direction, Adjoint, Supervision réception, Responsable technique.
  Code : `estIndispensable` (modele.ts, seule lecture ; 'important' ou absent = non),
  `rangImportance` à DEUX paliers (indispensable 2, le reste 1, souhaité 0), `RANG_AUTRE` ;
  garanties inchangées (une place n'est vide que si personne ne peut la tenir). AUCUN nom ni id de
  poste dans le moteur (vérifié ; `metier()` d'affichage lit `presence`, plus « Club »). Reste lié
  à l'ACCUEIL (`presence`, `accueil_nuit`), pas à l'importance : le tableau matin / soir / nuit,
  ouverture et fermeture, passations, trous, relève, équité de l'accueil, personne seule.
  PAGE BESOINS : une phrase, puis « Postes indispensables » (tableau de l'accueil, ouverture et
  fermeture, passation entre les équipes, puis les grilles des indispensables hors accueil),
  « Autres postes, tenus au mieux » (onglets et grille), « Moments », repli « Dans quel ordre le
  planning décide » en bas. Un poste se range tout seul d'après son réglage (`sectionsBesoins`,
  `besoins/ordreDecision.ts`) ; l'accueil va dans les indispensables si l'un de ses postes l'est.
  Ouverture et fermeture : réglées SEULEMENT dans Besoins (retirées du volet de Postes, qui le
  dit). Rappel d'importance par onglet retiré (la section le dit).
- **RÈGLES RÉGLÉES À L'ÉCRAN (2026-11-05, étape 5, D7 = réparties, pas de page à part)** :
  Équipe → bouton « Règles », tiroir `equipe/ReglesContrats.tsx` (journées par durée de contrat,
  journée pleine et étoile, types de contrat = `planning_modeles_contrat`, repos et rythme, école,
  congés et heures, puis la LOI en lecture seule `EncadreLoi`) ; passage pur et contrôle
  `equipe/reglesContrats.ts` (aller-retour sans geste = mêmes règles, testé). Section « Moments »
  (`reglages/SectionMoments.tsx`, `moments.ts`), DÉPLACÉE de Horaires vers BESOINS le 2026-11-05
  (demande utilisateur ; Horaires n'a plus qu'une ligne et un lien `?ouvrir=moments`, « À
  vérifier » cible `moments` sur Besoins) : aperçu des horaires qui changent de moment AVANT
  d'enregistrer, puis `enregistrerMomentsHoraires` (colonne `periode` seule) ; Annuler /
  Enregistrer n'apparaissent qu'une fois une limite changée.
  Besoins → ~~passation avec le Veilleur, équipe du soir ensemble (`ReglageReleve`)~~ (retirés le 2026-11-06, passation fixe), durée tenue à
  l'ouverture (`HeuresAccueil`). Jamais montrés : poids, `personnes_nuit`, `journee_courte`,
  `journees_courtes_max`. Brouillon + Enregistrer (tiroir, Moments), gestion seule.
- **JOUR ÉTOILE DANS LA FICHE (2026-11-05, étape 6, D6)** : « Jour de la journée courte : Au
  choix du planning / Lundi… » sous la semaine type (`ChoixJourEtoile`, `choisirJourEtoile`, un
  seul jour, jamais un repos), branché sur `JourType.etoile` (moteur inchangé : `etoileFixe`).
  Horaires possibles ce jour-là montrés ; aucun = message dans la fiche ET point
  `etoile-sans-horaire` de « À vérifier », même source `horairesEtoileDuJour` (etoile.ts : versions
  de l'horaire fixé, sinon durée étoile et, si le contrat a des journées imposées, l'une d'elles).
  « Règles appliquées » cite le jour (`texteJourEtoile`). Les boutons ★ par jour sont retirés.
  Tests `jourEtoileFiche.test.ts` (vendredi choisi → 7 h le vendredi, sans choix → comme avant,
  congé → l'étoile saute).
- **Contrôle et aide suivent les règles (étape 8, 2026-11-05)** : « À vérifier » dit une règle impossible (journées sans horaire, deux repos empêchés par la semaine type, relève sans horaires qui se croisent, moments qui se chevauchent ; cibles `regles`, `moments`, `releve`) ; l’aide « ? » lit `lireRegles` (prop `regles`) et dit où se règle chaque règle.
- **CONTRATS ET POSTES RÉGLABLES (2026-11-06, lot 1a de `10-audit-notions-en-dur.md`, demande
  utilisateur : « aucun paramètre en dur »)**. Migration `20261106100000` (RETIRE quatre CHECK :
  livraison `--supprimer` et `--avec-donnees`). `planning_modeles_contrat` = LA liste des contrats
  (clé texte gardée, `nom`, `ordre`, `jour_max_minutes` (stagiaire 600), `mineur_possible`,
  `forfait_possible`, `fin_obligatoire`) ; `planning_salaries.type_contrat` en clé étrangère ;
  mineur et forfait contrôlés par trigger (PL400), contrat utilisé jamais retiré (PL409). Équipe,
  Règles des contrats : créer, renommer, retirer un contrat ; ancienneté (12 mois) et délai (91 j)
  des jours fériés (`planning_reglages.ferie_*`, `regles.feries`). Groupe : case « Cadres au
  forfait jours possibles » (remplace le nom « Direction »). Poste : `jour_max_minutes` (60 à
  720, `JOUR_MAX_LOI` 12 h) remplace la catégorie, qui n'est plus lue (colonne gardée) ; la nuit
  de l'accueil = `accueil_nuit` seul. Code : `listeContrats`, `nomContrat`, `modeleDe` ; un
  contrat placé à la main se comporte en extra (48 h, 0 h, interrupteur Actif). L'évolution d'un
  apprenti garde son contrat (choix dans le dialogue). Stagiaire SANS calendrier d'école
  (décision utilisateur du 2026-11-09, migration `20261109120000`, `--avec-donnees`) ; le niveau
  Soutien proposé à l'ajout d'un poste suit une case à part, « Proposé en soutien »
  (`soutien_par_defaut`, stagiaire et apprenti), jamais l'alternance ; proposition seulement,
  modifiable dans la fiche ; l'évolution de contrat promeut le soutien en titulaire d'après
  cette case. `contratsPostesReglables.test.ts` refuse
  toute comparaison à un code de contrat et toute lecture de `categorie` dans les sources.
  Empreinte 8874c146 et banc de décembre identiques. Libellé « Hôtelier » de la Supervision
  réception devenu son nom (la catégorie n'est plus lue).
- **MOTIFS, ÉQUITÉ, ACCUEIL RÉGLABLES (2026-11-06, lot 1b de `10-audit-notions-en-dur.md`)**.
  Migration `20261106110000` (RETIRE `planning_consignes_exact` : `--supprimer` et
  `--avec-donnees`). Motif : `libre_weekend`, `reserve_forfait`, `icone`, `role`
  (`ferie_chome`, `ferie_rattrape`, `repos_defaut`, un motif par rôle ; `enregistrerMotif`
  retire le rôle à l'ancien porteur) ; aucun code (CP, JF, JFR, EC) ni nom lu, l'école = sa
  nature ; les fonctions SQL lisent `role`. `regles.equite` (`weekend_jours` [5,6],
  `weekend_nuit_veille`, `equite_criteres` dont `nuits`, `equite_semaines` 4 ;
  `estJourWeekend`, `jourVeilleWeekend`, `repartit`), lu par générateur ET vérificateur,
  section « Partage et week-end » des Règles. `planning_postes.indispensable` (booléen,
  `importance` plus lue). Tableau de l'accueil : au moins / au plus (`plafondAccueil`).
  Ouverture et fermeture de TOUT poste (`ouverturesPostes`, `fermeturesPostes` : hors
  accueil, les jours où le poste a un besoin obligatoire ; réglées sous sa grille).
  ~~`planning_feries` (jours fériés en plus)~~ RETIRÉ le 2026-11-12 (décision
  utilisateur : « les jours fériés officiels de la France, pas plus ni moins ») :
  section de Horaires et service retirés, table gardée en base et plus lue,
  `regles.feries.ajoutes` toujours vide ; ne pas la remettre. Libellés : noms des postes (`nomsPostesAccueil`),
  `NOM_ZONE_ACCUEIL` seul mot écrit. Empreinte 8874c146 et banc de décembre identiques.
  `contratsPostesReglables.test.ts` refuse aussi codes de motif, noms de postes,
  `.importance` et jours du week-end écrits.
- **MOMENTS RÉGLABLES (lot 2, A6, 2026-11-06, 89df271e et 19ce5568)** : table
  `planning_moments` (id texte, nom, ordre, priorité, conditions `debut_de` /
  `debut_a` / `fin_de` / `fin_a`, `toutes`, `libre_avant`, `compte_dans_tableau`,
  `est_nuit`) ; `planning_horaires.periode` et `planning_consignes.periode` en clé
  étrangère (RETIRE les deux CHECK : `--supprimer`, `--avec-donnees`). Les
  limites de `planning_reglages` (`nuit_debut`…) restent en base, plus lues.
  `moment.ts` seul : `momentPropose` essaie les moments par priorité ; le reste du
  calcul ne lit que `estNuit`, `deJourAuTableau`, `coupDeMain`,
  `premierMoment` / `dernierMoment` (ouverture, fermeture, passation, équité,
  arrivée du matin), `pairesDeJour` (relève, équipes), `rangMoment` (semaine
  stable), `tailleTableau` (`idPlaceAccueil`). Passation : côtés `arrivee` /
  `depart`. Écran : section Moments de Besoins en liste (créer, renommer,
  ranger, retirer si inutilisé, aperçu) ; `useMoments()` pour l'affichage.
  Identique prouvé : empreinte 8874c146, 28 semaines réelles (LP, analyse) et
  23 résolues, 0 écart ; `momentsReglables.test.ts` compare l'ancien arbre sur
  toute la journée aux 5 min.
- **ZONES RÉGLABLES (lot 2, A5, 2026-11-06, 677537ad et 6162f3f8)** : table
  `planning_zones` (nom, ordre, `continue`, `releve_minutes`, `passation_nuit`,
  `equipe_tolerance`), zone 1 « Accueil » ; `planning_postes.zone_id` remplace
  `presence` / `accueil_nuit` (gardées en base, plus lues) ;
  `planning_consignes.zone_id`, clé unique (zone, jour, moment) (RETIRE l'ancienne
  clé (jour, moment) : `--supprimer`, `--avec-donnees`). `zones.ts` seul :
  `zoneDuPoste`, `tientLaNuit` / `seulementLaNuit` (lus sur les horaires permis,
  le poste compte de jour et de nuit selon eux), `vuesZones` (le problème vu
  d'une zone : ses créneaux, ses chiffres, sa relève, sa passation, sa
  tolérance) ; trous, relève, équipes, passation, places (`idPlaceAccueil` avec
  le rang de zone, `posteIdZone` : 0, -1…), équité (`posteEquite`) zone par
  zone. Sans zone en base (tests) : l'accueil aux réglages généraux
  (`zoneParDefaut`). Les besoins d'un poste de zone restent ignorés (D13, pas
  encore levé). Écrans : choix Zone dans Postes, un tableau et une passation par
  zone et la section Zones dans Besoins. Identique prouvé (empreinte 8874c146,
  banc 0 écart) ; `zonesReglables.test.ts` (Room service).
- **PASSATION ENTRE LES ÉQUIPES FIXE (décision utilisateur du 2026-11-06 : « cette notion n'a
  pas besoin d'être paramétrable… toujours, par défaut, la transition parfaite, genre terminer à
  15h00 et l'autre commence à 15h00, mais si possible de chevauchement, privilégie le
  chevauchement. Donc retire le paramétrage de cela. »). NE PAS la rendre réglable.** Dans toute
  zone tenue en continu, et seulement là : continuité OBLIGATOIRE au prix d'une place (D8), nuit
  comprise ; passation avec la nuit ; relève préférée de `RELEVE_MINUTES` (30) ; équipe du soir
  ensemble à `EQUIPE_TOLERANCE` (30) près. UNE source : les constantes de `regles.ts` (bloc
  commenté). `RegleEtablissement.passations` ne garde que `dureeOuverture` ; `ZoneRegle` =
  id, nom, continue. Colonnes `planning_reglages.continuite_obligatoire`, `releve_minutes`,
  `passation_veilleur`, `equipe_tolerance` et `planning_zones.releve_minutes`, `passation_nuit`,
  `equipe_tolerance` GARDÉES en base (aucune migration), plus lues (figé par
  `contratsPostesReglables.test.ts`). Un poste hors zone garde la continuité obligatoire de ses
  besoins. Écran : section « Passation entre les équipes » de Besoins et `ReglageReleve` retirés,
  une phrase à la place sous les tableaux ; zones = nom et « Tenue en continu ». « À vérifier » :
  `releve-impossible` reformulé (« Le planning préfère… Ajoutez des horaires qui se croisent »),
  vers Horaires ; plus de cible `releve`. Identique prouvé (00ffc28f) : empreinte 8874c146, banc
  décembre (5 semaines : modèle LP, analyse, solution à graine égale) 0 écart.
- **TROIS NIVEAUX FIXES (décision utilisateur du 2026-11-06, qui RENVERSE les
  niveaux réglables du lot 2, A7 : « tu peux le mettre en dur dans le moteur et
  non paramétrable, car c'est un truc qui couvre tous les cas »). NE PAS les
  rendre configurables.** Titulaire (clé `titulaire`) : placé en priorité,
  autonome, peut avoir un dépannage et / ou un soutien avec lui sans
  obligation. Dépannage (`occasionnel`) : placé à défaut de titulaire,
  autonome, coûte la part fixe du dépannage (`part` 1, comme avant A7).
  Soutien (`soutien`) : jamais seul, avec un titulaire et / ou un dépannage.
  ⚠ Depuis le 2026-11-09 (décision utilisateur, même exigence que le salarié
  confirmé) : avec lui PENDANT TOUT SON SHIFT (plus un simple chevauchement,
  ni « la même place » pour un besoin), dans la ZONE de son poste, sinon sur
  le poste ; une définition pour les deux règles (`morceaux`,
  `accompagnement`, `minutesSeul`), empreintes 99598680 et ed536f1a.
  Ordre GARDÉ : les heures du contrat (35 h, 39 h) passent avant « titulaire
  avant dépannage » (un dépannage qui manque d'heures passe devant un
  titulaire qui a les siennes). UNE source, `lib/planning/niveaux.ts`
  (`NIVEAUX`, `LISTE_NIVEAUX` avec nom et phrase de la fiche, `demandeDe`) ;
  seul fichier où une clé de niveau s'écrit (`contratsPostesReglables.test.ts`).
  La table `planning_niveaux` reste (d74d8fd5) mais n'est plus lue : FIGÉE par
  `20261106160000_planning_niveaux_fixes` (ajout seul, trigger PL409 « Les
  niveaux sont fixes » sur tout insert, delete, changement de clé, nom, ordre,
  autonome, jamais_seul) ; triggers « niveau inconnu » (PL400) gardés. Gardés
  aussi : `planning_besoins.niveaux` (nombre par niveau, « 1 titulaire et 2 en
  plus », facultatif, paliers cumulés) et `niveau_min` (titulaire seulement /
  null = titulaire ou dépannage). Écrans : plus de section Niveaux dans
  Postes ; fiche : choix du niveau par poste avec sa phrase dessous. Identique
  prouvé : empreinte 8874c146, banc décembre (5 semaines : modèle, analyse,
  solution à graine égale) 0 écart. Tests `niveauxFixes.test.ts`.
- **RYTHME 5 JOURS PUIS 2 JOURS, STRICT (décision utilisateur du 2026-11-09 : « les repos,
  il faut qu'ils soient absolument sur 2 jours d'affilée, donc c'est normal que pour la semaine
  de travail ce soit le cas aussi » ; choix A strict, places à pourvoir acceptées ; RÉVISÉ le même
  jour : « les jours d'école au CFA, considère-les comme des jours de travail… prends bien tout en
  compte pour que tout soit cohérent »)**. Réglage `planning_reglages.rythme_strict` (migration
  `20261109100000`, ajout, défaut OUI), « Repos et rythme », `repos.rythmeStrict`. Pour le rythme
  humain (35 h et plus, `rythme_contrat_min`), sauf une semaine type à deux repos fixes ou plus :
  (a) jamais un repos seul, (b) un bloc de travail fait EXACTEMENT 5 jours, au plus 5 contre un
  jour neutre ou un bord inconnu, (c) 2 repos exactement entre deux blocs, sauf contre un jour
  neutre. CE QUE VAUT UN JOUR (une source, en tête de `lib/planning/rythmeStrict.ts`,
  `statutAbsence`, `resoudreAbsences` ; lu sur les absences par `rythmeAutour`, semaine.ts) :
  TRAVAIL = shift (proposé, validé, verrouillé), école (CFA : `TTTTTrr EEEEErr`, une école de 3
  jours se complète de 2 shifts), absence au décompte (congé, maladie, formation, sans solde, férié
  chômé, JFR pris ou proposé, jours fériés ajoutés pour stagiaires et encadrement, absence de la
  semaine type) quand elle dure 5 jours au plus ; REPOS = repos fixe (même sous un congé posé, R1
  du 2026-11-09, `absenceIgnoree`), repos posé ou proposé, absence
  sans décompte (repos exceptionnel, récupération, repos forfait), jour sans rien (jour passé
  vide compris), repos sur congé une fois validé ; NEUTRE = hors contrat et ABSENCE LONGUE (plus
  de 5 absences décomptées d'affilée, semaines voisines comprises, `ABSENCE_LONGUE` : elle
  contient ses repos) ; INCONNU = semaine voisine non lue. `libre_weekend`, `reserve_forfait`,
  `repos_defaut` ne comptent pas ici. UNE définition (`fautesRythme` = `motifsInterdits`,
  propriété fast-check sur les statuts) : générateur (`rythmeStrictModele` : 6 jours DURS ; les
  autres motifs PAYÉS `prixFauteRythme` = 8 fois le plus gros coût du modèle, au moins
  `POIDS_RYTHME_BORD`, donc d'abord le moins de fautes, puis les places ; durs, ils laissaient
  une semaine VIDE quand des faits rendaient la règle impossible), vérificateur RYTHME-5-2
  (bloque une place, « règle de l'hôtel », un 2e repos seul compte comme une faute de plus,
  `nouvelles`), repos obligés (EN CASCADE depuis le 2026-11-09, signalement utilisateur : un
  repos obligé est tenu pour certain et on repasse, donc samedi ET dimanche autour d'une semaine
  d'école, plus un seul), « À vérifier ». FAUTE SCELLÉE (`fauteScellee`, `jourConnu`) :
  plus de 2 repos entre deux blocs dont le bloc et 3 repos d'un côté sont connus d'avance
  (semaine voisine, absence, école, repos posé ou fixe, hors contrat) n'est ni écrite ni dite,
  sinon toute reprise était interdite. Il REMPLACE pour ces personnes les fenêtres de jours
  d'affilée et JOURS-AFFILES, qu'il contient (l'école y compte comme du travail des deux côtés).
  Réglage à non : modèle d'avant au caractère près (8874c146) ; à oui fb6eed48. Banc décembre
  (copie locale, en mémoire, horizon, 3 graines), matin → soir : places à pourvoir 13-14 → 12,
  repos seuls 0 → 0, blocs hors 5 / 2 10 → 8 (tous dus à des faits : semaines validées, semaine
  type), les blocs de 7 et 9 jours avant une semaine de CFA disparus, heures dues manquantes
  8 → 29-36 h (deux apprentis hors du rythme après une semaine validée : la règle a ce prix),
  0 infraction, 12,2 s au pire par semaine (2,9 s le matin). FORMATION = TOUJOURS DU TRAVAIL
  (décision utilisateur du 2026-11-09, même de deux semaines, jamais neutre) : case du motif
  `planning_motifs.rythme_travail` (migration `20261109110000`, ajout + FO marqué, livraison
  `--avec-donnees`, « Compte comme du travail pour le rythme » dans le volet d'un motif compté dans
  les heures), statut `f` de `statutAbsence` ; dans une suite mêlée, un jour de formation ne coupe
  pas la suite d'absences et n'y compte pas (`CCCC FF CCCC` = `nnnn TT nnnn`).
- **RYTHME 5 ET 2 : UN JOUR POSÉ EST DU TRAVAIL (correctif du 2026-11-09, signalement
  utilisateur : une apprentie, EEEEE RR puis un lundi validé, recevait « TTT rr TT » puis
  « TTT rrrr » avant la semaine d'école suivante, alors que TTTTT rr deux fois était possible)**.
  Cause prouvée en mémoire (copie locale, « Compléter le mois », horizon) : `rythmeStrictModele`
  SAUTAIT tout motif interdit dont un jour de travail était posé (reste du temps où les motifs
  étaient durs) ; le lundi validé retirait donc toutes les fautes qui le contenaient, et
  « 3 jours puis 2 repos » ne coûtait rien (forcer TTTTT coûtait 30 de plus sur 37 millions ;
  les places du week-end le faisaient choisir). Le vérificateur, lui, la disait. Désormais un
  jour posé est du travail CONNU (constante 1, comme l'école), le motif se paie sur les autres
  jours, le jour posé n'est jamais retiré, le modèle reste toujours possible ; un jour posé est
  aussi « connu » pour `fauteScellee`. Ce n'était PAS l'horizon : la semaine k+2 (école) n'a pas
  besoin d'être lue pour ce cas (lecture de ses faits non faite, voir le rapport). Test
  `rythmeStrict.test.ts` (« un jour posé compte comme du travail ») : TTT rr TT avant, TTTTT rr
  après. Empreintes 8874c146 et fb6eed48 inchangées. Banc décembre (3 graines) : blocs hors 5 / 2
  8 → 3 (les 3 contre les propositions d'avant de la semaine du 04/01), motif de l'apprentie
  TTTTTrr / TTTTTrr, places à pourvoir 12-13 → 11.
- **JAMAIS SANS UN SALARIÉ CONFIRMÉ (décision utilisateur du 2026-11-09 : « imagine un hôtel où
  tout le personnel sur le poste sont des apprentis, pas ouf niveau responsabilité. Donc
  toujours avec un CDI ou CDD hôtelier normal, et pareil pour les stagiaires »)**. Case du type
  de contrat `planning_modeles_contrat.accompagne` (migration `20261109130000`, ajout, oui pour
  Stagiaire et Apprenti : livraison `--avec-donnees`), « Jamais sans un salarié confirmé » dans
  Équipe, Règles des contrats (`ModeleContratRegle.accompagne`, `SalarieSolveur.accompagne`).
  Une personne dont le contrat a la case, QUEL QUE SOIT SON NIVEAU (titulaire compris) et quel
  que soit leur nombre, n'est sur son POSTE qu'avec, À TOUT MOMENT de son shift, une personne
  CONFIRMÉE sur le même poste (`confirmeSur` : titulaire ou dépannage, contrat sans la case).
  UNE définition, `morceaux` (modele.ts) : le shift coupé aux bornes des shifts du même poste qui
  le croisent, chaque morceau avec ceux qui le couvrent en entier ; c'est la définition du
  soutien jamais seul (`ensemble`, même poste, heures qui se chevauchent) ÉTENDUE à toute la
  durée. ⚠ Le chevauchement seul ne servait à rien : au banc, avant la règle, aucun shift
  d'apprenti ou de stagiaire n'était sans chevauchement (le soutien le garantissait déjà), mais
  548 à 664 quarts d'heure étaient passés sans salarié confirmé (un mercredi matin : un apprenti et
  deux stagiaires de 07:30 à 15:15, « accompagnés » par des CDI arrivés à 14:30). Calcul : DUR,
  une contrainte par morceau utile (`morceauxUtiles` : un morceau dont les créneaux qui couvrent
  contiennent ceux d'un autre est sauté, même espace de solutions), jamais sur un shift posé ;
  le soutien jamais seul de l'accueil n'est plus écrit pour une personne accompagnée (impliqué).
  Vérificateur ACCOMPAGNE-SEUL (organisation, « seul sur ce poste pendant 1 h 30 » ou « tout le
  shift »), raison d'une place « Aucun salarié confirmé sur ce poste à ces heures » (règle de
  l'hôtel, bloque), « À vérifier » `sans-confirme:<poste>` (un poste où des contrats à la case
  sont, sans personne confirmée qui le tienne). Tests `accompagne.test.ts` (23, 14 mutants
  tués). Banc décembre (3 graines) : quarts d'heure sans salarié confirmé 548 à 664 →
  4 (un shift validé), places à pourvoir 11 → 28 (mercredi et jeudi matin de chaque
  semaine : seuls des apprentis et des stagiaires sont libres), heures dues manquantes
  29 → 29, 0 infraction, 38,7 s au pire par semaine.
  **PAR ZONE (décision utilisateur du même jour : « peu importe sur le poste, mais il faut du
  monde… je ne veux pas de poste en dur »)** : un poste rangé dans une ZONE (page Postes) se lit
  sur toute la zone — un salarié confirmé sur N'IMPORTE QUEL poste de la zone, autonome sur le
  poste qu'il tient ; un poste sans zone garde la règle par poste. UNE source,
  `accompagnement(p)` (zones.ts : `groupe`, clé zone sinon poste ; `lieu`, « dans la zone
  <nom> » lu dans les règles), passée à `ensemble` / `morceaux` par le calcul, le vérificateur,
  les raisons d'une place et « À vérifier » ; `contratsPostesReglables.test.ts` refuse tout nom
  ou id de zone écrit. Banc : rien ne bouge (28 places : le mercredi et le jeudi matin, AUCUN
  salarié confirmé de la zone n'est libre, la zone n'y peut rien ; sans la règle, 11).
- **ORDRE DE DÉCISION PAR PRINCIPE (2026-11-10, remplace celui du 2026-11-09 ; décision
  utilisateur : « un moteur de logique qui attribue les shifts avec les meilleures pratiques,
  sans comportement étrange émergent… pas du cas par cas »)**. LE PRINCIPE : au rythme 5 et 2,
  les repos sont figés d'une semaine à l'autre ; les déplacer coûte toujours, avec trois outils
  qui décalent d'UN jour : le repos seul (aucun jour perdu), le bloc de 4 (un jour perdu), 3 repos
  (interdit). L'ordre tranche seul, sans exception ni plafond : loi > jamais 6 jours, jamais
  3 repos, jamais un bloc de 1 à 3 jours (sauf faits) > heures dues > places du palier le plus
  haut > repos seul > bloc de 4 > équilibre des moments > le reste. Code : en tête de
  `generateur.ts` et de `rythmeStrict.ts` (« DÉPLACER DES REPOS »). Prix (`prixOrdre`) : repos
  seul et bloc de 4 un peu sous la place la moins chère du palier le plus haut QUE LA PERSONNE
  PEUT TENIR (`placesHautes`, `prixSousPlace`, `ECART_BLOC` 100 au-dessus du bruit de la
  graine) ; équilibre encore dessous ; heure due au-dessus d'une place et d'un repos seul
  (`minuteDue`) ; bloc de 1 à 3 jours `fort` (plus qu'une semaine d'heures, il contient le jour
  isolé) ; 3 repos `dur` (deux `fort`). Pas d'aller-retour par construction : un outil permis
  avance les repos, les ramener demande 3 repos ou six outils. Une seule définition par règle :
  au rythme 5 et 2, ni la paire de repos de la semaine (c'est le repos seul) ni le jour isolé
  (`jourIsoleDe` rend `aucune` : il lisait un congé comme un jour sans travail, le rythme comme
  du travail, et interdisait le seul jour dû d'une semaine de congé) ne sont écrits ; une suite
  de 3 repos ouverte par un TRAVAIL CONNU se ferme sur le jour inconnu d'après l'horizon
  (`INCONNU`, sinon une semaine VIDE ne coûtait rien) ; le pas entre paliers dépasse ce qu'UN
  shift gagne d'un palier plus bas (`TERMES_PAR_SHIFT` 4). Vérificateur : RYTHME-REPOS-SEUL
  (« changement de jours de repos : repos seul le … ») et RYTHME-TRANSITION ne bloquent pas une
  place ; RYTHME-5-2 (6 jours, bloc court, 3 repos) bloque. Repos obligés : un repos seul compte
  encore comme une faute (« samedi ET dimanche » autour d'une semaine d'école). RETIRÉS :
  `reposSeulsRecents`, `transitionsRecentes`, `ecoleProche`, `reposSeulsPermis`, `prixTransition`,
  `PLACES_*`, `FENETRE_RYTHME`, la paire « souhaitée avant l'école ». Mesure seulement :
  `Probleme.controle` (`sansDeplacement`, `heuresDabord`). JAMAIS SANS UN SALARIÉ CONFIRMÉ et
  ÉPARPILLER restent tels quels (groupe des postes indispensables). Empreintes f31fcde5 et
  c6c795d8. Tests `transitionRythme.test.ts` (prix, seuil, relecture adverse : semaine vide,
  repos seul pour un palier bas, bloc de 3 contre deux blocs de 4, cas fictifs du CFA et du
  mercredi). Banc décembre (copie locale, horizon, 3 graines identiques) : heures dues manquantes
  15 → 8 h (seulement un CDI dont le dernier jour de contrat est un repos validé), places à
  pourvoir 10 → 8, 0 repos de 3 jours, 2 repos seuls et 1 bloc de 4 (l'apprentie avant son CFA :
  trois décalages nécessaires), 2 autres blocs de 4 (des places), 0 infraction, mercredis et
  jeudis matin 3 / 3 (sauf le 23 : 2 / 3), 10,2 s au pire par semaine. Banc de 80 scénarios
  GÉNÉRÉS (hôtel fictif, 240 semaines : semaines validées aux repos variés ou irréguliers, écoles,
  congés de 1 à 10 jours, départs et arrivées, sous-effectif ; contrôles `sansDeplacement` et
  `heuresDabord` à chaque semaine) : 0 infraction, 0 six jours, 0 repos de 3 jours, 0 alternant
  sans salarié confirmé, 0 aller-retour ; heures perdues seulement quand le contrôle « heures
  d'abord » les perd aussi (départs et congés contre 6 jours) ; 19 blocs courts, tous contre une
  école, un congé ou une semaine validée irrégulière ; 166 déséquilibres, tous imposés (personne
  du moment en trop ne peut tenir l'autre, ou seulement un apprenti ou un stagiaire) ; 18,3 s au
  pire. RESTE (dit à l'utilisateur) : 8 déplacements sur 252 sans gain mesuré en places, trous ou
  heures sur deux semaines, et 3 semaines où le contrôle sans déplacement laisse une place de
  moins : le prix d'un déplacement est sous UNE place, il peut donc être racheté par la somme du
  confort d'une semaine (relève, personne seule, équité) ; le corriger exige un calcul
  lexicographique en deux temps (environ deux fois le temps).
- **CALCUL PAR PRIORITÉS (décision de l'utilisateur du 2026-11-10 : « qu'aucun déplacement de
  repos ne soit acheté par du confort », environ deux fois le temps accepté)** : `resoudreModele`
  (generateur.ts) résout en DEUX TEMPS sur le même modèle. Temps 1 : les PRIORITÉS seules
  (`Modele.ordre`, `coutOrdre`, `coutPlace`) — rythme 5 et 2 (3 repos, bloc court, repos seul,
  bloc de 4), heures dues, places (besoins, minimums de l'accueil, trous entre équipes et
  passations au prix d'une place, places de la semaine d'après esquissée), équilibre entre les
  moments. Temps 2 : tout l'objectif, priorités bornées à la valeur du temps 1
  (`bornePriorites`, marge 1,5 : la seule égalité laissée au confort est « une place contre le
  repos seul qui la remplirait », un écart de 1 voulu par `prixSousPlace`), sur un modèle NEUF
  (même texte LP) qui part de la solution du temps 1 ARRONDIE (partir de la brute : HiGHS a rendu
  « optimal » un temps 2 qui ne l'était pas). Au temps 1, la base dérivée d'une place (faite du
  confort qu'elle doit dépasser) est la même pour toutes (la plus grande posée,
  `ordrePlaces`) : le confort ne départage pas deux places au temps 1. Éparpillement des apprentis
  au temps 2 (sous les déplacements dans l'ordre). Temps 1 sans optimum prouvé : un seul calcul
  sur tout l'objectif, comme avant, depuis sa meilleure solution. API persistante de `highs`
  (`createModel`, `addRow`, `setSolution`) ; sans elle (faux solveur des tests), un seul calcul.
  L'affinage borne aussi les priorités (`borneOrdre`). Correctif au passage : la passation d'une
  zone autre que la première trouve son prix de place (clé de zone). Empreintes de
  `generateur.test.ts` inchangées (même texte LP). Banc de décembre (copie locale, en mémoire,
  horizon, 3 graines) : identique à avant (heures dues manquantes 8 h, places 10, 0 repos de 3
  jours, 0 infraction), 9,7 s au pire par semaine (avant 17,4 s). Banc de 80
  scénarios générés (`test/hotelGenere.ts`, une semaine chacun, contrôles `sansDeplacement` et
  `heuresDabord`) : heures dues manquantes identiques, places à pourvoir 486 →
  481, minutes de trou 9165 → 8490, 0 infraction, 0 repos de 3 jours,
  déplacements sans gain 2 → 0, déplacements 146 → 158 (tous pour un
  gain de priorité), 7,6 s au pire (avant 16,2 s). Test
  `prioritesConfort.test.ts` (hôtel n° 41 : un déplacement payé en partie par le confort avant,
  disparu après ; deux mutations tuées).
- **ASSAINISSEMENT DU MOTEUR (2026-11-11, demande utilisateur : « auditer, simplifier,
  homogénéiser… garder toutes les fonctionnalités »)**. Une seule définition par notion :
  `regimeRythme(s, R)` rend `strict` / `humain` / `libre` (remplace `rythmeStrictDe` et les deux
  booléens combinés) ; `voisinConnuLibre(s, d, nbJours)` (modele.ts) pour « le jour voisin est
  connu et libre », dans le calcul, le vérificateur et les repos obligés ; 5 jours et 2 repos lus
  de `JOURS_TRAVAILLES_PREFERES` et `REPOS_SEMAINE` (regles.ts) ; le rythme de 5 jours du
  générateur passe par `rythmeHumain`. `POIDS_DIMANCHE_SEUL` ne vaut plus qu'au régime humain (le
  strict le couvrait déjà, `suiteDesJours.test.ts`) ; `POIDS_JOUR_MANQUANT` reste au strict (bord
  d'une semaine inconnue). Aides partagées : `ajouter` (`listes.ts`), `estPur`, `postesDeJour`,
  `momentDemande` (moment.ts), `lecteurZone` (zones.ts), `contexteRaisons` (vérificateur, mis en
  cache par semaine).
- **CALCUL PAR NIVEAUX (2026-11-11, remplace les deux temps du 2026-11-10)** : plus aucun prix
  ne fait passer un niveau devant un autre. Chaque coût déclare son niveau (`Modele.coutNiveau`,
  `niveaux()`) et `resoudreModele` les résout l'un après l'autre ; la valeur trouvée devient une
  borne (`borneNiveau`, v + 0,5, tous les poids sont entiers). Niveaux : (1) rythme (bloc court
  2, 3 repos 5) ; (2) essentiel = heures dues (`POIDS_MINUTE_DUE` 100 / min) + places du palier le
  plus haut (`POIDS_PLACE` = `PLACE_EN_MINUTES` 45 min dues ; passation +60 ; place de nuit +2
  passations quand la semaine en a ; trou +1 par quart d'heure) ; (3) déplacements (repos seul
  101, bloc de 4 100) ; (4) équilibre ; (5) un niveau par palier plus bas, avec la semaine
  suivante esquissée (`POIDS_SEMAINE_SUIVANTE` 500) ; (6) confort. Une place passe STRICTEMENT
  avant un repos seul (plus d'égalité laissée au confort ; décision utilisateur du 2026-11-11, qui
  remplace les choix du 10/11 : l'égalité « place contre repos seul » n'existait que dans les
  petits tests, et l'appliquer partout donnait 495 places vides au banc des 80 au lieu de 464,
  pour environ 90 s le mois ; ne pas y revenir). Un niveau à poids positifs tenu à 0
  n'est pas résolu (colonnes fixées à 0). Les niveaux résolus sont rappelés dans l'objectif du
  suivant (`RAPPEL_NIVEAUX` 1000 : aucun effet sur les solutions optimales, 40 → 10 s sur une
  semaine générée). Niveau non prouvé : sa meilleure solution devient sa borne, la suite
  continue, résultat « réalisable » ; plus de repli en un seul calcul. Un modèle neuf par niveau,
  parti de la solution d'avant arrondie. Sans API persistante (tests) : un `solve` par niveau sur
  le texte LP, bornes en lignes `n<i>`. L'affinage borne chaque niveau (confort à +600) et ne
  résout que le confort. RETIRÉS, ne pas les remettre : `paliersPlaces`, `TERMES_PAR_SHIFT`,
  `prixFauteRythme`, `prixOrdre`, `prixSousPlace`, `ECART_BLOC`, `seuilPlaces`, `placesHautes`,
  `MARGE_PRIORITES`, `bornePriorites`, `PART_PRIORITES`, `pireCoutRemplir`, `pireMoral`,
  `partMoraleExtra`, `coutPlaceVide(Groupe)`, `coutManqueMinimum`, `coutExtra`, `coutConsigne`,
  `PART_FIXE_SURPLUS`, `POIDS_SURPLUS_MINUTE`, `POIDS_SOUS_CONTRAT`, `POIDS_PREVISION_MANQUE`,
  `POIDS_TROU_QUART`, `pireJfr`, `pireHorizon`. Empreintes de `generateur.test.ts` 01dc6269 et
  87fcbe3a. Banc de décembre (3 graines) : métriques identiques (10 places, 8 h, 0 infraction),
  temps max 9-10 s → 17-18 s par semaine (mois 31 → 65 s). Banc des 80 scénarios : places 481 →
  464, trous 8 490 → 8 415 min, heures, infractions et fautes de rythme identiques, déplacements
  sans gain 0, temps max 12,2 → 14,9 s. Tests de calcul sur l'hôtel de démo à 30 s.
- **PREMIER JOUR AU NIVEAU DU RYTHME (2026-11-11, signalement utilisateur : « le premier jour
  d'un contrat, on est présent et pas en repos »)** : deux stagiaires entrés le lundi 30/11
  (ids 235 et 236) ; l'un commençait par deux repos, avant comme après le calcul par niveaux (la
  prime de confort 10 000 perdait contre un déplacement : « rr TTTTT » évite un bloc de 4).
  `premierJourSurPlace` (`modele.ts`, une définition pour le calcul et le vérificateur) est
  désormais demandé au niveau du rythme, `POIDS_PREMIER_JOUR` = 1, sous un bloc court (2) : il ne
  crée jamais de faute de rythme. Pas en dur (un stagiaire sans salarié confirmé possible rendrait
  le modèle impossible), pas un niveau à part (20 à 40 % de temps en plus). Jours pris (absence,
  école, repos fixe) sautés ; sans horaire possible, rien demandé ; premier jour déjà passé, plus
  demandé (`Probleme.depuis`). Vérificateur : alerte `PREMIER-JOUR` (organisation, jamais pour
  juger une place). Banc de décembre : les deux travaillent le 30/11, places, heures, infractions
  et fautes de rythme identiques, un bloc de 4 de plus ; banc des 80 identique ; empreintes
  inchangées. Test : `premierJour.test.ts`. Temps : 97 % chez HiGHS (construction du modèle
  0,5 s le mois) ; regagner du temps demanderait moins de niveaux ou un modèle plus petit, donc
  d'autres départages.
- **PAGE BESOINS REPRISE MODULE PAR MODULE (2026-11-11, demande utilisateur :
  « imbitable… que le premier venu puisse configurer »)**. Module 1, le
  tableau de l'accueil : (a) ~~Réception et Club fusionnés en « Hôtelier
  polyvalent »~~ ANNULÉ le même jour (décision utilisateur : « les hôteliers
  sont polyvalents, mais pas tous ») : la migration
  `20261111100000_planning_hotelier_polyvalent`, jamais livrée, est retirée
  du dépôt ; la copie locale se refait par `start.bat` (O). Ne pas
  reproposer de fusionner des postes ; (b) le jour, le chiffre est écrit « au moins » (c'est
  déjà le calcul : surplus souple D8, « raisonnable, de temps en temps ») ;
  la nuit, « exactement » ; le réglage « au moins … au plus … » est retiré
  de l'écran (une case écrit minimum = maximum) ; (c) textes en liste
  (postes comptés, apprentis jamais sans titulaire ou dépannage), légende du
  tiret seulement s'il y en a un, colonne vide retirée.
  Module 2, ouverture et fermeture (« une aberration d'incompréhension ») :
  RETIRÉES pour une zone tenue en continu (décision utilisateur : « tu sais
  à quelle heure les journées commencent… l'hôtel ne doit jamais rester
  vide ») — la continuité et la passation avec la nuit les disaient déjà.
  UNE source, `aOuvertureFermeture` (zones.ts), lue par le calcul
  (`aDesHeures`), « À vérifier » et l'écran (bloc et « Tenue pendant »
  masqués) ; les heures déjà en base (07:00 de la Réception) sont
  ignorées, rien n'est réécrit. L'arrivée du matin ensemble
  (`coutArriveeMatin`) ne perd rien : `Probleme.arriveesMatin`
  (`arriveesMatin`, semaine.ts) = l'ouverture, ou dans une zone continue le
  début du premier horaire du matin permis au poste (07:00 ici). Une zone
  NON continue et les postes hors zone gardent leurs heures.
  Textes (même jour) : pas de liste à puces, pas de nom de poste, pas de
  point-virgule ; le tableau s'appelle « Personnel » (« ne fais pas mention
  d'accueil ») : « Le nombre minimum de personnes qui doivent être
  présentes, jour par jour. » ; plus de phrase d'en-tête ni de titre
  « Postes indispensables » à l'écran.
  Module 3, ZONES EN DUR (décision utilisateur : « je préférerais l'avoir en
  dur… c'est des postes polyvalents ») : migration
  `20261111110000_planning_zone_fixe` (`--avec-donnees`) — UNE zone,
  « Personnel », toujours en continu ; `planning_postes.zone_id` posé PAR
  TRIGGER d'après `indispensable` (un poste indispensable entre dans le
  tableau ; ne pas remettre de choix de zone) ; zone figée (PL409 : ni
  ajout, ni retrait, ni renommage). Retirés : section Zones de Besoins
  (`SectionZones.tsx`), choix Zone de Postes, `ajouterZone`,
  `enregistrerZone`, `supprimerZone`. Le calcul est inchangé (il lit
  toujours `zone_id`, multi-zones compris dans ses tests).
  Module 4, « Autres postes, tenus au mieux » RETIRÉ (décision utilisateur :
  « des postes pas jugés importants d'un point de vue planning… tu remplis
  au mieux suivant chaque personne, ses jours de repos, son temps de
  travail ») : un poste NON indispensable n'a plus de grille ; le calcul lit
  à la place UNE place facultative (renfort 1, effectif 0) par horaire
  permis et par jour (`besoinsLus`, `lib/planning/besoinsAuMieux.ts`, lu par
  `contexte`) ; ses besoins en base restent, plus lus. Seulement quand la
  base a la zone fixe (`referentiel.zones`) : les jeux de test sans zone
  gardent leurs besoins écrits (calcul des places toujours exercé). Plus
  aucune grille possible à l'écran (un indispensable est dans le tableau) :
  `GrilleBesoins.tsx`, `HeuresPoste`, onglets et « besoins / sem. » de
  Postes retirés ; la page = tableau Personnel, Moments, ordre de décision.
  Mesuré sur la copie locale (semaine du 04/01/2027, « Tout recalculer ») :
  50 shifts, 4 places à pourvoir, Supervision à ses 39 h, ~10 s.
  Module 5, MOMENTS EN DUR (décision utilisateur : « en dur dans le code,
  mais déterminé par les horaires, assez simplement ») : `momentFixe`
  (moment.ts), dans cet ordre — nuit si l'horaire CONTIENT 2 h du matin,
  soir s'il finit APRÈS 21 h (ou après minuit), matin s'il commence à 8 h
  ou avant, middle sinon. `lireRegles` et `codesCase` lisent
  `MOMENTS_HOTEL` (la table `planning_moments` n'est plus lue, gardée en
  base) ; `momentPropose` passe par `momentFixe` pour la liste de l'hôtel
  (une liste de test garde le calcul par conditions). Sur les 37 horaires,
  seul 08:00-18:00 change (middle → matin, Direction, hors tableau).
  Retirés : section Moments de Besoins (`SectionMoments.tsx`,
  `reglages/moments.ts`), lien de Horaires, point « moment inatteignable »
  de « À vérifier » ; l'aide écrit les quatre règles. Ne pas remettre de
  réglage des moments.
  Module 6, « Dans quel ordre le planning décide » QUITTE la page (demande
  utilisateur : « un petit bouton point d'interrogation comme sur les autres
  pages, et explique comment cette page fonctionne ») : bouton « ? » de
  l'en-tête (aussi en lecture seule), `besoins/AideBesoins.tsx`, texte suivi
  sans liste ni nom de poste (à quoi sert la page, le tableau, qui compte,
  les autres postes, les quatre moments, l'ordre de décision). Retirés :
  `phrasesOrdreDecision`, `sectionsBesoins`, `postesParImportance` et leur
  test ; `ordreDecision.ts` ne garde que les deux phrases de la case
  Indispensable (Postes). À tenir à jour si une règle de la page change.
  TABLEAU PAR POSTE (même jour, décision utilisateur : « combien en
  réception, combien au club… pas nécessairement eux, les postes
  importants ; la nuit, les postes de nuit ») : migration
  `20261111120000_planning_consignes_par_poste` (`poste_id`, clé unique
  (zone, poste, jour, moment) `nulls not distinct` ; données : la nuit au
  poste qui ne tient que la nuit, le jour au premier poste de jour de la
  zone par ordre puis id — « tout sur la Réception » ; livraison
  `--supprimer` et `--avec-donnees`). Pas de total en plus (décision).
  Écran : une ligne par moment et par poste (jour : postes non
  `seulementLaNuit` ; nuit : `tientLaNuit`), libellé « Matin · <poste> »
  tiré de la configuration ; un chiffre de toute la zone (`poste_id` null)
  garde sa ligne. Calcul : `ConsigneSolveur.poste` → seuls les créneaux de
  ce poste comptent (`comptent`, generateur ; `presenceParCycle`,
  `violationsAccueil`, `bilanPresence`, places à pourvoir avec le vrai
  `poste_id` et `idPlaceAccueil(…, posteId)` à part, `ID_PLACES_POSTE`) ;
  sans poste, la zone comme avant (empreintes inchangées). Pastilles des
  vues : `parMoment` réunit les postes d'un moment (le manque passe devant).
  Test `consignesParPoste.test.ts`.
  Même jour, suite : tableau en COLONNES Moment | Poste | jours (le moment
  sur la hauteur de ses postes), sans total ni icône (décisions
  utilisateur). Pastille « À vérifier » et fenêtre « N points à vérifier »
  avant le calcul RETIRÉES de toutes les pages (« ça m'intéresse pas » ;
  `ControleReglages`, `DonneesARanger`, `ConfirmationGeneration` supprimés,
  seul un réglage bloquant arrête le calcul). Page Horaires : un TABLEAU par
  moment, l'un sous l'autre ; COULEURS EN DUR (`couleurHoraire`, cycles.ts,
  calculée à la lecture et à l'enregistrement, plus de nuancier pour un
  horaire) : nuit bleu, court (< 7 h de travail) violet, puis matin jaune,
  middle orange, soir vert ; le rose (12:00-20:45) devient orange. Règles
  des moments gardées (soir = fin APRÈS 21 h, pas 22 h : à 22 h, cinq
  soirs réels passaient en middle, hors du tableau).
  HORAIRE RANGÉ À LA MAIN (2026-11-12, demande utilisateur : « que ma RH
  les déplace au bon endroit », glisser-déposer) : colonne
  `planning_horaires.moment_force` (migration `20261112100000`, ajout seul).
  Vraie : `periode` fait foi au lieu de `momentFixe`, pour le calcul et les
  écrans (`momentDeLHoraire`, seule lecture, via `avecMomentCalcule`) ; nom
  et couleur suivent (`deplacementHoraire`, `deplacerHoraire`). Le remettre
  dans le moment de ses heures, ou changer ses heures, retire la marque.
  AUCUNE mention à l'écran (décision utilisateur : « on déplace et c'est
  ok, pas besoin de dire un truc ») : ni badge, ni message de réussite, ni
  bouton dans le volet. Un horaire court reste violet où qu'il soit. Page
  Horaires : matin, middle, soir en TROIS COLONNES côte à côte, dessous la
  nuit et, à sa droite, le tableau EXTRA (`HorairesParMoment.tsx`) : les
  horaires de moins de 6 h de travail (`estExtra`, `groupeHoraire`) y vont
  d'eux-mêmes, en sortent si on les pose dans un moment (marqués), y
  reviennent si on les y repose ; Extra est un rangement de la page, le
  calcul les compte toujours dans leur moment. Journée étoile = « ★ » juste
  après les heures. Les tableaux vides restent affichés pour la gestion.
- **RONDS, LIENS ET SEMAINE INCOMPLÈTE (2026-12-14, demandes utilisateur après la
  saisie du planning de décembre d'après un PDF)**. (1) Le lien matin → soir tient dès
  que les deux équipes se touchent, même sans chevauchement (`transmissions` : le simple
  contact ; rappel de la décision du 2026-11-06) ; une relève plus courte que 30 min
  reste un point d'attention (`relevesManquantes`), elle ne coupe plus le lien. (2) Un
  rond est jugé sur le TOTAL des postes de la zone pour le moment (`parMoment`,
  `ecartConsigne` du total) : les postes sont polyvalents, un planning saisi à la main ne
  dit pas toujours qui est en Réception ou au Club ; les places à pourvoir et le calcul
  restent poste par poste. (3) Semaine de contrat incomplète : un jour de contrat qui est
  un repos (fixe, ou posé sans décompte) au-delà des repos dus n'est pas un jour à
  travailler (`reposEnTrop`, `fiche`) ; un CDD fini le lundi, jour de repos, affichait
  « il manque 8 h ». Semaine entière : inchangé. Un salarié d'une société extérieure
  (journées ponctuelles) se saisit en Extra.
  (4) PONT par un poste hors du tableau (même jour : « s'il n'est pas indispensable,
  mais s'il est là, il peut faire les transitions ») : un lien que les deux équipes
  laissent ouvert est refermé par un shift posé sur un poste hors zone, si la personne
  est confirmée sur un poste de la zone (titulaire ou dépannage, `confirmeSur`) et
  présente du départ de l'une à l'arrivée de l'autre (`transmissions`, `ponts`). Il ne
  crée pas de lien, ne compte dans aucun rond ni dans le tableau Personnel ; le CALCUL
  (passations, trous) n'en tient pas compte. Aucun nom de poste dans le code.
  (5) APPUIS dans les ronds et dans l'équipe (même jour : « ces gens sont présents sur
  place, quoi qu'il arrive, mais à des postes un petit peu différents ») : la même
  personne (`appuis`, verificateur.ts, seule définition) compte dans le rond du moment
  que ses heures touchent (`Creneau.appui`, `appuiDe` ; `PresenceOut.appui`, ajouté par
  `parMoment`) et fait partie de l'équipe de ce moment pour les liens (seule le soir
  jusqu'à l'arrivée du veilleur : lien assuré). Un middle ne compte dans aucun rond,
  comme à l'accueil. `compte` et `ecart` par poste, places à pourvoir, points
  d'attention et CALCUL inchangés : ne pas y faire entrer les appuis sans demande.
- **GESTES DE LA GRILLE FLUIDES (2026-12-15, signalement utilisateur : « ce n'est pas
  fluide », « Calcul en cours » sur un double-clic qui ne calcule rien)**. Un geste sur
  une case (valider, poser, déplacer, coller) passe par `useEcritureGrille`
  (`hooks/usePlanning.ts`) : (1) les gestes s'enchaînent en FILE, jamais refusés
  pendant le précédent ; (2) après l'écriture, seules les semaines touchées sont
  relues (la lecture d'après de `avecHistorique`, celle de Ctrl + Z) et posées dans le
  cache par `fusionnerSemaines` : ni les réglages ni les 26 semaines d'avant ne sont
  relus (5 requêtes par double-clic) ; (3) `validationAttendue` montre la validation
  tout de suite. Le cadenas passe `{ referentiel: true }`. `useOccupation` ne compte
  plus que les actions longues (calcul, effacer, valider le mois) ; la pose des
  horaires fixes a son propre compteur et ne bloque plus les gestes (réessayée une
  fois sur PL409, mois comme semaine). Messages : `MSG_CALCUL` pour le calcul SEUL,
  sinon `MSG_CHARGEMENT`, `MSG_ACTION`, `MSG_FIXES`, `MSG_ENREGISTREMENT`. Fenêtre du
  calcul : une ligne « Semaine 2 sur 5 · 1:20 » (décision utilisateur, révise le
  « sobre » du 2026-11-03). Mesuré le même jour sur la copie de la prod : la semaine
  du 04/01/2027 se calcule en ~110 s (six résolutions de 15 à 35 s, une par niveau),
  celle du 11/01 en ~40 s ; accélérer le moteur n'a PAS été demandé.
- **MENU DU CLIC DROIT EN COLONNES (2026-12-15, demande utilisateur : « 3 colonnes, le
  moins large possible »)**, `mois/MenuJour.tsx` : gestes sur une ligne (Valider, Vider,
  Semaine ; nom complet en `aria-label`), puis **Poste** (groupe « Poste du shift »,
  boutons des postes de la personne : un clic change le poste, Supervision ou
  Réception, sans ouvrir le volet ; révise « le poste n'est
  jamais affiché » du 2026-10-30 pour ce seul choix), Journée étoile, Repos, horaires
  un MOMENT SOUS L'AUTRE (Matin, Middle, Soir, Nuit : ceux de l'établissement, combien
  qu'il y en ait ; « une colonne par moment », essayée, ne tient plus si on en ajoute),
  chacun sur trois colonnes. SEULS les horaires possibles sur le poste choisi sont
  montrés (décision utilisateur du même jour : les autres ne sont plus affichés, ni en
  groupe « Autres shifts », ni en gris ; ils se posent par « Horaire spécifique… » ou
  le volet du shift ; `autresShifts` ne sert plus qu'à la vue semaine). UNE pastille de
  couleur par moment, à côté de son nom (`couleurDuMoment` : la couleur la plus portée
  par ses horaires), plus aucune devant chaque horaire (« 75 fois la même »).
  AUCUN texte sous un horaire (décision utilisateur du même jour) : ni la raison, ni
  le poste où il passerait ; les heures sont en ORANGE quand l'horaire enfreint une
  règle (repos de 11 h…), raison et changement de poste au survol et dans le nom
  accessible ; AUCUNE légende (refusée : « de la place pour rien »). Absences sur deux
  colonnes. Le POSTE est un choix qui ne ferme PAS le menu (`posteVoulu`,
  `choisirPoste`) : tous les postes de la fiche sont proposés, les horaires montrés
  sont ceux du poste choisi, et le shift en place change
  de poste aussitôt si son horaire y est permis (écrit comme une saisie à la main,
  donc validé). Les horaires du tableau Extra
  (`dansExtra`) ne sont montrés qu'aux contrats placés à la main (`placement_manuel`),
  sauf celui du shift en place. Ne pas revenir à une seule colonne.
- **HORAIRES FIXES : SEULEMENT POUR UN JOUR « TRAVAILLE » (2026-12-16, signalement
  utilisateur)** : `aPoserFixes` ne retient plus que les personnes dont la semaine type
  a au moins un jour « Travaille » (`aJoursATravailler`). Avant, deux repos fixes
  suffisaient (`aJoursFixes`, travail OU repos) : une fiche à repos fixes et jours
  « Libre » voyait toute sa semaine calculée d'avance, et revenir après chaque
  effacement. `aJoursFixes` ne sert plus qu'à l'empreinte des fiches. Limite gardée :
  pour une personne retenue, la pose calcule toute sa semaine, jours « Libre » compris.
- **SEMAINE SUIVANTE AU MIEUX + UNE BARRE PAR SEMAINE (2026-12-16, décision
  utilisateur : « appliquer les meilleures pratiques sans être débile », après un calcul
  vu à 8:57 sur la première semaine de janvier ; RÉVISE « ne pas plafonner » du 15/12)**.
  Mesuré sur la copie locale : la semaine du 04/01/2027 (qui suit un décembre saisi à la
  main) se calcule en 20 s SEULE et en 4 à 10 minutes avec la semaine suivante esquissée
  (horizon glissant), parfois sans aboutir ; les autres semaines de janvier : ~16 s avec
  l'esquisse. Sept réglages de HiGHS essayés (heuristiques, presolve, symétrie, restart,
  presolve à la racine seule…) : aucun gain, deux bien pires ; ne pas y revenir.
  `generer` (generateur.ts) : le calcul AVEC la semaine suivante a
  `HORIZON_MAX_SECONDES` (150) ; s'il n'a pas PROUVÉ son résultat, la semaine est
  calculée SEULE (`genererTelQuel` sans `suivante`) et ce résultat prouvé est rendu.
  Semaine du 04/01 : 161 s au banc, optimal. Test `horizon.test.ts` (faux solveur au
  temps limite, mutation attrapée).
- **FENÊTRE DU CALCUL = LE PLANNING EN SCHÉMA (2026-12-16, six retours de l'utilisateur le
  même jour ; état FINAL, ne pas revenir aux essais)** : « comme une défragmentation de
  disque dur, retire le côté date » ; « ce n'est pas une simple animation, ça doit
  représenter où tu en es » ; « le pixel jaune comme la tête de lecture, un puzzle qui se
  monte, les pièces déjà là sont montrées » ; « des paquets pour les semaines, des
  césures pour les jours, une couleur si c'est ok ou pas ok » ; « pas tout le personnel :
  juste mais schématique, sinon trop de pixels ». `FenetreCalcul` + `carteCalcul.ts` :
  les semaines affichées en paquets, chacune en 7 colonnes ; un jour = `HAUTEUR` (7 : une semaine est un CARRÉ de 7 sur 7, demande du même jour)
  cases remplies de bas en haut selon la part TENUE (`colonneDuJour` : shifts posés sur
  shifts posés + places à pourvoir ; couleur de l'horaire, 55 % d'opacité en
  proposition ; jamais pleine s'il reste une place, jamais vide s'il y a un shift). Tout
  vient du planning réel (`carteCalcul(semaines, lundis, referentiel)`) ; VueMois y
  ajoute les semaines déjà calculées de la boucle (`calculees`, le cache n'étant relu
  qu'à la fin). TÊTE DE LECTURE (case orange) dans la semaine en cours : sa case vient
  de l'AVANCÉE RÉELLE, `generer(p, highs, avancee)` (part de 0 à 1 qui ne recule jamais :
  `suivre`, une passe prend `PART_PASSE` de ce qui reste quand une autre peut suivre,
  chaque niveau entamé avance ; rien à l'intérieur d'un niveau), postée par le worker,
  gardée par `solveur.ts` (`signalerAvancee`, `lireAvancee`, `suivreAvancee`), lue par
  `useSyncExternalStore` ; elle avance d'une case par `PAS_MS` jusqu'au palier, puis
  clignote ; les cases vides passées s'éclairent. Sous chaque jour, un trait : vert
  tenu, orange places à pourvoir (semaine calculée), couleur de l'app jour lu, éteint
  sinon ; semaine non visée à 40 %. AUCUNE date, AUCUNE phrase ; seul le temps écoulé.
  RETIRÉS, ne pas les remettre : le dessin de la semaine qui se tisse, les barres
  « 4 – 10 », « Semaine 2 sur 5 », « plus de temps que d'habitude », `DUREE_HABITUELLE`,
  la bande de cases en boucle, une ligne par personne. Vérifié en local sur janvier :
  paliers réels, semaine finie montrée aussitôt (5 jours verts, week-end orange).
  ⚠ Onglet Chrome non affiché : minuteries à 1 par seconde.
  Suite du même jour (demandes utilisateur, état FINAL) : fenêtre PLUS GRANDE (`w-fit`,
  cases de 14 px, 22 px pour une semaine seule), TOUTES les cases de la même taille,
  une semaine = un CARRÉ de 7 jours sur 7 cases, seules les semaines CALCULÉES sont
  montrées, tête de lecture BLANCHE. Au survol, une case dit ce que sa COULEUR
  représente, jamais une heure ni un jour (« Shift du matin, validé », « Place à
  pourvoir » ; `Piece.libelle`). Un shift en proposition est à `OPACITE_PROPOSITION`
  (0,35), un validé plein.
  TEMPS RÉEL (« je préfère le temps réel ») : après chaque niveau résolu, le moteur
  envoie son planning PROVISOIRE de la semaine (`Esquisse`, modele.ts : par jour les
  horaires posés à ce stade, les shifts gardés, les places vides, accueil compris ;
  `apresNiveau` de `resoudreModele`, `esquisser` dans `resoudreUneFois`, 2e paramètre
  d'`Avancee`, posté par le worker, `lireEsquisse` dans solveur.ts). La semaine en cours
  le montre aussitôt (`jourEsquisse`) : ses cases changent d'un niveau à l'autre. Sous
  chaque jour, un CARRÉ (plus un rond) : vert si tout est tenu, ROUGE s'il manque, gris
  tant que rien n'est calculé. Dans une colonne, chaque sorte de shift a sa part des
  cases et AU MOINS UNE : la NUIT est toujours montrée (`colonneDuJour`, `Piece.nuit`).
  La fenêtre NE SE FERME PLUS SEULE et c'est LA MÊME du calcul au résultat (l'état
  change pendant le rendu : ni fermeture ni réouverture). Sous le schéma, QUATRE chiffres
  choisis par l'utilisateur, là dès le début et en direct, titre d'un mot ou deux et
  explication au survol : « Temps » (total), « Heures » (travail posé, pauses déduites,
  `Piece.minutes`), « À pourvoir » (places sans personne), « Combinaisons » (personne,
  jour, poste, horaire essayés, ajoutées à CHAQUE niveau : `lireCombinaisons` ; le
  compteur DÉFILE en `DEFILEMENT_MS`, `useCompteur`, sans jamais dépasser le vrai : le
  solveur ne dit rien à l'intérieur d'un niveau). Heures et À pourvoir = ce que le schéma
  montre à l'instant (`joursVus`). PLUS DE TÊTE DE LECTURE (décision utilisateur du même jour, ne pas la remettre) : elle se
  posait sur un jour alors que le moteur traite la semaine ENTIÈRE à chaque étape (passage,
  puis niveau de priorité), jamais un jour à la fois. À la place le schéma BOUGE CASE PAR
  CASE (« pas des paquets de données d'un coup ») : d'une étape à l'autre, l'écran passe de
  l'ancien planning au nouveau une case à la fois (`useGrilleFluide`, `PAS_CASE_MS`, ordre
  mêlé, fini en 60 retouches au plus), et Heures, À pourvoir, Combinaisons défilent vers leur
  valeur (`useCompteur`, dans les deux sens). `lireAvancee` n'est plus lu par la fenêtre.
  COMME UN PUZZLE (même jour : « tu viens poser les pièces une par une… un shift réellement
  choisi doit arrêter de clignoter… des clignotements cohérents ») : les pièces se posent du
  BAS vers le haut de chaque jour, ce qui part s'en va par le haut (`rangDe`), avec un petit
  « clac » à la pose. Pendant qu'une étape tourne (le solveur ne dit rien), la PROCHAINE
  pièce d'un jour est À L'ESSAI : dans la première case libre du jour, jamais en l'air, un
  horaire que le calcul peut réellement poser ce jour-là (`Esquisse.candidats`, envoyé avant
  le premier niveau, `lireCandidats`, `useEssais`, `OPACITE_ESSAI`, légende « Horaire à
  l'essai ») ; `ESSAIS_MAX` (3) à la fois, jamais sur une case tenue, jamais un jour où il
  ne reste rien à pourvoir, rien une fois fini ou arrêté ; chiffres et repères n'en tiennent
  pas compte. Refusé : des clignotements partout, y compris sur les shifts choisis.
  CHAQUE CHOSE À SA PLACE DANS LA JOURNÉE (même jour : « que les shifts inoccupés
  correspondent à la couleur où ils devraient être ; la nuit toujours en haut ») : une colonne
  se lit du bas vers le haut dans l'ordre des moments (`MOMENTS_HOTEL`), la nuit tout en haut,
  et une place à pourvoir est une case vide DANS son moment (après les shifts de ce moment),
  plus au-dessus de tout (`colonneDuJour`, `partager`, `JourCarte.vides` : le moment de chaque
  place, lu de `a_pourvoir` — moment de l'accueil ou moment de l'horaire — et de
  `Esquisse.jours[].vides` : `Creneau.moment` ou moment du chiffre). Moment inconnu : sous la
  nuit ; aucun moment connu : en haut, comme avant. Les pièces à l'essai occupent les
  premières cases libres du jour, du bas vers le haut (`rangsLibres`). Une demande d'inverser
  l'ordre (matin en haut) a été ANNULÉE par l'utilisateur le même jour : ne pas la faire.
  TITRE ET NUMÉRO DE SEMAINE (même jour, demande utilisateur, révise « aucune date, aucune
  phrase » pour ces deux seuls textes) : titre visible « Calcul du planning », puis « Planning
  calculé » (« Arrêt en cours » après un arrêt), et « S14 » au-dessus de chaque carré
  (`numeroSemaine`, `data-semaine`) ; toujours ni date ni jour.
  TOUTE LA SEMAINE TRAVAILLE (même jour : « quelques cases par-ci par-là, ça fait léger…
  deux cases qui clignotent, comme s'il n'y avait plus que ça à faire ») : avant le premier
  planning, CHAQUE jour a sa pile d'essais (jusqu'à `ESSAIS_MAX` pièces empilées, qui monte,
  change, redescend ; `JOURS_PAR_PAS` jours par battement) ; ensuite une pièce, les seuls
  jours à pourvoir, et une ONDE de lumière passe sur les sept jours de la semaine en cours
  tant que le calcul tourne (`.planning-onde`, planning.css, sur la colonne : elle n'allume
  ni n'éteint aucune case), parce que chaque étape reprend la semaine entière.
  LE SCHÉMA NE RECULE PAS (décision utilisateur : « je vois tous les shifts qui
  disparaissent, puis tu reviens à les replacer ») : une semaine se calcule en plusieurs
  passages (sans remplaçants, avec, repli sur la semaine seule, affinage), chacun reparti du
  niveau du rythme, qui ne place pas encore les heures ; une esquisse n'est montrée que si
  elle n'est pas `partiel` (niveau du rythme) et ne laisse pas plus de places vides que
  celle à l'écran (`esquisseRetenue`, solveur.ts) ; les combinaisons comptent chaque étape.
  « Arrêter le calcul » devient « Fermer » ; après un
  arrêt demandé, elle se ferme. INFOBULLES : le composant `Tip` de l'app sur les chiffres
  et sur CHAQUE case (jamais l'attribut `title` du navigateur ; texte aussi dans
  `data-legende`, `TooltipProvider` propre à la fenêtre). `carte` est une prop de
  `FenetreCalcul`. Refusés, ne pas les remettre : pourcentage d'avancée, shifts posés,
  semaines faites, « Shifts possibles comparés », « Pistes explorées », « Scénarios
  essayés », heures dans les légendes des cases, cases « déjà passées » sans couleur,
  repères ronds ou orange.
- **MODE MANUEL ASSOUPLI (2026-12-17, demandes utilisateur)** : (1) un REPOS
  FIXE de la semaine type se travaille à la main : `sansReposFixe`
  (codesCase.ts) ouvre le jour dans le clic droit, le volet et l'horaire
  spécifique, chaque horaire en orange avec « Repos fixé par sa semaine
  type » ; `codesPermis` reste fermé (le calcul n'y pose jamais rien). Une
  absence fixe reste bloquante. (2) Un REPOS OBLIGÉ n'est plus dessiné comme
  un repos : la case reste vide, « repos conseillé : … » au survol, Valider
  n'y écrit rien (« Vider » un repos laissait réapparaître l'obligé). (3) Plus
  d'INFOBULLE sur AUCUNE case (shift, repos, absence, case vide ; mois et
  semaine : elles masquaient les cases), le détail reste dans le nom
  accessible ; en-têtes, noms et heures gardent les leurs. (5) Deux jours
  voisins de même nature (repos, même motif) forment UNE bande, validés ou
  proposés (`cleBandeau` sans la proposition) ; bande en pointillé si tout
  est proposé, sinon pleine avec un pointillé sous les seuls jours proposés
  (`planning-mois-jour-propose`). (4) Le cadenas d'une semaine en vue
  mois relit les réglages (`referentiel: true`).
- **Non porté, volontairement** : réinitialisation de l'hôtel et mode prototype
  (D10), scénario « exclus » à l'écran (retiré du prototype aussi).

## Facturation — apprentissage à la ligne (2026-12-09)

Plan `plan/facturation-apprentissage-par-ligne-2026-12-09/` (décisions de
l'utilisateur dans `D-decisions.md`). « L'émetteur dit ce qui est possible,
les mots disent ce qui est vrai. »

- **Montant obligatoire** par imputation avant le tampon ; une seule
  imputation : total HT EXPLICITE pré-rempli (jamais le plus gros montant,
  souvent TTC), calculé, jamais écrit.
- **Désignation de chaque montant** lue dans le PDF (`lignes.ts`,
  `ZoneMontant.designation`, dite claire ou douteuse avec sa raison),
  surlignée ; Alt + clic corrige. Seules les lignes CLAIRES apprennent.
  Une facture à UNE imputation apprend aussi ses lignes claires lues sans
  clic (`lignesLues`, récapitulatifs exclus) : 70 → 80 % de factures justes
  sur le parcours réel.
- **Base** : `facturation_learn_document_v2` (une transaction : ancien
  apprentissage + lignes, refus, montants), nuages
  `facturation_wordpool_emetteur` et `facturation_refus` ; UNE définition
  des apports (`private.facturation_apports_emetteur`), partagée par
  l'apprentissage, l'oubli et `facturation_reconstruire_emetteurs` (gestion,
  bouton dans « Contrôle des imputations », À LANCER une fois après la
  livraison). Apprendre puis oublier = état de départ (pgTAP 06).
- **Moteur** `detectV2.ts`, SEUL moteur, une règle en trois temps (2026-12-13,
  demande utilisateur : « les mécanismes les plus simples ») : (A) fournisseur
  CONNU = son histoire (chaque imputation jugée SEULE d'après les mots, proposée à
  50 % et plus ; sinon son imputation habituelle à 60 %, sauf doute dès 3
  factures) ; (B) inconnu de la liste livrée `SEED_RULES` = son imputation à 90 %,
  jamais pour un fournisseur connu ; (C) inconnu = les mots des autres, sinon rien.
  Le fournisseur CHOISI à la main décide (`emetteurDeFacture`) et ne fige plus les
  propositions (pas de `userEdited`). Moyens de paiement et « booking » seul jamais
  lus dans le texte (`dansTexte`). RETIRÉS, ne pas les remettre : ancien moteur
  `detect`, montant habituel, graine des nuages, score par cosinus. Mesures et
  pistes écartées : `7-moteur-simplifie.md` du plan mots pertinents.
- **Départ à zéro** (2026-12-09, décision utilisateur) : apprentissage vidé
  en prod puis factures réimportées ; SQL et ordre dans `11-depart-a-zero.md`.
- **Banc** `src/lib/facturation/test/banc/` (factures générées lues par le
  vrai pdf.js, rejeu « une facture à la fois ») : toute retouche du moteur se
  mesure là, sur plusieurs graines. 75-77 % de factures justes est un
  plafond de laboratoire (vocabulaires disjoints) ; mots partagés : 57 %,
  puis 26 %.
- **MOTS PERTINENTS (2026-12-13, plan `plan/facturation-mots-pertinents-2026-12-13/`,
  décisions utilisateur D1-D3)** : une seule facture de maintenance faisait
  proposer la maintenance à presque tout nouveau fournisseur, par ses mentions
  légales. Rien de sûr = RIEN proposé, et le message le dit.
  - `motsPertinents.ts` = miroir exact de `public.facturation_savoir_global()` :
    MOTS COURANTS (texte entier `deltas`, au moins 3 fournisseurs et 15 % d'entre
    eux, au moins 2 imputations ; un mot d'une ligne claire ne compte que sous SON
    imputation), ignorés présents ET absents ; UNE VOIX PAR FOURNISSEUR au nuage
    global. Changer un seuil = les deux côtés.
  - Un fournisseur connu est jugé par les AUTRES au nuage global (`sansSaVoix`) :
    sinon, plus on l'apprend, moins il est reconnu. ESSAYÉ ET ÉCARTÉ : ignorer les
    absences d'un mot vu chez un seul fournisseur (fausses 32 → 82 au banc).
    Limite connue : un inconnu n'a souvent aucune proposition.
  - Fournisseurs de la liste livrée (`SEED_RULES`, `estFournisseurLivre`) : AUCUN
    mot retenu (noms de clients). Ligne gardée avec `claire` et `mots: {}`, et
    `deltas: {}` (vider les lignes seules ferait apprendre toute la facture).
    Marque durable `facturation_issuers.sans_mots`, lue par
    `facturation_learn_document_v2` : le nom affiché est réécrit à chaque tampon.
  - Effacer les mots déjà retenus = geste volontaire, « Reconstruire
    l'apprentissage » (`facturation_vider_mots`), DÉFINITIF. ⚠ En PROD : accord
    séparé de l'utilisateur, puis refaire la copie locale.
  - Banc `fournisseursNeufs.banc.test.ts`.
- **CORRECTIONS DE L'AUDIT À SEPT AGENTS (2026-12-14, `8-audit-sept-agents.md` du plan
  mots pertinents)**. Mesure sur 34 vraies factures en 20 ordres, avant → après : connus
  300 exactes et 18 avec une fausse → 306 et 11 ; inconnus 54 justes et 83 fausses →
  40 et 0.
  - Fournisseur INCONNU hors liste livrée : UNE imputation, seulement à 60 %, 4 mots
    parlants, portée par 2 fournisseurs (`INCONNU_*`, detectV2.ts). Sinon rien.
  - Vocabulaire ADMINISTRATIF ignoré à l'apprentissage et à la lecture (`ADMINISTRATIF`,
    wordpool.ts ; `estMotVide` aussi pour les mots absents). `lisible` répare avant
    `normalize` : apostrophe courbe, œ, ligatures, espace insécable. Ne pas toucher
    `normalize` (clé des fournisseurs).
  - DEUX REFUS DE SUITE (`REFUS_DE_SUITE`, sans confirmation depuis) : l'imputation
    n'est plus proposée chez ce fournisseur. Calculé à la lecture sur ses 12 dernières
    factures du journal (`fetchDernieresDecisions`, `refusDeSuite`), aucune colonne ;
    suivi en séance par `appliquerAuSavoir`. La reproposer = la retenir une fois.
  - ⚠ RÉVISÉ le 2026-12-17 (décision utilisateur : « continue d'afficher le
    pourcentage, j'aime pas cet affichage ») : la carte montre le POURCENTAGE ;
    la raison seulement quand il n'y en a pas. Historique :
    RAISON à la place du pourcentage sur la carte d'une imputation (`raisonDe` : « Sur 9
    de ses 10 factures », « D'après d'autres fournisseurs, à vérifier ») ; vert
    seulement si déjà retenue deux fois chez ce fournisseur. La liste de choix garde
    ses barres.
  - Écartés par la mesure, ne pas y revenir : Naive Bayes, régression logistique,
    centroïdes, voisins, n-grammes, racinisation, oubli des vieilles factures. Non
    fait : garder au journal ce qui était proposé ; IA sur clic pour un inconnu.
- **RÈGLES ÉCRITES PAR LA PERSONNE (2026-12-14, décision utilisateur : tout sans IA ;
  migration `20261214110000_facturation_regles_mots_cles`)**. Refusés par
  l'utilisateur, ne pas reproposer : IA pour un fournisseur inconnu, journal de ce
  qui était proposé. Lecture des factures électroniques (Factur-X) : plus tard, à sa
  demande.
  - « Toujours pour ce fournisseur » (clic droit sur la carte d'une imputation) :
    table `facturation_regles_emetteur`, miroir des interdictions (même forme
    `IssuerDenylist`, même clé `cleEmetteur`, gestion seule). `EntreeV2.regle` passe
    AVANT tout (appris, liste livrée) ; seule une interdiction la retire. Fixer lève
    l'interdiction du même couple, interdire retire la règle (base et cache). La règle
    suit le fournisseur renommé, fusionné, regroupé, supprimé. Carte : « Votre règle
    pour ce fournisseur », en vert. Liste et retrait : « Contrôle des imputations »,
    section Règles.
  - Mots-clés par imputation (`facturation_mots_cles`, saisis dans la fiche d'une
    imputation, communs à tous les comptes du code ; `motsCles.ts`). Quand RIEN n'est
    proposé, les imputations dont un mot-clé est lu sont montrées en PISTES (3 au
    plus), jamais pré-sélectionnées : un clic les retient. Jamais lus par
    l'apprentissage. Ne pas en faire des propositions (57 justes pour 11 fausses à la
    mesure). L'ancienne table `facturation_budget_lines` (tags) n'est plus lue.

- **UN MÊME CODE SUR PLUSIEURS COMPTES (2026-12-17, demande utilisateur)** :
  une facture peut porter deux imputations du même code analytique sur deux
  comptes comptables différents, chacune avec son montant. Clés
  (`lib/facturation/cles.ts`, seule source) : la 1re imputation d'un code = le
  code seul, les suivantes `code#2`, `code#3`… ; ce qui va par imputation
  (compte, montant, montants cliqués, couleur, ligne du tampon) est rangé sous
  la CLÉ, ce qui s'apprend (nuages, émetteur → codes, refus, règles,
  interdictions, libellés du registre) lit le CODE (`codeDe`). Le journal garde
  dans `codes` les codes PURS (`codesPurs`, forcé dans `cloudService`) ; les
  imputations en plus ne vivent que dans les clés de `comptes` et `montants`
  (`clesDuJournal` pour les relire). Migration `20261217100000` (ajout seul) :
  `facturation_issuer_memory`, `facturation_depenses` et
  `facturation_learned_docs_corriger` lisent ces clés ; pgTAP
  `06_facturation_meme_code`. Écran : « Autre compte » dans la fenêtre des
  imputations et sur la carte (clic droit : « Même code, autre compte »), un
  compte déjà pris est grisé, le même couple deux fois bloque le tampon.

- **LIGNES RANGÉES D'OFFICE (2026-12-17, demande utilisateur : « sur une facture à
  plusieurs imputations, surligne et impute les lignes comme il faut »)** :
  `rangement.ts`. Chaque ligne de produit (`zonesProduits` : désignation claire,
  ni récapitulatif ni mention légale, pas au-dessus du total HT) va à l'imputation
  où la personne a CLIQUÉ la même ligne chez ce fournisseur (colonne `lignes` de
  ses 40 dernières factures du journal, lue avec `fetchSavoirEmetteur` ; même
  ligne = 60 % de mots communs ; clics douteux exclus). LA MAJORITÉ DÉCIDE
  (même jour, signalement utilisateur : jus du Fourgon en Achats PDJ le 10/12,
  cliqués en Food ALC le 16/12, recopiés ensuite en Food ALC) : les lignes les
  plus ressemblantes votent ; à égalité, rien n'est rangé, les deux
  imputations sont prêtes et l'écran le dit (`aTrancher`, avis « a-trancher »).
  Banc : 6 → 5 lignes fausses, 33 → 32 justes. Mêmes limites que la détection (`permisRangement` : interdiction,
  deux refus de suite, règle « Toujours pour ce fournisseur ») ; une imputation
  ajoutée compte comme proposée (la retirer est un refus). Le patch après un
  tampon garde la mémoire puis la relit. Écrit comme des clics
  (`basculerZone`), seulement si la facture finit avec deux imputations ou plus ;
  à une seule, le total HT pré-rempli reste. Posé au dépôt et en séance tant que
  rien n'est touché (`rangees`, `miseAJourSeance`), avis « N lignes rangées… »,
  « N lignes sans imputation (x €) », ou « Il manque x € pour atteindre le total
  HT » (`resteARanger` compare la saisie au total HT lu). Mesuré sur les 17 PDF de la décade du
  20/12 (vrai pdf.js, mémoire d'avant chaque facture) : 40 lignes rangées, 34
  justes ; 950 € sur 1 990 € des factures à plusieurs imputations rangés juste,
  47 € faux, tous des produits rangés différemment d'une facture à l'autre. Une
  ligne jamais achetée chez ce fournisseur n'est pas rangée (les mots seuls se
  trompent une fois sur trois : écarté).

- **FOURNISSEUR RECONNU À SON EMPREINTE (2026-12-17, signalement utilisateur : une
  facture Fruidis ne proposait qu'une imputation)** : Fruidis met son nom, son
  adresse et son SIREN dans son logo (une image) ; reconnu nulle part, il était
  traité en inconnu (une seule imputation, aucune ligne rangée). `empreinte.ts` +
  `public.facturation_empreinte_emetteur(mots)` (migration `20261217110000`,
  invoker, 10 dernières factures par fournisseur parmi les 1 000 plus récentes) :
  l'empreinte = les mots de TOUTES ses factures et d'aucun autre fournisseur.
  Reconnu à 8 mots au moins et 3 fois plus que le suivant, SEULEMENT quand ni nom
  ni SIREN ne sont lus (un SIREN neuf = un fournisseur neuf). Champ
  `emetteurEmpreinte` lu par `emetteurDeFacture` après le nom. Mesuré sur les 59
  factures de la prod (chacune contre celles d'avant) : 29 sur 29 reconnues, 0
  fausse ; Fruidis 22 à 28 mots, 1 au plus chez un autre. pgTAP
  `06_facturation_empreinte`.

- **CORRIGER UNE FACTURE DÉJÀ APPRISE (2026-12-17, demande utilisateur : une
  responsable a trouvé des erreurs, désapprendre puis refaire « tournait en
  rond »)**. (1) Un PDF déjà tamponné par l'app redevient la facture d'origine
  AU DÉPÔT (`sansTampon.ts`, pdf-lib) : `buildStampedPdf` laisse le contenu d'une
  page intact et l'entoure de `[q, …origine…, Q, …ajouts…]` (surlignages, puis le
  tampon dans le calque « Tampon ») ; on garde l'origine, on retire le calque.
  Seulement si le document a un calque « Tampon » et si la page a cette forme ;
  « X-tampon.pdf » redevient « X.pdf », message « Ancien tampon et surlignages
  retirés ». Mesuré sur les 24 factures tamponnées de la décade du 20/12 : 24
  retrouvent EXACTEMENT l'empreinte de leur entrée au journal (même texte), aucune
  des 17 originales n'est touchée. ⚠ Une facture SCANNÉE (empreinte des octets)
  ne se retrouve pas ainsi : toutes celles de la prod sont natives. (2) Doublon →
  bouton « Corriger cette facture » : rouverte dans l'état appris
  (`correction.ts` : imputations et comptes du journal, lignes cliquées
  resurlignées par leurs mots comme le rangement, sinon montants appris ;
  `userEdited`), et son tampon REMPLACE l'apprentissage en UNE transaction
  (`public.facturation_reapprendre_document`, migration `20261217120000` =
  oubli exact puis `learn_document_v2`, gestion seule ; pgTAP
  `06_facturation_reapprendre` : une erreur laisse l'ancien intact, le résultat
  égale l'apprentissage direct de la bonne imputation). Caches relus après.
  (3) VERSIONS (même jour, demande utilisateur : « un seul apprentissage, mais
  ne pas oublier les autres versions passées ») : `facturation_versions`
  (migration `20261217130000`) garde CHAQUE passage au tampon (imputations,
  montants, date, auteur, empreinte des octets du PDF tamponné produit) ; seule
  la dernière fait foi. Version posée par un trigger DIFFÉRÉ sur le journal
  (état final de la transaction) ; empreinte du PDF par
  `facturation_version_pdf` (gestion), un même état retamponné = version
  `copie`. Jamais effacées, même si l'apprentissage est oublié. Au dépôt,
  l'empreinte des octets retrouve la facture ET sa version (scans compris) ;
  message « Tamponnée 3 fois… Ce PDF est sa version 2 : la version 3 fait
  foi. » (`versions.ts`) ; l'Historique ne liste plus les passages
  (décision utilisateur du 18/12). Un DOUBLON
  s'ouvre au dépôt TEL QU'IL A ÉTÉ APPRIS, fournisseur compris (celui du
  journal passe avant la lecture de la page, 18/12 : Fruidis écrit son nom
  dans une image) (`etatAppris`, correction.ts :
  imputations, montants, lignes cliquées resurlignées même à une seule
  imputation, tampon rempli), pas d'après la détection.
  UNE SOMME, UNE IMPUTATION (même jour, demande utilisateur : « interdire »)
  : `sommesEnDouble` (imputations.ts) — une valeur tapée et cliquée plus de
  fois que la facture ne la porte, ou le total HT tapé avec une autre
  imputation chiffrée, BLOQUE le tampon (`raisonBlocageTampon`), avis rouge au
  centre ; deux produits au même prix dans deux imputations restent permis.
  `etatAppris` retire un montant repris qui ferait double. Bouton
  « Corriger cette facture » en ROUGE (décision utilisateur). pgTAP
  `06_facturation_versions`.

- **FACTURE ÉLECTRONIQUE ET EN-TÊTE (2026-12-17, demande utilisateur, réforme
  de septembre 2026)** : beaucoup de factures sont des PDF/A-3 qui portent un
  `factur-x.xml` (CII, EN 16931) ; 14 des 17 de la décade du 20/12. Lu au dépôt
  (`facturX.ts` pur, `facturXPdf.ts` pdf-lib) : numéro, date, type (avoir), HT,
  TVA, TTC, vendeur et SIREN, lignes. EN-TÊTE (`entete.ts`, décisions
  utilisateur) : numéro, date, total HT, total TTC, OBLIGATOIRES avant le
  tampon (dernier point de `raisonBlocageTampon`), pris du dernier passage au
  tampon (doublon), sinon du XML (il fait foi), sinon lus sur la page ; toujours
  modifiables (`EnteteFacture.tsx`, sous l'émetteur ; date par le `DateField`
  de l'app ; totaux en euros seuls, `saisieEuros` à la frappe, `euroPropre` en
  sortant ; AUCUNE mention de provenance à l'écran, décision utilisateur ;
  `enteteXmlOrigine` garde les valeurs du XML, `xml` vrai en base seulement si
  les quatre sont celles du XML) ; TTC = total de la
  facture, jamais le reste à payer ; gardés sur la VERSION
  (`facturation_versions.numero/date_facture/total_ht/total_ttc/entete_xml`,
  RPC `facturation_version_entete`, gestion, migration `20261217140000`),
  montrés dans l'Historique, JAMAIS sur le tampon. Imputations ≠ total HT :
  avertissement `ecart-total-ht`, jamais un blocage. Le tampon et
  `retirerTampon` gardent le XML à l'octet près (vérifié sur 13 factures
  réelles, figé par `facturX.test.ts`). Non fait : le SIREN et les lignes du
  XML ne servent pas encore à la reconnaissance ni au rangement.
  DOUBLON PAR NUMÉRO (même jour, demande utilisateur, « une surcouche ») :
  même fournisseur (clé émetteur) ET même numéro (`normaliserNumero` :
  lettres et chiffres, capitales, sans zéros de tête) qu'une facture déjà
  tamponnée (`fetchNumerosEmetteur`, dernière version de chaque facture,
  index `facturation_versions_issuer_numero_idx`) ou qu'une autre facture de
  la file, sous une AUTRE empreinte : avertissement `doublon-numero` en tête
  des messages (`doublonNumero.ts`), JAMAIS un blocage ; le doublon par
  empreinte reste la preuve et passe avant.
  ÉMETTEUR DU XML (même jour, demande utilisateur) : le SIREN du vendeur donné
  par le XML fait foi (`sirenEmetteur(…, sirenXml)`, jamais celui de l'hôtel,
  gardé sur la facture pour la séance) ; un fournisseur INCONNU reçoit le nom
  OFFICIEL du XML, un connu garde son nom appris (sa clé ne bouge pas).
  RÉSERVE DE DONNÉES (même jour, demande utilisateur : « un maximum de données
  organisées, on les utilisera plus tard ») : au tampon, le XML entier (pièces
  jointes en base64 vidées, `xmlAGarder`) et sa forme rangée
  (`facturXDonnees.ts`, `lireDonneesFacture`, `VERSION_DONNEES` : document,
  vendeur, acheteur, livraison, références, paiement et IBAN, échéance,
  période, TVA par taux, remises et frais, totaux, lignes avec quantités, prix,
  codes, lots / DLUO) vont dans `facturation_xml` (une ligne par facture,
  remplacée au tampon suivant ; LECTURE GESTION SEULE, IBAN et contacts ;
  RPC `facturation_noter_xml`, migration `20261217160000`). RIEN ne la lit
  encore. Vérifié sur les 15 factures électroniques réelles : somme des lignes
  = total des lignes, TVA par taux = TVA totale, pour toutes.
  TOTAUX EN DEUX CLICS (même jour, demande utilisateur) : un clic dans Total
  HT ou Total TTC (`cibleTotal` de la facture, case encadrée « Cliquez le
  montant »), puis un clic sur un montant de la facture le recopie, SANS le
  surligner ni toucher aux imputations ; taper au clavier, Échap, Entrée ou
  choisir une imputation rend les clics aux imputations. Seulement s'il y a des
  montants cliquables sur la page. La saisie au clavier reste possible.
  NUMÉRO EN DEUX CLICS (18/12, demande utilisateur) : même geste pour le N°
  de facture (`cibleTotal = 'numeroFacture'`) : les MOTS de la page
  deviennent cliquables (`onMot`, montants masqués le temps du choix), le mot
  cliqué est nettoyé (`numeroDuMot` : ponctuation autour, « n° » collé).
  LECTURE DES TOTAUX SANS XML (même jour, mesurée sur les 41 factures de la
  décade) : sans « TTC » sur la page, le « net à payer » est le total TTC
  (`totalTtcLu`, +4 factures) ; une ligne d'en-têtes « Montant HT · TVA · Net
  à payer » n'est plus lue comme total HT (`A_PAYER`, imputations.ts : elle
  donnait le net à payer, faux sur 3 factures) ; « Net HT à payer » reste un
  HT. Toute valeur lue comparable au XML lui est égale.
  DATES LUES SUR LA PAGE (18/12, demande utilisateur : « les dates ne sont
  pas toujours dans un format classique… pour tous les formats ») :
  `datesLues.ts` (pur) lit toute date (07/12/26, 09.12.2026, ISO, « 07 juil.
  2026 », « 1er décembre », anglais ; jamais dans un numéro « LF-2026-12-07-… »)
  et la désigne par le libellé PRÉCIS le plus proche avant elle (émission,
  échéance, ou à écarter : livraison, commande, période…), sinon « date »,
  « du », « le » ; une ligne d'en-têtes suivie de ses valeurs se lit dans
  l'ordre ; échéance sinon d'après « à 30 jours », « fin de mois », « à
  réception ». `dateDeFacture` passe par elle. Mesuré sur les 53 factures de
  la décade, page seule (XML en corrigé) : émission 53/53 (l'ancien lecteur
  19), échéance 28/28. ÉCHÉANCE = case FACULTATIVE de l'en-tête
  (`dateEcheance`, jamais un blocage) : XML (`FactureXml.echeance`), sinon la
  page, sinon rien ; un doublon reprend celle de sa dernière version et la
  complète sinon ; posée après `noterXml` par `facturation_version_echeance`
  (migration `20261218110000`, gestion), donc corrigeable à la main.
  RECHERCHE DANS L'HISTORIQUE (même jour, demande utilisateur) : barre en
  haut de la fenêtre Historique (`rechercheHistorique.ts`, pur) ; chaque mot
  tapé doit se retrouver dans la facture : fournisseur, fichier, numéro
  (ponctuation et zéros de tête ignorés), dates, codes et libellés
  d'imputation, comptes et leurs noms, mots des produits appris, ou un
  montant égal (imputation, total, HT, TTC, ligne ; « 52,50 » = « 52.5 ») ;
  un nombre ne se cherche qu'en début de mot. Accents et majuscules ignorés,
  Échap vide la recherche. Numéros et totaux lus en UNE requête
  (`fetchEntetesHistorique`, clé `entetes` sous `numeros`, relue après un
  tampon). CARTE (décisions utilisateur des 17 et 18/12) : sous le
  fournisseur le NUMÉRO (inconnu = place VIDE, jamais le nom du fichier), à
  droite la date et l'heure du TAMPON (historique au fil de l'eau) et le total
  HT (somme des imputations à défaut). Dépliée : les imputations, puis la
  date de la facture à gauche et la date d'ÉCHÉANCE à droite (l'une vide si
  inconnue, la bande entière absente si les deux le sont) ; ni fichier, ni
  numéro, ni totaux en double, ni la liste des passages au tampon
  (« confusant », 18/12 ; les versions restent en base). L'échéance vient du
  XML : `facturation_noter_xml` la recopie sur la dernière version
  (`facturation_versions.date_echeance`, migration `20261218100000`),
  lisible par qui lit l'historique.

## Audit complet du 2026-09-28 (relecture de code, 6 zones)

Six relectures en parallèle (auth, RepJour, PDJ/Parking/Literie,
Rapro/Caisse/Facturation, socle, scripts SQL), SANS accès à la base, puis
correctifs par zone avec tests vérifiés par mutation. ~35 commits, rien
poussé. Règles qui en sortent :

- **`<>` sur un rôle ou un niveau laisse passer NULL — PARTOUT, pas
  seulement en facturation.** `admin_update_password` (`<> 'admin'` :
  appelant SANS profil accepté, prise de contrôle des comptes non admin par
  un compte révoqué au jeton encore valide) et `set_user_grade`
  (`p_grade not in (…)` : grade NULL, garde « dernier admin » sautée).
  Scripts `admin_update_password_garde_null_2026-09-28.sql` et
  `set_user_grade_garde_null_2026-09-28.sql`, autorité
  `private_rpc_relais.sql` alignée. `supabase/snippets/verif_advisor.sql` compte désormais les
  gardes `<>`/`!=` sur 'gestion'/'admin' (attendu 0).
- **supabase-js ne lève JAMAIS : lire `{ error }`, et un `update`/`delete`
  refusé par la RLS rend 0 ligne SANS erreur.** Trouvé à nouveau sur :
  ban de `delete-user` (`.catch` inopérant, « banni » annoncé à tort ;
  désormais ban AVANT le retrait du profil), annulation de création de
  compte, Parking, Lits bébé, Literie, Affichage, RepJour (données),
  saisies manuelles PDJ. Règle : `.select('id')` + erreur si 0 ligne, et
  retour arrière visible à l'écran.
- **`signOut()` n'efface pas la session si le renouvellement du jeton
  échoue** (auth-js `_signOut` rend `sessionError` avant `_removeSession`) :
  poste partagé reconnecté tout seul après une panne. `effacerSessionLocale`
  (`lib/auth/sessionLocale.ts`) + `changerDeCompte(null)` explicite.
- **Une garde qui ne distingue pas « erreur » de « rien » ment** :
  `PageGuard`/`ProtectedRoute` affichaient « Aucune page accessible » /
  « Aucun rôle » après une simple erreur de lecture → `AccessReadErrorNotice`
  (Réessayer). `ROLE_HOME` retiré : l'accueil vient de `homePage` partout.
- **La purge RGPD des noms PDJ ne doit pas dépendre d'une visite** : elle est
  aussi jouée par l'import In-House nocturne (`import-report/pdj.ts`,
  `purgerNomsAnciens`, clé serveur).
- **Un script « rejouable » doit l'être AUJOURD'HUI.** ~25 fichiers SQL
  portent désormais « REMPLACÉ — NE PLUS REJOUER » ou une note d'ordre ;
  `private_rpc_relais.sql` (section 2) doit être suivi de
  `facturation_garde_null_2026-09-05.sql` puis des deux scripts du
  2026-09-28 ; la section (4) de `private_schema_aides.sql` ne se rejoue
  JAMAIS. Les `supabase/snippets/verif_securite*.sql` ne plantent plus sur `email_recipients`.
- Feuilles clôturées (caisse, rapprochement) figées EN BASE par
  `feuilles_cloturees_figees_2026-09-28.sql` (compatible avec la clôture et
  la réouverture, lire son en-tête) ; fenêtre caisse sur la date CALENDAIRE
  (`caisseWindowToday`).
- **Contre-revue adverse des correctifs (même soir)** — ils avaient
  eux-mêmes introduit des régressions, d'où la règle : toute vague de
  correctifs passe par une relecture adverse avant d'être poussée.
  Trouvés et corrigés : /rapro pouvait CLÔTURER un jour dont la grille
  n'avait pas été lue (la garde `isPending` laissait afficher une grille
  vide ; la matérialisation écrasait les statuts réels) → clôture et
  réouverture exigent `isSuccess` du jour (`lib/rapro/editability.ts`) ;
  le rechargement sur chunk perdu ne part que pendant une VRAIE navigation
  et en ligne (`doitRechargerSurChunkPerdu`), jamais au survol ni en pleine
  saisie ; une suppression déjà faite par un collègue (0 ligne) ne fait
  plus réapparaître l'élément (relecture de l'id) ; la relance au retour du
  backend est bornée (erreurs seules, une salve / 30 s) et `AuthContext`
  relit les droits au retour.
- ⚠ **postgrest-js masque la nature des pannes** : une exception de `fetch`
  devient `{ message: "<Nom>: …", code: '' }`, SANS `status` ni `name`.
  `isOutageError` reconnaît donc aussi les préfixes `AbortError:`,
  `TimeoutError:`, `BackendIndisponible:` — avant, le délai de 20 s et le
  refus du disjoncteur passaient pour des erreurs MÉTIER.
- Resend : seul un 409 `concurrent_idempotent_requests` est ambigu (même
  clé en cours) ; les autres 409 restent un échec visible (un doublon vaut
  mieux qu'une journée marquée envoyée sans e-mail).
- Vérifié en prod (lecture seule) : `supabase/snippets/verif_advisor.sql` n'a qu'un KO, la
  garde `<> 'admin'` de `private.admin_update_password` (donc bien en
  production) ; 0 compte sans profil aujourd'hui (faille non exploitable à
  l'instant, elle le redevient à chaque suppression de compte) ;
  `supabase/snippets/verif_securite.sql` OK ; `supabase/snippets/verif_classeur_acces.sql` 28/33 en attendant
  `classeur_securite`.
- ✅ **Les 7 scripts ci-dessous ont été JOUÉS en prod le 2026-09-29 vers 9 h**
  (par l'assistant, à la demande explicite de l'utilisateur) : `supabase/snippets/verif_advisor`
  12/12 « TOUT EST EN PLACE », `supabase/snippets/verif_classeur_acces` 33/33, attaque
  `admin_update_password` sans profil refusée. Diagnostic des privilèges
  par défaut relu avant application (défaut Supabase standard confirmé).
- Scripts (historique : écrits le 2026-09-28, application = utilisateur) :
  `classeur_securite_2026-09-28.sql`, `admin_update_password_garde_null`,
  `set_user_grade_garde_null`, `pdj_delete_manuel_ecriture`,
  `feuilles_cloturees_figees`, `affiche_templates_icon_check`,
  `default_privileges_fonctions` (lire son diagnostic (0) avant). Edge
  Functions à redéployer : `import-report` (`--no-verify-jwt`),
  `send-report`, `delete-user`.
- Laissés à l'utilisateur (décisions) : contrôle SPF/DKIM du Worker trop
  permissif (tout `dkim=pass`, même d'un autre domaine, est accepté —
  durcir sans en-têtes RÉELS observés a déjà bloqué l'import le 07/09) ;
  rejet permanent du Worker sur un 5xx transitoire ; projeté `pm_*` recalculé
  quand le Forecast arrive après le Comparison ; PDJ « inclus » manuels face
  à l'Addon ; cautions sans borne de date en base ; commentaire de la feuille
  de caisse persisté sur disque (choix documenté par `queryPersist.test.ts`) ;
  `signOut` global (déconnecte TOUS les postes du compte Réception partagé).

## Audit security-audit-skill du 2026-11-17

Skill de Cloudflare (`github.com/cloudflare/security-audit-skill`, installé
dans `~/.claude/skills/security-audit/`), profil quick : 7 chercheurs, puis
un vérificateur neuf par piste. Résultats hors du dépôt :
`~/security-audit-skill/back_office/run-1/` (REPORT.md, NEEDS-VALIDATION.md,
findings.json). Le validateur exige un système Linux (lecture sans suivre les
liens) : le lancer dans le conteneur Studio local, sans réseau
(`docker run --rm --network none --entrypoint node <image studio> …`).
0 confirmé, 3 à valider. Suites du même jour (décisions utilisateur) :

- Worker e-mail : `senderAuthAligne` (seul l'en-tête de Cloudflare,
  `pass` aligné sur le domaine de l'enveloppe), BLOQUANT avec
  `SENDER_AUTH_ALIGNEE = "true"` (wrangler.toml), posé APRÈS lecture des
  vrais e-mails du PMS des 13-15/11 dans les journaux du Worker
  (`dkim=pass header.d=stayntouch.com`, `dmarc=pass`, rejoués par
  `worker.audit.test.ts`). Retour arrière : la variable à "false". Le
  DMARC `p=none` est celui de stayntouch.com (le PMS), pas le nôtre ;
  naostack.com est déjà en `p=quarantine` avec DKIM Resend : rien à changer.
- Base locale ouverte au réseau : décision utilisateur, sans objet (essais
  seulement) ; la garde de la copie de la prod est retirée.
- Mot de passe : `[auth.email] secure_password_change = true` en local ;
  dans le dashboard de la PROD (fait le 17/11) « Secure password change »
  activé, liens magiques et codes par e-mail désactivés (l'app ne connaît
  que le mot de passe). `/profil` envoie `current_password` : l'option
  « Require current password when updating » est à activer dans le
  dashboard APRÈS la livraison de ce code (sans elle, le serveur l'ignore).
  Fait le 17/11 au soir.

## Audit security-audit-skill run-2 (2026-11-18)

Audit approfondi (75 agents, couverture complète) :
`~/security-audit-skill/back_office/run-2/`. Plan des corrections :
`plan/securite-audit-run2-2026-11-18/` (décisions de l'utilisateur dans
son index). Ce qui est en place :

- **Marqueur d'envoi** : `daily_reports.auto_sent_at` n'est écrit que par
  le contexte système (clé secrète). Un compte de l'app ne peut ni l'effacer
  ni le forger.
- **PDJ** : hors gestion, la chambre et la date d'une ligne IMPORTÉE sont
  figées. Sinon on pouvait la remplacer par une ligne manuelle au-delà du
  plafond de 2.
- **Dernier admin** : trigger `protect_zz_dernier_admin` sur `profiles`
  (changement de rôle et suppression), sous verrou. `set_user_grade` garde
  son propre message. `profiles.created_at` est figé.
- **Planning, jours passés (décision Q1)** :
  - figés en ÉCRITURE (PL409, triggers `*_zpasse`), libres pour la GESTION ;
  - les triggers `*_zpasse` passent après `_verrou`, pour que PL423 reste
    prioritaire ;
  - valider une proposition passée reste possible ;
  - ⚠ le contexte système n'est PAS exempté : une reprise de données doit
    poser `set_config('planning.admin','on',true)` ;
  - `ferie_chome` reste une proposition.
- **Fenêtres d'écriture** :
  - parking et lits bébé : date de Paris (`private.planning_aujourdhui()`) ;
  - PDJ et Rapprochement : JOUR HÔTELIER (`private.jour_hotelier()`, qui
    bascule à 02:00 comme `DAY_CUTOFF_HOUR`, vérifié par un test de synchro) ;
  - ⚠ caisse et cautions gardent `current_date` (décision utilisateur : on
    ne touche pas à la caisse).
- **Journal** : les suppressions de `pms_daily_metrics` sont journalisées.
  Les destinataires du rapport ne sont lisibles que par la gestion repjour.
- **Poste partagé** :
  - la mémoire d'un onglet est liée à son compte (`marqueMemoire` dans
    `queryPersist.ts`) ;
  - un écouteur `storage` fait suivre les changements entre onglets ;
  - le registre `src/lib/auth/oubliSession.ts` (factures, affiche, images,
    restauration) est vidé à chaque changement de compte. Toute nouvelle
    donnée gardée en mémoire de module doit s'y inscrire.
- **Impression du Classeur** : un DOMPurify final passe sur le HTML des
  pages (`print/assainir.ts`, appelé par `usePagination`). `blob:` reste
  permis pour les images privées.
- **Import LLM** : sans `_metadata.portee`, la réponse reste dans le chapitre
  ou le document ouvert.
- **Copie de la prod** : depuis le 18/11, `anonymiser.sql` donne à TOUS les
  comptes copiés le mot de passe des comptes de test (`DevLocal2026x`). Plus
  aucun haché de la prod ne reste sur le poste.
- **Auth en prod (fait le 18/11 dans le dashboard, avec accord)** :
  - Confirm email ON (les 6 comptes étaient déjà confirmés) ;
  - Secure email change ON (il l'était déjà) ;
  - TOTP désactivé ;
  - `config.toml` est aligné. Il faut redémarrer la base locale pour qu'il
    s'applique.
- **Worker e-mail** : le contrôle aligné a été vérifié la nuit du 18/11 (4
  e-mails, 0 refus). La suite se fait par étapes, une par nuit (étapes 8 à
  10 du plan) : Hotel Code, analyseur RFC 8601, retrait de l'ancien contrôle.

## Faits base de données (vérifiés en lecture)

- Tables : profiles, daily_reports, forecast_days, budget, email_recipients,
  hotel_config, audit_log.
- Fonctions RPC déployées : `get_user_role`, `admin_update_password`.
- Table **`postes` : n'existe PAS** → feature volontairement différée, non portée.
- Hôtel unique : **80 chambres, TVA 10 %** (constantes en dur dans
  `lib/repjour/constants.ts`).
- **RepJour EN HT depuis le 2026-10-31** (décision utilisateur) : budget,
  réalisé, projeté, e-mail, PDF, montre. Le Comparison donne déjà le « ROOM
  REVENUE » en HT (l'app ne le multiplie plus par 1,1) ; le Forecast est
  exporté SANS « Include Tax », et c'est un forecast resté en TTC (environ
  10 % au-dessus du réalisé) qui est refusé à l'import manuel. Migration
  `20261031160000_repjour_ht` : budget 2026 aux chiffres HT fournis, rapports
  au chiffre HT exact du fichier quand il est gardé (sinon ÷ 1,1),
  `forecast_days.rev_ttc` retirée, `adr_ttc` → `adr_ht` ; une reprise
  ancienne (janvier à juin 2026) portait du HT dans `rev_ttc` : un mois
  complet dont cette somme égale le réalisé HT prend `rev_ht = rev_ttc`.
  Cache persisté passé en v4 (forme des prévisions changée). `toTTC` n'existe
  plus ; `fromTTC` ne sert qu'aux prix de carte TTC du PDJ. Ne réintroduire
  aucune conversion dans le rapport journalier.
- **Durcissement sécurité vérifié le 2026-07-27** (dashboard `supabase/snippets/verif_securite.sql`,
  8/8 OK) : lectures **par page** (un compte sans permission sur une page lit 0 ligne
  de ses tables, PII incluse) ; `anon` **ne peut plus exécuter** `admin_update_password`
  / `set_user_grade` / `set_page_permission` / `remove_page_permission` ;
  `admin_update_password` a une garde admin + `search_path` figé ; anti-escalade
  `profiles` (policy self-update figeant `role` + trigger `protect_role_escalation`) ;
  contrainte de format sur `email_recipients`. Objets désormais **versionnés** :
  `supabase/{profiles,security_core,page_permissions_rls_lectures}.sql` et `supabase/snippets/verif_securite.sql`.
- **Pentest red team + remédiation le 2026-08-04** (rapport `doc/pentest-2026-08-04.md`,
  plan `plan/securite-remediation-2026-08-04/`, contrôle `supabase/verif_securite_2026-08-04.sql`
  OK) : correction du seul XSS stocké (branche arête du tooltip `GalaxyChart`,
  nom d'émetteur PDF non échappé) ; anti-escalade `profiles` étendue à l'**INSERT**
  (policy INSERT bornée + trigger `before insert or update`) ; `daily_reports`
  refermé en lecture sur `page:repjour` seul, `/rapro` lit l'occupation via la RPC
  `daily_reports_occ` (SECURITY DEFINER, `rj_nuitees` uniquement) ; `set_user_grade`
  refuse de rétrograder le dernier admin ; `get_user_role` **versionnée** dans
  `security_core.sql` ; policies dupliquées **retirées des fichiers de table**
  (autorité unique = `page_permissions_rls*`/`*_rls_fenetre_*` ; anti « revert
  silencieux ») ; `search_path` figé dans les défs de triggers d'estampillage ;
  `drop table … cascade` de `rapro_rooms.sql` neutralisé ; Edge Functions durcies
  (plafond destinataires `send-report`, rollback `create-user` borné à 10 min,
  erreurs génériques) ; client `detectSessionInUrl:false` + garde des params de
  route `$year/$month`. Risque **accepté** : tokens de session en `localStorage`
  (structurel au client Supabase JS ; son vecteur XSS a été supprimé).
- **Schéma `private` depuis le 2026-09-05** (plan `security-advisor-zero-2026-09-05`,
  Security Advisor à zéro côté SQL) : TOUTE fonction `security definer` vit dans
  `private` (non exposé à PostgREST ; usage `authenticated` + `service_role`,
  jamais `anon`/PUBLIC ; ne JAMAIS l'ajouter aux « Exposed schemas » du
  dashboard). Aides des policies : `private.get_page_level`, `private.is_admin`,
  `private.get_user_role`, `private.page_level_rank`,
  `private.repjour_manual_forecast_allowed`, `private.get_user_email`. Les 34 RPC
  privilégiées (comptes/droits, `daily_reports_occ`, `rapro_occupancy`, 28
  `facturation_*`) y vivent aussi ; `public` ne porte que des **relais
  `security invoker`** de même nom/signature (l'app appelle `public.<nom>`
  sans changement) et `dismiss_send_reminder` (invoker, policy identique).
  Fichiers d'autorité : `private_schema_aides.sql`, `rpc_invoker_2026-09.sql`,
  `private_rpc_relais.sql`, `facturation_garde_null_2026-09-05.sql` ; contrôle
  `supabase/snippets/verif_advisor.sql` (11 contrôles) + `supabase/snippets/verif_complet.sql`. Les anciens fichiers
  de fonctions portent « REMPLACÉ — NE PLUS REJOUER ». Règles : une nouvelle
  RPC privilégiée = fonction dans `private` + relais invoker dans `public` ;
  une garde de niveau s'écrit `is distinct from 'gestion'` ou
  `page_level_rank(...) >= n`, JAMAIS `<> 'gestion'` (NULL passe) ; générer le
  SQL depuis le catalogue (`pg_get_functiondef`) plutôt que recopier. Deux
  failles préexistantes corrigées ce jour : garde NULL des 28 RPC facturation
  (tout compte connecté sans droit facturation pouvait écrire), policy
  `Users update own profile` auto-référente (42P17 : aucun non-admin ne pouvait
  modifier son profil depuis le 2026-08-05). Fonctions supprimées (aucun
  appelant) : `set_parking_tarif`, `literie_record_movement`,
  `literie_toggle_bedding`.
- **Audit + correctifs du 2026-09-06** (plan `correctifs-audit-2026-09-06`,
  scripts `securite_audit_2026-09-06.sql`, `fk_auteur_triggers_2026-09-06.sql`,
  `perf_audit_2026-09-06.sql`, `email_recipients_drop_2026-09-06.sql`,
  contrôle `verif_audit_2026-09-06.sql` 20/20) : régression refermée (5
  policies `using (true)` sur facturation venues du fichier ROLLBACK rejoué,
  désormais « NE PLUS REJOUER ») ; **0 fonction trigger definer dans public**
  (`log_delete` vit dans `private`, les 3 autres sont invoker) et toute
  fonction trigger est fermée à PUBLIC/anon/authenticated ; 0 policy
  `to public` ; **18 FK d'auteur `on delete set null`** (cible `profiles`
  pour les nouvelles, colonnes nullables) et les 7 triggers d'estampillage
  figent l'auteur via `private.keep_author(new, old)` (figé pour un
  utilisateur de l'app, NULL accepté d'un contexte système : c'est ce qui
  permet la suppression d'un compte) ; CHECK `profiles.role` =
  utilisateur|admin, CHECK `user_page_permissions.page` = les clés de
  `lib/permissions/pages.ts` (9 depuis `classeur`, 2026-09-25 ; à étendre
  avec toute nouvelle page) ; cautions
  UPDATE fenêtré 30 j pour l'écriture ; index partiel
  `pdj_breakfasts_guest_name_pending_idx` ; vue `pdj_daily_agg` fermée à
  anon ; RPC invoker `public.get_my_access()` ;
  `idle_in_transaction_session_timeout = 60s` sur authenticated/anon/
  authenticator ; **table `email_recipients` SUPPRIMÉE** (seule liste :
  `server_report_recipients`). Décisions explicites de l'utilisateur, à ne
  pas re-proposer : daily_reports/pms UPDATE-DELETE en écriture (import =
  upsert), compte de test et compte Réception partagé conservés, 1 seul admin
  sans MFA, ~~Realtime conservé (parking, PDJ, lits bébé)~~ **RÉVISÉ le
  2026-09-20 : Realtime réduit au SEUL `parking_reservations`** (voir plus bas),
  doublons de section
  PMS fidèles au fichier source, contresignature caisse = papier.
  `track_io_timing` et `log_min_duration_statement` sont IMPOSSIBLES sur ce
  plan (clés refusées par l'API `postgres-config`, ALTER DATABASE refusé :
  `postgres` n'est pas superuser) : l'observabilité = `pg_stat_statements`
  (remis à zéro le 2026-09-06) et Reports du dashboard.
- **Clés API migrées le 2026-07-27** : le projet est passé du legacy (anon/service_role
  JWT) au **nouveau système** — client sur `sb_publishable` (`VITE_SUPABASE_ANON_KEY`
  local + Vercel), Edge Functions sur `sb_secret` (secret `SB_SECRET_KEY`, lu avec repli
  legacy dans le code), puis **legacy JWT-based keys DÉSACTIVÉ** dans le dashboard. La
  `service_role` legacy est donc révoquée. Rollback = « Re-enable JWT-based API keys ».

## Commandes

- `pnpm dev` (port 3000) · `pnpm build` · `pnpm generate-routes` (après
  ajout/suppression de route) · `pnpm lint` · `pnpm check` (format).
- shadcn : `pnpm dlx shadcn@latest add <composant>`.

## Plans

Les chantiers sont documentés dans `plan/` (notamment `plan/repjour-portage/`
pour le portage de l'app repjour dans l'onglet, et
`plan/organisation-arborescence/` pour les conventions d'arborescence).
