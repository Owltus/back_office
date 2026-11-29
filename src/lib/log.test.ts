import { afterEach, describe, expect, it, vi } from 'vitest'

import { log } from '#/lib/log.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('log', () => {
  it('error préfixe le scope entre crochets et passe les arguments tels quels', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const erreur = new Error('boom')
    const objet = { code: 42 }

    log.error('pdj', 'purge échouée', erreur, objet)

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('[pdj]', 'purge échouée', erreur, objet)
  })

  it('warn préfixe le scope entre crochets et passe les arguments tels quels', () => {
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const valeur = ['a', 'b']

    log.warn('classeur', 'avertissement', valeur)

    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('[classeur]', 'avertissement', valeur)
  })

  it('ne touche ni à console.log ni à l autre canal', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    log.error('app', 'x')

    expect(logSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })
})
