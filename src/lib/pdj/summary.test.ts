import { describe, expect, it } from 'vitest'

import type { PdjDayRow } from '#/lib/pdj/service.ts'
import { pdjDaySummary } from '#/lib/pdj/summary.ts'

/*
 * Synthèse PDJ d'un jour (bande du rapport journalier). Réutilise computePdjCA
 * (déjà couvert par breakdown.test) : ici on vérifie l'AGRÉGATION (volumes,
 * captage, branchement des extras, des externes et des inclus manuels).
 *
 * `PRIX` = prix unitaires TTC du jour. Ceux d'aujourd'hui, lus dans la
 * facturation du PMS : PDJ 19,00 € (17,27 € HT), PDJBB et PDJGROUP10 10,00 €
 * (9,09 € HT). Ils ne sont écrits nulle part en dur dans l'application — ils
 * peuvent changer d'un jour à l'autre, et le calcul les relit à chaque fois.
 */

const TARIFS = new Map([
  ['PDJ', 19],
  ['PDJBB', 10],
  ['PDJGROUP10', 10],
])

/** Fabrique une ligne In-House minimale (seuls les champs du calcul comptent). */
function row(partial: Partial<PdjDayRow>): PdjDayRow {
  return {
    service_date: '2026-08-10',
    room: 101,
    guest_name: null,
    status: 'CHECKED IN',
    vip: false,
    adults: 2,
    children: 0,
    guests: 2,
    no_of_nights: null,
    room_type: null,
    rate_plan: null,
    channel: null,
    company: null,
    guarantee: null,
    payment_type: null,
    addons: 'PDJ INCL',
    adr: null,
    arrival_date: null,
    departure_date: null,
    stay_count: 1,
    breakfasts_included: 2,
    source_file: 'test',
    manual_kind: null,
    id: 'id-101',
    breakfasts_served: 2,
    served: true,
    breakfasts_offert: 0,
    ...partial,
  }
}

describe('pdjDaySummary', () => {
  it('agrège volumes, captage et montants HT', () => {
    const rows: PdjDayRow[] = [
      row({
        room: 101,
        guests: 2,
        breakfasts_included: 2,
        breakfasts_served: 2,
      }),
      row({
        room: 102,
        guests: 3,
        breakfasts_included: 2,
        breakfasts_served: 3,
      }),
    ]
    const s = pdjDaySummary(rows, TARIFS)

    expect(s.rooms).toBe(2)
    expect(s.guests).toBe(5) // 2 + 3
    expect(s.included).toBe(4) // 2 + 2
    expect(s.extrasCount).toBe(1) // chambre 102 : 3 servis − 2 inclus
    expect(s.hasAddon).toBe(true)
    // includedHT = 4 inclus × round2(19/1,10) = 4 × 17,27
    expect(s.includedHT).toBeCloseTo(69.08, 2)
    // extrasHT = round2(1 × 19 / 1,10)
    expect(s.extrasHT).toBeCloseTo(17.27, 2)
    // captage = (4 inclus + 1 extra) / 5 clients = 100 %
    expect(s.captage).toBeCloseTo(100, 5)
  })

  it('sans clients → captage null ; sans addon → hasAddon false', () => {
    const s = pdjDaySummary([], new Map())
    expect(s.rooms).toBe(0)
    expect(s.captage).toBeNull()
    expect(s.hasAddon).toBe(false)
    expect(s.totalHT).toBe(0)
  })

  it('inclus manuel (day-use) : valorisé au tarif, ajouté au HT inclus', () => {
    const rows: PdjDayRow[] = [
      row({
        room: 200,
        guests: 0,
        breakfasts_included: 1,
        breakfasts_served: 1,
        manual_kind: 'inclus',
        addons: null,
      }),
    ]
    const s = pdjDaySummary(rows, TARIFS)
    // inclus manuel valorisé au tarif détecté : 1 × round2(19 / 1,10)
    expect(s.includedHT).toBeCloseTo(17.27, 2)
  })

  it('compte les externes en extras, au prix fort du jour', () => {
    // Un client non logé venu manger : aucune chambre, aucun inclus — mais un
    // couvert vendu au tarif plein (19 € → 17,27 HT), comme sur la page PDJ.
    const s = pdjDaySummary([], TARIFS, 2)
    expect(s.extrasCount).toBe(2)
    expect(s.extrasHT).toBeCloseTo(34.54, 2)
    expect(s.totalHT).toBeCloseTo(34.54, 2)
  })

  it('les inclus valent la recette facturée quand le PMS l a transmise', () => {
    // 16 inclus facturés 296 € TTC (remise du 2026-09-12) : 269,09 HT, et non
    // 16 × 17,27 = 276,32 comme le donnerait le prix de référence.
    const rows: PdjDayRow[] = [
      row({
        room: 101,
        guests: 16,
        breakfasts_included: 16,
        breakfasts_served: 16,
      }),
    ]
    const s = pdjDaySummary(rows, TARIFS, 0, 296)
    expect(s.includedHT).toBe(269.09)
    expect(s.totalHT).toBe(269.09)
  })

  it('sans recette transmise, reconstitue au prix de référence', () => {
    const rows: PdjDayRow[] = [
      row({
        room: 101,
        guests: 16,
        breakfasts_included: 16,
        breakfasts_served: 16,
      }),
    ]
    expect(pdjDaySummary(rows, TARIFS, 0, null).includedHT).toBeCloseTo(
      276.32,
      2,
    )
  })
})

describe('bande RepJour : lignes réduites donnent la même synthèse', () => {
  it('lignes complètes ou réduites aux colonnes du calcul : résultat identique', () => {
    const rows = [
      row({ room: 101 }),
      row({ room: 102, breakfasts_served: 3, breakfasts_offert: 1 }),
      row({
        room: 103,
        rate_plan: 'TARIF STAFF – 1 PDJ',
        breakfasts_included: 0,
        breakfasts_served: 1,
      }),
      row({
        room: 104,
        addons: null,
        manual_kind: 'inclus',
        breakfasts_included: 1,
        breakfasts_served: 1,
        guests: 1,
      }),
      row({ room: 105, addons: 'PDJBB', breakfasts_served: 0, guests: 1 }),
      row({
        room: 106,
        manual_kind: 'offert',
        addons: 'PDJ',
        breakfasts_included: 0,
        breakfasts_served: 2,
      }),
    ]
    // Projection sur les SEULES colonnes lues par pdjDaySummary → computePdjCA.
    const reduites = rows.map((r) => ({
      guests: r.guests,
      addons: r.addons,
      rate_plan: r.rate_plan,
      manual_kind: r.manual_kind,
      breakfasts_included: r.breakfasts_included,
      breakfasts_served: r.breakfasts_served,
      breakfasts_offert: r.breakfasts_offert,
    }))
    for (const billed of [null, 296]) {
      for (const externes of [0, 2]) {
        expect(pdjDaySummary(reduites, TARIFS, externes, billed)).toEqual(
          pdjDaySummary(rows, TARIFS, externes, billed),
        )
      }
    }
  })
})
