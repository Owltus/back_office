import { describe, expect, it } from 'vitest'

import { valeurTuile } from '#/components/rapro/RaproBoard.tsx'

describe('valeurTuile (tuiles du rapprochement)', () => {
  it('rend le squelette tant que la fenêtre de report charge, jamais un zéro faux', () => {
    expect(
      valeurTuile(0, { fenetreEnAttente: true, masquee: false }),
    ).toBeNull()
    expect(valeurTuile(7, { fenetreEnAttente: true, masquee: true })).toBeNull()
  })

  it('affiche la valeur une fois la fenêtre résolue', () => {
    expect(valeurTuile(3, { fenetreEnAttente: false, masquee: false })).toBe(3)
  })

  it('affiche le tiret en secours sans saisie, fenêtre résolue', () => {
    expect(valeurTuile(0, { fenetreEnAttente: false, masquee: true })).toBe('—')
  })
})
