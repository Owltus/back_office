/*
 * DOUBLON PAR NUMÉRO (2026-12-17, demande utilisateur : « détecter les doublons
 * via les numéros de facture et les prestataires, comme une surcouche »).
 * Logique PURE.
 *
 * Le doublon d'origine compare l'EMPREINTE du document (son texte) : un même
 * PDF redéposé est reconnu. Il ne voit pas la même facture sous un autre PDF
 * (renvoyée par e-mail, retéléchargée, « duplicata »). Ici, en plus : même
 * fournisseur ET même numéro qu'une facture déjà tamponnée, ou qu'une autre
 * facture de la file. Un AVERTISSEMENT, jamais un blocage : deux fournisseurs
 * distincts peuvent avoir le même numéro, et l'empreinte reste la preuve.
 */

/** Numéro comparable : lettres et chiffres seuls, en capitales, sans les zéros
 *  de tête (« FA 0042 », « fa-0042 » et « FA0042 » sont le même ; « 01051068 »
 *  et « 1051068 » aussi). Vide si rien ne reste. */
export function normaliserNumero(n: string | undefined): string {
  return (n ?? '')
    .normalize('NFKD')
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase()
    .replace(/^0+(?=.)/, '')
}

/** Une facture déjà tamponnée, telle que ses versions la décrivent. */
export interface FactureNumerotee {
  hash: string
  issuer: string
  numero: string
  /** ISO, date du passage au tampon. */
  tamponneeLe: string
  nomFichier: string | null
}

/** Une facture de la file, en cours. */
export interface FactureDeLaFile {
  id: string
  hash?: string
  issuer: string
  numero?: string
  nomFichier: string
}

export type DoublonNumero =
  | { ou: 'historique'; facture: FactureNumerotee }
  | { ou: 'file'; nomFichier: string }

/**
 * La facture qui porte déjà ce numéro chez ce fournisseur, ou `null`. Le même
 * document (même empreinte) n'est jamais son propre doublon : c'est le doublon
 * d'origine qui le dit. L'historique passe avant la file ; le plus récent
 * d'abord.
 */
export function doublonParNumero(
  facture: FactureDeLaFile,
  historique: readonly FactureNumerotee[],
  file: readonly FactureDeLaFile[],
): DoublonNumero | null {
  const n = normaliserNumero(facture.numero)
  if (!n || !facture.issuer) return null
  const passee = [...historique]
    .filter(
      (h) =>
        h.issuer === facture.issuer &&
        h.hash !== facture.hash &&
        normaliserNumero(h.numero) === n,
    )
    .sort((a, b) => b.tamponneeLe.localeCompare(a.tamponneeLe))[0]
  if (passee) return { ou: 'historique', facture: passee }
  const voisine = file.find(
    (f) =>
      f.id !== facture.id &&
      f.issuer === facture.issuer &&
      (f.hash === undefined || f.hash !== facture.hash) &&
      normaliserNumero(f.numero) === n,
  )
  return voisine ? { ou: 'file', nomFichier: voisine.nomFichier } : null
}

const jour = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })

/** La phrase à dire au centre. */
export function phraseDoublonNumero(
  d: DoublonNumero,
  numero: string,
  fournisseur: string,
): string {
  const qui = fournisseur.trim() ? ` de ${fournisseur.trim()}` : ''
  if (d.ou === 'file')
    return `La facture n° ${numero.trim()}${qui} est aussi dans la file (${d.nomFichier}). Vérifiez que ce n’est pas la même avant de tamponner.`
  const fichier = d.facture.nomFichier ? ` (${d.facture.nomFichier})` : ''
  return `Une facture n° ${numero.trim()}${qui} a déjà été tamponnée le ${jour(d.facture.tamponneeLe)}${fichier}. Vérifiez que ce n’est pas un doublon avant de tamponner.`
}
