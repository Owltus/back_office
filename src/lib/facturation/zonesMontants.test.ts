import { describe, expect, it } from 'vitest'

import {
  basculerZone,
  cleZone,
  couleurImputation,
  imputationActive,
  surlignagesDe,
  zonesMontants,
} from '#/lib/facturation/zonesMontants.ts'
import type { Fragment } from '#/lib/facturation/zonesMontants.ts'

const f = (texte: string, x: number, y = 100, h = 10): Fragment => ({
  texte,
  x,
  y,
  w: texte.length * 5,
  h,
})

const valeurs = (fr: Fragment[]) => zonesMontants(fr).map((z) => z.valeur)

describe('zonesMontants', () => {
  it('trouve un montant dans un morceau de texte, avec sa boîte', () => {
    // « Total HT 142,50 EUR » : 19 caractères, le montant commence au 10e.
    const [z] = zonesMontants([f('Total HT 142,50 EUR', 0)])
    expect(z.valeur).toBe(142.5)
    expect(z.texte).toBe('142,50')
    expect(z.x).toBeCloseTo(45)
    expect(z.w).toBeCloseTo(30)
    expect([z.y, z.h]).toEqual([100, 10])
  })
  it('recolle un montant coupé en deux mots proches (OCR)', () => {
    const z = zonesMontants([f('1', 0), f('234,56', 8)])
    expect(z.map((m) => m.valeur)).toEqual([1234.56])
    expect(z[0].x).toBe(0)
    expect(z[0].w).toBeCloseTo(38)
  })
  it('ne recolle jamais deux colonnes éloignées (quantité puis prix)', () => {
    expect(valeurs([f('3', 0), f('125,00', 60)])).toEqual([125])
  })
  it('range les fragments par ligne, même dans le désordre', () => {
    const fr = [f('20,00', 0, 200), f('10,00', 0, 100), f('30,00', 50, 100)]
    expect(valeurs(fr)).toEqual([10, 30, 20])
  })
  it('lit les écritures françaises et anglaises', () => {
    expect(
      valeurs([
        f('1.234,56', 0, 0),
        f('1,234.56', 0, 20),
        f('1\u00A0234,56 €', 0, 40),
        f('-12,30', 0, 60),
      ]),
    ).toEqual([1234.56, 1234.56, 1234.56, -12.3])
  })
  it('ignore dates, quantités, numéros et pourcentages sans deux décimales', () => {
    expect(
      valeurs([
        f('Date 01/12/2026', 0, 0),
        f('12.12.26', 0, 20),
        f('Qté 3', 0, 40),
        f('Facture 5521', 0, 60),
        f('TVA 20 %', 0, 80),
        f('1,2345', 0, 100),
      ]),
    ).toEqual([])
  })
  it('écarte les fragments vides ou sans taille', () => {
    expect(
      zonesMontants([{ texte: '12,00', x: 0, y: 0, w: 0, h: 10 }, f(' ', 0)]),
    ).toEqual([])
  })
})

// Désignation de chaque montant (étape 2, D7). Ligne de 9 pt comme une facture.
const g = (
  texte: string,
  x: number,
  y: number,
  extra: Partial<Fragment> = {},
) => ({
  texte,
  x,
  y,
  w: texte.length * 4.5,
  h: 9,
  ...extra,
})
const designations = (fr: Fragment[]) =>
  zonesMontants(fr).map((z) => ({
    valeur: z.valeur,
    texte: z.designation?.texte,
    claire: z.designation?.claire,
    raison: z.designation?.raison,
  }))
/** Ligne de tableau : désignation | qté | PU | total. */
const ligneTableau = (
  designation: string,
  y: number,
  q: string,
  pu: string,
  t: string,
) => [g(designation, 40, y), g(q, 300, y), g(pu, 360, y), g(t, 440, y)]

describe('désignation d’un montant', () => {
  it('mots à gauche du total ; quantité × PU = total : seul le total la porte', () => {
    const d = designations(
      ligneTableau('Lot bravolin castiron', 100, '3', '12,50', '37,50'),
    )
    expect(d).toEqual([
      {
        valeur: 12.5,
        texte: 'Lot bravolin castiron',
        claire: false,
        raison: 'un autre montant est à sa droite',
      },
      {
        valeur: 37.5,
        texte: 'Lot bravolin castiron',
        claire: true,
        raison: undefined,
      },
    ])
    const [, z] = zonesMontants(
      ligneTableau('Lot bravolin castiron', 100, '3', '12,50', '37,50'),
    )
    expect(z.designation?.mots).toEqual({ lot: 1, bravolin: 1, castiron: 1 })
    expect(z.designation?.boite.x).toBe(40)
  })
  it('quantité × PU ≠ total : douteuse', () => {
    const [, t] = designations(
      ligneTableau('Lot bravolin castiron', 100, '3', '12,50', '40,00'),
    )
    expect(t).toMatchObject({
      claire: false,
      raison: 'plusieurs montants sur la ligne',
    })
  })
  it('remonte au plus deux lignes sans montant juste au-dessus', () => {
    const fr = [
      g('Désignation', 40, 60),
      g('Qté', 300, 60),
      g('Total HT', 440, 60),
      g('Premiere ligne', 40, 80),
      g('Seconde partie', 40, 91),
      g('Troisieme morceau', 40, 102),
      ...ligneTableau('Fin designation', 113, '1', '9,00', '9,00'),
    ]
    const [, t] = designations(fr)
    expect(t).toMatchObject({
      texte: 'Seconde partie Troisieme morceau Fin designation',
      claire: true,
    })
  })
  it('ne remonte pas un en-tête de tableau, ni une ligne lointaine, ni une ligne à quantité', () => {
    const entete = [
      g('Désignation', 40, 80),
      g('Qté', 300, 80),
      ...ligneTableau('Lot bravolin castiron', 91, '3', '12,50', '37,50'),
    ]
    expect(designations(entete)[1].texte).toBe('Lot bravolin castiron')
    const loin = [
      g('Adresse lointaine', 40, 60),
      ...ligneTableau('Lot bravolin', 91, '1', '5,00', '5,00'),
    ]
    expect(designations(loin)[1].texte).toBe('Lot bravolin')
    const quantite = [
      g('Autre article', 40, 80),
      g('2', 300, 80),
      ...ligneTableau('Lot bravolin', 91, '1', '5,00', '5,00'),
    ]
    expect(designations(quantite)[1].texte).toBe('Lot bravolin')
  })
  it('moins de deux mots utiles : douteuse (« Total HT », « TVA 20 % »)', () => {
    expect(
      designations([g('Total HT', 360, 100), g('120,00', 440, 100)])[0],
    ).toMatchObject({
      texte: 'Total HT',
      claire: false,
      raison: 'moins de deux mots',
    })
  })
  it('sans aucun mot à gauche : pas de désignation', () => {
    expect(
      zonesMontants([g('120,00', 440, 100)])[0].designation,
    ).toBeUndefined()
  })
  it('deux lignes trop serrées : douteuse', () => {
    const fr = [
      g('Lot bravolin', 40, 100),
      g('Autre chose ici', 40, 107),
      g('5,00', 440, 104),
    ]
    expect(
      designations(fr).some((d) => d.raison === 'lignes trop serrées'),
    ).toBe(true)
  })
  it('OCR : la désignation suit la ligne de Tesseract sur un scan penché', () => {
    // Ligne 0 penchée (le montant est 8 pt plus bas que « Lot »), ligne 1 à 12 pt.
    const fr: Fragment[] = [
      g('Lot', 40, 100, { ligne: 0, confiance: 90 }),
      g('bravolin', 60, 101, { ligne: 0, confiance: 90 }),
      g('castiron', 110, 102, { ligne: 0, confiance: 90 }),
      g('37,50', 440, 108, { ligne: 0, confiance: 90 }),
      g('Fendrape', 40, 112, { ligne: 1, confiance: 90 }),
      g('molquin', 90, 113, { ligne: 1, confiance: 90 }),
      g('9,00', 440, 120, { ligne: 1, confiance: 90 }),
    ]
    expect(designations(fr)).toEqual([
      {
        valeur: 37.5,
        texte: 'Lot bravolin castiron',
        claire: true,
        raison: undefined,
      },
      { valeur: 9, texte: 'Fendrape molquin', claire: true, raison: undefined },
    ])
    // Regroupée par hauteur (ancienne lecture), le 37,50 passe sur la ligne suivante.
    const sans = fr.map(({ ligne: _l, ...h }) => h)
    expect(designations(sans)[0].texte).not.toBe('Lot bravolin castiron')
  })
  it('OCR : un mot utile mal lu rend la désignation douteuse', () => {
    const fr: Fragment[] = [
      g('Lot', 40, 100, { ligne: 0, confiance: 95 }),
      g('bravolin', 60, 100, { ligne: 0, confiance: 41 }),
      g('castiron', 110, 100, { ligne: 0, confiance: 95 }),
      g('37,50', 440, 100, { ligne: 0, confiance: 95 }),
    ]
    expect(designations(fr)[0]).toMatchObject({
      claire: false,
      raison: 'lecture incertaine',
    })
  })
  it('OCR : ligne trop penchée, douteuse', () => {
    const fr: Fragment[] = [
      g('Lot', 40, 100, { ligne: 0 }),
      g('bravolin', 60, 101, { ligne: 0 }),
      g('37,50', 440, 120, { ligne: 0 }),
    ]
    expect(designations(fr)[0]).toMatchObject({
      claire: false,
      raison: 'ligne penchée',
    })
  })
  it('texte interlettré : montants et désignation retrouvés', () => {
    const fr = [
      { texte: 'L o t', x: 40, y: 100, w: 15.51, h: 9 },
      { texte: 'b r a v o l i n', x: 61.01, y: 100, w: 42.01, h: 9 },
      { texte: 'c a s t i r o n', x: 108.52, y: 100, w: 42.01, h: 9 },
      { texte: '1', x: 300, y: 100, w: 5, h: 9 },
      { texte: '1', x: 360, y: 100, w: 5, h: 9 },
      { texte: '2 3 4 , 5 0', x: 370.51, y: 100, w: 35.02, h: 9 },
      { texte: '1', x: 440, y: 100, w: 5, h: 9 },
      { texte: '2 3 4 , 5 0', x: 450.51, y: 100, w: 35.02, h: 9 },
      { texte: '€', x: 491.03, y: 100, w: 5, h: 9 },
    ]
    expect(designations(fr)).toEqual([
      {
        valeur: 1234.5,
        texte: 'Lot bravolin castiron',
        claire: false,
        raison: 'un autre montant est à sa droite',
      },
      {
        valeur: 1234.5,
        texte: 'Lot bravolin castiron',
        claire: true,
        raison: undefined,
      },
    ])
  })
  it('ordre des zones (donc cleZone) : ne dépend que des positions', () => {
    const fr = [
      ...ligneTableau('Lot bravolin', 100, '1', '5,00', '5,00'),
      ...ligneTableau('Fendrape molquin', 116, '2', '3,00', '6,00'),
    ]
    const cles = (x: Fragment[]) =>
      zonesMontants(x).map(
        (z, rang) => `${cleZone(0, rang)}=${z.valeur}@${z.x},${z.y}`,
      )
    const attendu = cles(fr)
    expect(cles([...fr].reverse())).toEqual(attendu)
    expect(
      cles([fr[5], fr[0], fr[7], fr[2], fr[1], fr[6], fr[3], fr[4]]),
    ).toEqual(attendu)
    expect(cles(fr)).toEqual(attendu)
  })
})

describe('basculerZone', () => {
  const vide = { montants: {}, choix: {} }
  it('ajoute le montant cliqué à l’imputation active', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = basculerZone(e, '0:2', 42.5, 'A')
    expect(e.montants).toEqual({ A: '100,00 + 42,50' })
    expect(e.choix).toEqual({ '0:1': 'A', '0:2': 'A' })
  })
  it('un second clic retire le montant', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = basculerZone(e, '0:2', 42.5, 'A')
    e = basculerZone(e, '0:1', 100, 'A')
    expect(e).toEqual({ montants: { A: '42,50' }, choix: { '0:2': 'A' } })
  })
  it('passe un montant d’une imputation à l’autre', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = basculerZone(e, '0:1', 100, 'B')
    expect(e).toEqual({
      montants: { B: '100,00' },
      choix: { '0:1': 'B' },
    })
  })
  it('clic puis déclic : la clé part, le pré-remplissage (D2) peut revenir', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = basculerZone(e, '0:1', 100, 'A')
    expect(e).toEqual({ montants: {}, choix: {} })
    expect(Object.hasOwn(e.montants, 'A')).toBe(false)
  })
  it('s’ajoute à ce qui a été tapé à la main, et retire le bon terme', () => {
    let e = basculerZone({ montants: { A: '7' }, choix: {} }, '1:0', 12, 'A')
    expect(e.montants.A).toBe('7 + 12,00')
    e = basculerZone(e, '1:0', 12, 'A')
    expect(e.montants.A).toBe('7')
  })
  it('un terme effacé à la main entre-temps : la zone se libère sans rien casser', () => {
    let e = basculerZone(vide, '0:1', 100, 'A')
    e = { ...e, montants: { A: '55' } }
    e = basculerZone(e, '0:1', 100, 'A')
    expect(e).toEqual({ montants: { A: '55' }, choix: {} })
  })
})

describe('imputationActive', () => {
  it('celle choisie, si elle est encore retenue', () => {
    expect(imputationActive({ codes: ['A', 'B'], imputationActive: 'B' })).toBe(
      'B',
    )
  })
  it('sinon la première ; null sans imputation', () => {
    expect(imputationActive({ codes: ['A', 'B'], imputationActive: 'Z' })).toBe(
      'A',
    )
    expect(imputationActive({ codes: ['A'] })).toBe('A')
    expect(imputationActive({ codes: [] })).toBeNull()
  })
})

describe('surlignagesDe', () => {
  const zone = { x: 10, y: 20, w: 30, h: 8, valeur: 42, texte: '42,00' }
  it('rend chaque montant cliqué avec la couleur de son imputation', () => {
    const s = surlignagesDe({
      codes: ['A', 'B'],
      choixMontants: { '0:0': 'B' },
      previews: [{ montants: [zone] }],
    })
    expect(s).toEqual([
      {
        page: 0,
        x: 10,
        y: 20,
        w: 30,
        h: 8,
        couleur: couleurImputation(['A', 'B'], 'B'),
      },
    ])
  })
  it('ignore une imputation retirée ou une zone disparue', () => {
    expect(
      surlignagesDe({
        codes: ['A'],
        choixMontants: { '0:0': 'Z', '0:5': 'A', '3:0': 'A' },
        previews: [{ montants: [zone] }],
      }),
    ).toEqual([])
  })
})
