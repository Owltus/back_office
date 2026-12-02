/*
 * Éléments insécables (2026-12-02) : une adresse e-mail, un numéro de
 * téléphone ou une adresse web ne se coupe plus au milieu, ni entre ses
 * groupes de chiffres. Le plugin enveloppe chaque occurrence dans
 * `<span class="insecable">` ; la règle `white-space: nowrap` est dans
 * `classeur.css`. Les colonnes de tableau s'élargissent pour le garder
 * entier au lieu de le découper.
 *
 * Ce qui reste volontairement hors du plugin : le code (`code`, `pre`), où
 * un découpage serait une faute de copie. Une occurrence doit être
 * complète : un numéro à 9 ou 11 chiffres n'est pas un téléphone.
 */

import { estElement } from '#/lib/classeur/print/rehypeFigures.ts'
import type { NoeudHast } from '#/lib/classeur/print/rehypeFigures.ts'

/*
 * Un seul groupe CAPTURANT (le dehors de `split`) : les morceaux pairs sont
 * du texte, les impairs sont les occurrences. Adresse web, puis e-mail, puis
 * téléphone français (0X XX XX XX XX ou +33 X XX XX XX XX, séparateurs espace,
 * point ou tiret), bornés par des non-chiffres pour ne pas couper un nombre
 * plus long (une année, un numéro de pièce).
 */
const INSECABLE =
  /((?:https?:\/\/|www\.)[^\s<>()"']*[^\s<>()"'.,;:!?]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?<!\d)(?:\+33 ?|0)[1-9](?:[ .-]?\d{2}){4}(?!\d))/

const EXCLUS = new Set(['code', 'pre'])

function decouper(valeur: string): NoeudHast[] {
  return valeur
    .split(INSECABLE)
    .map((morceau, i): NoeudHast | null => {
      if (i % 2 === 1) {
        return {
          type: 'element',
          tagName: 'span',
          properties: { className: ['insecable'] },
          children: [{ type: 'text', value: morceau }],
        }
      }
      return morceau === '' ? null : { type: 'text', value: morceau }
    })
    .filter((n): n is NoeudHast => n !== null)
}

function parcourir(n: NoeudHast): void {
  if (!n.children) return
  if (n.type === 'element' && n.tagName && EXCLUS.has(n.tagName)) return
  const nouveaux: NoeudHast[] = []
  for (const enfant of n.children) {
    if (
      enfant.type === 'text' &&
      enfant.value &&
      INSECABLE.test(enfant.value)
    ) {
      nouveaux.push(...decouper(enfant.value))
    } else {
      if (!estElement(enfant, 'span') || !enfant.properties) parcourir(enfant)
      nouveaux.push(enfant)
    }
  }
  n.children = nouveaux
}

/** Plugin rehype. */
export function rehypeInsecables() {
  return (arbre: NoeudHast) => {
    parcourir(arbre)
  }
}
