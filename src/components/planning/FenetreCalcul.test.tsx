// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  casePour,
  FenetreCalcul,
  HAUTEUR,
  OPACITE_PROPOSITION,
  PAS_MS,
} from '#/components/planning/FenetreCalcul.tsx'
import type { CarteCalcul } from '#/components/planning/carteCalcul.ts'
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

  const lundis = ['2026-11-02', '2026-11-09', '2026-11-16']
  /** Trois semaines. Chaque lundi : un shift rouge (en proposition la 3e
   * semaine) et une place à pourvoir. Le jeudi de la 1re : 2 places à
   * pourvoir, rien de posé. Le reste : vide. */
  const carte: CarteCalcul = {
    lundis,
    jours: Array.from({ length: 21 }, (_, k) =>
      k % 7 === 0
        ? {
            pieces: [
              {
                couleur: '#ff0000',
                proposition: k === 14,
                libelle: 'Shift du matin',
              },
            ],
            manque: 1,
          }
        : { pieces: [], manque: k === 3 ? 2 : 0 },
    ),
  }
  const avecCarte = { ...mois, n: 3, lundis }
  const semainesVues = () => [...screen.getByRole('progressbar').children]
  const chiffres = () =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-chiffre]')].map((e) => [
        e.getAttribute('data-chiffre'),
        e.querySelector('dd')?.textContent,
      ]),
    )
  const pixels = (l: Element) =>
    [...l.querySelectorAll('[data-pixel]')].map((e) =>
      e.getAttribute('data-pixel'),
    )

  it('le planning en schéma : semaines en paquets, 7 jours, pièces déjà là', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const s = semainesVues()
    expect(s.map((e) => e.getAttribute('data-etat'))).toEqual([
      'faite',
      'en-cours',
      'a-faire',
    ])
    for (const e of s) {
      expect(e.querySelectorAll('[data-colonne]')).toHaveLength(7)
      expect(pixels(e)).toHaveLength(7 * HAUTEUR)
    }
    // Lundi : un shift pour une place à pourvoir = la moitié de la colonne
    // (7 cases : 4 pleines).
    expect(pixels(s[0]).slice(0, HAUTEUR)).toEqual([
      'shift',
      'shift',
      'shift',
      'shift',
      'vide',
      'vide',
      'vide',
    ])
    // Le shift porte la couleur de son horaire ; en proposition, plus pâle.
    const p0 = s[0].querySelector('[data-pixel=shift]') as HTMLElement
    expect(p0.style.background).toBe('rgb(255, 0, 0)')
    expect(p0.style.opacity).toBe('1')
    expect(
      (s[2].querySelector('[data-pixel=shift]') as HTMLElement).style.opacity,
    ).toBe(String(OPACITE_PROPOSITION))
    // Aucune date, aucun texte dans le dessin.
    expect(screen.getByRole('progressbar').textContent).toBe('')
  })

  it('un trait par jour : vert tenu, orange à pourvoir, une fois la semaine faite', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const jours = (e: Element) =>
      [...e.querySelectorAll('[data-jour]')].map((x) =>
        x.getAttribute('data-jour'),
      )
    const s = semainesVues()
    expect(jours(s[0])).toEqual([
      'manque',
      'ok',
      'ok',
      'manque',
      'ok',
      'ok',
      'ok',
    ])
    expect(new Set(jours(s[2]))).toEqual(new Set(['attente']))
    expect(jours(s[1])).toHaveLength(7)
  })

  it('la tête de lecture suit l’avancée réelle du calcul', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const enCours = () => semainesVues()[1]
    const total = 7 * HAUTEUR
    // Rien de fait : la tête reste sur la première case, quel que soit le
    // temps passé, et rien n'est marqué lu.
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 40)
    })
    expect(pixels(enCours()).filter((p) => p === 'vue')).toHaveLength(0)
    expect(enCours().querySelectorAll('[data-jour=lu]')).toHaveLength(0)
    // La moitié : elle avance case par case jusqu'à la moitié, pas plus.
    act(() => signalerAvancee(0.5))
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 4)
    })
    expect(pixels(enCours()).indexOf('tete')).toBe(4)
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 100)
    })
    const apres = pixels(enCours())
    const tete = apres.indexOf('tete')
    const moitie = casePour(0.5, total)
    expect(tete === moitie || tete === -1).toBe(true)
    // Les pièces en place restent ; les cases vides passées s'éclairent.
    expect(apres.slice(0, 4)).toEqual(['shift', 'shift', 'shift', 'shift'])
    expect(apres[4]).toBe('vue')
    expect(apres.slice(moitie + 1).includes('vue')).toBe(false)
    // Trois jours entièrement lus sur sept.
    expect(enCours().querySelectorAll('[data-jour=lu]')).toHaveLength(3)
    // Une avancée qui reviendrait en arrière ne fait pas reculer la tête.
    act(() => signalerAvancee(0.2))
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 20)
    })
    expect(pixels(enCours())[moitie - 1]).toBe('vue')
    // Seule la semaine en cours a une tête.
    expect(pixels(semainesVues()[0]).includes('tete')).toBe(false)
    expect(pixels(semainesVues()[2]).includes('tete')).toBe(false)
  })

  it('seules les semaines calculées sont montrées (2026-12-16)', () => {
    // La carte du mois a trois semaines ; le calcul n'en vise que deux.
    render(
      <FenetreCalcul
        calcul={{
          ...mois,
          i: 1,
          n: 2,
          lundi: lundis[1],
          lundis: lundis.slice(1),
        }}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    expect(semainesVues().map((e) => e.getAttribute('data-etat'))).toEqual([
      'en-cours',
      'a-faire',
    ])
    // La 3e semaine de la carte : son shift du lundi est en proposition.
    expect(
      (semainesVues()[1].querySelector('[data-pixel=shift]') as HTMLElement)
        .style.opacity,
    ).toBe(String(OPACITE_PROPOSITION))
  })

  it('une semaine est un carré : 7 jours sur 7 cases (2026-12-16)', () => {
    expect(HAUTEUR).toBe(7)
  })

  it('toutes les cases ont la même taille, repères des jours compris', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const tailles = new Set(
      [
        ...screen
          .getByRole('progressbar')
          .querySelectorAll<HTMLElement>('[data-pixel], [data-jour]'),
      ].map((e) => `${e.style.width}×${e.style.height}`),
    )
    expect([...tailles]).toEqual(['14px×14px'])
  })

  it('à la fin, la fenêtre reste : résultat, temps, ce qui a été examiné', () => {
    const { rerender } = render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const avant = screen.getByRole('alertdialog')
    // Pendant le calcul : les mêmes chiffres, déjà là (ce que le schéma
    // montre à l'instant).
    expect(chiffres()).toEqual({
      temps: '0:00',
      combinaisons: '0',
    })
    t = 222_000
    rerender(
      <FenetreCalcul
        calcul={null}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const fenetre = screen.getByRole('alertdialog', { name: 'Calcul terminé' })
    // La MÊME fenêtre : ni fermée ni rouverte entre le calcul et le résultat.
    expect(fenetre).toBe(avant)
    // Toutes les semaines sont faites, plus de tête de lecture.
    expect(semainesVues().map((e) => e.getAttribute('data-etat'))).toEqual([
      'faite',
      'faite',
      'faite',
    ])
    expect(fenetre.querySelector('[data-pixel=tete]')).toBeNull()
    const bilan = fenetre.querySelector('[data-bilan]')!
    expect(bilan.textContent).toContain('3:42')
    // Refusés (2026-12-16) : les deux libellés incompris.
    expect(bilan.textContent).not.toContain('Shifts possibles comparés')
    expect(bilan.textContent).not.toContain('Pistes')
    expect(chiffres()).toEqual({
      temps: '3:42',
      combinaisons: '0',
    })
    expect(
      screen.queryByRole('button', { name: 'Arrêter le calcul' }),
    ).toBeNull()
    // Elle ne se ferme que sur « Fermer ».
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.queryByRole('alertdialog')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('après « Arrêter le calcul », elle se ferme sans bilan', () => {
    const { rerender } = render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Arrêter le calcul' }))
    rerender(
      <FenetreCalcul
        calcul={null}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    expect(screen.queryByRole('alertdialog')).toBeNull()
    // Un nouveau calcul repart d'un bouton actif.
    rerender(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    expect(
      screen.getByRole('button', { name: 'Arrêter le calcul' }),
    ).toHaveProperty('disabled', false)
  })

  it('chaque case dit ce qu’elle est au survol (2026-12-16)', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const titres = (e: Element, s: string) =>
      [...e.querySelectorAll(s)].map((x) => x.getAttribute('title'))
    const s = semainesVues()
    // Semaine faite : shifts, places à pourvoir, jours tenus ou non.
    expect(titres(s[0], '[data-pixel]').slice(0, 5)).toEqual([
      'Shift du matin, validé',
      'Shift du matin, validé',
      'Shift du matin, validé',
      'Shift du matin, validé',
      'Place à pourvoir',
    ])
    expect(titres(s[0], '[data-pixel]')[HAUTEUR]).toBe('Rien de prévu')
    expect(titres(s[0], '[data-jour]').slice(0, 4)).toEqual([
      'Il reste des places à pourvoir',
      'Toutes les places sont tenues',
      'Toutes les places sont tenues',
      'Il reste des places à pourvoir',
    ])
    expect(titres(s[2], '[data-pixel=shift]')[0]).toBe(
      'Shift du matin, en proposition',
    )
    expect(titres(s[2], '[data-jour]')[0]).toBe('Pas encore calculé')
    // Ce que la couleur représente : jamais une heure ni un jour.
    for (const x of titres(screen.getByRole('progressbar'), '[title]'))
      expect(x).not.toMatch(/\d|lundi|mardi|jour /i)
    // La tête de lecture : blanche, aucune couleur d'horaire.
    act(() => signalerAvancee(0.5))
    act(() => {
      vi.advanceTimersByTime(PAS_MS * 6)
    })
    const tete = s[1].querySelector('[data-pixel=tete]') as HTMLElement
    expect(tete.getAttribute('title')).toBe('Le calcul en est ici')
    expect(tete.className).toContain('bg-white')
    expect(tete.className).not.toContain('amber')
    expect(titres(s[1], '[data-pixel=vue]')[0]).toBe('Déjà passé par le calcul')
  })

  it('la tête n’est jamais sur la dernière case avant la fin', () => {
    expect(casePour(0, 49)).toBe(0)
    expect(casePour(0.5, 49)).toBe(24)
    expect(casePour(1, 49)).toBe(48)
  })

  it('le temps du calcul avance, sans repartir à zéro à chaque semaine', () => {
    const { rerender } = render(
      <FenetreCalcul calcul={mois} onArreter={() => {}} maintenant={horloge} />,
    )
    const temps = () => chiffres().temps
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
    expect(temps()).toBe('1:20')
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
    expect(screen.getByRole('alertdialog').querySelectorAll('p')).toHaveLength(
      0,
    )
  })

  it('avec l’horloge par défaut, le temps avance aussi', () => {
    // Une horloge neuve à chaque rendu remettait le compte à zéro.
    vi.setSystemTime(0)
    render(<FenetreCalcul calcul={mois} onArreter={() => {}} />)
    act(() => {
      vi.advanceTimersByTime(6_000)
    })
    expect(chiffres().temps).toBe('0:06')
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
