import { describe, expect, it } from 'vitest'

import { choisirEmpreinte } from '#/lib/facturation/empreinte.ts'
import { emetteurDeFacture } from '#/lib/facturation/issuers.ts'

describe('fournisseur reconnu à son empreinte', () => {
  it('8 mots au moins, et 3 fois plus que le suivant', () => {
    expect(choisirEmpreinte([])).toBeNull()
    expect(choisirEmpreinte([{ issuer: 'fruidis', mots: 7 }])).toBeNull()
    expect(choisirEmpreinte([{ issuer: 'fruidis', mots: 8 }])).toBe('fruidis')
    expect(
      choisirEmpreinte([
        { issuer: 'fruidis', mots: 24 },
        { issuer: 'autre', mots: 8 },
      ]),
    ).toBe('fruidis')
    expect(
      choisirEmpreinte([
        { issuer: 'fruidis', mots: 24 },
        { issuer: 'autre', mots: 9 },
      ]),
    ).toBeNull()
  })

  it('reconnu par son empreinte faute de nom dans le texte ; un nom choisi passe avant', () => {
    const issuers = [
      { name: 'fruidis', display: 'Fruidis', count: 4 },
      { name: 'martin', display: 'Martin', count: 2 },
    ]
    const texte = 'Facture 1000022389 OKKO HOTELS kiwi pomme'
    expect(emetteurDeFacture({ text: texte }, issuers)).toBeNull()
    expect(
      emetteurDeFacture({ text: texte, emetteurEmpreinte: 'fruidis' }, issuers)
        ?.name,
    ).toBe('fruidis')
    // Le nom dans le texte passe avant l'empreinte.
    expect(
      emetteurDeFacture(
        { text: `${texte} martin`, emetteurEmpreinte: 'fruidis' },
        issuers,
      )?.name,
    ).toBe('martin')
    // Le fournisseur choisi à la main passe avant tout.
    expect(
      emetteurDeFacture(
        {
          text: texte,
          emetteurEmpreinte: 'fruidis',
          supplierName: 'Martin',
          emetteurSaisi: true,
        },
        issuers,
      )?.name,
    ).toBe('martin')
  })
})
