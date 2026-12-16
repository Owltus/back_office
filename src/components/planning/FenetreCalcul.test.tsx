// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FenetreCalcul } from '#/components/planning/FenetreCalcul.tsx'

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

  it('une ligne par semaine : ses jours, sa barre, son état (2026-12-16)', () => {
    render(
      <FenetreCalcul
        calcul={{
          ...mois,
          lundis: [
            '2026-11-02',
            '2026-11-09',
            '2026-11-16',
            '2026-11-23',
            '2026-11-30',
          ],
        }}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const lignes = [...screen.getByRole('progressbar').children]
    expect(lignes.map((e) => e.firstElementChild?.textContent)).toEqual([
      '2 – 8',
      '9 – 15',
      '16 – 22',
      '23 – 29',
      '30 – 6',
    ])
    // Faite : barre verte et coche. En cours : la bande et le temps. À
    // venir : rien.
    expect(lignes[0].querySelector('.bg-emerald-500')).not.toBeNull()
    expect(lignes[0].querySelector('svg')).not.toBeNull()
    expect(lignes[1].querySelector('.planning-calcul-bande')).not.toBeNull()
    expect(lignes[1].querySelector('[data-avancee]')?.textContent).toBe('0:00')
    expect(lignes[2].querySelector('.planning-calcul-bande')).toBeNull()
    expect(lignes[2].querySelector('[data-avancee]')).toBeNull()
    expect(document.querySelectorAll('.planning-calcul-bande')).toHaveLength(1)
  })

  it('sans la liste des lundis, des semaines qui se suivent', () => {
    render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    expect(
      [...screen.getByRole('progressbar').children].map(
        (e) => e.firstElementChild?.textContent,
      ),
    ).toEqual(['2 – 8', '9 – 15', '16 – 22', '23 – 29', '30 – 6'])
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
    expect(screen.getByRole('alertdialog').querySelector('p')).toBeNull()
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
