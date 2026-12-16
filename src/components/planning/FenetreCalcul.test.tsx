// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CASES,
  eparpiller,
  FenetreCalcul,
  PAS_MS,
  casesPour,
  dessiner,
} from '#/components/planning/FenetreCalcul.tsx'
import { signalerAvancee } from '#/lib/planning/solveur.ts'

afterEach(cleanup)

describe('FenetreCalcul (demande utilisateur du 2026-11-03)', () => {
  let t = 0
  const horloge = () => t
  beforeEach(() => {
    t = 0
    signalerAvancee(0)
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
    expect(new Set(cases(lignes[1]))).toEqual(
      new Set(['vide', 'eparse', 'lue']),
    )
    // Aucune date : le seul texte est le temps écoulé.
    expect(screen.getByRole('progressbar').textContent).toBe('')
    expect(screen.getByRole('alertdialog').textContent).not.toMatch(/\d – \d/)
  })

  it('les cases rangées suivent l’avancée réelle du calcul', () => {
    render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    const cases = () =>
      [
        ...[...screen.getByRole('progressbar').children][1].querySelectorAll(
          '[data-case]',
        ),
      ].map((e) => e.getAttribute('data-case'))
    const rangees = () =>
      cases().filter((c) => c === 'rangee' || c === 'posee').length
    // Rien de fait : rien de rangé, quel que soit le temps passé.
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 50)
    })
    expect(rangees()).toBe(0)
    // La moitié : les cases se rangent une à une jusqu'à la moitié, pas plus.
    act(() => signalerAvancee(0.5))
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 10)
    })
    expect(rangees()).toBe(10)
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 200)
    })
    expect(rangees()).toBe(CASES / 2)
    // À la suite, au début de la bande.
    expect(
      cases()
        .slice(0, CASES / 2)
        .every((c) => c === 'rangee'),
    ).toBe(true)
    // Une avancée qui reviendrait en arrière ne retire rien.
    act(() => signalerAvancee(0.2))
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 20)
    })
    expect(rangees()).toBe(CASES / 2)
  })

  it('la bande n’est jamais pleine avant la fin de la semaine', () => {
    expect(casesPour(0)).toBe(0)
    expect(casesPour(0.5)).toBe(CASES / 2)
    expect(casesPour(1)).toBe(CASES - 1)
    const fond = eparpiller(() => 0.3)
    expect(dessiner(fond, 3, true, 7).slice(0, 8)).toEqual([
      'rangee',
      'rangee',
      'posee',
      'eparse',
      'eparse',
      'eparse',
      'eparse',
      'lue',
    ])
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
