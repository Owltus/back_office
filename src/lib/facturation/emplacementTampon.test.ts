import { describe, expect, it } from 'vitest'

import {
  cleTampon,
  decisionEmplacement,
  depuisEmplacement,
  pageBornee,
  positionEffective,
  versEmplacement,
  type EmplacementTampon,
} from '#/lib/facturation/emplacementTampon.ts'
import { extractSirens } from '#/lib/facturation/siret.ts'
import {
  STAMP_BOX_W,
  STAMP_MAX_SCALE,
  STAMP_MIN_SCALE,
  defaultStampPosition,
  stampBoxSize,
} from '#/lib/facturation/stampLayout.ts'
import type { Issuer } from '#/lib/facturation/issuers.ts'
import type { StampData } from '#/lib/facturation/types.ts'

const A4 = { width: 595, height: 842 }
const LETTRE = { width: 612, height: 792 }
const PAYSAGE = { width: 842, height: 595 }

const donnees = (scale = 1): StampData => ({
  codes: ['ALIM'],
  comptes: {},
  invoiceDate: '',
  processedDate: '2026-12-09',
  scale,
})

describe('pageBornee', () => {
  it('garde la page si elle existe, la borne sinon', () => {
    expect(pageBornee(1, 3)).toBe(1)
    expect(pageBornee(5, 3)).toBe(2)
    expect(pageBornee(-1, 3)).toBe(0)
    expect(pageBornee(2, 0)).toBe(0)
    expect(pageBornee(Number.NaN, 3)).toBe(0)
  })
})

describe('positionEffective', () => {
  it('sans position choisie : le coin haut droit de la 1re page (celui du PDF)', () => {
    expect(positionEffective(null, [A4], donnees())).toEqual(
      defaultStampPosition(A4.width, donnees()),
    )
  })
  it('page bornée et cartouche gardé entier dans la page', () => {
    const p = positionEffective(
      { page: 4, x: 9999, y: 9999 },
      [A4, A4],
      donnees(),
    )
    const { width, height } = stampBoxSize(donnees())
    expect(p).toEqual({ page: 1, x: A4.width - width, y: A4.height - height })
  })
  it('aucune page : rien', () => {
    expect(positionEffective(null, [], donnees())).toBeNull()
  })
})

describe('versEmplacement / depuisEmplacement', () => {
  it('aller-retour sur la même page : même position et même taille', () => {
    const position = { page: 0, x: 100, y: 200 }
    const e = versEmplacement(position, 1.2, [A4])!
    expect(e.page).toBe(0)
    expect(e.x).toBeCloseTo(100 / 595)
    expect(e.y).toBeCloseTo(200 / 842)
    expect(e.echelle).toBeCloseTo((STAMP_BOX_W * 1.2) / 595)
    const r = depuisEmplacement(e, [A4], donnees())!
    expect(r.stampScale).toBeCloseTo(1.2)
    expect(r.position.page).toBe(0)
    expect(r.position.x).toBeCloseTo(100)
    expect(r.position.y).toBeCloseTo(200)
  })

  it('page d’une autre taille : même endroit RELATIF, taille proportionnelle', () => {
    const e = versEmplacement({ page: 0, x: 297.5, y: 421 }, 1, [A4])!
    const r = depuisEmplacement(e, [LETTRE], donnees())!
    expect(r.position.x).toBeCloseTo(306) // moitié de 612
    expect(r.position.y).toBeCloseTo(396) // moitié de 792
    expect(r.stampScale).toBeCloseTo(612 / 595)
  })

  it('page en paysage : le cartouche reste entier dans la page', () => {
    const e: EmplacementTampon = { page: 0, x: 0.95, y: 0.95, echelle: 0.4 }
    const r = depuisEmplacement(e, [PAYSAGE], donnees())!
    const box = stampBoxSize(donnees(r.stampScale))
    expect(r.position.x + box.width).toBeLessThanOrEqual(PAYSAGE.width + 1e-9)
    expect(r.position.y + box.height).toBeLessThanOrEqual(PAYSAGE.height + 1e-9)
  })

  it('même numéro de page, borné au nombre de pages de la facture', () => {
    const e: EmplacementTampon = { page: 2, x: 0.1, y: 0.1, echelle: 0.4 }
    expect(depuisEmplacement(e, [A4, A4, A4], donnees())!.position.page).toBe(2)
    expect(depuisEmplacement(e, [A4], donnees())!.position.page).toBe(0)
  })

  it('échelle bornée comme au redimensionnement', () => {
    const minuscule: EmplacementTampon = { page: 0, x: 0, y: 0, echelle: 0.01 }
    const geante: EmplacementTampon = { page: 0, x: 0, y: 0, echelle: 1 }
    expect(depuisEmplacement(minuscule, [A4], donnees())!.stampScale).toBe(
      STAMP_MIN_SCALE,
    )
    expect(depuisEmplacement(geante, [A4], donnees())!.stampScale).toBe(
      STAMP_MAX_SCALE,
    )
  })

  it('proportions écrites toujours dans [0, 1] (bornes de la base)', () => {
    const e = versEmplacement({ page: 0, x: 5000, y: -10 }, 3, [
      { width: 300, height: 400 },
    ])!
    expect(e.x).toBe(1)
    expect(e.y).toBe(0)
    expect(e.echelle).toBe(1)
  })

  it('valeur non finie ou aucune page : rien', () => {
    expect(
      depuisEmplacement(
        { page: 0, x: Number.NaN, y: 0, echelle: 0.4 },
        [A4],
        donnees(),
      ),
    ).toBeNull()
    expect(
      depuisEmplacement({ page: 0, x: 0, y: 0, echelle: 0.4 }, [], donnees()),
    ).toBeNull()
    expect(versEmplacement({ page: 0, x: 0, y: 0 }, 1, [])).toBeNull()
    expect(
      versEmplacement({ page: 0, x: 0, y: 0 }, 1, [{ width: 0, height: 0 }]),
    ).toBeNull()
  })
})

describe('decisionEmplacement', () => {
  const memoire: EmplacementTampon = { page: 0, x: 0.1, y: 0.2, echelle: 0.4 }
  const prete = {
    status: 'ready' as const,
    stamped: false,
    positionChoisie: false,
    previews: [{ dataUrl: '', ...A4 }],
  }

  it('pose la mémoire du fournisseur sur une facture prête', () => {
    const d = decisionEmplacement(prete, memoire, undefined, () => donnees())
    expect(d.geste).toBe('poser')
    if (d.geste === 'poser') {
      expect(d.position.x).toBeCloseTo(59.5)
      expect(d.position.y).toBeCloseTo(168.4)
    }
  })

  it('jamais d’écrasement d’un tampon déplacé ou redimensionné à la main', () => {
    expect(
      decisionEmplacement(
        { ...prete, positionChoisie: true },
        memoire,
        undefined,
        () => donnees(),
      ),
    ).toEqual({ geste: 'rien' })
  })

  it('rien sur une facture tamponnée ou pas encore lue', () => {
    expect(
      decisionEmplacement({ ...prete, stamped: true }, memoire, undefined, () =>
        donnees(),
      ),
    ).toEqual({ geste: 'rien' })
    expect(
      decisionEmplacement(
        { ...prete, status: 'processing' },
        memoire,
        undefined,
        () => donnees(),
      ),
    ).toEqual({ geste: 'rien' })
    expect(
      decisionEmplacement({ ...prete, previews: [] }, memoire, undefined, () =>
        donnees(),
      ),
    ).toEqual({ geste: 'rien' })
  })

  it('déjà posée (même mémoire) : rien, jamais de rendu en boucle', () => {
    expect(
      decisionEmplacement(prete, memoire, memoire, () => donnees()),
    ).toEqual({
      geste: 'rien',
    })
  })

  it('fournisseur sans mémoire : rien, sauf si une mémoire avait été posée (défaut)', () => {
    expect(
      decisionEmplacement(prete, undefined, undefined, () => donnees()),
    ).toEqual({
      geste: 'rien',
    })
    expect(
      decisionEmplacement(prete, undefined, memoire, () => donnees()),
    ).toEqual({
      geste: 'defaut',
    })
  })
})

describe('cleTampon', () => {
  const issuers: Issuer[] = [
    { name: 'siren:732829320', display: 'Boulangerie Ombrelune', count: 3 },
  ]
  it('même clé que l’apprentissage : le SIREN connu d’abord', () => {
    expect(cleTampon('Boulangerie Ombrelune', '732829320', issuers)).toBe(
      'siren:732829320',
    )
    expect(cleTampon('Boulangerie Ombrelune', undefined, issuers)).toBe(
      'siren:732829320',
    )
  })
  it('émetteur trop court pour être appris : aucune clé', () => {
    expect(cleTampon('', undefined, issuers)).toBe('')
    expect(cleTampon('EDF', undefined, [])).toBe('')
  })
})

describe('extractSirens', () => {
  it('tous les SIREN valides, dans l’ordre, sans doublon, SIRET ramené à 9 chiffres', () => {
    const texte = [
      'Fournisseur SIRET 552 081 317 66522',
      'Client SIREN 732 829 320',
      'Référence 123456789 (invalide)',
      'Rappel fournisseur 552081317',
    ].join('\n')
    expect(extractSirens(texte)).toEqual(['552081317', '732829320'])
  })
  it('SIRET compact et SIREN de La Poste', () => {
    expect(extractSirens('73282932000074 puis 356000000')).toEqual([
      '732829320',
      '356000000',
    ])
  })
  it('aucun numéro valide : liste vide', () => {
    expect(extractSirens('Total 1 234,56 € ; facture 2026-001')).toEqual([])
  })
})
