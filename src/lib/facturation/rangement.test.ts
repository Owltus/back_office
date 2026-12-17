import { describe, expect, it } from 'vitest'

import { lignesApprises } from '#/lib/facturation/designations.ts'
import {
  RESSEMBLANCE_MIN,
  avisLigne,
  codeDeLigne,
  memoireLignes,
  permisRangement,
  rangeesEnPlace,
  rangerLignes,
  ressemblance,
  resteARanger,
} from '#/lib/facturation/rangement.ts'
import type { LigneMemoire } from '#/lib/facturation/rangement.ts'
import type { InvoiceRecord, PagePreview } from '#/lib/facturation/types.ts'
import { countTokens } from '#/lib/facturation/wordpool.ts'
import type { ZoneMontant } from '#/lib/facturation/zonesMontants.ts'

const zone = (valeur: number, y: number, texte: string, claire = true) =>
  ({
    x: 400,
    y,
    w: 40,
    h: 10,
    valeur,
    texte: String(valeur),
    designation: {
      texte,
      mots: countTokens(texte),
      boite: { x: 50, y, w: 300, h: 10 },
      claire,
    },
  }) satisfies ZoneMontant

const page = (montants: ZoneMontant[]): PagePreview => ({
  dataUrl: '',
  width: 595,
  height: 842,
  montants,
})

const memoire = (...l: [string, string][]): LigneMemoire[] =>
  l.map(([texte, code]) => ({ mots: Object.keys(countTokens(texte)), code }))

/** Une facture d'épicerie : deux fruits, une boisson, un inconnu, le total. */
const facture = page([
  zone(12.4, 100, 'Pomme gala catégorie un'),
  zone(8.1, 120, 'Jus orange bouteille'),
  zone(30, 140, 'Pomme golden catégorie un'),
  zone(5, 160, 'Sachet bonbons assortis'),
  zone(55.5, 200, 'Total HT'),
  zone(61.05, 220, 'Total TTC'),
])

describe('mémoire des lignes', () => {
  it('seules les lignes cliquées avec des mots, au code pur, la plus récente d abord', () => {
    expect(
      memoireLignes([
        {
          lignes: [
            { code: 'FRUIT#2', mots: { pomme: 1 }, provenance: 'clique' },
            { code: 'FRUIT', mots: {}, provenance: 'clique' },
            { code: 'FRUIT', mots: { poire: 1 }, provenance: 'facture' },
            { code: 'BOIS', mots: { jus: 1 }, provenance: 'tape' },
            // Douteuse (lignes serrées) : ses mots peuvent être ceux de la voisine.
            {
              code: 'BOIS',
              mots: { the: 1 },
              provenance: 'clique',
              claire: false,
            },
          ],
        },
        { lignes: null },
        { lignes: [{ code: 'BOIS', mots: { cafe: 1 }, provenance: 'clique' }] },
      ]),
    ).toEqual([
      { mots: ['pomme'], code: 'FRUIT' },
      { mots: ['cafe'], code: 'BOIS' },
    ])
  })

  it('ressemblance = mots communs sur tous les mots', () => {
    expect(ressemblance(['a', 'b'], ['a', 'b'])).toBe(1)
    expect(ressemblance(['a', 'b', 'c'], ['a', 'b', 'd'])).toBe(0.5)
    expect(ressemblance([], [])).toBe(0)
  })

  it('les lignes les plus ressemblantes votent, la majorité gagne, rien sous le seuil', () => {
    const m = memoire(
      ['pomme gala categorie', 'SNACK'],
      ['pomme gala categorie', 'PDJ'],
      ['pomme gala categorie', 'SNACK'],
      ['pomme gala', 'FRUIT'],
    )
    expect(codeDeLigne(countTokens('pomme gala categorie'), m)).toBe('SNACK')
    expect(codeDeLigne(countTokens('pomme gala'), m)).toBe('FRUIT')
    expect(codeDeLigne(countTokens('poire williams'), m)).toBeNull()
    expect(RESSEMBLANCE_MIN).toBe(0.6)
    // 3 mots sur 5 : 0,6, juste au seuil.
    expect(
      codeDeLigne(
        countTokens('pomme gala categorie extra'),
        memoire(['pomme gala categorie bio', 'FRUIT']),
      ),
    ).toBe('FRUIT')
  })
})

describe('une ligne rangée différemment selon les factures', () => {
  // Le Fourgon : les jus en Achats PDJ le 10/12, cliqués en Food ALC le 16/12.
  const m = memoire(
    ['jus pomme fruits rouges', 'FOOD'],
    ['jus pomme fruits rouges', 'PDJ'],
  )

  it('à égalité : rien rangé, les deux imputations dites', () => {
    expect(avisLigne(countTokens('jus pomme fruits rouges'), m)).toEqual({
      code: null,
      partages: ['FOOD', 'PDJ'],
    })
  })

  it('le choix suivant fait la majorité', () => {
    const apres = [...m, ...memoire(['jus pomme fruits rouges', 'PDJ'])]
    expect(codeDeLigne(countTokens('jus pomme fruits rouges'), apres)).toBe(
      'PDJ',
    )
  })

  it('une imputation interdite ne vote pas', () => {
    expect(
      avisLigne(countTokens('jus pomme fruits rouges'), m, (c) => c !== 'FOOD'),
    ).toEqual({ code: 'PDJ', partages: [] })
  })

  it('la facture : la ligne à trancher reste à cliquer, ses deux imputations prêtes', () => {
    const r = rangerLignes(
      { previews: [facture] },
      [],
      memoire(
        ['pomme gala categorie', 'FRUIT'],
        ['pomme gala categorie', 'SNACK'],
        ['jus orange bouteille', 'BOIS'],
      ),
    )!
    expect(r.choixMontants['0:0']).toBeUndefined()
    expect(r.aTrancher['0:0']).toEqual(['FRUIT', 'SNACK'])
    expect(r.codes).toEqual(['BOIS', 'FRUIT', 'SNACK'])
  })
})

describe('rangement d une facture', () => {
  const m = memoire(
    ['pomme gala categorie', 'FRUIT'],
    ['jus orange bouteille', 'BOIS'],
    ['pomme golden categorie', 'FRUIT'],
  )

  it('range chaque ligne reconnue comme un clic, la plus grosse imputation d abord', () => {
    const r = rangerLignes({ previews: [facture] }, [], m)
    expect(r).toEqual({
      codes: ['FRUIT', 'BOIS'],
      montants: { FRUIT: '12,40 + 30,00', BOIS: '8,10' },
      choixMontants: { '0:0': 'FRUIT', '0:1': 'BOIS', '0:2': 'FRUIT' },
      rangees: { '0:0': 'FRUIT', '0:1': 'BOIS', '0:2': 'FRUIT' },
      aTrancher: {},
    })
  })

  it('jamais les totaux, et une ligne inconnue reste à cliquer', () => {
    const r = rangerLignes({ previews: [facture] }, [], m)!
    expect(r.choixMontants['0:3']).toBeUndefined()
    expect(r.choixMontants['0:4']).toBeUndefined()
    expect(r.choixMontants['0:5']).toBeUndefined()
    expect(resteARanger({ previews: [facture], ...r })).toEqual({
      lignes: 1,
      montant: 5,
      manque: 5,
    })
  })

  it('une ligne reste : les imputations proposées s ajoutent pour la recevoir', () => {
    const r = rangerLignes({ previews: [facture] }, ['SNACK', 'FRUIT'], m)!
    expect(r.codes).toEqual(['FRUIT', 'BOIS', 'SNACK'])
  })

  it('tout est rangé : une imputation proposée mais sans ligne ne s ajoute pas', () => {
    const p = page([
      zone(12.4, 100, 'Pomme gala catégorie un'),
      zone(8.1, 120, 'Jus orange bouteille'),
    ])
    expect(rangerLignes({ previews: [p] }, ['SNACK'], m)!.codes).toEqual([
      'FRUIT',
      'BOIS',
    ])
  })

  it('une seule imputation au bout du compte : rien, le total HT pré-rempli reste', () => {
    const p = page([
      zone(12.4, 100, 'Pomme gala catégorie un'),
      zone(30, 140, 'Pomme golden catégorie un'),
      zone(42.4, 200, 'Total HT'),
    ])
    expect(rangerLignes({ previews: [p] }, ['FRUIT'], m)).toBeNull()
    expect(rangerLignes({ previews: [p] }, [], [])).toBeNull()
  })

  it('une seule reconnue mais une autre proposée et des lignes restantes : plusieurs imputations', () => {
    const p = page([
      zone(12.4, 100, 'Pomme gala catégorie un'),
      zone(5, 160, 'Sachet bonbons assortis'),
    ])
    expect(rangerLignes({ previews: [p] }, ['SNACK'], m)).toMatchObject({
      codes: ['FRUIT', 'SNACK'],
      choixMontants: { '0:0': 'FRUIT' },
    })
  })

  it('une imputation interdite chez ce fournisseur n est jamais rangée', () => {
    const r = rangerLignes(
      { previews: [facture] },
      ['SNACK'],
      m,
      (c) => c !== 'BOIS',
    )!
    expect(Object.values(r.choixMontants)).not.toContain('BOIS')
    expect(r.codes).toEqual(['FRUIT', 'SNACK'])
  })

  it('limites du fournisseur : interdiction, deux refus de suite, sa règle', () => {
    const permis = permisRangement({
      deny: new Set(['BOIS']),
      refusDeSuite: { FRUIT: 2, SNACK: 1 },
    })
    expect(['BOIS', 'FRUIT', 'SNACK', 'PDJ'].filter(permis)).toEqual([
      'SNACK',
      'PDJ',
    ])
    // Une règle « Toujours pour ce fournisseur » : ses imputations seulement,
    // donc une seule ici, et plus de rangement à plusieurs imputations.
    const regle = permisRangement({ regle: new Set(['MAINT']) })
    expect(
      rangerLignes({ previews: [facture] }, ['MAINT'], m, regle),
    ).toBeNull()
    expect(permisRangement({ regle: new Set() })('FRUIT')).toBe(true)
  })

  it('une désignation douteuse ou une mention légale n est pas rangée', () => {
    const p = page([
      zone(12.4, 100, 'Pomme gala catégorie un', false),
      zone(8.1, 120, 'Jus orange bouteille'),
      zone(30, 140, 'SAS au capital de pomme gala catégorie'),
      zone(30, 150, 'Pomme golden catégorie un'),
    ])
    const r = rangerLignes({ previews: [p] }, [], m)!
    expect(r.choixMontants).toEqual({ '0:1': 'BOIS', '0:3': 'FRUIT' })
  })

  it('au tampon, une ligne rangée s apprend exactement comme une ligne cliquée', () => {
    const r = rangerLignes({ previews: [facture] }, [], m)!
    const rec = {
      previews: [facture],
      codes: r.codes,
      montants: r.montants,
      choixMontants: r.choixMontants,
      detection: null,
    } as unknown as InvoiceRecord
    const lignes = lignesApprises(rec)
    expect(lignes.map((l) => [l.code, l.montant, l.provenance])).toEqual([
      ['FRUIT', 12.4, 'clique'],
      ['FRUIT', 30, 'clique'],
      ['BOIS', 8.1, 'clique'],
    ])
  })

  it('une facture à une imputation n a jamais de reste à ranger', () => {
    expect(
      resteARanger({
        previews: [facture],
        codes: ['FRUIT'],
        choixMontants: {},
      }),
    ).toBeNull()
  })

  it('montants tapés à la main qui font le total HT : plus rien à ranger', () => {
    expect(
      resteARanger({
        previews: [facture],
        codes: ['FRUIT', 'BOIS'],
        choixMontants: {},
        montants: { FRUIT: '50', BOIS: '5,50' },
      }),
    ).toBeNull()
  })

  it('une ligne illisible : toutes les lignes rangées mais le total HT pas atteint', () => {
    const p = page([
      zone(12.4, 100, 'Pomme gala catégorie un'),
      zone(8.1, 120, 'Jus orange bouteille'),
      zone(15, 130, 'Port', false),
      zone(35.5, 200, 'Total HT'),
    ])
    const r = rangerLignes({ previews: [p] }, [], m)!
    expect(resteARanger({ previews: [p], ...r })).toEqual({
      lignes: 0,
      montant: 0,
      manque: 15,
    })
  })

  it('une ligne rangée puis déplacée à la main ne compte plus comme rangée', () => {
    const r = rangerLignes({ previews: [facture] }, [], m)!
    expect(rangeesEnPlace(r)).toBe(3)
    expect(
      rangeesEnPlace({
        rangees: r.rangees,
        choixMontants: { ...r.choixMontants, '0:1': 'FRUIT' },
      }),
    ).toBe(2)
  })
})
