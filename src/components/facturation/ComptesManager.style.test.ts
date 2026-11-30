import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/*
 * Règle d'écriture (CLAUDE.md) : aucun guillemet « » à l'écran. Les commentaires
 * sont exclus du contrôle. Ferme le cas « à nommer » trouvé le 2026-11-30.
 */
describe('ComptesManager — textes à l’écran', () => {
  it('aucun guillemet « » dans le fichier', () => {
    const source = readFileSync(
      new URL('./ComptesManager.tsx', import.meta.url),
      'utf8',
    )
    // Les commentaires ne sont pas l'écran : on les retire avant le contrôle.
    const rendu = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    expect(rendu).not.toMatch(/[«»]/)
    expect(rendu).not.toMatch(/—/)
  })
})
