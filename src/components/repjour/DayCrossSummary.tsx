import type { ReactNode } from 'react'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeftRight, Coffee, SquareParking } from 'lucide-react'

import { StatTile } from '#/components/shared/StatTile.tsx'
import { ACCENT } from '#/components/analytique/accents.ts'
import { useAuth } from '#/components/auth/AuthContext.tsx'
import { BlocBandeSquelette } from '#/components/shared/skeleton/PageShapes.tsx'
import { fmtEur, fmtInt, fmtPctInt } from '#/lib/format/index.ts'
import { computeAggBenchmarks } from '#/lib/pdj/amounts.ts'
import {
  fetchRevenusAddon,
  fetchDailyAgg,
  fetchDaySynthese,
  fetchExternalsCount,
} from '#/lib/pdj/service.ts'
import { detectTarifs } from '#/lib/pdj/tarif.ts'
import { billedRevenueTtc, cardPrices } from '#/lib/pdj/pricing.ts'
import { pdjDaySummary } from '#/lib/pdj/summary.ts'
import { fetchParkingDailyOccupation } from '#/lib/parking/service.ts'
import { fetchOccupancy, fetchRoomsRange } from '#/lib/rapro/service.ts'
import { cleaned, fetchRaproDailyAgg, sumCounts } from '#/lib/rapro/monthly.ts'
import { carryOver, carryoverWindow } from '#/lib/rapro/carryover.ts'
import { groupRowsByDay, toRaproDay } from '#/lib/rapro/dayRows.ts'
import { CATEGORY_COLOR } from '#/lib/rapro/constants.ts'
import { raproDaySummary } from '#/lib/rapro/summary.ts'
import type { RaproDaySummary } from '#/lib/rapro/summary.ts'
import { pdjKeys } from '#/lib/pdj/keys.ts'
import { raproKeys } from '#/lib/rapro/keys.ts'

/*
 * Bande de synthèse TRANSVERSE du rapport journalier — sous le tableau KPI.
 *
 * Pour la DATE affichée du rapport : valeurs DU JOUR, et sous-textes = MOYENNE sur
 * une fenêtre GLISSANTE de 30 jours finissant à cette date. Cette fenêtre est
 * PROPRE à la bande RepJour — les pages/analytiques gardent leurs propres périodes,
 * donc on ne réutilise PAS leurs requêtes moyennées (ex. ['pdj','benchmark'] = tout
 * l'historique) :
 *   - PDJ : inclus/Extra → montant HT DU JOUR ; CA PDJ & Captage → `moy. …/j` sur
 *     30 j (Addon + In-House complets filtrés à la fenêtre, mêmes repères PDJ).
 *   - Parking : Occupation (NOMBRE) / Arrivées / Départs → `moy.` sur 30 j
 *     (agrégation des 1–2 mois couvrant la fenêtre, restreinte à celle-ci).
 *   - Rapprochement : Nettoyées / Refus / Bloquées du jour → `moy. X / jour` sur 30 j
 *     (jours clôturés). « Bloquées de la veille » = roulement, non agrégé → pas de moy.
 * Composants d'ÉCRAN uniquement : ils ne touchent NI le PDF « Imprimer » NI le
 * rapport e-mail (qui ne lisent que monthPace/summaryMetrics).
 *
 * VISIBILITÉ (aucune modif base) — chaque bloc n'est chargé et affiché que si le
 * compte a au moins la LECTURE sur la page concernée (`can(page,'lecture')`), via
 * `enabled`. Les tables PDJ/Parking/Rapro sont fermées par la RLS à leur propre
 * page ; un compte « repjour seul » ne verrait rien de toute façon. Un admin voit
 * tout. PERF : mêmes `queryKey` que les onglets → cache TanStack partagé.
 */

/** Petit sous-texte grisé sous la valeur d'une carte (calque de SummaryCards). */
function subMuted(content: ReactNode) {
  return (
    <span className="text-[0.7rem] font-medium text-muted-foreground">
      {content}
    </span>
  )
}

/*
 * Fenêtre GLISSANTE de 30 jours (spécifique à la bande RepJour) : toutes les
 * moyennes des cartes se calculent sur `[date − 29 j, date]`. Les pages et
 * analytiques gardent leurs propres périodes — on ne réutilise donc PAS leurs
 * requêtes moyennées (ex. ['pdj','benchmark'] = tout l'historique).
 */
const WINDOW_DAYS = 30

/** Décale une date 'YYYY-MM-DD' de `delta` jours (calcul local, sans piège UTC). */
function shiftDate(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d + delta)
  const yy = dt.getFullYear()
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** En-tête d'un bloc (icône + libellé), lien vers la page source. */
function BlockHeading({
  icon,
  label,
  to,
}: {
  icon: ReactNode
  label: string
  to: '/pdj' | '/parking' | '/rapro'
}) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground transition-colors hover:text-foreground"
    >
      {icon}
      {label}
    </Link>
  )
}

function SummaryBlock({
  heading,
  children,
}: {
  heading: ReactNode
  children: ReactNode
}) {
  return (
    <div className="space-y-2">
      {heading}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {children}
      </div>
    </div>
  )
}

/**
 * Borne basse volontairement inatteignable passée à `carryoverWindow`.
 *
 * La fonction prend la PLUS RÉCENTE de ses deux bornes (`J-7` et celle-ci) :
 * une date antérieure à toute donnée rend donc systématiquement les sept jours
 * pleins. Nommée plutôt qu'écrite en dur pour que l'intention se lise — ce
 * n'est pas une date métier, c'est un « pas de borne ».
 */
const JOUR_PRE_HISTORIQUE = '1970-01-01'

export function DayCrossSummary({
  date,
  visible = true,
  armed = true,
}: {
  date: string
  /** Affichage de la bande. Ne pilote QUE le rendu, jamais le chargement. */
  visible?: boolean
  /**
   * Autorise les dix lectures de la bande à partir.
   *
   * ⚠ Le 2026-09-20 elles avaient été rendues INCONDITIONNELLES, pour qu'elles
   * partent dans la même salve que celles du tableau de bord : aucune ne dépend
   * du rapport du jour, la date leur suffit, donc les faire attendre semblait
   * un aller-retour perdu. Le raisonnement valait pour une base au repos. Il
   * est FAUX ici, et la mesure du 2026-09-22 le montre :
   *
   *   - au repos, la base répond en 106 ms (240 sondes, p99 à 497 ms) ;
   *   - pendant l'ouverture de /repjour, un simple `curl` anonyme sans aucun
   *     rapport avec l'app passe de 106 ms à 3,6 s puis 9,9 s.
   *
   * Les vingt requêtes ne s'attendent donc pas l'une l'autre : elles se
   * disputent le CPU d'une petite instance, et plusieurs coûtent entre 300 ms
   * et 1 s de calcul (`pdj_service_dates` 1 057 ms de moyenne, `pdj_daily_agg`
   * 684 ms). Résultat mesuré : le rapport du jour — le seul contenu que
   * l'utilisateur regarde — n'arrivait qu'à 5 906 ms, en même temps que tout
   * le reste, alors qu'il n'a besoin que de lui-même.
   *
   * Scinder la salve en deux n'ajoute donc pas une attente, elle en retire
   * une : le rapport ne fait plus la queue derrière dix lectures qui ne le
   * concernent pas. Ne repasser `armed` à une constante qu'avec une mesure
   * montrant que la base ne sature plus.
   */
  armed?: boolean
}) {
  const { can } = useAuth()
  const canPdj = can('pdj', 'lecture')
  const canParking = can('parking', 'lecture')
  const canRapro = can('rapro', 'lecture')
  // Droit de lire ET feu vert de la salve (voir `armed`).
  const litPdj = armed && canPdj
  const litParking = armed && canParking
  const litRapro = armed && canRapro

  // Fenêtre glissante de 30 jours finissant à la date affichée — base de TOUTES
  // les moyennes de la bande (cf. helpers en tête de fichier).
  const windowFrom = useMemo(() => shiftDate(date, -(WINDOW_DAYS - 1)), [date])

  // --- PDJ (In-House + Addon du jour) ----------------------------------------
  // Lignes du jour RÉDUITES aux seules colonnes du calcul (`PDJ_SYNTHESE_COLUMNS`) :
  // la bande n'affiche que des chiffres, pas les noms des clients. Clé distincte
  // de `pdjKeys.day` (page PDJ) : partager la clé ferait lire à la page PDJ des
  // lignes sans ses colonnes nominatives.
  const pdjDayQ = useQuery({
    queryKey: pdjKeys.daySynthese(date),
    queryFn: () => fetchDaySynthese(date),
    enabled: litPdj,
  })
  // Prix de la CARTE, retrouvés dans l'historique de facturation (cf. tarif.ts).
  // MÊME clé que la page PDJ → cache partagé. C'est TOUT l'historique Addon pour
  // de simples prix unitaires, stables sur des mois : fraîcheur d'une heure ici,
  // conservée deux heures hors écran — la page RepJour ne le recharge pas à
  // chaque visite.
  const allAddonQ = useQuery({
    queryKey: pdjKeys.addonAll(),
    queryFn: fetchRevenusAddon,
    enabled: litPdj,
    staleTime: 60 * 60_000,
    gcTime: 2 * 60 * 60_000,
  })
  const referenceTarifs = useMemo(
    () => detectTarifs(allAddonQ.data ?? []),
    [allAddonQ.data],
  )
  // Externes du jour (clients non logés) : le board les compte en extras, la
  // bande doit donc les compter aussi — sinon les deux « CA PDJ » divergent.
  const externalsQ = useQuery({
    queryKey: pdjKeys.externals(date),
    queryFn: () => fetchExternalsCount(date),
    enabled: litPdj,
  })
  // Repères PDJ de la fenêtre 30 j, lus depuis la VUE d'agrégation `pdj_daily_agg`
  // BORNÉE côté serveur à [windowFrom, date] : une poignée de lignes au lieu du
  // scan complet de la table. La vue porte AUSSI la recette facturée par le PMS
  // (`revenue_ttc`), qui sert à la fois aux moyennes de la fenêtre et au CA du
  // jour affiché. Clé de cache versionnée par la fenêtre.
  const aggWinQ = useQuery({
    queryKey: pdjKeys.aggRange(windowFrom, date),
    queryFn: () => fetchDailyAgg(windowFrom, date),
    enabled: litPdj,
  })
  // Facturation du JOUR, extraite de la même fenêtre agrégée (elle se termine à
  // `date`) : aucune requête de plus. Sa somme fait foi pour le total des
  // inclus, exactement comme sur la page PDJ.
  const dayAddon = useMemo(
    () =>
      (aggWinQ.data ?? [])
        .filter(
          (r) => r.service_date === date && r.code && r.revenue_ttc != null,
        )
        .map((r) => ({
          code: r.code as string,
          revenue_ttc: r.revenue_ttc ?? 0,
        })),
    [aggWinQ.data, date],
  )
  // Prix de la CARTE du jour affiché : la valeur la plus fréquente du quotient
  // recette ÷ couverts inclus, lue dans la fenêtre DÉJÀ chargée (aucune requête
  // de plus) et bornée à `date` — un jour passé se valorise au tarif qui avait
  // cours alors. Même règle, mêmes chiffres que la page PDJ. Les tarifs de
  // référence ne servent qu'au code qu'une fenêtre trop pauvre ne dirait pas.
  const tarifs = useMemo(
    () => cardPrices(aggWinQ.data ?? [], referenceTarifs, date),
    [aggWinQ.data, referenceTarifs, date],
  )
  const pdj = useMemo(
    () =>
      pdjDayQ.data
        ? pdjDaySummary(
            pdjDayQ.data,
            tarifs,
            externalsQ.data ?? 0,
            dayAddon.length > 0 ? billedRevenueTtc(dayAddon) : null,
          )
        : null,
    [pdjDayQ.data, tarifs, externalsQ.data, dayAddon],
  )
  const pdjWin = useMemo(() => {
    if (!aggWinQ.data) return null
    const { total, captage } = computeAggBenchmarks(aggWinQ.data, tarifs)
    return { total, captage }
  }, [aggWinQ.data, tarifs])

  // --- Parking (jour courant + moyennes 30 j glissants) ----------------------
  // Occupation parking par jour sur la fenêtre 30 j, depuis la vue dépliée
  // `parking_daily_occupation` bornée côté serveur — plus de chargement de TOUTES
  // les réservations sur la page RepJour.
  const parkingOccQ = useQuery({
    queryKey: ['parking', 'daily-occ-range', windowFrom, date],
    queryFn: () => fetchParkingDailyOccupation(windowFrom, date),
    enabled: litParking,
  })
  const parkingAgg = useMemo(() => {
    const rows = parkingOccQ.data
    if (!rows) return null
    // La vue ne renvoie que les jours ACTIFS → on reconstruit TOUS les jours
    // calendaires de [windowFrom, date] (les jours vides comptent 0 dans les
    // moyennes). La dernière entrée (date) porte les valeurs DU JOUR.
    const byDate = new Map(rows.map((r) => [r.date, r]))
    const winDays: {
      date: string
      occupied: number
      arrivals: number
      departures: number
    }[] = []
    for (let d = windowFrom; d <= date; d = shiftDate(d, 1)) {
      const r = byDate.get(d)
      winDays.push({
        date: d,
        occupied: r?.occupied ?? 0,
        arrivals: r?.arrivals ?? 0,
        departures: r?.departures ?? 0,
      })
    }
    const day = winDays.find((d) => d.date === date)
    if (!day) return null
    const n = winDays.length || 1
    const avg = (sel: (d: (typeof winDays)[number]) => number) =>
      winDays.reduce((s, d) => s + sel(d), 0) / n
    return {
      day,
      avgOccupied: avg((d) => d.occupied),
      avgArrivals: avg((d) => d.arrivals),
      avgDepartures: avg((d) => d.departures),
    }
  }, [parkingOccQ.data, windowFrom, date])
  // --- Rapprochement (occupation + statuts + roulement) ----------------------
  const raproOccQ = useQuery({
    queryKey: raproKeys.occupancy(date),
    queryFn: () => fetchOccupancy(date),
    enabled: litRapro,
  })
  /*
   * Fenêtre de roulement : les sept jours antérieurs, PLEINS.
   *
   * ⚠ Elle était bornée au plus ancien jour enregistré, lu par une requête
   * `['rapro','oldest']` — RETIRÉE le 2026-09-23. Cette borne créait une
   * CASCADE STRICTE, et elle était inutile au résultat.
   *
   * La cascade : tant que `oldest` n'était pas revenu, le repli valait `date`,
   * donc `carryoverWindow(date, date)` rendait `[]`, donc la lecture de plage
   * restait désactivée. Elle ne pouvait PHYSIQUEMENT pas partir avant. Mesuré
   * en production sur /repjour : un aller-retour complet perdu en série
   * (~170 ms à chaud, jusqu'à 1,37 s à froid), au milieu d'une salve déjà
   * soumise au plafond de six requêtes simultanées.
   *
   * L'inutilité : un jour antérieur au premier enregistrement n'a, par
   * construction, aucune ligne. Son instantané est vide ; il n'origine donc
   * aucun roulement (ni `non_nettoyee`, ni `carriedManual`) et `isResolved` le
   * traite comme résolu. Préfixer la fenêtre de tels jours ne peut rien
   * changer — propriété PROUVÉE sur 1 000 tirages avant le retrait
   * (`carryover.property.test.ts`, « insensibilité aux jours
   * pré-historiques »), avec un contre-exemple délimitant sa portée : un jour
   * vide INTERMÉDIAIRE, lui, résout bel et bien (bug de la chambre 414).
   *
   * ⚠ La borne `oldest` reste NÉCESSAIRE ailleurs — elle borne la NAVIGATION
   * dans `RaproBoard`, `RaproAnalytiqueBoard` et `RaproMonthlyBoard`, qui
   * continuent de lire cette clé. Ce retrait ne concerne que la bande.
   *
   * Si la propriété tombait un jour, RÉTABLIR la borne ici avant toute autre
   * correction.
   */
  const windowDays = useMemo(
    () => (canRapro ? carryoverWindow(date, JOUR_PRE_HISTORIQUE) : []),
    [canRapro, date],
  )
  /*
   * UNE lecture pour toute la partie rapprochement : les lignes `rapro_rooms`
   * de [J-7, J]. Les lignes de J donnent l'état du jour (`toRaproDay`, la même
   * conversion que `fetchDay`) ; celles de J-7 à J-1 donnent le roulement.
   * Avant, c'étaient deux lectures (le jour, puis la plage J-7 à J-1) qui
   * partaient ensemble : deux allers-retours pour une seule table, aux mêmes
   * colonnes. `groupRowsByDay` ignore les lignes hors de `windowDays`, donc la
   * ligne de J n'entre pas dans le roulement.
   */
  const rangeFrom = windowDays[0]
  const raproRangeQ = useQuery({
    queryKey: raproKeys.daysRange(rangeFrom, date),
    queryFn: () => fetchRoomsRange(rangeFrom, date),
    // Plus de `windowDays.length > 0` : la fenêtre n'est jamais vide désormais.
    enabled: litRapro,
  })
  const rapro = useMemo<RaproDaySummary | null>(() => {
    if (!raproOccQ.data || !raproRangeQ.data) return null
    const rows = raproRangeQ.data
    const day = toRaproDay(
      date,
      rows.filter((r) => r.report_date === date),
    )
    // « Bloquées de la veille » = roulement DÉRIVÉ du passé ∪ liseré manuel du
    // jour — calque exact de RaproBoard (l.240-248).
    const past = groupRowsByDay(windowDays, rows)
    const carried = new Set(carryOver(past))
    for (const r of day.carriedManual) carried.add(r)
    return raproDaySummary(raproOccQ.data, day.statuses, carried)
  }, [raproOccQ.data, raproRangeQ.data, windowDays, date])

  // Moyennes sur la fenêtre 30 j (sous-textes des cartes rapro) — même décompte
  // que l'analytique rapro (vue `rapro_daily_agg`, jours CLÔTURÉS uniquement), sur
  // la plage glissante. Dénominateur = jours actifs (avec données) de la fenêtre.
  // Le roulement (« bloquées de la veille ») n'y est pas agrégé → pas de moyenne
  // pour cette carte.
  const raproWinQ = useQuery({
    queryKey: raproKeys.dailyAggRange(windowFrom, date),
    queryFn: () => fetchRaproDailyAgg(windowFrom, date),
    enabled: litRapro,
  })
  const raproAvg = useMemo(() => {
    const byDay = raproWinQ.data
    if (!byDay || byDay.size === 0) return null
    // La vue ne renvoie que les jours clôturés PORTEURS de données → chaque entrée
    // est un jour actif : `byDay.size` = dénominateur.
    const totals = sumCounts(byDay)
    const active = byDay.size
    return {
      nettoyees: cleaned(totals) / active,
      refus: totals.refus / active,
      bloqueesJour: totals.bloquee / active,
    }
  }, [raproWinQ.data])

  const showPdj = canPdj && pdj
  const showParking = canParking && parkingAgg
  const showRapro = canRapro && rapro
  /*
   * `visible` reste la seule condition qui masque TOUT : tant que le tableau
   * KPI au-dessus n'est pas affichable, cette bande n'a pas lieu d'être. Ce
   * test vient APRÈS tous les hooks — c'est ce qui rend le montage anticipé
   * possible sans enfreindre les règles de React.
   */
  if (!visible) return null

  /*
   * ⚠ Jusqu'au 2026-09-24, la bande rendait `null` tant que ses dix lectures
   * n'étaient pas revenues. Le commentaire d'alors parlait d'éviter « une
   * section vide qui décalerait la page » — l'intention était juste, l'effet
   * exactement inverse : la section SURGISSAIT d'un coup une fois chargée,
   * 346 px mesurés en production, et poussait tout ce qui la suit vers le bas.
   * C'était le plus gros saut de la page d'accueil.
   *
   * Un bloc affiche désormais son squelette tant que SES données manquent, et
   * son contenu dès qu'elles arrivent. La hauteur est donc réservée d'emblée,
   * et chaque bloc se remplit indépendamment des deux autres.
   *
   * Un compte sans aucun droit transverse ne voit toujours rien : il n'y a
   * alors aucun bloc à réserver.
   */
  if (!canPdj && !canParking && !canRapro) return null

  return (
    <section className="space-y-4 print:hidden">
      {/* Chaque squelette occupe la PLACE EXACTE de son bloc : groupés en tête,
          les blocs changeraient d'ordre en se remplissant, ce qui serait un
          saut de plus plutôt qu'un de moins. */}
      {canPdj && !showPdj && <BlocBandeSquelette tuiles={4} />}
      {showPdj && (
        <SummaryBlock
          heading={
            <BlockHeading
              icon={<Coffee className="size-3.5" />}
              label="Petit-déjeuner"
              to="/pdj"
            />
          }
        >
          {/* inclus / Extra : montant HT DU JOUR (comme le board), si Addon présent. */}
          <StatTile
            label="PDJ inclus"
            accent="#34d399"
            hint="Petits-déjeuners inclus dus ce jour (facturés au tarif de la réservation, qu'ils aient été pris ou non)."
            value={fmtInt(pdj.included)}
            sub={pdj.hasAddon ? subMuted(fmtEur(pdj.includedHT, 2)) : undefined}
          />
          <StatTile
            label="PDJ Extra"
            accent="#fbbf24"
            hint="Petits-déjeuners servis au-delà des inclus ce jour, valorisés au tarif PDJ standard."
            value={fmtInt(pdj.extrasCount)}
            sub={pdj.hasAddon ? subMuted(fmtEur(pdj.extrasHT, 2)) : undefined}
          />
          {/* CA PDJ & captage : MOYENNE sur 30 j glissants. */}
          <StatTile
            label="CA PDJ"
            accent="#60a5fa"
            hint="Chiffre d'affaires HT du petit-déjeuner ce jour (inclus + extras). En dessous : moyenne sur les 30 derniers jours."
            value={pdj.hasAddon ? fmtEur(pdj.totalHT, 2) : fmtEur(0, 0)}
            sub={
              pdjWin && pdjWin.total.avgTotalHT != null
                ? subMuted(`moy. ${fmtEur(pdjWin.total.avgTotalHT, 2)}/j`)
                : undefined
            }
          />
          <StatTile
            label="Captage"
            accent="#f472b6"
            hint="Part des clients logés ayant pris un petit-déjeuner ce jour. En dessous : moyenne sur les 30 derniers jours."
            value={pdj.captage == null ? '—' : fmtPctInt(pdj.captage)}
            sub={
              pdjWin && pdjWin.captage.avgCaptage != null
                ? subMuted(`moy. ${fmtPctInt(pdjWin.captage.avgCaptage)}/j`)
                : undefined
            }
          />
        </SummaryBlock>
      )}

      {canParking && !showParking && <BlocBandeSquelette tuiles={3} />}
      {showParking && (
        <SummaryBlock
          heading={
            <BlockHeading
              icon={<SquareParking className="size-3.5" />}
              label="Parking"
              to="/parking"
            />
          }
        >
          {/* Occupation : NOMBRE de places occupées (sans %), moyenne 30 j en
              sous-texte. Captage : moyenne 30 j en % (choix produit — les pages
              parking n'en portent pas, dans l'esprit des benchmarks PDJ). */}
          <StatTile
            label="Occupation"
            accent={ACCENT.cyan}
            hint="Nombre de places de parking occupées ce jour, toutes réservations confondues. En dessous : moyenne sur les 30 derniers jours."
            value={fmtInt(parkingAgg.day.occupied)}
            sub={
              parkingAgg.avgOccupied > 0
                ? subMuted(`moy. ${fmtInt(parkingAgg.avgOccupied)} / jour`)
                : undefined
            }
          />
          {/* Arrivées / Départs : `moy. X / jour` (analytique mensuel), si > 0. */}
          <StatTile
            label="Arrivées"
            accent={ACCENT.indigo}
            hint="Nombre d'arrivées parking ce jour. En dessous : moyenne sur les 30 derniers jours."
            value={fmtInt(parkingAgg.day.arrivals)}
            sub={
              parkingAgg.avgArrivals > 0
                ? subMuted(`moy. ${fmtInt(parkingAgg.avgArrivals)} / jour`)
                : undefined
            }
          />
          <StatTile
            label="Départs"
            accent={ACCENT.green}
            hint="Nombre de départs parking ce jour. En dessous : moyenne sur les 30 derniers jours."
            value={fmtInt(parkingAgg.day.departures)}
            sub={
              parkingAgg.avgDepartures > 0
                ? subMuted(`moy. ${fmtInt(parkingAgg.avgDepartures)} / jour`)
                : undefined
            }
          />
        </SummaryBlock>
      )}

      {canRapro && !showRapro && <BlocBandeSquelette tuiles={4} />}
      {showRapro && (
        <SummaryBlock
          heading={
            <BlockHeading
              icon={<ArrowLeftRight className="size-3.5" />}
              label="Rapprochement"
              to="/rapro"
            />
          }
        >
          {/* Sous-textes = moyenne sur 30 j glissants (jours clôturés actifs), même
              décompte que l'analytique rapro. Exception : « bloquées de la veille »
              (roulement) n'est pas agrégé → pas de moyenne. */}
          <StatTile
            label="Nettoyées"
            accent={CATEGORY_COLOR.nettoyee}
            hint="Chambres nettoyées ce jour (par défaut ou en rattrapage). En dessous : moyenne sur les 30 derniers jours clôturés."
            value={fmtInt(rapro.nettoyees)}
            sub={
              raproAvg
                ? subMuted(`moy. ${fmtInt(raproAvg.nettoyees)} / jour`)
                : undefined
            }
          />
          <StatTile
            label="Refus"
            accent={CATEGORY_COLOR.refus}
            hint="Chambres en refus de service ce jour. En dessous : moyenne sur les 30 derniers jours clôturés."
            value={fmtInt(rapro.refus)}
            sub={
              raproAvg
                ? subMuted(`moy. ${fmtInt(raproAvg.refus)} / jour`)
                : undefined
            }
          />
          <StatTile
            label="Bloquées du jour"
            accent={CATEGORY_COLOR.bloquee}
            hint="Chambres occupées non nettoyées ce jour, reportées au lendemain. En dessous : moyenne sur les 30 derniers jours clôturés."
            value={fmtInt(rapro.bloqueesJour)}
            sub={
              raproAvg
                ? subMuted(`moy. ${fmtInt(raproAvg.bloqueesJour)} / jour`)
                : undefined
            }
          />
          <StatTile
            label="Bloquées de la veille"
            accent={CATEGORY_COLOR.bloquee}
            hint="Chambres bloquées la veille et toujours non résolues aujourd'hui (roulement) — cet indicateur ne s'agrège pas, pas de moyenne."
            value={fmtInt(rapro.bloqueesVeille)}
          />
        </SummaryBlock>
      )}
    </section>
  )
}
