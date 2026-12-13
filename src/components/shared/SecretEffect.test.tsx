// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

import type { EffectDefinition } from '#/lib/artefact/effects/types.ts'
import { SecretEffect } from '#/components/shared/SecretEffect.tsx'
import {
  DELAI_DANS_UN_CHAMP_MS,
  DELAI_FIN_DE_MOT_MS,
  DELAI_OUBLI_MS,
  creerDetecteur,
  problemeMotCle,
  estChampSecret,
  estChampTexte,
  normaliser,
} from '#/lib/easter-eggs/detecteur.ts'

/*
 * Easter eggs « partout » (2026-09-29) : hors champ, dans tous les champs de
 * saisie, au clavier virtuel — mais JAMAIS dans un mot de passe.
 */

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  document.body.innerHTML = ''
})

function taperTouches(cible: EventTarget, mot: string) {
  for (const key of mot)
    cible.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
}

/** Ce que fait un navigateur dans un champ : keydown PUIS beforeinput. */
function taperDansChamp(champ: HTMLElement, mot: string, virtuel = false) {
  for (const lettre of mot) {
    champ.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: virtuel ? 'Unidentified' : lettre,
        bubbles: true,
      }),
    )
    champ.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: lettre,
        bubbles: true,
      }),
    )
  }
}

function monter(...motsCles: string[]) {
  const mots = motsCles.length > 0 ? motsCles : ['lina']
  // `parts` : l'effet est JOUÉ ; `loads` : son code est téléchargé (parfois
  // d'avance, dès les premières lettres).
  const parts = mots.map(() => vi.fn(() => ({ frame: () => true })))
  const loads = mots.map((keyword, i) =>
    vi.fn(() =>
      Promise.resolve<EffectDefinition>({
        id: keyword,
        label: keyword,
        hint: '',
        durationMs: 1000,
        mode: 'svg',
        create: parts[i],
      }),
    ),
  )
  render(
    <SecretEffect
      motsCles={mots.map((keyword, i) => ({ keyword, load: loads[i] }))}
    />,
  )
  return Object.assign(parts[0], { tous: parts, loads })
}

/** Laisse passer la pause qui vaut fin de mot. */
async function pause(ms = DELAI_FIN_DE_MOT_MS + 10) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

/** Tape un mot dans le détecteur pur, lettre par lettre ; rend ce qui part. */
function lettres(d: ReturnType<typeof creerDetecteur>, texte: string) {
  const partis: string[] = []
  for (const c of texte) {
    const r = d.ajouter(c)
    if (r) partis.push(r)
  }
  return partis
}

describe('détecteur', () => {
  it('ignore casse, accents ; le tiret fait partie du mot', () => {
    expect(normaliser('Chloé')).toBe('chloe')
    const d = creerDetecteur(['pierre-louis'])
    expect(lettres(d, 'Pierre-Loui')).toEqual([])
    expect(d.enAttente()).toBe(false)
    lettres(d, 'S')
    expect(d.enAttente()).toBe(true)
    expect(d.finirMot()).toBe('pierrelouis')
  })

  it('un mot-clé ne part qu’en mot entier', () => {
    const d = creerDetecteur(['lea'])
    // « nucléaire », « elle a », « lucien » : jamais.
    expect(lettres(d, 'nucléaire ')).toEqual([])
    expect(lettres(d, 'elle a ')).toEqual([])
    expect(lettres(d, 'leanne ')).toEqual([])
    expect(lettres(d, 'lea2 ')).toEqual([])
    expect(lettres(d, 'Léa ')).toEqual(['lea'])
    expect(lettres(d, "d'Léa, ")).toEqual(['lea'])
  })

  it('la fin d’un mot-clé ne forme pas un autre mot-clé (signalement du 2026-11-16)', () => {
    const d = creerDetecteur(['axelle', 'lea'])
    lettres(d, 'axelle')
    expect(d.finirMot()).toBe('axelle')
    lettres(d, 'a')
    expect(d.enAttente()).toBe(false)
    expect(d.finirMot()).toBeNull()
  })

  it('un mot-clé préfixe d’un autre : chacun a sa chance', () => {
    const d = creerDetecteur(['lea', 'leanne'])
    lettres(d, 'lea')
    expect(d.enAttente()).toBe(true)
    lettres(d, 'nne')
    expect(d.finirMot()).toBe('leanne')
    lettres(d, 'lea')
    expect(d.finirMot()).toBe('lea')
  })

  it('ignore un mot-clé de moins de 3 lettres', () => {
    const d = creerDetecteur(['a', 'le'])
    expect(d.actif).toBe(false)
    expect(lettres(d, 'a le ')).toEqual([])
  })

  it('un mot collé à des lettres déjà là ne compte pas', () => {
    const d = creerDetecteur(['lea'])
    d.marquerColle()
    lettres(d, 'lea')
    expect(d.finirMot()).toBeNull()
  })

  it('reconnaît un mot composé au clavier virtuel (texte en cours de frappe)', () => {
    const d = creerDetecteur(['lina'])
    for (const t of ['l', 'li', 'lin', 'lina']) d.composer(t)
    expect(d.enAttente()).toBe(true)
    expect(d.ajouter(' ')).toBe('lina')
  })

  it('refuse un mot-clé inutilisable', () => {
    expect(problemeMotCle('pierre-louis', [])).toBeNull()
    expect(problemeMotCle('pierre louis', [])).toMatch(/Un seul mot/)
    expect(problemeMotCle('lé', [])).toMatch(/Au moins 3/)
    expect(problemeMotCle('Chloe', ['chloé'])).toMatch(/existe déjà/)
  })

  it('classe les champs', () => {
    const mdp = document.createElement('input')
    mdp.type = 'password'
    const revele = document.createElement('input')
    revele.type = 'text'
    revele.setAttribute('autocomplete', 'new-password')
    const recherche = document.createElement('input')
    recherche.type = 'search'
    expect(estChampSecret(mdp)).toBe(true)
    expect(estChampSecret(revele)).toBe(true)
    expect(estChampSecret(recherche)).toBe(false)
    expect(estChampTexte(recherche)).toBe(true)
    expect(estChampTexte(document.createElement('textarea'))).toBe(true)
    expect(estChampTexte(document.body)).toBe(false)
  })
})

describe('SecretEffect', () => {
  it('se déclenche hors de tout champ', async () => {
    const effet = monter()
    act(() => taperTouches(document.body, 'lina'))
    await pause()
    expect(effet).toHaveBeenCalledTimes(1)
  })

  it('se déclenche dans une zone de texte, une seule fois par frappe', async () => {
    const effet = monter()
    const zone = document.body.appendChild(document.createElement('textarea'))
    act(() => taperDansChamp(zone, 'lina'))
    await pause()
    expect(effet).toHaveBeenCalledTimes(1)
  })

  it('se déclenche au clavier virtuel d’un téléphone (touche « Unidentified »)', async () => {
    const effet = monter()
    const champ = document.body.appendChild(document.createElement('input'))
    act(() => taperDansChamp(champ, 'lina', true))
    await pause()
    expect(effet).toHaveBeenCalledTimes(1)
  })

  it('n’est pas masqué par un composant qui arrête la propagation', async () => {
    const effet = monter()
    const editeur = document.body.appendChild(
      document.createElement('textarea'),
    )
    editeur.addEventListener('beforeinput', (e) => e.stopPropagation())
    editeur.addEventListener('keydown', (e) => e.stopPropagation())
    act(() => taperDansChamp(editeur, 'lina'))
    await pause()
    expect(effet).toHaveBeenCalledTimes(1)
  })

  it('ne lit JAMAIS un mot de passe, même affiché en clair', async () => {
    const effet = monter()
    const mdp = document.body.appendChild(document.createElement('input'))
    mdp.type = 'password'
    act(() => taperDansChamp(mdp, 'lina'))
    const revele = document.body.appendChild(document.createElement('input'))
    revele.setAttribute('autocomplete', 'current-password')
    act(() => taperDansChamp(revele, 'lina'))
    await pause()
    expect(effet).not.toHaveBeenCalled()
  })

  it('ne lit pas un mot de passe affiché, même sans keydown (clavier virtuel)', async () => {
    const effet = monter()
    const revele = document.body.appendChild(document.createElement('input'))
    revele.setAttribute('autocomplete', 'new-password')
    act(() => {
      for (const data of 'lina')
        revele.dispatchEvent(
          new InputEvent('beforeinput', {
            inputType: 'insertText',
            data,
            bubbles: true,
          }),
        )
    })
    await pause()
    expect(effet).not.toHaveBeenCalled()
  })

  it('une frappe dans un mot de passe vide la mémoire', async () => {
    const effet = monter()
    const mdp = document.body.appendChild(document.createElement('input'))
    mdp.type = 'password'
    act(() => {
      taperTouches(document.body, 'li')
      taperDansChamp(mdp, 'x')
      taperTouches(document.body, 'na')
    })
    await pause()
    expect(effet).not.toHaveBeenCalled()
  })

  it('« axelle » puis « a » ne déclenche pas « lea » (signalement du 2026-11-16)', async () => {
    const effet = monter('axelle', 'lea')
    act(() => taperTouches(document.body, 'axelle'))
    await pause()
    act(() => taperTouches(document.body, 'a'))
    await pause()
    expect(effet.tous[0]).toHaveBeenCalledTimes(1)
    expect(effet.tous[1]).not.toHaveBeenCalled()
  })

  it('part tout de suite sur un espace, sans attendre la pause', async () => {
    const effet = monter()
    act(() => taperTouches(document.body, 'lina '))
    await pause(0)
    expect(effet).toHaveBeenCalledTimes(1)
  })

  it('ne part pas au milieu d’une phrase qui contient le mot-clé', async () => {
    const effet = monter('lea')
    const zone = document.body.appendChild(document.createElement('textarea'))
    act(() => taperDansChamp(zone, 'elle a vu le nucléaire'))
    await pause()
    expect(effet).not.toHaveBeenCalled()
  })

  it('ne part pas en tapant au milieu d’un mot déjà écrit', async () => {
    const effet = monter('lea')
    const zone = document.body.appendChild(document.createElement('textarea'))
    zone.value = 'nuc'
    zone.setSelectionRange(3, 3)
    act(() => taperDansChamp(zone, 'lea'))
    await pause()
    expect(effet).not.toHaveBeenCalled()
  })

  it('un effacement oublie le mot', async () => {
    const effet = monter()
    act(() => {
      taperTouches(document.body, 'lin')
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }),
      )
      taperTouches(document.body, 'a')
    })
    await pause()
    expect(effet).not.toHaveBeenCalled()
  })

  it('hors champ, part à la dernière lettre, sans attendre', async () => {
    const effet = monter('axelle', 'lea')
    act(() => taperTouches(document.body, 'axelle'))
    await pause(0)
    expect(effet.tous[0]).toHaveBeenCalledTimes(1)
    // Et le mot est oublié : « a » ne finit pas « lea ».
    act(() => taperTouches(document.body, 'a'))
    await pause()
    expect(effet.tous[1]).not.toHaveBeenCalled()
  })

  it('attend la suite quand un autre mot-clé commence pareil', async () => {
    const effet = monter('lea', 'leanne')
    act(() => taperTouches(document.body, 'lea'))
    await pause(DELAI_DANS_UN_CHAMP_MS + 10)
    expect(effet.tous[0]).not.toHaveBeenCalled()
    act(() => taperTouches(document.body, 'nne'))
    await pause(0)
    expect(effet.tous[0]).not.toHaveBeenCalled()
    expect(effet.tous[1]).toHaveBeenCalledTimes(1)
  })

  it('dans un champ, attend une courte pause : « lucien » n’est pas « lucie »', async () => {
    const effet = monter('lucie')
    const zone = document.body.appendChild(document.createElement('textarea'))
    act(() => taperDansChamp(zone, 'lucie'))
    await pause(DELAI_DANS_UN_CHAMP_MS - 50)
    act(() => taperDansChamp(zone, 'n '))
    await pause()
    expect(effet).not.toHaveBeenCalled()
    act(() => taperDansChamp(zone, 'lucie'))
    await pause(DELAI_DANS_UN_CHAMP_MS + 10)
    expect(effet).toHaveBeenCalledTimes(1)
  })

  it('une lettre perdue est oubliée, le mot-clé tapé ensuite part', async () => {
    const effet = monter()
    act(() => taperTouches(document.body, 'x'))
    await pause(DELAI_OUBLI_MS + 10)
    act(() => taperTouches(document.body, 'lina'))
    await pause(0)
    expect(effet).toHaveBeenCalledTimes(1)
  })

  it('télécharge l’effet avant la dernière lettre, une seule fois', async () => {
    const effet = monter()
    act(() => taperTouches(document.body, 'li'))
    expect(effet.loads[0]).not.toHaveBeenCalled()
    act(() => taperTouches(document.body, 'n'))
    expect(effet.loads[0]).toHaveBeenCalledTimes(1)
    expect(effet).not.toHaveBeenCalled()
    act(() => taperTouches(document.body, 'a'))
    await pause(0)
    expect(effet.loads[0]).toHaveBeenCalledTimes(1)
    expect(effet).toHaveBeenCalledTimes(1)
  })
})
