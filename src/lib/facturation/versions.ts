/*
 * VERSIONS D'UNE FACTURE (2026-12-17, demande utilisateur : « un seul
 * apprentissage, mais ne pas oublier les autres versions qui ont été
 * passées »). Logique PURE ; la base garde chaque passage au tampon
 * (`facturation_versions`, migration 20261217130000) : imputations, montants,
 * date, auteur, empreinte du PDF tamponné. Seule la dernière compte pour
 * l'apprentissage.
 */

export interface VersionFacture {
  version: number
  /** `apprentissage` : un tampon qui a appris (ou corrigé) ; `copie` : le même
   *  état retamponné sans réapprendre. */
  nature: 'apprentissage' | 'copie'
  codes: string[]
  comptes: Record<string, string>
  montants: Record<string, number>
  createdAt: string
}

/** Date courte « jj/mm/aaaa », heure de Paris. */
export function dateVersion(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })
}

/** Ce qu'on dit d'une facture déjà passée, d'après ses versions et la version
 *  du PDF déposé (s'il est l'un des PDF tamponnés par l'app). */
export function phraseVersions(
  versions: readonly Pick<VersionFacture, 'version' | 'createdAt'>[],
  deposee?: number,
): string | null {
  if (!versions.length) return null
  const derniere = versions.reduce((a, b) => (b.version > a.version ? b : a))
  const n = versions.length
  const fois =
    n === 1
      ? `le ${dateVersion(derniere.createdAt)}`
      : `${n} fois, la dernière le ${dateVersion(derniere.createdAt)}`
  const ancienne =
    deposee !== undefined && deposee < derniere.version
      ? ` Ce PDF est sa version ${deposee} : la version ${derniere.version} fait foi.`
      : ''
  return `Tamponnée ${fois}.${ancienne}`
}
