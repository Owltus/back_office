import { describe, expect, it, vi } from 'vitest'

import { supprimerJourEnSequence } from '#/lib/pdj/suppressionJour.ts'

describe('supprimerJourEnSequence', () => {
  it('supprime les deux sources, dans l ordre', async () => {
    const ordre: string[] = []
    const r = await supprimerJourEnSequence(
      async () => void ordre.push('in-house'),
      async () => void ordre.push('addon'),
    )
    expect(r.etat).toBe('supprime')
    expect(ordre).toEqual(['in-house', 'addon'])
  })

  it('si la première échoue, ne lance jamais la seconde', async () => {
    const seconde = vi.fn(async () => {})
    const r = await supprimerJourEnSequence(async () => {
      throw new Error('réseau')
    }, seconde)
    expect(r.etat).toBe('aucune')
    expect(seconde).not.toHaveBeenCalled()
  })

  it('si la seconde échoue, la première a déjà été faite : partielle', async () => {
    const premiere = vi.fn(async () => {})
    const r = await supprimerJourEnSequence(premiere, async () => {
      throw new Error('droits')
    })
    expect(premiere).toHaveBeenCalledTimes(1)
    expect(r.etat).toBe('partielle')
  })
})
