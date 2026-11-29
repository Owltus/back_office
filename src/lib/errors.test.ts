import { describe, expect, it } from 'vitest'

import { errorMessage, messageErreur } from '#/lib/errors.ts'

describe('messageErreur (moteur commun)', () => {
  const regle = {
    droits: (action: string) => `${action} : droits refusés.`,
  }

  it('applique la phrase de droits du domaine pour un 42501', () => {
    expect(messageErreur({ code: '42501' }, 'Envoi', regle)).toBe(
      'Envoi : droits refusés.',
    )
  })

  it('une règle de domaine passe avant les familles de codes', () => {
    const avecCode = {
      ...regle,
      parCode: (err: unknown) =>
        (err as { code?: string }).code === '23505' ? 'Propre.' : null,
    }
    expect(messageErreur({ code: '23505' }, 'Envoi', avecCode)).toBe('Propre.')
    expect(messageErreur({ code: '23514' }, 'Envoi', avecCode)).toBe(
      'Envoi : la base a refusé ces données.',
    )
  })

  it("n'expose jamais le message brut d'une erreur de la base", () => {
    expect(
      messageErreur(
        { code: 'P0001', message: 'table secrète' },
        'Envoi',
        regle,
      ),
    ).toBe('Envoi. Réessayez dans un instant.')
  })
})

describe('errorMessage', () => {
  it("lit le message d'une Error", () => {
    expect(errorMessage(new Error('boum'))).toBe('boum')
  })

  it('rend une chaîne telle quelle', () => {
    expect(errorMessage('boum')).toBe('boum')
  })

  /* Le cas qui motive cette fonction : PostgREST renvoie un objet ORDINAIRE,
   * pas une Error. `String(err)` y répondait « [object Object] », et l'écran
   * affichait cette chaîne à l'utilisateur. Erreur réellement observée le
   * 2026-07-10 sur `pms_daily_metrics` (table alors absente). */
  it('lit le message d’un PostgrestError, qui n’est PAS une Error', () => {
    const postgrestError = {
      code: 'PGRST205',
      details: null,
      hint: "Perhaps you meant the table 'public.daily_reports'",
      message: "Could not find the table 'public.pms_daily_metrics'",
    }
    expect(postgrestError instanceof Error).toBe(false)
    expect(String(postgrestError)).toBe('[object Object]')
    expect(errorMessage(postgrestError)).toBe(
      "Could not find the table 'public.pms_daily_metrics'",
    )
  })

  it('ne renvoie jamais une chaîne vide', () => {
    expect(errorMessage(new Error(''))).toBe('erreur inconnue')
    expect(errorMessage({ message: '' })).toBe('erreur inconnue')
    expect(errorMessage('')).toBe('erreur inconnue')
  })

  it('supporte null, undefined et les formes inattendues', () => {
    expect(errorMessage(null)).toBe('erreur inconnue')
    expect(errorMessage(undefined)).toBe('erreur inconnue')
    expect(errorMessage(42)).toBe('erreur inconnue')
    expect(errorMessage({ message: { nested: true } })).toBe('erreur inconnue')
  })
})
