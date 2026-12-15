import { supabase } from '#/lib/supabase.ts'
import type { DbPdjRow, ManualKind } from '#/lib/pdj/csv.ts'
import { developperRevenus, type RevenuDistinctRow } from '#/lib/pdj/tarif.ts'

/*
 * Service d'accès Supabase pour les petits-déjeuners (table `pdj_breakfasts`).
 *
 * Lecture ouverte à tous les authentifiés ; écriture (import, saisie « servi »,
 * purge) réservée aux rôles super_utilisateur / admin (RLS, voir
 * supabase/pdj_breakfasts.sql). Convention d'erreur : `{ data, error }` →
 * `if (error) throw error`, l'appelant `.catch()`.
 */

export const PDJ_TABLE = 'pdj_breakfasts'

/** Table « Addon Production » : production PDJ agrégée par (jour de service, code). */
export const PDJ_ADDON_TABLE = 'pdj_addon_production'

/** Vue d'agrégation « un jour × un code » (supabase/pdj_daily_agg.sql) : quelques
 * centaines de lignes au lieu des ~11 700 de la table. Alimente l'analytique et
 * les moyennes/jour du board. La grille du jour (cochage live) NE passe PAS par
 * là — elle reste sur `fetchDay`. */
export const PDJ_AGG_VIEW = 'pdj_daily_agg'

/** Colonnes de `PdjAggRow` : seules celles que l'analytique et la bande lisent. */
export const PDJ_AGG_COLUMNS =
  'service_date, code, rooms, guests, included, served, extra, no_show, offert, revenue_ttc'

/** Ligne de la vue `pdj_daily_agg` : un (jour de service, code) pré-agrégé.
 * `extra` / `no_show` sont sommés PAR CHAMBRE côté base (greatest avant somme) —
 * on ne peut donc pas les redériver des totaux, ils sont fournis tels quels. */
export interface PdjAggRow {
  service_date: string
  /** Code PDJ (PDJ / PDJBB / PDJGROUP10) ou `null` = chambre sans PDJ. */
  code: string | null
  /** Chambres occupées (une ligne source par chambre → count). */
  rooms: number
  /** Clients cumulés. */
  guests: number
  /** PDJ inclus (dû facturé) cumulés. */
  included: number
  /** PDJ servis (saisis) cumulés. */
  served: number
  /** Extras : Σ max(0, servi − inclus) par chambre. */
  extra: number
  /** Non servis : Σ max(0, inclus − servi) par chambre. */
  no_show: number
  /** Offerts : parmi les extras, Σ de ceux marqués gratuits (cf. breakdown.ts). */
  offert: number
  /** Recette TTC facturée par le PMS pour ce (jour, code) — la SOURCE du chiffre
   *  d'affaires depuis le 2026-09-12. `null` = aucune facturation reçue ce
   *  jour-là : le calcul retombe alors sur une estimation au prix de référence
   *  (cf. `computeAggDailyTotals`), jamais sur un zéro muet. */
  revenue_ttc: number | null
}

/** Ligne DB complète (lecture) : champs d'import + consommation + id. */
export interface PdjDayRow extends DbPdjRow {
  id: string
  breakfasts_served: number
  served: boolean
  /** Parmi les extras servis (au-delà de `breakfasts_included`), combien sont
   *  OFFERTS (gratuits, posés par clic droit sur la case) — sans objet pour une
   *  ligne manuelle `manual_kind = 'offert'`, où toute la ligne est gratuite. */
  breakfasts_offert: number
}

/** Vue `select distinct service_date` (supabase/perf_2026-09-05.sql) : Index Only
 * Scan sur `pdj_breakfasts_service_date_idx`, ~19 ms mesurés, contre 248 ms via
 * l'agrégat `pdj_daily_agg` (scan complet + regroupement de 12 787 lignes). */
export const PDJ_DATES_VIEW = 'pdj_service_dates'

/** Dates de service DISTINCTES (années dispo de l'analytique, sélecteur de jour
 * du board). Lues depuis la vue `pdj_service_dates` : une ligne par date (~235),
 * déjà dédoublonnées côté base. Paginé par sécurité (si l'historique grandit) ;
 * le `Set` final est conservé, idempotent, au cas où la vue changerait. */
export async function fetchServiceDates(): Promise<string[]> {
  const PAGE = 1000
  const dates: string[] = []
  let offset = 0
  for (;;) {
    const { data, error } = await supabase
      .from(PDJ_DATES_VIEW)
      .select('service_date')
      .order('service_date', { ascending: false })
      .range(offset, offset + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as { service_date: string }[]
    dates.push(...rows.map((r) => r.service_date))
    if (rows.length < PAGE) break
    offset += rows.length
  }
  return [...new Set(dates)]
}

/** Date de service la plus ANCIENNE (In-House), ou null si aucune. Sert à borner
 * d'autres features sur la disponibilité des rapports In-House — la caisse
 * remonte jusque-là (on peut saisir une caisse pour tout jour ayant un In-House).
 * Une seule ligne lue (LIMIT 1). */
export async function fetchOldestServiceDate(): Promise<string | null> {
  const { data, error } = await supabase
    .from(PDJ_TABLE)
    .select('service_date')
    .order('service_date', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data ? (data as { service_date: string }).service_date : null
}

/** Colonnes lues pour la grille du jour : EXACTEMENT celles de `PdjDayRow`
 * (`DbPdjRow` + id + consommation). La table porte aussi l'estampillage
 * (`created_at`, `updated_at`, `purged_at`, auteur…) que la page n'utilise pas.
 * À tenir alignée sur le type. */
export const PDJ_DAY_COLUMNS =
  'id,service_date,room,guest_name,status,vip,adults,children,guests,no_of_nights,room_type,rate_plan,channel,company,guarantee,payment_type,addons,adr,arrival_date,departure_date,stay_count,breakfasts_included,source_file,manual_kind,breakfasts_served,served,breakfasts_offert'

/** Toutes les lignes d'un jour de service, triées par chambre. */
export async function fetchDay(serviceDate: string): Promise<PdjDayRow[]> {
  const { data, error } = await supabase
    .from(PDJ_TABLE)
    .select(PDJ_DAY_COLUMNS)
    .eq('service_date', serviceDate)
    .order('room', { ascending: true })
  if (error) throw error
  return data as PdjDayRow[]
}

/**
 * Colonnes de la BANDE RepJour : exactement celles que `pdjDaySummary` →
 * `computePdjCA` lisent (grep du 2026-11-30 : `addons` et `rate_plan` pour le code
 * et la nuit STAFF, `manual_kind` (inclus manuel, offert en bloc), `guests`,
 * `breakfasts_included`, `breakfasts_served`, `breakfasts_offert` pour `offertUnits`).
 * Ni nom (`guest_name`, `company`), ni chambre, ni statut, ni `payment_type`, `adr`,
 * `adults`, `children` : la bande n'affiche que des chiffres.
 * La liste est figée par `PdjSyntheseRow` (test de correspondance dans service.test.ts).
 */
export const PDJ_SYNTHESE_COLUMNS =
  'guests,addons,rate_plan,manual_kind,breakfasts_included,breakfasts_served,breakfasts_offert'

/** Ligne réduite à la bande : sous-ensemble strict de `PdjDayRow`. */
export type PdjSyntheseRow = Pick<
  PdjDayRow,
  | 'guests'
  | 'addons'
  | 'rate_plan'
  | 'manual_kind'
  | 'breakfasts_included'
  | 'breakfasts_served'
  | 'breakfasts_offert'
>

/**
 * Lignes du jour, réduites aux colonnes de la bande. ⚠ Clé TanStack DISTINCTE de
 * `pdjKeys.day` : une même clé porterait les deux formes, et la page PDJ recevrait
 * des lignes sans ses colonnes (noms compris) si la bande les avait lues la première.
 */
export async function fetchDaySynthese(
  serviceDate: string,
): Promise<PdjSyntheseRow[]> {
  const { data, error } = await supabase
    .from(PDJ_TABLE)
    .select(PDJ_SYNTHESE_COLUMNS)
    .eq('service_date', serviceDate)
  if (error) throw error
  return (data ?? []) as PdjSyntheseRow[]
}

// `fetchRange` (scan paginé de la table par plage) a été RETIRÉ le 2026-09-06 :
// plus aucun appelant depuis la vue d'agrégation `pdj_daily_agg` (2026-08-13).

/**
 * Lignes AGRÉGÉES (une par jour × code) sur une plage de jours, depuis la vue
 * `pdj_daily_agg`. Remplace l'ancien scan de la table pour l'analytique et les moyennes/jour :
 * on lit ~4 lignes/jour au lieu d'une par chambre (~40/jour). Bornes 'YYYY-MM-DD'
 * incluses. Paginé (tiny), trié par date puis code.
 */
export async function fetchDailyAgg(
  from: string,
  to: string,
): Promise<PdjAggRow[]> {
  const PAGE = 1000
  const all: PdjAggRow[] = []
  let offset = 0
  for (;;) {
    const { data, error } = await supabase
      .from(PDJ_AGG_VIEW)
      .select(PDJ_AGG_COLUMNS)
      .gte('service_date', from)
      .lte('service_date', to)
      .order('service_date', { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as PdjAggRow[]
    all.push(...rows)
    if (rows.length < PAGE) break
    offset += rows.length
  }
  return all
}

/**
 * Import idempotent (upsert sur la clé métier). Le payload n'inclut PAS les
 * colonnes de consommation → un réimport ne réinitialise pas la saisie du staff
 * (`ON CONFLICT DO UPDATE` ne touche que les colonnes fournies).
 *
 * Découpé en lots pour encaisser un dépôt en masse (des dizaines de jours d'un
 * coup) sans payload démesuré. Les lignes doivent être dédoublonnées par
 * (service_date, room) en amont (cf. `mergeCsvFiles`) : une clé de conflit
 * répétée dans un même lot ferait échouer l'upsert.
 */
export async function importRows(rows: DbPdjRow[]): Promise<void> {
  const CHUNK = 1000
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await supabase
      .from(PDJ_TABLE)
      .upsert(rows.slice(i, i + CHUNK), { onConflict: 'service_date,room' })
    if (error) throw error
  }
}

/**
 * Supprime toutes les lignes d'UN jour de service (ce jour uniquement, via
 * `.eq('service_date', …)` — jamais un autre jour). Réservé super/admin (RLS).
 */
export async function deleteDay(serviceDate: string): Promise<void> {
  const { error } = await supabase
    .from(PDJ_TABLE)
    .delete()
    .eq('service_date', serviceDate)
  if (error) throw error
}

/**
 * Supprime les agrégats Addon Production d'UN jour (ce jour uniquement, via
 * `.eq('service_date', …)` — jamais un autre jour). Miroir de `deleteDay` pour la
 * seconde source ; appelé conjointement à la suppression d'un jour. Gestion (RLS).
 */
export async function deleteAddonProductionDay(
  serviceDate: string,
): Promise<void> {
  const { error } = await supabase
    .from(PDJ_ADDON_TABLE)
    .delete()
    .eq('service_date', serviceDate)
  if (error) throw error
}

/** Met à jour la consommation d'une chambre pour un jour (saisie staff, D4).
 *
 * `.select('id')` est ESSENTIEL : un UPDATE dont les lignes échouent au prédicat
 * `USING` d'une policy RLS (ex. jour hors fenêtre J-3) ne renvoie PAS d'erreur —
 * il modifie simplement 0 ligne (`error: null`). Sans lire les lignes affectées,
 * un rejet RLS passerait pour un succès. On lève donc une erreur si 0 ligne. */
export async function setServed(
  serviceDate: string,
  room: number,
  breakfastsServed: number,
  /** Nombre d'extras OFFERTS à conserver (clamp), inchangé si omis. Toujours
   *  fourni par le board (cf. handleServe) pour ne jamais laisser un « offert »
   *  au-delà du nouveau nombre servi. */
  breakfastsOffert?: number,
): Promise<void> {
  const payload: Record<string, number | boolean> = {
    breakfasts_served: breakfastsServed,
    served: breakfastsServed > 0,
  }
  if (breakfastsOffert != null) payload.breakfasts_offert = breakfastsOffert
  const { data, error } = await supabase
    .from(PDJ_TABLE)
    .update(payload)
    .eq('service_date', serviceDate)
    .eq('room', room)
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new Error(
      `Aucune ligne modifiée (${serviceDate}, chambre ${room}) : jour hors fenêtre d'écriture ou droit insuffisant.`,
    )
  }
}

/** Retrait d'une saisie manuelle REFUSÉ (la ligne est toujours là après le
 * DELETE) — distinct d'une erreur réseau, pour un message juste. */
export class SaisieNonRetireeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SaisieNonRetireeError'
  }
}

/**
 * Saisie MANUELLE d'un PDJ dans une chambre non check-in (day-use, no-show
 * revenu…). Contrairement à `setServed` (UPDATE d'une ligne existante), ceci
 * CRÉE la ligne au besoin (upsert sur la clé métier) et pose `manual_kind` :
 *  - `inclus` → `breakfasts_included = breakfastsServed` (compte dans les inclus) ;
 *  - `extra`  → `breakfasts_included = 0` (compte dans les extras, facturé) ;
 *  - `offert` → `breakfasts_included = 0` (compte dans les extras, gratuit —
 *    cf. computePdjCA/roomFinance, breakdown.ts).
 * Tout décocher (`breakfastsServed <= 0`) SUPPRIME la ligne manuelle → la chambre
 * redevient vide (le `not manual_kind is null` protège les vraies lignes d'import).
 */
export async function setManualServe(
  serviceDate: string,
  room: number,
  breakfastsServed: number,
  kind: ManualKind,
): Promise<void> {
  if (breakfastsServed <= 0) {
    // `.select('id')` : un DELETE refusé par la RLS ne lève PAS d'erreur, il
    // supprime 0 ligne (même piège que `setServed`). Sans lire les lignes
    // touchées, la case se vidait à l'écran et revenait au rechargement.
    const { data, error } = await supabase
      .from(PDJ_TABLE)
      .delete()
      .eq('service_date', serviceDate)
      .eq('room', room)
      .not('manual_kind', 'is', null)
      .select('id')
    if (error) throw error
    if (data.length > 0) return
    // 0 ligne : refus de la RLS OU saisie déjà retirée par un collègue
    // (contre-revue du 2026-09-28 : on annonçait « droit insuffisant » à
    // tort). On relit pour départager — au plus une ligne, unique
    // (service_date, room) : absente = le but est atteint, succès ; présente
    // = vrai refus. Une relecture en échec reste une erreur.
    const { data: encore, error: relecture } = await supabase
      .from(PDJ_TABLE)
      .select('id')
      .eq('service_date', serviceDate)
      .eq('room', room)
      .not('manual_kind', 'is', null)
      .maybeSingle()
    if (relecture) throw relecture
    if (encore) {
      throw new SaisieNonRetireeError(
        `Saisie non retirée (${serviceDate}, chambre ${room}) : droit insuffisant.`,
      )
    }
    return
  }
  const { error } = await supabase.from(PDJ_TABLE).upsert(
    {
      service_date: serviceDate,
      room,
      breakfasts_served: breakfastsServed,
      served: true,
      breakfasts_included: kind === 'inclus' ? breakfastsServed : 0,
      manual_kind: kind,
      // Une ligne manuelle porte sa gratuité dans `manual_kind` ('offert' vaut
      // pour TOUTE la ligne) : `breakfasts_offert` n'y a aucun sens et doit être
      // remis à 0. Sans cela, une valeur héritée d'une ligne d'import convertie
      // survivait à l'upsert et restait comptée par `offertUnits` (breakdown.ts)
      // alors qu'AUCUNE case n'était plus rendue en violet.
      breakfasts_offert: 0,
    },
    { onConflict: 'service_date,room' },
  )
  if (error) throw error
}

/**
 * Purge RGPD : anonymise (guest_name = null) tous les jours STRICTEMENT
 * antérieurs à `oldestKept` ('YYYY-MM-DD' calculé côté client pour éviter le
 * piège du fuseau UTC en base), en conservant toutes les stats. En passant LA
 * VEILLE, on garde les noms d'aujourd'hui ET de J-1 (fenêtre nécessaire au
 * rapprochement parking↔PDJ) et on purge à partir de J-2. Idempotent (ne touche
 * que les lignes encore nommées). Barré par la RLS pour le rôle `utilisateur`.
 * Servie par l'index partiel `pdj_breakfasts_guest_name_pending_idx`
 * (perf_audit_2026-09-06.sql) ; ne part qu'une fois par jour et par poste
 * (`purgeGate`, voir BreakfastBoard).
 */
export async function purgeOldGuestNames(oldestKept: string): Promise<number> {
  // Rend le NOMBRE de lignes anonymisées. 0 est un résultat normal (rien à
  // purger, ou compte sans droit d'écriture barré par la RLS) : on ne lève
  // donc pas, mais le compte permet de distinguer « rien fait » de « fait ».
  const { data, error } = await supabase
    .from(PDJ_TABLE)
    .update({ guest_name: null, purged_at: new Date().toISOString() })
    .lt('service_date', oldestKept)
    .not('guest_name', 'is', null)
    .select('id')
  if (error) throw error
  return data.length
}

/* --------------------------------------------------------------------------
 * Addon Production (table `pdj_addon_production`).
 *
 * Production PDJ agrégée par (jour de service, code produit) : Total Count et
 * chiffre d'affaires TTC. Alimente le calcul des montants HT de la journée
 * (voir amounts.ts). `service_date` est DÉJÀ le jour de service (date métier
 * « clôture » + 1, via `breakfastServiceDate`) : c'est l'appelant qui applique
 * l'alignement +1 avant l'upsert, jamais ce service.
 * ------------------------------------------------------------------------ */

/** Ligne DB complète (lecture) de la production Addon : import + id. */
export interface PdjAddonRow {
  id: string
  service_date: string
  code: string
  total_count: number
  revenue_ttc: number
  source_file: string | null
}

/** Payload d'upsert d'une ligne Addon (sans id ni estampillage serveur). */
export interface AddonProductionDbRow {
  service_date: string
  code: string
  total_count: number
  revenue_ttc: number
  source_file: string
}

/** Colonnes de `PdjAddonRow`, à tenir alignées sur le type. */
export const PDJ_ADDON_COLUMNS =
  'id,service_date,code,total_count,revenue_ttc,source_file'

/** Toutes les lignes Addon d'UN jour de service. Non paginé : au plus quelques
 * codes par jour. Miroir de `fetchDay`. */
export async function fetchAddonProduction(
  serviceDate: string,
): Promise<PdjAddonRow[]> {
  const { data, error } = await supabase
    .from(PDJ_ADDON_TABLE)
    .select(PDJ_ADDON_COLUMNS)
    .eq('service_date', serviceDate)
  if (error) throw error
  return data as PdjAddonRow[]
}

/**
 * Import idempotent (upsert sur la clé métier `(service_date, code)`). Le code
 * est normalisé (`trim().toUpperCase()`) — cohérent avec l'Edge et la clé de
 * conflit. Déduplication préalable par `service_date|code` (le DERNIER gagne) :
 * une clé de conflit répétée dans un même lot ferait échouer l'upsert. Découpé
 * en lots de 1000 (calque `importRows`). N'écrit PAS les colonnes d'estampillage
 * (`updated_at`, posé par le trigger).
 */
export async function importAddonProduction(
  rows: AddonProductionDbRow[],
): Promise<void> {
  const deduped = new Map<string, AddonProductionDbRow>()
  for (const row of rows) {
    const code = row.code.trim().toUpperCase()
    deduped.set(`${row.service_date}|${code}`, { ...row, code })
  }
  const payload = [...deduped.values()]

  const CHUNK = 1000
  for (let i = 0; i < payload.length; i += CHUNK) {
    const { error } = await supabase
      .from(PDJ_ADDON_TABLE)
      .upsert(payload.slice(i, i + CHUNK), {
        onConflict: 'service_date,code',
      })
    if (error) throw error
  }
}

/** Vue des montants TTC distincts par code (cf. migration
 * `20261130100000_pdj_addon_revenus_distincts`). */
export const PDJ_REVENUS_VIEW = 'pdj_addon_revenus_distincts'

/**
 * Revenus TTC de l'Addon, un par jour de service, pour retrouver les tarifs de la
 * carte (`detectTarifs`). Lit les montants DISTINCTS par code depuis la vue, puis
 * les remet à leur multiplicité : même résultat que la liste complète des jours,
 * sans transférer la table (~220 jours → 53 montants distincts aujourd'hui).
 * Borne de sécurité à 5 000 lignes : une vue agrégée ne peut en produire plus.
 */
export async function fetchRevenusAddon(): Promise<
  { code: string; revenue_ttc: number }[]
> {
  const { data, error } = await supabase
    .from(PDJ_REVENUS_VIEW)
    .select('code, revenue_ttc, nb')
    .limit(5000)
  if (error) throw error
  return developperRevenus((data ?? []) as RevenuDistinctRow[])
}

/* --------------------------------------------------------------------------
 * Externes (table `pdj_externals`) — petits-déjeuners servis à des clients non
 * logés à l'hôtel. Un compteur PAR JOUR (bouton « Externe » du board), sans
 * chambre ni PII. S'additionne au PDJ Extra du jour (cf. breakdown.ts).
 * ------------------------------------------------------------------------ */

export const PDJ_EXTERNALS_TABLE = 'pdj_externals'

/** Nombre d'externes d'UN jour de service (0 si aucune ligne). */
export async function fetchExternalsCount(
  serviceDate: string,
): Promise<number> {
  const { data, error } = await supabase
    .from(PDJ_EXTERNALS_TABLE)
    .select('count')
    .eq('service_date', serviceDate)
    .maybeSingle()
  if (error) throw error
  return (data as { count: number } | null)?.count ?? 0
}

/** Pose le nombre d'externes d'UN jour de service (upsert sur `service_date`). */
export async function setExternalsCount(
  serviceDate: string,
  count: number,
): Promise<void> {
  const { error } = await supabase
    .from(PDJ_EXTERNALS_TABLE)
    .upsert(
      { service_date: serviceDate, count },
      { onConflict: 'service_date' },
    )
  if (error) throw error
}

/** Externes sur une plage de jours (bornes incluses), pour l'analytique
 * (annuelle et mensuelle) : quelques dizaines de lignes au plus. */
export async function fetchExternalsRange(
  from: string,
  to: string,
): Promise<{ service_date: string; count: number }[]> {
  const { data, error } = await supabase
    .from(PDJ_EXTERNALS_TABLE)
    .select('service_date, count')
    .gte('service_date', from)
    .lte('service_date', to)
  if (error) throw error
  return (data ?? []) as { service_date: string; count: number }[]
}

/** Repères du tableau de bord, calculés en base (fonction `pdj_reperes`, migration
 * 20261130300000). Remplace la lecture de tout l'historique `pdj_daily_agg` : une
 * seule ligne renvoyée. Les nombres sont ceux de `cardPrices` et de
 * `computeAggBenchmarks`, vérifiés identiques au centime (reperes.equivalence). */
export interface PdjReperes {
  tarifs: Record<string, number>
  total: { avgTotalHT: number | null; days: number }
  captage: { avgCaptage: number | null; days: number }
  occupancy: { avgRooms: number | null; avgGuests: number | null; days: number }
  /** Recette facturée du jour `to` (bande), `null` sans recette. */
  recetteJour?: number | null
}

export async function fetchPdjReperes(
  asOf: string,
  fallback: Map<string, number>,
  /** Période bornée (fenêtre de la bande RepJour) ; absente = tout l'historique. */
  from?: string,
  to?: string,
): Promise<PdjReperes> {
  const { data, error } = await supabase.rpc('pdj_reperes', {
    p_as_of: asOf,
    p_fallback: Object.fromEntries(fallback),
    p_from: from ?? null,
    p_to: to ?? null,
  })
  if (error) throw error
  return data as PdjReperes
}

/** Seuil de rupture (fonction `pdj_rupture_seuil`) : calculé en base sur tout
 * l'historique, une seule valeur renvoyée. `null` si pas assez de jours ou pas
 * d'écart franc. Mêmes règles que `computeRuptureThreshold` (vérifié identique). */
export async function fetchPdjRupture(): Promise<{
  threshold: number
  belowRate: number
  aboveRate: number
  sampleSize: number
} | null> {
  const { data, error } = await supabase.rpc('pdj_rupture_seuil')
  if (error) throw error
  return (data ?? null) as {
    threshold: number
    belowRate: number
    aboveRate: number
    sampleSize: number
  } | null
}

/** Prix de la carte par jour (fonction `pdj_prix_par_jour`) pour les dates demandées,
 * sous forme `{ date: { code: prix } }` : JSON pur, mis en cache sans surprise. */
export async function fetchPdjPrixParJour(
  dates: string[],
  fallback: Map<string, number>,
): Promise<Record<string, Record<string, number>>> {
  if (dates.length === 0) return {}
  // Chaque date une seule fois : l'appelant passe une ligne par jour ET par
  // code, et la base calculait le prix autant de fois (délai dépassé en
  // production le 2026-12-15).
  const { data, error } = await supabase.rpc('pdj_prix_par_jour', {
    p_dates: [...new Set(dates)],
    p_fallback: Object.fromEntries(fallback),
  })
  if (error) throw error
  const out: Record<string, Record<string, number>> = {}
  for (const r of (data ?? []) as {
    service_date: string
    code: string
    price: number
  }[]) {
    if (!out[r.service_date]) out[r.service_date] = {}
    out[r.service_date][r.code] = r.price
  }
  return out
}
