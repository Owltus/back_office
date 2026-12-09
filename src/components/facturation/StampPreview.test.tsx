// @vitest-environment jsdom
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'

import { StampPreview } from '#/components/facturation/StampPreview.tsx'
import type { ZonesCliquables } from '#/components/facturation/StampPreview.tsx'
import type { PagePreview, StampData } from '#/lib/facturation/types.ts'
import { COULEURS_IMPUTATION, teinte } from '#/lib/facturation/zonesMontants.ts'
import type { ZoneMontant } from '#/lib/facturation/zonesMontants.ts'

/*
 * Surlignage des désignations (étape 3 du plan
 * `facturation-apprentissage-par-ligne-2026-12-09`) : une désignation CLAIRE se
 * surligne de la couleur de son imputation, plus pâle ; une douteuse ne se
 * surligne pas, son montant dit pourquoi.
 */

const zone = (y: number, claire: boolean): ZoneMontant => ({
  x: 400,
  y,
  w: 40,
  h: 10,
  valeur: 10,
  texte: '10,00',
  designation: {
    texte: claire ? 'Peinture murale' : 'Rouleau',
    mots: {},
    boite: { x: 50, y, w: 200, h: 10 },
    claire,
    ...(!claire && { raison: 'un autre montant est à sa droite' }),
  },
})

const previews: PagePreview[] = [
  {
    dataUrl: 'data:,',
    width: 595,
    height: 842,
    montants: [zone(100, true), zone(140, false)],
  },
]

const data: StampData = {
  codes: ['A', 'B'],
  comptes: {},
  comment: '',
  invoiceDate: '',
  processedDate: '',
  scale: 1,
}

const couleurs: Record<string, string> = {
  A: COULEURS_IMPUTATION[2],
  B: COULEURS_IMPUTATION[5],
}

const zones = (o: Partial<ZonesCliquables> = {}): ZonesCliquables => ({
  actif: 'A',
  choix: { '0:0': 'A', '0:1': 'B' },
  libelle: (c) => c,
  couleur: (c) => couleurs[c],
  onZone: () => {},
  designation: (cle) =>
    previews[0].montants?.[Number(cle.split(':')[1])]?.designation,
  ...o,
})

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  // Cadre de 1 000 × 2 000 px : la page s'affiche à l'échelle 1.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(2000)
})
afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
afterEach(cleanup)

const rendre = (z: ZonesCliquables) =>
  render(
    <StampPreview
      previews={previews}
      data={data}
      position={{ page: 0, x: 300, y: 600 }}
      onPositionChange={() => {}}
      onScaleChange={() => {}}
      zones={z}
    />,
  )

describe('StampPreview : désignations', () => {
  it('surligne une désignation claire de la couleur de son imputation', () => {
    const { container } = rendre(zones())
    const calque = container.querySelector<HTMLElement>(
      '[data-designation="0:0"]',
    )
    expect(calque).not.toBeNull()
    expect(calque!.style.backgroundColor).toBe(teinte(couleurs.A, 0.3))
    expect(calque!.className).toContain('pointer-events-none')
  })
  it('ne surligne pas une désignation douteuse, l’infobulle dit pourquoi', () => {
    const { container, getByRole } = rendre(zones({ actif: 'B' }))
    expect(container.querySelector('[data-designation="0:1"]')).toBeNull()
    const bouton = getByRole('button', { name: /10,00 est dans B/ })
    expect(bouton.getAttribute('title')).toContain(
      'un autre montant est à sa droite',
    )
  })
  it('Alt + clic sur la page corrige sans déplacer le tampon', () => {
    const onCorriger = vi.fn()
    const onPositionChange = vi.fn()
    const { getByAltText } = render(
      <StampPreview
        previews={previews}
        data={data}
        position={{ page: 0, x: 300, y: 600 }}
        onPositionChange={onPositionChange}
        onScaleChange={() => {}}
        zones={zones({ onCorriger })}
      />,
    )
    const img = getByAltText('Page 1')
    fireEvent.click(img, { altKey: true, clientX: 100, clientY: 100 })
    expect(onCorriger).toHaveBeenCalledTimes(1)
    expect(onCorriger.mock.calls[0][0]).toBe(0)
    expect(onPositionChange).not.toHaveBeenCalled()
    fireEvent.click(img, { clientX: 100, clientY: 100 })
    expect(onPositionChange).toHaveBeenCalledTimes(1)
  })
  it('Alt + clic sur un montant corrige sur sa ligne, sans basculer la zone', () => {
    const onCorriger = vi.fn()
    const onZone = vi.fn()
    const { getByRole } = rendre(zones({ onCorriger, onZone }))
    const bouton = getByRole('button', { name: /10,00 est dans A/ })
    fireEvent.click(bouton, { altKey: true })
    expect(onZone).not.toHaveBeenCalled()
    // Milieu du montant (points PDF) : la ligne de ce montant.
    expect(onCorriger).toHaveBeenCalledWith(0, 420, 105)
    fireEvent.click(bouton)
    expect(onZone).toHaveBeenCalledWith('0:0', 10)
  })
})
