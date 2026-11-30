import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyCounts } from '#/lib/caisse/constants.ts'
import type {
  CaisseSheetInput,
  Counts,
  DbCaisseSheet,
  Shift,
} from '#/lib/caisse/types.ts'

/*
 * Figeage du service caisse contre un client SIMULÉ (la base n'est jamais
 * touchée). Le faux client enregistre chaque chaîne de requête (table, méthode,
 * arguments) et rend la réponse que le test a préparée. Focus : le mapping des
 * montants entre la base (snake_case, colonnes plates) et l'application
 * (camelCase, blocs), et les écritures de validation / réouverture.
 */

const CAISSE_TABLE_NOM = 'caisse_sheets'

const sim = vi.hoisted(() => ({
  appels: [] as Array<{
    table: string
    ops: Array<{ m: string; a: unknown[] }>
  }>,
  reponse: (_appel: {
    table: string
    ops: Array<{ m: string; a: unknown[] }>
  }) => ({ data: [], error: null }) as { data: unknown; error: unknown },
  reponseRpc: (_appel: {
    table: string
    ops: Array<{ m: string; a: unknown[] }>
  }) => ({ data: [], error: null }) as { data: unknown; error: unknown },
}))

vi.mock('#/lib/supabase.ts', () => {
  const from = (table: string) => {
    const ops: Array<{ m: string; a: unknown[] }> = []
    const q = {
      select: (...a: unknown[]) => (ops.push({ m: 'select', a }), q),
      order: (...a: unknown[]) => (ops.push({ m: 'order', a }), q),
      range: (...a: unknown[]) => (ops.push({ m: 'range', a }), q),
      limit: (...a: unknown[]) => (ops.push({ m: 'limit', a }), q),
      eq: (...a: unknown[]) => (ops.push({ m: 'eq', a }), q),
      lte: (...a: unknown[]) => (ops.push({ m: 'lte', a }), q),
      gte: (...a: unknown[]) => (ops.push({ m: 'gte', a }), q),
      or: (...a: unknown[]) => (ops.push({ m: 'or', a }), q),
      maybeSingle: (...a: unknown[]) => (ops.push({ m: 'maybeSingle', a }), q),
      single: (...a: unknown[]) => (ops.push({ m: 'single', a }), q),
      upsert: (...a: unknown[]) => (ops.push({ m: 'upsert', a }), q),
      update: (...a: unknown[]) => (ops.push({ m: 'update', a }), q),
      delete: (...a: unknown[]) => (ops.push({ m: 'delete', a }), q),
      then(resolve: (r: { data: unknown; error: unknown }) => void) {
        const appel = { table, ops }
        sim.appels.push(appel)
        resolve(sim.reponse(appel))
      },
    }
    return q
  }
  const rpc = (nom: string, args: unknown) => {
    const appel = { table: `rpc:${nom}`, ops: [{ m: 'rpc', a: [nom, args] }] }
    sim.appels.push(appel)
    return Promise.resolve(sim.reponseRpc(appel))
  }
  return { supabase: { from, rpc } }
})

const {
  fetchOldestSlot,
  fetchPreviousSheet,
  fetchRecentValidatedSlots,
  fetchSheet,
  fetchSheetsAnnee,
  fetchSheetsMois,
  fetchSheetYears,
  deleteCaution,
  reactivateCaution,
  refundCaution,
  reopenSheet,
  toDbUpsert,
  toSheet,
  updateCaution,
  upsertSheet,
  validateSheet,
} = await import('#/lib/caisse/service.ts')

/** Ligne DB complète : valeurs neutres, surchargées par `s`. */
function ligne(s: Partial<DbCaisseSheet> = {}): DbCaisseSheet {
  return {
    id: 'id-1',
    report_date: '2026-11-20',
    shift: 'soir',
    operator_initials: 'PL',
    snt_cash: 0,
    snt_cb: 0,
    snt_cvac: 0,
    snt_cbweb: 0,
    ls_cash: 0,
    ls_cb: 0,
    ls_cvac: 0,
    caisse_cash: 0,
    caisse_cb: 0,
    caisse_cvac: 0,
    caisse_adyen: 0,
    cnt_500: 0,
    cnt_200: 0,
    cnt_100: 0,
    cnt_50: 0,
    cnt_20: 0,
    cnt_10: 0,
    cnt_5: 0,
    cnt_2: 0,
    cnt_1: 0,
    cnt_050: 0,
    cnt_020: 0,
    cnt_010: 0,
    cnt_005: 0,
    cnt_002: 0,
    cnt_001: 0,
    fund_origin: 150,
    comment: '',
    status: 'draft',
    validated_at: null,
    validated_by: null,
    countersigned_by: null,
    created_by: 'u-1',
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-20T10:00:00Z',
    ...s,
  }
}

/** Saisie avec des montants tous DIFFÉRENTS, pour qu'une permutation se voie. */
function saisie(): CaisseSheetInput {
  return {
    reportDate: '2026-11-20',
    shift: 'soir',
    operatorInitials: 'PL',
    snt: { cash: 120.5, cb: 300.25, cvac: 17, cbweb: 45.2 },
    ls: { cash: 10.1, cb: 20.2, cvac: 5.3 },
    caisse: { cash: 130.6, cb: 320.45, cvac: 22.3, adyen: 44.9 },
    counts: { ...emptyCounts(), cnt_100: 1, cnt_050: 3, cnt_001: 7 },
    fundOrigin: 150,
    comment: 'RAS',
  }
}

beforeEach(() => {
  sim.appels = []
  sim.reponse = () => ({ data: [], error: null })
})

describe('toSheet (base → application)', () => {
  it('range chaque montant dans son bloc, sans les croiser', () => {
    const s = toSheet(
      ligne({
        snt_cash: 1,
        snt_cb: 2,
        snt_cvac: 3,
        snt_cbweb: 4,
        ls_cash: 5,
        ls_cb: 6,
        ls_cvac: 7,
        caisse_cash: 8,
        caisse_cb: 9,
        caisse_cvac: 10,
        caisse_adyen: 11,
      }),
    )
    expect(s.snt).toEqual({ cash: 1, cb: 2, cvac: 3, cbweb: 4 })
    expect(s.ls).toEqual({ cash: 5, cb: 6, cvac: 7 })
    expect(s.caisse).toEqual({ cash: 8, cb: 9, cvac: 10, adyen: 11 })
  })

  it('convertit les chaînes numériques et traite NULL comme 0', () => {
    const s = toSheet(
      ligne({
        snt_cash: '12.5' as unknown as number,
        snt_cb: null as unknown as number,
        caisse_adyen: undefined as unknown as number,
        fund_origin: '150' as unknown as number,
      }),
    )
    expect(s.snt.cash).toBe(12.5)
    expect(s.snt.cb).toBe(0)
    expect(s.caisse.adyen).toBe(0)
    expect(s.fundOrigin).toBe(150)
  })

  it('rassemble les coupures sous counts avec les clés cnt_*', () => {
    const s = toSheet(ligne({ cnt_500: 2, cnt_050: 4, cnt_001: 9 }))
    expect(s.counts.cnt_500).toBe(2)
    expect(s.counts.cnt_050).toBe(4)
    expect(s.counts.cnt_001).toBe(9)
    expect(s.counts.cnt_100).toBe(0)
    expect(Object.keys(s.counts)).toHaveLength(15)
  })

  it('renomme les métadonnées snake_case en camelCase', () => {
    const s = toSheet(
      ligne({
        report_date: '2026-11-21',
        operator_initials: 'AB',
        validated_at: '2026-11-21T08:00:00Z',
        validated_by: 'u-2',
        countersigned_by: 'u-3',
        created_at: 'c',
        updated_at: 'u',
      }),
    )
    expect(s.reportDate).toBe('2026-11-21')
    expect(s.operatorInitials).toBe('AB')
    expect(s.validatedAt).toBe('2026-11-21T08:00:00Z')
    expect(s.validatedBy).toBe('u-2')
    expect(s.countersignedBy).toBe('u-3')
    expect(s.createdAt).toBe('c')
    expect(s.updatedAt).toBe('u')
  })
})

describe('toDbUpsert (application → base)', () => {
  it('écrit chaque montant dans sa colonne plate, sans permutation', () => {
    const p = toDbUpsert(saisie())
    expect(p.snt_cash).toBe(120.5)
    expect(p.snt_cb).toBe(300.25)
    expect(p.snt_cvac).toBe(17)
    expect(p.snt_cbweb).toBe(45.2)
    expect(p.ls_cash).toBe(10.1)
    expect(p.ls_cb).toBe(20.2)
    expect(p.ls_cvac).toBe(5.3)
    expect(p.caisse_cash).toBe(130.6)
    expect(p.caisse_cb).toBe(320.45)
    expect(p.caisse_cvac).toBe(22.3)
    expect(p.caisse_adyen).toBe(44.9)
  })

  it('aplatit les coupures en cnt_* et met à 0 une coupure absente', () => {
    const incomplet = {
      ...saisie(),
      counts: { cnt_100: 2 } as unknown as Counts,
    }
    const p = toDbUpsert(incomplet)
    expect(p.cnt_100).toBe(2)
    expect(p.cnt_500).toBe(0)
    expect(p.cnt_001).toBe(0)
  })

  it('ne transmet ni statut, ni validation, ni auteur, ni id', () => {
    const p = toDbUpsert(saisie()) as Record<string, unknown>
    for (const k of [
      'id',
      'status',
      'validated_at',
      'validated_by',
      'countersigned_by',
      'created_by',
      'created_at',
      'updated_at',
    ]) {
      expect(p).not.toHaveProperty(k)
    }
  })

  it('porte les champs de saisie tels quels', () => {
    const p = toDbUpsert(saisie())
    expect(p.report_date).toBe('2026-11-20')
    expect(p.shift).toBe('soir')
    expect(p.operator_initials).toBe('PL')
    expect(p.fund_origin).toBe(150)
    expect(p.comment).toBe('RAS')
  })

  it('aller-retour : une saisie relue depuis la base retrouve ses montants', () => {
    const entree = saisie()
    const p = toDbUpsert(entree)
    const relue = toSheet(ligne({ ...(p as Partial<DbCaisseSheet>) }))
    expect(relue.snt).toEqual(entree.snt)
    expect(relue.ls).toEqual(entree.ls)
    expect(relue.caisse).toEqual(entree.caisse)
    expect(relue.counts).toEqual({ ...emptyCounts(), ...entree.counts })
  })
})

describe('upsertSheet', () => {
  it('upsert sur la clé métier (report_date, shift) avec le payload de toDbUpsert', async () => {
    sim.reponse = () => ({ data: ligne({ snt_cash: 1 }), error: null })
    const entree = saisie()
    const rendu = await upsertSheet(entree)
    const appel = sim.appels[0]
    expect(appel.table).toBe('caisse_sheets')
    const upsert = appel.ops.find((o) => o.m === 'upsert')
    expect(upsert?.a[0]).toEqual(toDbUpsert(entree))
    expect(upsert?.a[1]).toEqual({ onConflict: 'report_date,shift' })
    expect(rendu.snt.cash).toBe(1)
  })

  it('erreur Supabase : propagée', async () => {
    sim.reponse = () => ({ data: null, error: new Error('refus') })
    await expect(upsertSheet(saisie())).rejects.toThrow('refus')
  })
})

describe('validateSheet / reopenSheet (clôture et réouverture)', () => {
  it('clôturer : statut validated sur la seule ligne demandée', async () => {
    sim.reponse = () => ({ data: [{ id: 'id-9' }], error: null })
    await validateSheet('id-9')
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'update')?.a[0]).toEqual({
      status: 'validated',
    })
    expect(ops.find((o) => o.m === 'eq')?.a).toEqual(['id', 'id-9'])
  })

  it('rouvrir : repasse en draft et efface la signature de validation', async () => {
    sim.reponse = () => ({ data: [{ id: 'id-9' }], error: null })
    await reopenSheet('id-9')
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'update')?.a[0]).toEqual({
      status: 'draft',
      validated_at: null,
      validated_by: null,
    })
    expect(ops.find((o) => o.m === 'eq')?.a).toEqual(['id', 'id-9'])
  })

  it('erreur à la clôture comme à la réouverture : propagée', async () => {
    sim.reponse = () => ({ data: null, error: new Error('verrou') })
    await expect(validateSheet('id-9')).rejects.toThrow('verrou')
    await expect(reopenSheet('id-9')).rejects.toThrow('verrou')
  })
})

describe('fetchSheet', () => {
  it('filtre sur (date, shift) et rend null si aucune feuille', async () => {
    sim.reponse = () => ({ data: null, error: null })
    const s = await fetchSheet('2026-11-20', 'matin' as Shift)
    expect(s).toBeNull()
    const ops = sim.appels[0].ops
    expect(
      ops.find((o) => o.m === 'eq' && o.a[0] === 'report_date')?.a,
    ).toEqual(['report_date', '2026-11-20'])
    expect(ops.find((o) => o.m === 'eq' && o.a[0] === 'shift')?.a).toEqual([
      'shift',
      'matin',
    ])
  })
})

describe('fetchSheetsAnnee (pagination)', () => {
  it("lit page par page jusqu'à une page incomplète, dans l'ordre date puis shift", async () => {
    sim.reponse = (appel) => {
      const range = appel.ops.find((o) => o.m === 'range')?.a as [
        number,
        number,
      ]
      if (range[0] === 0) {
        const rows = Array.from({ length: 1000 }, (_, i) =>
          ligne({ id: `a${i}` }),
        )
        return { data: rows, error: null }
      }
      return {
        data: [ligne({ id: 'z1' }), ligne({ id: 'z2' }), ligne({ id: 'z3' })],
        error: null,
      }
    }
    const toutes = await fetchSheetsAnnee(2026)
    expect(toutes).toHaveLength(1003)
    expect(sim.appels).toHaveLength(2)
    const ranges = sim.appels.map((a) => a.ops.find((o) => o.m === 'range')?.a)
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ])
    const ordres = sim.appels[0].ops
      .filter((o) => o.m === 'order')
      .map((o) => o.a)
    expect(ordres).toEqual([
      ['report_date', { ascending: false }],
      ['shift', { ascending: true }],
    ])
  })
})

describe('fetchSheetYears (RPC caisse_annees)', () => {
  it('appelle la RPC caisse_annees et rend les années triées', async () => {
    sim.appels.length = 0
    sim.reponseRpc = () => ({
      data: [{ annee: 2025 }, { annee: 2026 }],
      error: null,
    })
    expect(await fetchSheetYears()).toEqual([2025, 2026])
    expect(sim.appels).toHaveLength(1)
    expect(sim.appels[0].table).toBe('rpc:caisse_annees')
  })

  it('ne lit plus la table : aucune requête from(caisse_sheets)', async () => {
    sim.appels.length = 0
    sim.reponseRpc = () => ({ data: [{ annee: 2026 }], error: null })
    await fetchSheetYears()
    expect(sim.appels.some((a) => a.table === CAISSE_TABLE_NOM)).toBe(false)
  })

  it('erreur de la RPC : propagée', async () => {
    sim.reponseRpc = () => ({ data: null, error: { message: 'rpc' } })
    await expect(fetchSheetYears()).rejects.toEqual({ message: 'rpc' })
  })
})

describe('fetchSheetsMois (lecture bornée au mois)', () => {
  it('lit les feuilles validées du mois seul, bornes incluses (fin de mois exacte)', async () => {
    sim.appels.length = 0
    sim.reponse = () => ({ data: [], error: null })
    await fetchSheetsMois(2026, 2)
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'gte')?.a).toEqual([
      'report_date',
      '2026-02-01',
    ])
    expect(ops.find((o) => o.m === 'lte')?.a).toEqual([
      'report_date',
      '2026-02-28',
    ])
    expect(ops.find((o) => o.m === 'eq')?.a).toEqual(['status', 'validated'])
  })

  it('un mois de 31 jours finit le 31 (et décembre ne déborde pas)', async () => {
    sim.appels.length = 0
    sim.reponse = () => ({ data: [], error: null })
    await fetchSheetsMois(2026, 12)
    expect(sim.appels[0].ops.find((o) => o.m === 'lte')?.a).toEqual([
      'report_date',
      '2026-12-31',
    ])
  })

  it("fetchSheetsAnnee reste sur l'année entière", async () => {
    sim.appels.length = 0
    sim.reponse = () => ({ data: [], error: null })
    await fetchSheetsAnnee(2026)
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'gte')?.a).toEqual([
      'report_date',
      '2026-01-01',
    ])
    expect(ops.find((o) => o.m === 'lte')?.a).toEqual([
      'report_date',
      '2026-12-31',
    ])
  })
})

describe('fetchPreviousSheet (report de fond)', () => {
  const fond = { cnt_100: 1, cnt_50: 1 }

  it('rend la feuille comptée la plus proche AVANT (date, shift), en sautant les shifts vides', async () => {
    sim.reponse = () => ({
      data: [
        ligne({ id: 'nuit-vide', report_date: '2026-11-20', shift: 'nuit' }), // égal : exclu
        ligne({ id: 'soir-vide', report_date: '2026-11-20', shift: 'soir' }), // sans fond : sauté
        ligne({
          id: 'matin-compte',
          report_date: '2026-11-20',
          shift: 'matin',
          ...fond,
        }),
        ligne({
          id: 'veille',
          report_date: '2026-11-19',
          shift: 'nuit',
          ...fond,
        }),
      ],
      error: null,
    })
    const s = await fetchPreviousSheet('2026-11-20', 'nuit' as Shift)
    expect(s?.id).toBe('matin-compte')
  })

  it('rend null si aucune feuille comptée ne précède', async () => {
    sim.reponse = () => ({
      data: [ligne({ report_date: '2026-11-20', shift: 'soir', ...fond })],
      error: null,
    })
    expect(await fetchPreviousSheet('2026-11-20', 'matin' as Shift)).toBeNull()
  })

  it("demande les feuilles jusqu'à la date, les plus récentes d'abord, dans une limite de 12", async () => {
    await fetchPreviousSheet('2026-11-20', 'soir' as Shift)
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'lte')?.a).toEqual([
      'report_date',
      '2026-11-20',
    ])
    expect(ops.find((o) => o.m === 'order')?.a).toEqual([
      'report_date',
      { ascending: false },
    ])
    expect(ops.find((o) => o.m === 'limit')?.a).toEqual([12])
  })
})

describe('fetchRecentValidatedSlots et fetchOldestSlot', () => {
  it('fetchRecentValidatedSlots : seulement les feuilles validées, 6 au plus', async () => {
    sim.reponse = () => ({
      data: [{ report_date: '2026-11-20', shift: 'soir' }],
      error: null,
    })
    const slots = await fetchRecentValidatedSlots()
    expect(slots).toEqual([{ date: '2026-11-20', shift: 'soir' }])
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'eq')?.a).toEqual(['status', 'validated'])
    expect(ops.find((o) => o.m === 'limit')?.a).toEqual([6])
  })

  it('fetchOldestSlot : le plus ancien par (date, shift), null sans feuille', async () => {
    sim.reponse = () => ({
      data: [
        { report_date: '2026-11-20', shift: 'nuit' },
        { report_date: '2026-11-20', shift: 'matin' },
        { report_date: '2026-11-20', shift: 'soir' },
      ],
      error: null,
    })
    expect(await fetchOldestSlot()).toEqual({
      date: '2026-11-20',
      shift: 'matin',
    })

    sim.reponse = () => ({ data: [], error: null })
    expect(await fetchOldestSlot()).toBeNull()
  })
})

/* Écritures qui doivent signaler un refus RLS (UPDATE sans erreur, 0 ligne) :
 * lever une erreur quand rien n'a été modifié, rien lever quand 1 ligne l'est. */
describe('écritures avec contrôle du nombre de lignes modifiées', () => {
  const MESSAGE = "Action refusée : la modification n'a pas été enregistrée"

  const cas: Array<{ nom: string; appel: () => Promise<unknown> }> = [
    { nom: 'validateSheet', appel: () => validateSheet('id-9') },
    { nom: 'reopenSheet', appel: () => reopenSheet('id-9') },
    {
      nom: 'updateCaution',
      appel: () =>
        updateCaution('id-9', { room: 12, amount: 50, comment: 'x' }),
    },
    {
      nom: 'refundCaution',
      appel: () => refundCaution('id-9', '2026-11-20'),
    },
    { nom: 'reactivateCaution', appel: () => reactivateCaution('id-9') },
  ]
  // deleteCaution : même contrôle, mais une suppression n'a pas d'update.
  it('deleteCaution : 0 ligne supprimée (refus RLS) lève une erreur explicite', async () => {
    sim.reponse = () => ({ data: [], error: null })
    await expect(deleteCaution('id-9')).rejects.toThrow("Rien n'a été supprimé")
  })

  it('deleteCaution : 1 ligne supprimée réussit, avec la clause select(id)', async () => {
    sim.appels.length = 0
    sim.reponse = () => ({ data: [{ id: 'id-9' }], error: null })
    await deleteCaution('id-9')
    const ops = sim.appels[0].ops
    expect(ops.find((o) => o.m === 'delete')).toBeDefined()
    expect(ops.find((o) => o.m === 'select')?.a).toEqual(['id'])
    expect(ops.find((o) => o.m === 'eq')?.a).toEqual(['id', 'id-9'])
  })

  it('deleteCaution : erreur Supabase propagée', async () => {
    sim.reponse = () => ({ data: null, error: { message: 'boom' } })
    await expect(deleteCaution('id-9')).rejects.toEqual({ message: 'boom' })
  })

  for (const { nom, appel } of cas) {
    it(`${nom} : 0 ligne modifiée (refus RLS) lève une erreur explicite`, async () => {
      sim.reponse = () => ({ data: [], error: null })
      await expect(appel()).rejects.toThrow(MESSAGE)
    })

    it(`${nom} : 1 ligne modifiée réussit et demande la ligne en retour`, async () => {
      sim.appels.length = 0
      sim.reponse = () => ({ data: [{ id: 'id-9' }], error: null })
      await appel()
      const ops = sim.appels[0].ops
      expect(ops.find((o) => o.m === 'update')).toBeDefined()
      expect(String(ops.find((o) => o.m === 'select')?.a?.[0])).toContain('id')
    })
  }
})

describe('colonnes lues de caisse_sheets', () => {
  it('couvre chaque dénomination et ne demande que des colonnes connues', async () => {
    const { DENOMINATIONS } = await import('#/lib/caisse/constants.ts')
    const { SHEET_COLUMNS, ANALYTIQUE_COLUMNS } =
      await import('#/lib/caisse/service.ts')
    for (const d of DENOMINATIONS) {
      expect(SHEET_COLUMNS.split(', ')).toContain(d.key)
      expect(ANALYTIQUE_COLUMNS.split(', ')).toContain(d.key)
    }
    expect(SHEET_COLUMNS).not.toContain('*')
    expect(ANALYTIQUE_COLUMNS).not.toContain('comment')
  })
})
