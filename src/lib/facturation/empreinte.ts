/*
 * FOURNISSEUR RECONNU À SON EMPREINTE (2026-12-17). Logique PURE.
 *
 * Certaines factures n'ont ni le nom ni le SIREN de leur fournisseur dans leur
 * texte : ils sont dans le logo, une image (Fruidis). L'app les traitait en
 * fournisseur inconnu : une seule imputation proposée, aucune ligne rangée.
 * L'empreinte d'un fournisseur, ce sont les mots de TOUTES ses dernières
 * factures que personne d'autre n'a (`facturation_empreinte_emetteur`, en base) :
 * pour Fruidis, « chatea » (le nom de l'hôtel coupé par son logiciel), ses codes
 * de produits, ses mentions. Le fournisseur est reconnu quand son empreinte
 * couvre au moins `EMPREINTE_MIN` mots de la facture et `EMPREINTE_ECART` fois
 * plus que le suivant ; jamais quand un SIREN est lu (un SIREN neuf est un
 * fournisseur neuf, même au modèle de facture identique à un autre du groupe).
 *
 * Mesuré sur les 59 factures de la prod, chacune contre les factures tamponnées
 * avant elle : 29 sur 29 reconnues parmi celles de fournisseurs déjà vus, 0
 * fausse ; à 5 mots, 5 nouveaux fournisseurs étaient pris pour un autre.
 */

export const EMPREINTE_MIN = 8
export const EMPREINTE_ECART = 3

/** Fournisseur reconnu d'après les deux meilleures empreintes, ou `null`. */
export function choisirEmpreinte(
  meilleurs: readonly { issuer: string; mots: number }[],
): string | null {
  const [a, b] = meilleurs
  if (!a || a.mots < EMPREINTE_MIN) return null
  return a.mots >= EMPREINTE_ECART * Math.max(b?.mots ?? 0, 1) ? a.issuer : null
}
