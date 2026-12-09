import { rendrePdf } from '#/lib/facturation/test/banc/factures.ts'
import type { FactureGeneree } from '#/lib/facturation/test/banc/factures.ts'
import { lirePdf } from '#/lib/facturation/test/banc/lirePdf.ts'
import type { FactureBanc } from '#/lib/facturation/test/banc/rejouer.ts'

/*
 * Facture générée → facture du banc, avec ce que l'apprentissage « à la ligne » reçoit
 * au tampon (étape 6) :
 *  - lignes = la vérité du générateur (imputation, montant, mots), CLAIRES sauf pour
 *    un PDF interlettré, dont l'écran ne sait lire ni les mots ni les montants (étape 2
 *    à venir) : ses lignes ne sont pas claires, rien n'en est appris à la ligne ;
 *  - montants tamponnés = somme des lignes par imputation ;
 *  - montants lus dans le PDF = les totaux de ligne (aucun pour un PDF interlettré).
 */
export function versBancV2(
  f: FactureGeneree,
  texte = f.texteConnu,
): FactureBanc {
  const lisible = f.variante !== 'lettresEspacees'
  const montants: Record<string, number> = {}
  for (const l of f.lignes)
    montants[l.imputation] =
      Math.round(((montants[l.imputation] ?? 0) + l.montant) * 100) / 100
  return {
    id: f.id,
    texte,
    emetteur: f.emetteur,
    codes: f.codes,
    date: f.date,
    lignes: f.lignes.map((l) => {
      const mots: Record<string, number> = {}
      for (const m of l.mots) mots[m] = (mots[m] ?? 0) + 1
      return {
        code: l.imputation,
        montant: l.montant,
        mots,
        claire: lisible,
      }
    }),
    montants,
    montantsLus: lisible ? f.lignes.map((l) => l.montant) : [],
  }
}

/** Lit chaque facture générée par le vrai pdf.js (texte comme `readNativeText`). */
export async function parPdfjsV2(
  factures: FactureGeneree[],
): Promise<FactureBanc[]> {
  const out: FactureBanc[] = []
  for (const [i, f] of factures.entries()) {
    const lu = await lirePdf(await rendrePdf(f, i + 1))
    out.push(versBancV2(f, lu.texte))
  }
  return out
}
