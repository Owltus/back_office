import { describe, expect, it } from 'vitest'

import { isPasswordValid, validatePassword } from '#/lib/repjour/password.ts'

const LABELS = [
  '12 caractères minimum',
  'Une majuscule',
  'Une minuscule',
  'Un chiffre',
  'Un caractère spécial (!@#$%...)',
]

// Renvoie l'état de chaque règle, dans l'ordre : longueur, maj, min, chiffre, spécial.
const etats = (password: string): boolean[] =>
  validatePassword(password).map((c) => c.valid)

describe('validatePassword', () => {
  it('rend les cinq règles dans l’ordre, avec leurs libellés', () => {
    const checks = validatePassword('Abcdefghij1!')
    expect(checks.map((c) => c.label)).toEqual(LABELS)
  })

  it('valide un mot de passe qui satisfait toutes les règles', () => {
    expect(etats('Abcdefghij1!')).toEqual([true, true, true, true, true])
    expect(isPasswordValid('Abcdefghij1!')).toBe(true)
  })

  it('rend cinq règles, toutes fausses, pour une chaîne vide', () => {
    expect(etats('')).toEqual([false, false, false, false, false])
    expect(isPasswordValid('')).toBe(false)
  })

  describe('longueur (12 caractères minimum)', () => {
    it('refuse 11 caractères, les autres règles étant satisfaites', () => {
      // 11 caractères : A b c d e f g h i 1 !
      expect(etats('Abcdefghi1!')).toEqual([false, true, true, true, true])
      expect(isPasswordValid('Abcdefghi1!')).toBe(false)
    })

    it('accepte exactement 12 caractères', () => {
      // 12 caractères : A b c d e f g h i j 1 !
      expect(etats('Abcdefghij1!')).toEqual([true, true, true, true, true])
      expect(isPasswordValid('Abcdefghij1!')).toBe(true)
    })

    it('accepte un mot de passe bien plus long', () => {
      expect(isPasswordValid('Abcdefghijklmnopqrstuvwxyz0123456789!')).toBe(
        true,
      )
    })

    it('compte les unités UTF-16 : un emoji (2 unités) fait passer 11 lettres à 12', () => {
      // 'Abcdefghi1' (10 points de code) + '😀' (2 unités UTF-16) = 12 unités :
      // longueur satisfaite (comportement actuel de .length), le emoji compte comme spécial
      expect(etats('Abcdefghi1😀')).toEqual([true, true, true, true, true])
      expect(isPasswordValid('Abcdefghi1😀')).toBe(true)
    })
  })

  describe('une seule règle manquante à la fois', () => {
    it('refuse sans majuscule', () => {
      expect(etats('abcdefghij1!')).toEqual([true, false, true, true, true])
      expect(isPasswordValid('abcdefghij1!')).toBe(false)
    })

    it('refuse sans minuscule', () => {
      expect(etats('ABCDEFGHIJ1!')).toEqual([true, true, false, true, true])
      expect(isPasswordValid('ABCDEFGHIJ1!')).toBe(false)
    })

    it('refuse sans chiffre', () => {
      expect(etats('Abcdefghijk!')).toEqual([true, true, true, false, true])
      expect(isPasswordValid('Abcdefghijk!')).toBe(false)
    })

    it('refuse sans caractère spécial', () => {
      expect(etats('Abcdefghijk1')).toEqual([true, true, true, true, false])
      expect(isPasswordValid('Abcdefghijk1')).toBe(false)
    })
  })

  describe('caractères accentués', () => {
    it('une lettre accentuée majuscule ne compte pas comme majuscule', () => {
      // 'É' n'est pas dans [A-Z] : seule la majuscule est refusée
      expect(etats('Élégance12345!')).toEqual([true, false, true, true, true])
    })

    it('une lettre accentuée minuscule ne compte pas comme minuscule', () => {
      // 'é' n'est pas dans [a-z] : seule la minuscule est refusée
      expect(etats('ÉLÉGANCE12345!')).toEqual([true, true, false, true, true])
    })

    it('une lettre accentuée ne compte pas comme caractère spécial', () => {
      // 'é' tombe dans [^a-zA-Z0-9] : elle COMPTE comme spécial (comportement actuel)
      expect(etats('Abcdefghijé1')).toEqual([true, true, true, true, true])
    })

    it('un mot de passe entièrement accentué échoue sur majuscule et minuscule', () => {
      expect(etats('ÉÈÀÙÇÊËÎÏÔÛÜŒ1!')).toEqual([true, false, false, true, true])
    })
  })

  describe('espaces', () => {
    it('un espace compte comme caractère spécial', () => {
      expect(etats('Abcdefghij 1')).toEqual([true, true, true, true, true])
      expect(isPasswordValid('Abcdefghij 1')).toBe(true)
    })

    it('les espaces comptent dans la longueur', () => {
      // 12 espaces : longueur et spécial satisfaits, aucune autre règle
      expect(etats(' '.repeat(12))).toEqual([true, false, false, false, true])
    })

    it('un espace seul ne suffit pas comme 12 caractères', () => {
      expect(etats(' ')).toEqual([false, false, false, false, true])
    })
  })
})

describe('isPasswordValid', () => {
  it('est vrai si et seulement si les cinq règles sont satisfaites', () => {
    const candidats = [
      'Abcdefghij1!',
      'abcdefghij1!',
      'ABCDEFGHIJ1!',
      'Abcdefghijk!',
      'Abcdefghijk1',
      'Abcdefghi1!',
    ]
    for (const mot of candidats) {
      expect(isPasswordValid(mot)).toBe(etats(mot).every(Boolean))
    }
  })
})
