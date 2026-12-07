import { describe, expect, it } from 'vitest'

import { nomEtPrecision } from '#/lib/facturation/imputationFormat.ts'

describe('nomEtPrecision', () => {
  it('sépare la précision entre parenthèses en fin de nom', () => {
    expect(
      nomEtPrecision('Maintenance des équipements (ascenseurs, cuisine)'),
    ).toEqual({
      nom: 'Maintenance des équipements',
      precision: 'ascenseurs, cuisine',
    })
  })
  it('sans parenthèses, tout est le nom', () => {
    expect(nomEtPrecision('Gaz')).toEqual({ nom: 'Gaz', precision: '' })
  })
  it('des parenthèses au milieu restent dans le nom', () => {
    expect(nomEtPrecision('Frais (divers) de port')).toEqual({
      nom: 'Frais (divers) de port',
      precision: '',
    })
  })
  it('des parenthèses seules ne laissent pas un nom vide', () => {
    expect(nomEtPrecision('(RBO)')).toEqual({ nom: '(RBO)', precision: '' })
  })
})
