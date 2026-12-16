import { describe, expect, it } from 'vitest'

import {
  carteCalcul,
  carteVide,
  colonneDuJour,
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
          libelle: 'Matin · 07:00–15:45',
        },
        { couleur: '#222222', proposition: true, libelle: '15:00–23:45' },
      ],
      manque: 3,
    })
    // Horaire spécifique : sans couleur d'horaire.
    expect(c.jours[2].pieces).toEqual([
      {
        couleur: null,
        proposition: false,
        libelle: 'Horaire spécifique · 09:00–12:00',
      },
    ])
    expect(c.jours[6]).toEqual({ pieces: [], manque: 1 })
    // Semaine pas lue : des jours vides, jamais une erreur.
    expect(c.jours.slice(7)).toEqual(carteVide(['x']).jours)
  })
})
