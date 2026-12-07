import { describe, expect, it } from 'vitest'

import { messageErreur } from '#/lib/facturation/erreurs.ts'

describe('messageErreur (facturation)', () => {
  it('refus de droits, quel que soit le code', () => {
    expect(messageErreur({ code: '42501' }, 'Correction impossible')).toMatch(
      /droit de gestion/,
    )
    expect(
      messageErreur({ code: 'P0001', message: 'not authorized' }, 'X'),
    ).toMatch(/droit de gestion/)
  })
  it('facture absente et imputation manquante', () => {
    expect(messageErreur({ code: 'P0002' }, 'X')).toMatch(/plus dans/)
    expect(messageErreur({ code: '22023' }, 'X')).toMatch(/au moins une/)
  })
  it('jamais le message brut de la base', () => {
    expect(
      messageErreur(
        { code: '23514', message: 'violates check facturation_' },
        'X',
      ),
    ).not.toMatch(/facturation_/)
  })
})
