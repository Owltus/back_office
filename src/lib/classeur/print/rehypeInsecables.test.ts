import { describe, expect, it } from 'vitest'

import { rehypeInsecables } from '#/lib/classeur/print/rehypeInsecables.ts'
import type { NoeudHast } from '#/lib/classeur/print/rehypeFigures.ts'

function paragraphe(...enfants: NoeudHast[]): NoeudHast {
  return {
    type: 'root',
    children: [
      { type: 'element', tagName: 'p', properties: {}, children: enfants },
    ],
  }
}

function transformer(arbre: NoeudHast): NoeudHast {
  rehypeInsecables()(arbre)
  return arbre
}

/** Textes des spans insécables, dans l'ordre. */
function insecables(arbre: NoeudHast): string[] {
  const trouves: string[] = []
  const parcourir = (n: NoeudHast) => {
    if (n.type === 'element' && n.tagName === 'span') {
      const texte = n.children?.[0]?.value
      if (texte !== undefined) trouves.push(texte)
    }
    n.children?.forEach(parcourir)
  }
  parcourir(arbre)
  return trouves
}

describe('rehypeInsecables', () => {
  it('garde un téléphone français entier, espaces compris', () => {
    const arbre = transformer(
      paragraphe({ type: 'text', value: 'Appeler 02 40 12 34 56 demain' }),
    )
    expect(insecables(arbre)).toEqual(['02 40 12 34 56'])
  })

  it('reconnaît les formes 06.12.34.56.78 et +33 6 12 34 56 78', () => {
    const arbre = transformer(
      paragraphe({
        type: 'text',
        value: '06.12.34.56.78 ou +33 6 12 34 56 78',
      }),
    )
    expect(insecables(arbre)).toEqual(['06.12.34.56.78', '+33 6 12 34 56 78'])
  })

  it('ne prend pas un nombre plus long qu’un téléphone', () => {
    const arbre = transformer(
      paragraphe({ type: 'text', value: 'Réf 0240123456789 et 2026' }),
    )
    expect(insecables(arbre)).toEqual([])
  })

  it('garde une adresse e-mail entière', () => {
    const arbre = transformer(
      paragraphe({
        type: 'text',
        value: 'Écrire à jean.dupont+hotel@mail-hotel.fr pour',
      }),
    )
    expect(insecables(arbre)).toEqual(['jean.dupont+hotel@mail-hotel.fr'])
  })

  it('garde une adresse web sans le point final de la phrase', () => {
    const arbre = transformer(
      paragraphe({
        type: 'text',
        value: 'Voir https://exemple.fr/page?x=1. Merci',
      }),
    )
    expect(insecables(arbre)).toEqual(['https://exemple.fr/page?x=1'])
  })

  it('laisse le code tranquille', () => {
    const code: NoeudHast = {
      type: 'element',
      tagName: 'code',
      properties: {},
      children: [{ type: 'text', value: 'mail@exemple.fr' }],
    }
    const arbre = transformer(paragraphe(code))
    expect(insecables(arbre)).toEqual([])
  })

  it('ne change rien à un texte sans élément', () => {
    const arbre = transformer(
      paragraphe({ type: 'text', value: 'Rien à protéger ici.' }),
    )
    expect(insecables(arbre)).toEqual([])
    expect(arbre.children?.[0].children).toEqual([
      { type: 'text', value: 'Rien à protéger ici.' },
    ])
  })
})
