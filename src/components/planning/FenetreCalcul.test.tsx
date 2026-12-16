// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CASES,
  eparpiller,
  FenetreCalcul,
  PAS_MS,
  ranger,
} from '#/components/planning/FenetreCalcul.tsx'

afterEach(cleanup)

describe('FenetreCalcul (demande utilisateur du 2026-11-03)', () => {
  let t = 0
  const horloge = () => t
  beforeEach(() => {
    t = 0
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  const mois = {
    titre: 'Compléter le mois',
    i: 2,
    n: 5,
    lundi: '2026-11-09',
  }

  it('fermée sans calcul', () => {
    render(<FenetreCalcul calcul={null} onArreter={() => {}} />)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('montre les semaines faites, sans date ni consigne', () => {
    render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    const fenetre = screen.getByRole('alertdialog', {
      name: 'Compléter le mois',
    })
    // Refusé (2026-11-03) : ni date, ni durée promise, ni consigne.
    for (const mot of ['novembre', 'min au plus', 'proposition'])
      expect(fenetre.textContent).not.toContain(mot)
    const barre = screen.getByRole('progressbar')
    expect(barre.getAttribute('aria-valuenow')).toBe('1')
    expect(barre.getAttribute('aria-valuemax')).toBe('5')
    const etats = [...barre.children].map((e) => e.getAttribute('data-etat'))
    expect(etats).toEqual([
      'faite',
      'en-cours',
      'a-faire',
      'a-faire',
      'a-faire',
    ])
  })

  it('une bande de cases par semaine, sans date (2026-12-16)', () => {
    render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    const lignes = [...screen.getByRole('progressbar').children]
    const cases = (l: Element) =>
      [...l.querySelectorAll('[data-case]')].map((e) =>
        e.getAttribute('data-case'),
      )
    for (const l of lignes) expect(cases(l)).toHaveLength(CASES)
    // Faite : tout en vert. À venir : tout éteint. En cours : en désordre.
    expect(new Set(cases(lignes[0]))).toEqual(new Set(['faite']))
    expect(new Set(cases(lignes[2]))).toEqual(new Set(['vide']))
    expect(new Set(cases(lignes[1]))).toEqual(new Set(['vide', 'eparse']))
    // Aucune date : le seul texte est le temps écoulé.
    expect(screen.getByRole('progressbar').textContent).toBe('')
    expect(screen.getByRole('alertdialog').textContent).not.toMatch(/\d – \d/)
  })

  it('les cases de la semaine en cours se rangent, puis une passe repart', () => {
    render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    const cases = () =>
      [...screen.getByRole('progressbar').children][1].querySelectorAll(
        '[data-case]',
      )
    const compte = (c: string) =>
      [...cases()].filter((e) => e.getAttribute('data-case') === c).length
    const eparses = compte('eparse')
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 10)
    })
    expect(compte('rangee')).toBeGreaterThan(5)
    expect(compte('posee')).toBe(1)
    // Rien ne se perd : une case rangée est une case qui était éparse.
    expect(compte('eparse') + compte('rangee') + compte('posee')).toBe(eparses)
    // Les cases rangées sont à la suite, au début.
    const etats = [...cases()].map((e) => e.getAttribute('data-case'))
    const n = compte('rangee')
    expect(etats.slice(0, n).every((c) => c === 'rangee')).toBe(true)
  })

  it('ranger : fin de passe quand tout est à sa place', () => {
    let c: ReturnType<typeof eparpiller> | null = eparpiller(() => 0.3)
    expect(c.every((x) => x === 'eparse')).toBe(true)
    let gestes = 0
    while (c && gestes < CASES * 3) {
      const suite = ranger(c)
      if (!suite) break
      c = suite
      gestes++
    }
    expect(ranger(c!)).toBeNull()
    expect(gestes).toBeLessThanOrEqual(CASES + 1)
    expect(c!.filter((x) => x === 'rangee' || x === 'posee')).toHaveLength(
      CASES,
    )
  })

  it('le temps de la semaine en cours avance, et repart à zéro', () => {
    const { rerender } = render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    const temps = () => document.querySelector('[data-avancee]')?.textContent
    expect(temps()).toBe('0:00')
    act(() => {
      t = 80_000
      vi.advanceTimersByTime(500)
    })
    expect(temps()).toBe('1:20')
    rerender(
      <FenetreCalcul
        calcul={{ ...mois, i: 3, lundi: '2026-11-16' }}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    expect(temps()).toBe('0:00')
  })

  it('aucune phrase, même quand le calcul dure', () => {
    render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    act(() => {
      t = 400_000
      vi.advanceTimersByTime(500)
    })
    expect(screen.queryByRole('status')).toBeNull()
    expect(
      screen.getByRole('alertdialog').querySelectorAll('p:not([data-avancee])'),
    ).toHaveLength(0)
  })

  it('avec l’horloge par défaut, le temps avance aussi', () => {
    // Une horloge neuve à chaque rendu remettait le compte à zéro.
    vi.setSystemTime(0)
    render(<FenetreCalcul calcul={mois} onArreter={() => {}} />)
    act(() => {
      vi.advanceTimersByTime(6_000)
    })
    expect(document.querySelector('[data-avancee]')?.textContent).toBe('0:06')
  })

  it('Arrêter le calcul appelle l’arrêt une fois, puis attend', () => {
    const onArreter = vi.fn()
    render(
      <FenetreCalcul
        calcul={mois}
        onArreter={onArreter}
        maintenant={horloge}
      />,
    )
    const bouton = screen.getByRole('button', { name: 'Arrêter le calcul' })
    expect(document.activeElement).toBe(bouton)
    fireEvent.click(bouton)
    fireEvent.click(bouton)
    expect(onArreter).toHaveBeenCalledTimes(1)
    expect(
      screen.getByRole('button', { name: 'Arrêt en cours…' }),
    ).toHaveProperty('disabled', true)
  })

  it('Échap ne ferme pas la fenêtre', () => {
    const onArreter = vi.fn()
    render(
      <FenetreCalcul
        calcul={mois}
        onArreter={onArreter}
        maintenant={horloge}
      />,
    )
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(onArreter).not.toHaveBeenCalled()
  })
})
