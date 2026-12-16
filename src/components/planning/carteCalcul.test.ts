import { describe, expect, it } from 'vitest'

import {
  carteCalcul,
  carteVide,
  colonneDuJour,
  jourEsquisse,
} from '#/components/planning/carteCalcul.ts'
import type { Piece } from '#/components/planning/carteCalcul.ts'
import type { SemaineOut } from '#/lib/planning/semaine.ts'
import type { Referentiel } from '#/lib/planning/types.ts'

const piece = (couleur: string, proposition = false): Piece => ({
  couleur,
  proposition,
  libelle: couleur,
})

describe('colonneDuJour : la part tenue du jour, en cases', () => {
  it('rien de posé, rien à pourvoir : vide', () => {
    expect(colonneDuJour({ pieces: [], manque: 0 }, 6)).toEqual(
      Array.from({ length: 6 }, () => null),
    )
  })

  it('tout est tenu : pleine, les couleurs dans l’ordre de la journée', () => {
    const c = colonneDuJour(
      { pieces: [piece('a'), piece('b'), piece('c')], manque: 0 },
      6,
    )
    expect(c.map((p) => p?.couleur)).toEqual(['a', 'a', 'b', 'b', 'c', 'c'])
  })

  it('la moitié des places tenues : la moitié des cases', () => {
    const c = colonneDuJour({ pieces: [piece('a'), piece('b')], manque: 2 }, 6)
    expect(c.filter(Boolean)).toHaveLength(3)
    expect(c.slice(3)).toEqual([null, null, null])
  })

  it('une place à pourvoir : jamais pleine ; un shift : jamais vide', () => {
    const presque = colonneDuJour(
      { pieces: Array.from({ length: 30 }, () => piece('a')), manque: 1 },
      6,
    )
    expect(presque.filter(Boolean)).toHaveLength(5)
    const peu = colonneDuJour({ pieces: [piece('a')], manque: 30 }, 6)
    expect(peu.filter(Boolean)).toHaveLength(1)
  })

  it('rien de posé, des places à pourvoir : vide', () => {
    expect(
      colonneDuJour({ pieces: [], manque: 4 }, 6).filter(Boolean),
    ).toHaveLength(0)
  })
})

describe('colonneDuJour : une moyenne du jour, la nuit toujours montrée', () => {
  const nuit: Piece = {
    couleur: 'n',
    proposition: false,
    libelle: 'n',
    nuit: true,
  }

  it('huit shifts de jour et une nuit : la nuit garde une case', () => {
    const jour = {
      pieces: [
        ...Array.from({ length: 5 }, () => piece('matin')),
        ...Array.from({ length: 3 }, () => piece('soir')),
        nuit,
      ],
      manque: 0,
    }
    const c = colonneDuJour(jour, 7).map((p) => p?.couleur)
    expect(c).toEqual(['matin', 'matin', 'matin', 'matin', 'soir', 'soir', 'n'])
  })

  it('moins de cases que de sortes de shift : la nuit d’abord', () => {
    const jour = {
      pieces: [piece('a'), piece('a'), piece('b'), piece('c'), nuit],
      manque: 20,
    }
    const c = colonneDuJour(jour, 7).filter(Boolean)
    expect(c.length).toBeLessThan(4)
    expect(c.some((p) => p?.nuit)).toBe(true)
  })

  it('dans une sorte, les validés passent devant les propositions', () => {
    const c = colonneDuJour(
      { pieces: [piece('a', true), piece('a')], manque: 0 },
      2,
    )
    expect(c.map((p) => p?.proposition)).toEqual([false, true])
  })
})

describe('jourEsquisse : un jour pendant le calcul', () => {
  it('garde les shifts déjà là, validés d’abord, et ajoute ceux du calcul', () => {
    const j = jourEsquisse(
      { pieces: [piece('p', true), piece('v')], manque: 4 },
      {
        nouveaux: [
          { horaire: '7', minutes: 420 },
          { horaire: null, minutes: 300 },
          { horaire: '9', minutes: 480 },
        ],
        gardes: 1,
        manque: 2,
      },
      new Map([['7', { couleur: 'x', libelle: 'Shift de nuit', nuit: true }]]),
    )
    expect(j.manque).toBe(2)
    expect(j.pieces).toEqual([
      piece('v'),
      {
        couleur: 'x',
        libelle: 'Shift de nuit',
        nuit: true,
        proposition: true,
        minutes: 420,
      },
      {
        couleur: null,
        libelle: 'Horaire spécifique',
        proposition: true,
        minutes: 300,
      },
      {
        couleur: null,
        libelle: 'Horaire spécifique',
        proposition: true,
        minutes: 480,
      },
    ])
  })
})

describe('carteCalcul : ce qu’il y a vraiment dans le planning', () => {
  const referentiel = {
    horaires: [
      { id: 1, couleur: '#111111', periode: 'matin' },
      { id: 2, couleur: '#222222', periode: null },
    ],
  } as unknown as Referentiel
  const semaine = {
    lundi: '2027-01-04',
    affectations: [
      {
        jour: 0,
        debut: '15:00',
        fin: '23:45',
        type_shift_id: 2,
        epinglee: false,
      },
      {
        jour: 0,
        debut: '07:00',
        fin: '15:45',
        type_shift_id: 1,
        epinglee: true,
      },
      {
        jour: 2,
        debut: '09:00',
        fin: '12:00',
        type_shift_id: null,
        epinglee: true,
      },
    ],
    a_pourvoir: [
      { jour: 0, manquant: 1 },
      { jour: 0, manquant: 2 },
      { jour: 6, manquant: 1 },
    ],
  } as unknown as SemaineOut

  it('7 jours par semaine : shifts du plus tôt au plus tard, places à pourvoir', () => {
    const c = carteCalcul(
      new Map([['2027-01-04', semaine]]),
      ['2027-01-04', '2027-01-11'],
      referentiel,
    )
    expect(c.jours).toHaveLength(14)
    expect(c.jours[0]).toEqual({
      pieces: [
        {
          couleur: '#111111',
          proposition: false,
          libelle: 'Shift du matin',
        },
        { couleur: '#222222', proposition: true, libelle: 'Shift' },
      ],
      manque: 3,
    })
    // Horaire spécifique : sans couleur d'horaire.
    expect(c.jours[2].pieces).toEqual([
      {
        couleur: null,
        proposition: false,
        libelle: 'Horaire spécifique',
      },
    ])
    expect(c.jours[6]).toEqual({ pieces: [], manque: 1 })
    // Semaine pas lue : des jours vides, jamais une erreur.
    expect(c.jours.slice(7)).toEqual(carteVide(['x']).jours)
  })
})
