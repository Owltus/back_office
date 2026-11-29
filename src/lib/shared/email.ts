/*
 * Validation des adresses email, partagée par les features.
 *
 * MIROIR EXACT de la contrainte SQL de format posée sur
 * `server_report_recipients` (supabase/server_report_recipients.sql). Les deux
 * doivent évoluer ensemble : la validation cliente est du confort, la
 * contrainte en base est la seule garantie non contournable (l'anon key permet
 * d'appeler PostgREST directement, sans passer par cet écran).
 *
 * POURQUOI CETTE REGEX plutôt qu'une validation RFC 5322 : on ne cherche pas la
 * conformité RFC, on cherche à REJETER ce qui détourne une URL `mailto:`. Les
 * caractères exclus — ? & # ; , < > " et les espaces — sont exactement ceux qui
 * permettraient à une adresse stockée de réécrire les paramètres d'une URL
 * `mailto:` (pentest 2026-07-20, finding 5 : `a@b.com?bcc=exfil@evil.tld&body=`
 * ajoutait un destinataire caché). Le mailto lui-même a été retiré le
 * 2026-09-06 ; la règle reste, par défense en profondeur.
 *
 * Sans dépendance (zod retiré le 2026-11-29, décision utilisateur) : une seule
 * expression régulière, appliquée après retrait des espaces en bordure (même
 * comportement que l'ancien `z.string().trim().regex(...)`).
 */
const EMAIL_RE = /^[^\s@;,?&#<>"]+@[^\s@;,?&#<>"]+\.[A-Za-z]{2,}$/

/**
 * Adresse valide, sans espaces en bordure, ou `null`. Une valeur qui n'est pas
 * une chaîne est refusée. Remplace l'ancien `emailSchema.safeParse(v).data`.
 */
export function emailValide(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const texte = value.trim()
  return EMAIL_RE.test(texte) ? texte : null
}

/** Vrai si la valeur est une adresse exploitable sans risque dans un mailto. */
export function isValidEmail(value: string): boolean {
  return emailValide(value) !== null
}
