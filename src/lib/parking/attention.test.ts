import { describe, expect, it } from 'vitest'

import { ATTENTION_DELAI_MS, estAttentif } from './attention.ts'

describe('estAttentif', () => {
  const maintenant = 1_000_000

  it('onglet affiché et geste récent : la page est utilisée', () => {
    expect(
      estAttentif({
        visible: true,
        dernierGeste: maintenant - 1_000,
        maintenant,
      }),
    ).toBe(true)
  })

  it('onglet caché : jamais utilisée, même avec un geste à l instant', () => {
    expect(
      estAttentif({ visible: false, dernierGeste: maintenant, maintenant }),
    ).toBe(false)
  })

  it('sans geste depuis le délai : en veille', () => {
    expect(
      estAttentif({
        visible: true,
        dernierGeste: maintenant - ATTENTION_DELAI_MS,
        maintenant,
      }),
    ).toBe(false)
  })

  it('juste avant le délai : encore utilisée', () => {
    expect(
      estAttentif({
        visible: true,
        dernierGeste: maintenant - ATTENTION_DELAI_MS + 1,
        maintenant,
      }),
    ).toBe(true)
  })

  it('le délai se règle', () => {
    expect(
      estAttentif({
        visible: true,
        dernierGeste: maintenant - 50,
        maintenant,
        delai: 40,
      }),
    ).toBe(false)
  })
})
