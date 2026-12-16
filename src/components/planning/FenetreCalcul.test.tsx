// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DEFILEMENT_MS,
  FenetreCalcul,
  HAUTEUR,
  OPACITE_PROPOSITION,
  ESSAIS_MAX,
  OPACITE_ESSAI,
  PAS_CASE_MS,
  PAS_ESSAI_MS,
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
      name: 'Calcul du planning',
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
                minutes: 480,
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
    // Dans le dessin : le numéro de chaque semaine, rien d'autre (ni date,
    // ni jour).
    expect(screen.getByRole('progressbar').textContent).toBe('S45S46S47')
    expect(
      [...document.querySelectorAll('[data-semaine]')].map(
        (e) => e.textContent,
      ),
    ).toEqual(['S45', 'S46', 'S47'])
    // Un titre visible à la fenêtre.
    expect(document.querySelector('[data-titre]')?.textContent).toBe(
      'Calcul du planning',
    )
    expect(document.querySelector('[data-titre]')?.className).not.toContain(
      'sr-only',
    )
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

  it('plus de tête de lecture : aucune case ne dit où est le calcul', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    act(() => signalerAvancee(0.5))
    act(() => {
      vi.advanceTimersByTime(4_000)
    })
    for (const s of semainesVues()) {
      expect(pixels(s).every((p) => p === 'shift' || p === 'vide')).toBe(true)
      expect(s.hasAttribute('data-part')).toBe(false)
    }
  })

  it('le schéma change case par case, jamais d’un bloc', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const enCours = () => semainesVues()[1]
    const pleines = () =>
      enCours().querySelectorAll('[data-pixel=shift]').length
    const avant = pleines()
    // Une étape qui pose beaucoup : trois shifts par jour, plus rien à
    // pourvoir (toutes les colonnes pleines).
    act(() =>
      signalerAvancee(0.3, {
        jours: Array.from({ length: 7 }, () => ({
          nouveaux: Array.from({ length: 3 }, () => ({
            horaire: null,
            minutes: 480,
          })),
          gardes: 0,
          manque: 0,
        })),
        combinaisons: 10,
      }),
    )
    // Rien n'a encore bougé à l'écran ; puis les cases arrivent une à une.
    expect(pleines()).toBe(avant)
    const vus = new Set<number>()
    for (let k = 0; k < 80; k++) {
      act(() => {
        vi.advanceTimersByTime(PAS_CASE_MS)
      })
      vus.add(pleines())
    }
    expect(pleines()).toBe(7 * HAUTEUR)
    // De nombreux états intermédiaires, par petits pas.
    expect(vus.size).toBeGreaterThan(20)
    const ordre = [...vus].sort((a, b) => a - b)
    expect(ordre.every((v, i) => i === 0 || v - ordre[i - 1] <= 2)).toBe(true)
  }, 20_000)

  it('le calcul vit : des horaires à l’essai dans les cases vides', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const essais = (s: Element) => [...s.querySelectorAll('[data-pixel=essai]')]
    // Rien tant que le calcul n'a pas dit ce qu'il a à l'essai.
    act(() => {
      vi.advanceTimersByTime(PAS_ESSAI_MS * 20)
    })
    expect(essais(screen.getByRole('progressbar'))).toHaveLength(0)
    const bilan = () =>
      [...document.querySelectorAll('[data-chiffre] dd')].map(
        (e) => e.textContent,
      )
    const avant = bilan().slice(1, 3)
    const reperes = () =>
      [...semainesVues()[1].querySelectorAll('[data-jour]')].map((e) =>
        e.getAttribute('data-jour'),
      )
    const reperesAvant = reperes()
    act(() =>
      signalerAvancee(0.05, {
        jours: Array.from({ length: 7 }, () => ({
          nouveaux: [],
          gardes: 0,
          manque: 0,
        })),
        combinaisons: 0,
        partiel: true,
        candidats: Array.from({ length: 7 }, () => ['1', null]),
      }),
    )
    let vus = 0
    const jours = new Set<number>()
    for (let k = 0; k < 40; k++) {
      act(() => {
        vi.advanceTimersByTime(PAS_ESSAI_MS)
      })
      vus = Math.max(vus, essais(semainesVues()[1]).length)
      // Jamais dans une autre semaine, jamais beaucoup à la fois.
      expect(essais(semainesVues()[0])).toHaveLength(0)
      expect(essais(semainesVues()[2])).toHaveLength(0)
      const ici = essais(semainesVues()[1])
      expect(ici.length).toBeLessThanOrEqual(7 * ESSAIS_MAX)
      // Comme un puzzle : une pièce à l'essai est posée sur ce qui est déjà
      // là ou sur une autre pièce à l'essai, jamais en l'air.
      for (const e of ici) {
        const dessous = e.previousElementSibling
        if (dessous) expect(dessous.getAttribute('data-pixel')).not.toBe('vide')
      }
      jours.add(new Set(ici.map((e) => e.parentElement)).size)
    }
    // Toute la semaine travaille : plusieurs jours à la fois.
    expect(Math.max(...jours)).toBeGreaterThanOrEqual(4)
    // L'onde passe sur la semaine en cours seulement.
    const ondes = (s: Element) =>
      s.querySelectorAll('[data-colonne].planning-onde').length
    expect(ondes(semainesVues()[1])).toBe(7)
    expect(ondes(semainesVues()[0])).toBe(0)
    expect(ondes(semainesVues()[2])).toBe(0)
    expect(vus).toBeGreaterThan(0)
    const un = essais(semainesVues()[1])[0] as HTMLElement | undefined
    if (un) {
      expect(un.getAttribute('data-legende')).toBe('Horaire à l’essai')
      expect(un.style.opacity).toBe(String(OPACITE_ESSAI))
    }
    // Ce n'est pas un planning : ni les chiffres ni les repères ne bougent.
    expect(bilan().slice(1, 3)).toEqual(avant)
    expect(reperes()).toEqual(reperesAvant)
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

  it('temps réel : la semaine en cours montre le planning provisoire du calcul', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={{
          ...carte,
          horaires: new Map([
            ['7', { couleur: '#0000ff', libelle: 'Shift de nuit', nuit: true }],
          ]),
        }}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const enCours = () => semainesVues()[1]
    const jours = (e: Element) =>
      [...e.querySelectorAll('[data-jour]')].map((x) =>
        x.getAttribute('data-jour'),
      )
    expect(chiffres().combinaisons).toBe('0')
    // Une étape résolue : le lundi garde son shift validé et reçoit une
    // nuit ; il ne manque plus rien ce jour-là, une place le mardi.
    const vide = { nouveaux: [], gardes: 0, manque: 0 }
    act(() =>
      signalerAvancee(0.2, {
        jours: [
          {
            nouveaux: [{ horaire: '7', minutes: 420 }],
            gardes: 1,
            manque: 0,
          },
          { ...vide, manque: 1 },
          vide,
          vide,
          vide,
          vide,
          vide,
        ],
        combinaisons: 1200,
      }),
    )
    // Les combinaisons montent à chaque étape : le compteur défile vers le
    // vrai chiffre, sans jamais le dépasser, et finit dessus.
    const lu = () => Number(chiffres().combinaisons?.replace(/\s/g, ''))
    act(() => {
      vi.advanceTimersByTime(DEFILEMENT_MS / 2)
    })
    expect(lu()).toBeGreaterThan(0)
    expect(lu()).toBeLessThan(1200)
    // Le temps que les cases et les chiffres arrivent, un à un.
    act(() => {
      vi.advanceTimersByTime(4_000)
    })
    expect(lu()).toBe(1200)
    const lundi = [...enCours().querySelectorAll('[data-colonne]')][0]
    // Colonne pleine.
    expect(lundi.querySelectorAll('[data-pixel=vide]')).toHaveLength(0)
    const cases = [...lundi.querySelectorAll<HTMLElement>('[data-pixel=shift]')]
    const legendes = cases.map((c) => c.getAttribute('data-legende'))
    expect(legendes).toContain('Shift de nuit, en proposition')
    expect(legendes).toContain('Shift du matin, validé')
    // Les chiffres suivent le schéma : la semaine en cours a 8 h gardées et
    // 7 h posées, les deux autres 8 h chacune ; 1 + 3 + 1 places.
    expect(chiffres().heures).toBe('31 h')
    expect(chiffres().places).toBe('5')
    // Les repères : carrés, verts ou rouges dès qu'il y a un résultat.
    expect(jours(enCours())).toEqual([
      'ok',
      'manque',
      'ok',
      'ok',
      'ok',
      'ok',
      'ok',
    ])
    const rouge = enCours().querySelector('[data-jour=manque]') as HTMLElement
    expect(rouge.className).toContain('bg-red-500')
    expect(rouge.className).not.toContain('rounded-full')
    // Les semaines pas encore calculées n'ont pas de résultat.
    expect(jours(semainesVues()[2])).toContain('attente')
    act(() =>
      signalerAvancee(0.4, {
        jours: Array.from({ length: 7 }, () => vide),
        combinaisons: 1200,
      }),
    )
    act(() => {
      vi.advanceTimersByTime(DEFILEMENT_MS / 2)
    })
    expect(lu()).toBeGreaterThan(1200)
    expect(lu()).toBeLessThan(2400)
    act(() => {
      vi.advanceTimersByTime(DEFILEMENT_MS)
    })
    expect(lu()).toBe(2400)
    // L'étape suivante peut changer le planning provisoire.
    act(() => {
      vi.advanceTimersByTime(4_000)
    })
    expect([...enCours().querySelectorAll('[data-pixel=shift]')]).toHaveLength(
      0,
    )
  })

  it('quatre chiffres : un titre court, l’explication au survol', () => {
    render(
      <FenetreCalcul
        calcul={avecCarte}
        carte={carte}
        onArreter={() => {}}
        maintenant={horloge}
      />,
    )
    const cartes = [...document.querySelectorAll('[data-chiffre]')]
    expect(cartes.map((e) => e.querySelector('dt')?.textContent)).toEqual([
      'Temps',
      'Heures',
      'À pourvoir',
      'Combinaisons',
    ])
    for (const e of cartes) {
      expect(
        e.querySelector('dt')!.textContent!.split(' ').length,
      ).toBeLessThan(3)
      expect(e.getAttribute('data-legende')!.length).toBeGreaterThan(30)
    }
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
      heures: '24 h',
      places: '5',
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
    const fenetre = screen.getByRole('alertdialog', {
      name: 'Planning calculé',
    })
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
      heures: '24 h',
      places: '5',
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
      [...e.querySelectorAll(s)].map((x) => x.getAttribute('data-legende'))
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
    for (const x of titres(screen.getByRole('progressbar'), '[data-legende]'))
      expect(x).not.toMatch(/\d|lundi|mardi|jour /i)
    // L'infobulle de l'app, jamais celle du navigateur.
    expect(
      screen.getByRole('alertdialog').querySelectorAll('[title]'),
    ).toHaveLength(0)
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
