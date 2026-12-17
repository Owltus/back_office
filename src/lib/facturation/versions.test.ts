import { describe, expect, it } from 'vitest'

import { phraseVersions } from '#/lib/facturation/versions.ts'

const v = (version: number, jour: string) => ({
  version,
  createdAt: `2026-12-${jour}T10:00:00Z`,
})

describe('versions d’une facture', () => {
  it('une seule fois, puis plusieurs fois avec la dernière date', () => {
    expect(phraseVersions([])).toBeNull()
    expect(phraseVersions([v(1, '16')])).toBe('Tamponnée le 16/12/2026.')
    expect(phraseVersions([v(1, '16'), v(3, '17'), v(2, '16')])).toBe(
      'Tamponnée 3 fois, la dernière le 17/12/2026.',
    )
  })

  it('le PDF déposé est une ancienne version : la dernière fait foi', () => {
    const vs = [v(1, '15'), v(2, '16'), v(3, '17')]
    expect(phraseVersions(vs, 2)).toBe(
      'Tamponnée 3 fois, la dernière le 17/12/2026. Ce PDF est sa version 2 : la version 3 fait foi.',
    )
    expect(phraseVersions(vs, 3)).toBe(
      'Tamponnée 3 fois, la dernière le 17/12/2026.',
    )
  })
})
