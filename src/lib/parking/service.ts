import { addDays, differenceInCalendarDays, format } from 'date-fns'

import { supabase } from '#/lib/supabase.ts'
import type { Reservation, Status } from '#/lib/parking/model.ts'
import type { PdjNameRow } from '#/lib/parking/pdjMatch.ts'
import { PDJ_TABLE } from '#/lib/pdj/service.ts'

/* --------------------------------------------------------------------------
 * Accès Supabase au planning parking (table `parking_reservations`).
 *
 * En base, les réservations sont stockées en DATE ABSOLUE (`start_date`),
 * contrairement au `startDay` relatif au lundi de référence utilisé par le
 * board pour le rendu. Les helpers `toReservation` / `startDayToDate` font la
 * conversion dans les deux sens, à partir du lundi de référence du board.
 * ------------------------------------------------------------------------ */

export const PARKING_TABLE = 'parking_reservations'

/** Vues d'agrégation (supabase/parking_analytics_agg.sql). Servent l'ANALYTIQUE et
 * la bande RepJour ; le planning /parking, lui, garde la table brute + realtime. */
export const PARKING_ARRIVALS_VIEW = 'parking_arrivals_agg'
export const PARKING_DAILY_OCC_VIEW = 'parking_daily_occupation'

/** Ligne de `parking_arrivals_agg` : agrégat par jour d'ARRIVÉE (start_date). */
export interface ParkingArrivalsRow {
  start_date: string // 'YYYY-MM-DD'
  reservations: number
  nights: number
  /** Nuits sur des places CLIENT (spot < 13). Toujours renvoyée par la vue,
   * plus lue par l'application depuis le retrait du captage (2026-09-22). */
  client_nights?: number
  paid: number
  reserved: number
  /** Réservations parties au statut `checkout`. Toujours renvoyée par la vue,
   * plus lue par l'application depuis le retrait de l'indicateur d'impayés
   * (2026-09-22). */
  unpaid?: number
  /** Réservations au statut « gratuité » (comptées à part, jamais facturées).
   * Optionnel : absent tant que `parking_analytics_agg.sql` (étape 2 du
   * chantier) n'a pas été rejoué par l'utilisateur dans Supabase. */
  free?: number
  /** Nuits cumulées des réservations « gratuité ». Optionnel, même raison. */
  free_nights?: number
  /** CA HT du jour (nuitées reserve/paye/checkout uniquement), au tarif en
   * vigueur à `start_date` (voir `parking_tarifs`, table versionnée).
   * Optionnel, même raison. */
  ca_ht?: number
  /** CA TTC du jour (même périmètre). Optionnel, même raison. */
  ca_ttc?: number
}

/** Ligne de `parking_daily_occupation` : occupation réelle d'un jour de calendrier.
 * Seuls les jours ayant occupation / arrivée / départ sont présents (les jours
 * totalement vides sont complétés à zéro côté client). */
export interface ParkingDailyOccRow {
  date: string // 'YYYY-MM-DD'
  /** Places distinctes occupées ce jour (personnel 13/14 compris). */
  occupied: number
  /** Places CLIENT distinctes occupées ce jour (spot < 13). Toujours renvoyée
   * par la vue, plus lue par l'application depuis le retrait du captage
   * (2026-09-22). */
  occupied_client: number
  /** Places distinctes en statut « gratuité » occupées ce jour. Optionnel :
   * absent tant que `parking_analytics_agg.sql` n'a pas été rejoué. */
  occupied_free?: number
  /** Réservations dont l'arrivée tombe ce jour. */
  arrivals: number
  /** Réservations dont le départ (start_date + nights) tombe ce jour. */
  departures: number
}

/** Ligne telle que stockée en base (dates absolues). Ce sont EXACTEMENT les
 * colonnes demandées par `fetchReservations` (cf. `RESERVATION_COLUMNS`) : la
 * table en porte d'autres (`created_at`, `updated_at`…) que le planning n'utilise
 * jamais — inutile de les faire transiter. */
export interface DbReservation {
  id: string
  spot: number
  client: string
  start_date: string // 'YYYY-MM-DD'
  nights: number
  status: Status
  comment: string
  created_at: string
  updated_at: string
}

/** Ligne base → réservation d'affichage (startDay relatif au lundi de réf.). */
export function toReservation(
  row: DbReservation,
  refMonday: Date,
): Reservation {
  return {
    id: row.id,
    client: row.client,
    spot: row.spot,
    startDay: differenceInCalendarDays(
      new Date(row.start_date + 'T00:00:00'),
      refMonday,
    ),
    nights: row.nights,
    status: row.status,
    comment: row.comment,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** startDay relatif → date absolue 'YYYY-MM-DD' pour la persistance. */
export function startDayToDate(startDay: number, refMonday: Date): string {
  return format(addDays(refMonday, startDay), 'yyyy-MM-dd')
}

/** Colonnes lues par le planning. Liste explicite = charge utile minimale, et
 * un ajout de colonne en base n'alourdit plus la requête à notre insu. Doit
 * rester alignée sur `DbReservation`.
 *
 * `created_at` / `updated_at` avaient été retirés ici comme inutilisés ; ils
 * sont revenus le 2026-09-09 pour le survol d'une barre, qui dit quand la
 * réservation a été posée ou modifiée pour la dernière fois. Deux timestamps
 * par ligne : la charge reste négligeable, et c'est la seule trace de « quand »
 * dont dispose cette table (aucune colonne d'auteur). */
const RESERVATION_COLUMNS =
  'id,spot,client,start_date,nights,status,comment,created_at,updated_at'

/**
 * Réservations, éventuellement BORNÉES à une fenêtre de dates d'arrivée
 * (`start_date` ∈ [from, to], bornes 'YYYY-MM-DD' incluses). Le planning charge
 * une fenêtre autour de la période consultée (et l'étend en naviguant) plutôt que
 * tout l'historique ; sans bornes, lit tout (compatibilité). PAGINÉ : au-delà de
 * 1000 lignes l'API tronque silencieusement — lecture page par page jusqu'à une
 * page incomplète, ordre stable par `id`.
 */
export async function fetchReservations(
  from?: string,
  to?: string,
): Promise<DbReservation[]> {
  const PAGE = 1000
  const all: DbReservation[] = []
  let offset = 0
  for (;;) {
    let q = supabase.from(PARKING_TABLE).select(RESERVATION_COLUMNS)
    if (from) q = q.gte('start_date', from)
    if (to) q = q.lte('start_date', to)
    const { data, error } = await q
      .order('id', { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as DbReservation[]
    all.push(...rows)
    if (rows.length < PAGE) break
    offset += rows.length
  }
  return all
}

/** Colonnes de `parking_arrivals_agg` que lisent l'analytique annuelle et mensuelle
 * (`aggregateParkingMonthly`, `aggregateParkingDaily`, CA par jour). `client_nights`
 * et `unpaid` ne sont plus lues : la vue les porte, la requête ne les demande pas. */
const ARRIVALS_COLUMNS =
  'start_date,reservations,nights,paid,reserved,free,free_nights,ca_ht,ca_ttc'

/**
 * Agrégat des ARRIVÉES sur une plage de dates d'arrivée (bornes 'YYYY-MM-DD'
 * incluses). Une ligne par start_date. Les deux appelants (analytique annuelle :
 * l'année affichée ; mensuelle : le mois affiché) ne lisent que cette plage.
 * Paginé, trié par date décroissante (la vue est unique par start_date, donc
 * l'ordre est total et la pagination stable).
 */
export async function fetchParkingArrivals(
  from: string,
  to: string,
): Promise<ParkingArrivalsRow[]> {
  const PAGE = 1000
  const all: ParkingArrivalsRow[] = []
  let offset = 0
  for (;;) {
    const { data, error } = await supabase
      .from(PARKING_ARRIVALS_VIEW)
      .select(ARRIVALS_COLUMNS)
      .gte('start_date', from)
      .lte('start_date', to)
      .order('start_date', { ascending: false })
      .range(offset, offset + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as ParkingArrivalsRow[]
    all.push(...rows)
    if (rows.length < PAGE) break
    offset += rows.length
  }
  return all
}

/**
 * Années comportant au moins une arrivée (liste du menu annuel). Lue par la fonction
 * `parking_annees_arrivees` (supabase/migrations/20261130110000) : une ligne par
 * année au lieu de toutes les arrivées de l'historique. L'appelant ajoute l'année
 * courante, comme avant.
 */
export async function fetchParkingYears(): Promise<number[]> {
  const { data, error } = await supabase.rpc('parking_annees_arrivees')
  if (error) throw error
  return ((data ?? []) as { annee: number }[]).map((r) => r.annee)
}

/**
 * Occupation RÉELLE par jour sur une plage (bornes 'YYYY-MM-DD' incluses), depuis
 * la vue dépliée. Bornée côté serveur → une poignée de lignes. Alimente l'analytique
 * mensuel et la bande RepJour. Paginé, trié par date.
 */
export async function fetchParkingDailyOccupation(
  from: string,
  to: string,
): Promise<ParkingDailyOccRow[]> {
  const PAGE = 1000
  const all: ParkingDailyOccRow[] = []
  let offset = 0
  for (;;) {
    // Colonnes lues par l'analytique mensuelle et la bande RepJour. `occupied_client`
    // n'est lue par aucun écran : la vue la porte, la requête ne la demande pas.
    const { data, error } = await supabase
      .from(PARKING_DAILY_OCC_VIEW)
      .select('date,occupied,occupied_free,arrivals,departures')
      .gte('date', from)
      .lte('date', to)
      .order('date', { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as ParkingDailyOccRow[]
    all.push(...rows)
    if (rows.length < PAGE) break
    offset += rows.length
  }
  return all
}

/** Messages d'un refus silencieux (0 ligne touchée, sans erreur de la base). */
export const RIEN_ENREGISTRE =
  "Rien n'a été enregistré : droit insuffisant ou réservation supprimée entre-temps."
export const RIEN_SUPPRIME = "Rien n'a été supprimé : droit insuffisant."

export async function createReservation(
  // Les horodatages sont posés par la BASE (défaut `now()` + trigger
  // `parking_set_updated_at`) : les envoyer serait leur retirer leur valeur.
  row: Omit<DbReservation, 'created_at' | 'updated_at'>,
): Promise<void> {
  const { error } = await supabase.from(PARKING_TABLE).insert(row)
  if (error) throw error
}

export async function updateReservation(
  id: string,
  patch: Partial<Omit<DbReservation, 'id'>>,
): Promise<void> {
  // `.select('id')` : un UPDATE refusé par la RLS (hors fenêtre, droit
  // insuffisant) ne lève PAS d'erreur, il modifie 0 ligne. Sans lire les lignes
  // touchées, le refus passerait pour un succès (même modèle que `setServed`).
  const { data, error } = await supabase
    .from(PARKING_TABLE)
    .update(patch)
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (data.length === 0) throw new Error(RIEN_ENREGISTRE)
}

export async function deleteReservation(id: string): Promise<void> {
  const { data, error } = await supabase
    .from(PARKING_TABLE)
    .delete()
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (data.length > 0) return
  // 0 ligne : refus de la RLS OU réservation déjà supprimée par un collègue
  // (contre-revue du 2026-09-28 : le board la faisait réapparaître). On relit
  // l'id pour départager : absent = le but est atteint, succès sans message ;
  // présent = vrai refus. Une relecture en échec reste une erreur (le board
  // restaure, prudence).
  const { data: encore, error: relecture } = await supabase
    .from(PARKING_TABLE)
    .select('id')
    .eq('id', id)
    .maybeSingle()
  if (relecture) throw relecture
  if (encore) throw new Error(RIEN_SUPPRIME)
}

/* --------------------------------------------------------------------------
 * Rapprochement d'impression parking ↔ PDJ (lecture seule).
 *
 * `printParkingSheets` ne rend qu'un numéro de chambre, trouvé par NOM
 * (`matchRoom`, lib/parking/pdjMatch.ts). Il ne lit donc de la ligne PDJ que la
 * chambre et le nom : tout le reste (statut, dates, forfaits, prix…) était lu
 * pour rien. Lignes sans nom écartées ici (`matchRoom` les ignore de toute façon).
 * ------------------------------------------------------------------------ */
export const PDJ_NOMS_COLUMNS = 'room,guest_name'

export async function fetchPdjNomsJour(
  serviceDate: string,
): Promise<PdjNameRow[]> {
  const { data, error } = await supabase
    .from(PDJ_TABLE)
    .select(PDJ_NOMS_COLUMNS)
    .eq('service_date', serviceDate)
    .not('guest_name', 'is', null)
  if (error) throw error
  return (data ?? []) as PdjNameRow[]
}

/** Résumé de la fenêtre de la bande RepJour (fonction `parking_bande_fenetre`) : sommes
 * sur les jours bornés, nombre de jours calendaires, valeurs du dernier jour. */
export interface ParkingBandeFenetre {
  jours: number
  occupied: number
  arrivals: number
  departures: number
  jour: { occupied: number; arrivals: number; departures: number }
}

export async function fetchParkingBandeFenetre(
  from: string,
  to: string,
): Promise<ParkingBandeFenetre> {
  const { data, error } = await supabase.rpc('parking_bande_fenetre', {
    p_from: from,
    p_to: to,
  })
  if (error) throw error
  return data as ParkingBandeFenetre
}
