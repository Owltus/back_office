// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useAttention } from '#/components/parking/useAttention.ts'
import {
  ATTENTION_CONTROLE_MS,
  ATTENTION_DELAI_MS,
} from '#/lib/parking/attention.ts'

function rendreVisible(visible: boolean) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (visible ? 'visible' : 'hidden'),
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useAttention', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    rendreVisible(true)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('page affichée : utilisée au départ', () => {
    const { result } = renderHook(() => useAttention())
    expect(result.current).toBe(true)
  })

  it('sans geste pendant le délai : passe en veille', () => {
    const { result } = renderHook(() => useAttention())
    act(() => {
      vi.advanceTimersByTime(ATTENTION_DELAI_MS + ATTENTION_CONTROLE_MS)
    })
    expect(result.current).toBe(false)
  })

  it('des gestes réguliers gardent la page utilisée', () => {
    const { result } = renderHook(() => useAttention())
    for (let i = 0; i < 4; i++) {
      act(() => {
        vi.advanceTimersByTime(ATTENTION_DELAI_MS / 2)
        window.dispatchEvent(new Event('pointermove'))
      })
    }
    expect(result.current).toBe(true)
  })

  it('un geste sort de la veille aussitôt', () => {
    const { result } = renderHook(() => useAttention())
    act(() => {
      vi.advanceTimersByTime(ATTENTION_DELAI_MS + ATTENTION_CONTROLE_MS)
    })
    expect(result.current).toBe(false)
    act(() => {
      window.dispatchEvent(new Event('keydown'))
    })
    expect(result.current).toBe(true)
  })

  it('onglet caché : en veille aussitôt, et un geste n y change rien', () => {
    const { result } = renderHook(() => useAttention())
    act(() => rendreVisible(false))
    expect(result.current).toBe(false)
    act(() => {
      window.dispatchEvent(new Event('pointermove'))
    })
    expect(result.current).toBe(false)
  })

  it('revenir sur l onglet compte comme un geste', () => {
    const { result } = renderHook(() => useAttention())
    act(() => rendreVisible(false))
    act(() => {
      vi.advanceTimersByTime(ATTENTION_DELAI_MS * 2)
    })
    act(() => rendreVisible(true))
    expect(result.current).toBe(true)
  })
})
