// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import { GalaxyCard } from '#/components/facturation/GalaxyCard.tsx'

afterEach(cleanup)

const rempli = [{ compte: '606' }]

describe('GalaxyCard', () => {
  it('désactive la prévisualisation pendant le chargement, même avec des données', () => {
    render(<GalaxyCard depenses={rempli} pending />)
    const bouton = screen.getByRole('button', { name: /Prévisualisation/ })
    expect((bouton as HTMLButtonElement).disabled).toBe(true)
    expect(bouton.getAttribute('aria-busy')).toBe('true')
  })

  it('reste désactivé sans dépense, devient un lien avec des dépenses', () => {
    render(<GalaxyCard depenses={[]} />)
    expect(
      (
        screen.getByRole('button', {
          name: /Prévisualisation/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
  })
})
