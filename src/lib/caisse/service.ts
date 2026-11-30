import { supabase } from '#/lib/supabase.ts'
import { hasCountedFund } from '#/lib/caisse/calc.ts'
import { DENOMINATIONS } from '#/lib/caisse/constants.ts'
import { slotKey } from '#/lib/caisse/periode.ts'
import type {
  CaisseSheet,
  CaisseSheetInput,
  Caution,
  Counts,
  DbCaisseSheet,
  DbCaution,
  Shift,
} from '#/lib/caisse/types.ts'

/*
 * Service d'accès Supabase pour les feuilles de caisse (table `caisse_sheets`).
 *
 * Lecture ouverte à tous les authentifiés ; écriture (création, saisie,
 * validation) réservée aux rôles super_utilisateur / admin, avec verrou temporel
 * sur les feuilles validées (RLS, voir supabase/caisse_sheets.sql). Convention
 * d'erreur : `{ data, error }` → `if (error) throw error`, l'appelant `.catch()`.
 */

export const CAISSE_TABLE = 'caisse_sheets'

/** Colonnes LUES de `caisse_sheets` : toutes celles que `toSheet` rend (plus
 * jamais `select *`, qui ramènerait aussi toute colonne ajoutée plus tard). */
// Chaînes LITTÉRALES (et non concaténées) : postgrest-js ne type la réponse
// qu'à partir d'un littéral. Les coupures lues doivent coïncider avec
// DENOMINATIONS : figé par `service.test.ts` (« colonnes = dénominations »).
export const SHEET_COLUMNS =
  'id, report_date, shift, operator_initials, snt_cash, snt_cb, snt_cvac, snt_cbweb, ls_cash, ls_cb, ls_cvac, caisse_cash, caisse_cb, caisse_cvac, caisse_adyen, cnt_500, cnt_200, cnt_100, cnt_50, cnt_20, cnt_10, cnt_5, cnt_2, cnt_1, cnt_050, cnt_020, cnt_010, cnt_005, cnt_002, cnt_001, fund_origin, comment, status, validated_at, validated_by, countersigned_by, created_by, created_at, updated_at'

/** Colonnes de l'ANALYTIQUE : seulement ce que `aggregateCaisse*` et
 * `computeEcarts` / `fundTotal` lisent (montants, comptage, statut, date). */
export const ANALYTIQUE_COLUMNS =
  'report_date, shift, status, snt_cash, snt_cb, snt_cvac, snt_cbweb, ls_cash, ls_cb, ls_cvac, caisse_cash, caisse_cb, caisse_cvac, caisse_adyen, cnt_500, cnt_200, cnt_100, cnt_50, cnt_20, cnt_10, cnt_5, cnt_2, cnt_1, cnt_050, cnt_020, cnt_010, cnt_005, cnt_002, cnt_001'

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0))

/** DB (snake_case, colonnes plates) → modèle app (camelCase, blocs). */
export function toSheet(r: DbCaisseSheet): CaisseSheet {
  const counts = DENOMINATIONS.reduce(
    (acc, d) => ({ ...acc, [d.key]: num(r[d.key]) }),
    {} as Counts,
  )
  return {
    id: r.id,
    reportDate: r.report_date,
    shift: r.shift,
    operatorInitials: r.operator_initials,
    snt: {
      cash: num(r.snt_cash),
      cb: num(r.snt_cb),
      cvac: num(r.snt_cvac),
      cbweb: num(r.snt_cbweb),
    },
    ls: {
      cash: num(r.ls_cash),
      cb: num(r.ls_cb),
      cvac: num(r.ls_cvac),
    },
    caisse: {
      cash: num(r.caisse_cash),
      cb: num(r.caisse_cb),
      cvac: num(r.caisse_cvac),
      adyen: num(r.caisse_adyen),
    },
    counts,
    fundOrigin: num(r.fund_origin),
    comment: r.comment,
    status: r.status,
    validatedAt: r.validated_at,
    validatedBy: r.validated_by,
    countersignedBy: r.countersigned_by,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Modèle app (saisie) → payload d'upsert DB. N'inclut PAS les colonnes de
 * validation ni `created_by` (posé par `default auth.uid()` en base). */
export function toDbUpsert(s: CaisseSheetInput): Partial<DbCaisseSheet> {
  const counts = DENOMINATIONS.reduce(
    (acc, d) => ({ ...acc, [d.key]: s.counts[d.key] ?? 0 }),
    {} as Record<string, number>,
  )
  return {
    report_date: s.reportDate,
    shift: s.shift,
    operator_initials: s.operatorInitials,
    snt_cash: s.snt.cash,
    snt_cb: s.snt.cb,
    snt_cvac: s.snt.cvac,
    snt_cbweb: s.snt.cbweb,
    ls_cash: s.ls.cash,
    ls_cb: s.ls.cb,
    ls_cvac: s.ls.cvac,
    caisse_cash: s.caisse.cash,
    caisse_cb: s.caisse.cb,
    caisse_cvac: s.caisse.cvac,
    caisse_adyen: s.caisse.adyen,
    ...counts,
    fund_origin: s.fundOrigin,
    comment: s.comment,
  }
}

/** Feuilles CLÔTURÉES d'UNE année civile (analytique), colonnes légères.
 *
 * Plage de dates sur `report_date` : l'analytique n'agrège que `year`, donc
 * lire toute la table (toutes années) était du poids inutile. PAGINÉ (jusqu'à 3
 * feuilles/jour, plafond de 1000 lignes de l'API) ; tri stable date + shift.
 * Le filtre `status = validated` reproduit celui des agrégats : une feuille
 * brouillon n'y compte jamais, donc inutile de la transférer. */
export async function fetchSheetsAnnee(year: number): Promise<CaisseSheet[]> {
  return fetchSheetsClotureesEntre(`${year}-01-01`, `${year}-12-31`)
}

/** Feuilles CLÔTURÉES d'UN mois (analytique mensuelle) : même lecture que
 * l'année, bornée au mois. Le mois a 31 jours au plus, donc au plus 3 feuilles
 * par jour : une seule page suffit en pratique, la boucle reste par sûreté. */
export async function fetchSheetsMois(
  year: number,
  month: number,
): Promise<CaisseSheet[]> {
  const mm = String(month).padStart(2, '0')
  const dernier = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return fetchSheetsClotureesEntre(
    `${year}-${mm}-01`,
    `${year}-${mm}-${String(dernier).padStart(2, '0')}`,
  )
}

/** Lecture commune : feuilles validées, bornes de date incluses, paginée. */
async function fetchSheetsClotureesEntre(
  from: string,
  to: string,
): Promise<CaisseSheet[]> {
  const PAGE = 1000
  const all: DbCaisseSheet[] = []
  let offset = 0
  for (;;) {
    const { data, error } = await supabase
      .from(CAISSE_TABLE)
      .select(ANALYTIQUE_COLUMNS)
      .eq('status', 'validated')
      .gte('report_date', from)
      .lte('report_date', to)
      .order('report_date', { ascending: false })
      .order('shift', { ascending: true })
      .range(offset, offset + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as DbCaisseSheet[]
    all.push(...rows)
    if (rows.length < PAGE) break
    offset += rows.length
  }
  return all.map(toSheet)
}

/** Années qui ont au moins une feuille (pour la navigation annuelle).
 * Lue par la RPC `caisse_annees` (migration 20261130210000) : la base renvoie
 * une ligne par année, aucune date ni montant ne transite. */
export async function fetchSheetYears(): Promise<number[]> {
  const { data, error } = await supabase.rpc('caisse_annees')
  if (error) throw error
  const annees = (data ?? []) as Array<{ annee: number }>
  return annees
    .map((r) => Number(r.annee))
    .filter((y) => Number.isFinite(y))
    .sort((a, b) => a - b)
}

/** Feuille d'un couple (date, shift), ou null si aucune. */
export async function fetchSheet(
  date: string,
  shift: Shift,
): Promise<CaisseSheet | null> {
  const { data, error } = await supabase
    .from(CAISSE_TABLE)
    .select(SHEET_COLUMNS)
    .eq('report_date', date)
    .eq('shift', shift)
    .maybeSingle()
  if (error) throw error
  return data ? toSheet(data as DbCaisseSheet) : null
}

/**
 * Feuille RÉELLE (fond compté) la plus proche AVANT (date, shift), ou null.
 * Sert à reporter le fond de caisse (comptage des coupures) sur la feuille
 * suivante — le float physique est le même d'un shift à l'autre.
 *
 * On SAUTE les shifts sans fond compté (nuit non faite, brouillon vide) : ils ne
 * représentent aucun rapport, donc ne doivent pas exporter un fond vide. On
 * remonte alors au dernier shift réellement compté (une nuit oubliée → le fond
 * du soir se reporte directement sur le matin).
 */
export async function fetchPreviousSheet(
  date: string,
  shift: Shift,
): Promise<CaisseSheet | null> {
  const { data, error } = await supabase
    .from(CAISSE_TABLE)
    .select(SHEET_COLUMNS)
    .lte('report_date', date)
    .order('report_date', { ascending: false })
    .limit(12)
  if (error) throw error
  const cur = slotKey(date, shift)
  let best: CaisseSheet | null = null
  let bestKey = ''
  for (const row of data as DbCaisseSheet[]) {
    const s = toSheet(row)
    if (!hasCountedFund(s)) continue // shift sans rapport : pas une source
    const k = slotKey(s.reportDate, s.shift)
    if (k < cur && k > bestKey) {
      best = s
      bestKey = k
    }
  }
  return best
}

/** Slots (date, shift) VALIDÉS les plus récents. Sert à choisir le shift à
 * afficher au chargement : on saute ceux déjà clôturés (cf. resolveDisplaySlot).
 * Limité aux derniers : seuls le shift courant et son voisinage comptent. */
export async function fetchRecentValidatedSlots(): Promise<
  Array<{ date: string; shift: Shift }>
> {
  const { data, error } = await supabase
    .from(CAISSE_TABLE)
    .select('report_date, shift')
    .eq('status', 'validated')
    .order('report_date', { ascending: false })
    .limit(6)
  if (error) throw error
  return (data ?? []).map((r) => ({
    date: (r as { report_date: string }).report_date,
    shift: (r as { shift: Shift }).shift,
  }))
}

/** Slot (date, shift) le plus ancien enregistré, ou null si aucune feuille.
 * Sert à borner la navigation vers le passé (on ne remonte pas plus loin). */
export async function fetchOldestSlot(): Promise<{
  date: string
  shift: Shift
} | null> {
  const { data, error } = await supabase
    .from(CAISSE_TABLE)
    .select('report_date, shift')
    .order('report_date', { ascending: true })
    .limit(3) // au plus 3 shifts pour le jour le plus ancien
  if (error) throw error
  const rows = (data ?? []) as Array<{ report_date: string; shift: Shift }>
  if (!rows.length) return null
  let best = { date: rows[0].report_date, shift: rows[0].shift }
  for (const r of rows) {
    if (slotKey(r.report_date, r.shift) < slotKey(best.date, best.shift)) {
      best = { date: r.report_date, shift: r.shift }
    }
  }
  return best
}

/**
 * Enregistre un brouillon (upsert idempotent sur la clé métier (date, shift)) et
 * renvoie la ligne persistée (avec id / horodatage / statut) — utile pour mettre
 * le cache à jour sans refetch.
 */
export async function upsertSheet(
  input: CaisseSheetInput,
): Promise<CaisseSheet> {
  const { data, error } = await supabase
    .from(CAISSE_TABLE)
    .upsert(toDbUpsert(input), { onConflict: 'report_date,shift' })
    .select(SHEET_COLUMNS)
    .single()
  if (error) throw error
  return toSheet(data as DbCaisseSheet)
}

/** Message d'un UPDATE refusé sans erreur (RLS : droits ou fenêtre de date). */
export const RIEN_ENREGISTRE =
  "Action refusée : la modification n'a pas été enregistrée. Vérifiez vos droits ou la date."

/** Validation : passe la feuille en `validated`. `validated_at` et `validated_by`
 * sont posés CÔTÉ SERVEUR par le trigger `caisse_stamp` (jamais par le client) —
 * c'est ce qui rend le verrou 24 h infalsifiable et la signature fiable. */
export async function validateSheet(id: string): Promise<CaisseSheet> {
  const { data, error } = await supabase
    .from(CAISSE_TABLE)
    .update({ status: 'validated' })
    .eq('id', id)
    .select(SHEET_COLUMNS)
  if (error) throw error
  if (!data?.length) throw new Error(RIEN_ENREGISTRE)
  return toSheet(data[0] as unknown as DbCaisseSheet)
}

/** Déverrouillage : remet la feuille en brouillon. En écriture, la RLS ne laisse
 * passer cet UPDATE que dans la fenêtre J-1 (aujourd'hui et la veille) ; hors fenêtre, seule la gestion peut
 * (voir lib/caisse/editability.ts et la policy caisse). */
export async function reopenSheet(id: string): Promise<CaisseSheet> {
  const { data, error } = await supabase
    .from(CAISSE_TABLE)
    .update({ status: 'draft', validated_at: null, validated_by: null })
    .eq('id', id)
    .select(SHEET_COLUMNS)
  if (error) throw error
  if (!data?.length) throw new Error(RIEN_ENREGISTRE)
  return toSheet(data[0] as unknown as DbCaisseSheet)
}

/* --------------------------------------------------------------------------
 * Cautions clients (table `caisse_cautions`) — voir lib/caisse/cautions.ts pour
 * le calcul du fond effectif, et plan/caisse-cautions/00-INDEX.md pour les
 * décisions métier (D1-D8).
 * ------------------------------------------------------------------------ */

export const CAISSE_CAUTIONS_TABLE = 'caisse_cautions'

function toCaution(r: DbCaution): Caution {
  return {
    id: r.id,
    room: r.room,
    amount: num(r.amount),
    comment: r.comment,
    takenDate: r.taken_date,
    status: r.status,
    refundedDate: r.refunded_date,
    createdBy: r.created_by,
    createdAt: r.created_at,
  }
}

/** TOUTES les cautions (actives ET remboursées) — nécessaire pour recalculer
 * correctement le fond effectif d'une date PASSÉE (une caution remboursée
 * depuis comptait quand même à l'époque, cf. décision D4). Table de petite
 * taille : pas de pagination.
 *
 * ⚠ Le `.limit()` est un garde-fou, pas une optimisation (audit du 2026-09-20).
 * « Table de petite taille » est vrai aujourd'hui et le restera des années,
 * mais sans plafond explicite PostgREST tronquerait SILENCIEUSEMENT à 1 000
 * lignes le jour venu — et le fond de caisse d'une date passée se recalculerait
 * faux, sans erreur. Si ce plafond est un jour atteint, la réponse est de
 * borner la lecture à la période consultée, pas de le relever. */
const CAUTIONS_MAX = 5_000

/** Cautions qui PEUVENT compter pour une date de la période [from, to] (ou la
 * montrer) : prises au plus tard le dernier jour (`taken_date <= to`) et, si
 * elles sont remboursées, pas avant le premier (`refunded_date >= from`). Ce
 * filtre est un SURENSEMBLE exact de ce que lisent `isCautionActiveOn` (borne
 * exclusive, lib/caisse/cautions.ts) et l'affichage : tout jour de la période a
 * le même fond effectif qu'avec la table entière. Période d'un jour : from = to. */
export async function fetchCautionsPeriode(
  from: string,
  to: string,
): Promise<Caution[]> {
  const { data, error } = await supabase
    .from(CAISSE_CAUTIONS_TABLE)
    .select(
      'id, room, amount, comment, taken_date, status, refunded_date, created_by, created_at',
    )
    .lte('taken_date', to)
    .or(`status.eq.active,refunded_date.gte.${from}`)
    .order('taken_date', { ascending: false })
    .limit(CAUTIONS_MAX)
  if (error) throw error
  return ((data ?? []) as DbCaution[]).map(toCaution)
}

/** Prend une nouvelle caution (chambre + montant + commentaire libre). */
export async function createCaution(input: {
  room: number
  amount: number
  comment: string
  takenDate: string
}): Promise<void> {
  const { error } = await supabase.from(CAISSE_CAUTIONS_TABLE).insert({
    room: input.room,
    amount: input.amount,
    comment: input.comment,
    taken_date: input.takenDate,
  })
  if (error) throw error
}

/** Corrige chambre/montant/commentaire d'une caution existante (erreur de
 * saisie) — ne touche jamais `status`/`refunded_*` (cf. `refundCaution`). */
export async function updateCaution(
  id: string,
  input: { room: number; amount: number; comment: string },
): Promise<void> {
  const { data, error } = await supabase
    .from(CAISSE_CAUTIONS_TABLE)
    .update({
      room: input.room,
      amount: input.amount,
      comment: input.comment,
    })
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error(RIEN_ENREGISTRE)
}

/** Rembourse une caution : `refunded_by`/`refunded_at` sont posés SERVEUR par le
 * trigger `caisse_cautions_stamp` (jamais par le client). Cesse de compter dans
 * le fond effectif IMMÉDIATEMENT (borne exclusive sur `refundedDate`, D3). */
export async function refundCaution(
  id: string,
  refundedDate: string,
): Promise<void> {
  const { data, error } = await supabase
    .from(CAISSE_CAUTIONS_TABLE)
    .update({ status: 'refunded', refunded_date: refundedDate })
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error(RIEN_ENREGISTRE)
}

/** Annule un remboursement saisi par erreur : repasse la caution en `active`.
 * `refunded_by`/`refunded_at` sont effacés SERVEUR par le trigger (transition
 * 'refunded' -> 'active'). Réservé au jour même du remboursement dans l'UI
 * (voir CaisseBoard.tsx) — permet de revoir/corriger ce qui a été fait dans la
 * journée sans passer par un rétablissement manuel. */
export async function reactivateCaution(id: string): Promise<void> {
  const { data, error } = await supabase
    .from(CAISSE_CAUTIONS_TABLE)
    .update({ status: 'active', refunded_date: null })
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error(RIEN_ENREGISTRE)
}

/** Suppression physique (correction d'une erreur de saisie) — réservée à la
 * gestion, ou à l'écriture LE JOUR MÊME de la prise (RLS, voir
 * supabase/caisse_cautions_delete_ecriture_same_day.sql) — jamais le chemin
 * normal de fin de vie d'une caution (cf. « Rembourser »). */
export async function deleteCaution(id: string): Promise<void> {
  // Une suppression refusée par la RLS ne lève PAS d'erreur (0 ligne) : on
  // demande la ligne supprimée et on échoue si rien n'est parti, comme
  // deleteYearBudget (lib/repjour/services/daily.ts).
  const { data, error } = await supabase
    .from(CAISSE_CAUTIONS_TABLE)
    .delete()
    .eq('id', id)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error(RIEN_SUPPRIME_CAUTION)
}

/** Message d'une suppression de caution refusée sans erreur (RLS). */
export const RIEN_SUPPRIME_CAUTION =
  "Rien n'a été supprimé : droit insuffisant ou caution déjà retirée."
