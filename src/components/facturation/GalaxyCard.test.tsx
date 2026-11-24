// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import { GalaxyCard } from '#/components/facturation/GalaxyCard.tsx'

afterEach(cleanup)

const rempli = { perCode: { CODE: { mot: 2 } } }

describe('GalaxyCard', () => {
  it('désactive la prévisualisation pendant le chargement, même avec des données', () => {
    render(<GalaxyCard pool={rempli} pending />)
    const bouton = screen.getByRole('button', { name: /Prévisualisation/ })
    expect((bouton as HTMLButtonElement).disabled).toBe(true)
    expect(bouton.getAttribute('aria-busy')).toBe('true')
  })
})
