import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { PDFFont } from 'pdf-lib'

import { tokenize } from '#/lib/facturation/wordpool.ts'

/*
 * Banc de mesure — FACTURES GÉNÉRÉES, entièrement FICTIVES (graine fixe).
 *
 * Aucun nom de vrai fournisseur, aucun code d'imputation réel : les fournisseurs, les
 * codes (`IMP-A` …) et le vocabulaire de chaque imputation sont inventés. Chaque
 * facture porte sa VÉRITÉ (pour chaque ligne : imputation, montant, désignation et ses
 * mots), son texte « connu » (ce que le générateur a écrit, dans l'ordre de lecture),
 * et se rend en PDF par pdf-lib (polices standard) pour être relue par le VRAI pdf.js.
 *
 * Mises en page (variantes) :
 *  - `simple`        : tableau désignation | qté | PU | total ;
 *  - `deuxLignes`    : désignation sur deux lignes, montants en face de la seconde ;
 *  - `prixEloignes`  : colonnes des prix rejetées au bord droit, loin du texte ;
 *  - `lettreParLettre` : chaque caractère écrit par un drawText à part, à sa chasse ;
 *  - `lettresEspacees` : idem avec un interlettrage de 1,5 pt (certains logiciels
 *    l'écrivent ainsi ; pdf.js ne recolle plus alors toutes les lettres) ;
 *  - `desordre`      : mêmes textes aux mêmes places, écrits dans un ordre mélangé.
 *
 * Scénarios :
 *  - `scenarioUtilisateur` : un fournisseur à 6 imputations possibles, une majorité de
 *    factures à 1 imputation, régulièrement 2 à 4, mêlé à un second fournisseur qui
 *    partage une imputation (vocabulaire commun) ;
 *  - `scenarioQuatrePuisUne` : 25 factures aux 4 mêmes imputations puis UNE facture à
 *    une seule imputation (la question de l'utilisateur).
 */

export type Variante =
  | 'simple'
  | 'deuxLignes'
  | 'prixEloignes'
  | 'lettreParLettre'
  | 'lettresEspacees'
  | 'desordre'

export const VARIANTES: Variante[] = [
  'simple',
  'deuxLignes',
  'prixEloignes',
  'lettreParLettre',
  'lettresEspacees',
  'desordre',
]

export interface LigneVerite {
  imputation: string
  /** Total HT de la ligne, en euros. */
  montant: number
  designation: string
  /** Mots de la désignation, tels que `tokenize` les retient. */
  mots: string[]
}

/** Un texte posé sur la page (points pdf-lib : origine en BAS à gauche). */
export interface Trace {
  texte: string
  x: number
  y: number
  taille: number
  gras?: boolean
}

export interface FactureGeneree {
  id: string
  /** Clé d'émetteur (comme la base : normalisée, sans forme juridique). */
  emetteur: string
  date: string
  /** Imputations de la facture (la vérité au niveau facture), sans doublon. */
  codes: string[]
  lignes: LigneVerite[]
  variante: Variante
  traces: Trace[]
  /** Texte écrit par le générateur, dans l'ordre de lecture (repli si pdf.js manque). */
  texteConnu: string
}

// --- Hasard reproductible -------------------------------------------------

/** mulberry32 : générateur 32 bits à graine, rend [0, 1). */
export function hasard(graine: number): () => number {
  let a = graine >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const entier = (r: () => number, min: number, max: number) =>
  min + Math.floor(r() * (max - min + 1))
const choisir = <T>(r: () => number, liste: T[]): T =>
  liste[Math.floor(r() * liste.length)]
function choisirPondere<T>(r: () => number, liste: T[], poids: number[]): T {
  const total = poids.reduce((a, b) => a + b, 0)
  let x = r() * total
  for (let i = 0; i < liste.length; i++) {
    x -= poids[i]
    if (x < 0) return liste[i]
  }
  return liste[liste.length - 1]
}
function melanger<T>(r: () => number, liste: T[]): T[] {
  const out = [...liste]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

// --- Vocabulaire inventé --------------------------------------------------

/** Mots propres à chaque imputation fictive (inventés, aucun sens réel). */
export const VOCABULAIRE: Record<string, string[]> = {
  'IMP-A': [
    'bravolin',
    'castiron',
    'grenuche',
    'pelivar',
    'tormisse',
    'vabrode',
    'quilmand',
    'soratte',
  ],
  'IMP-B': [
    'fendrape',
    'molquin',
    'ostrabel',
    'piruvane',
    'lustrache',
    'davernol',
    'crimolet',
    'zepharin',
  ],
  'IMP-C': [
    'nubelix',
    'tramolin',
    'vescadre',
    'olimbrou',
    'partuzel',
    'goniflet',
    'rasquinel',
    'bedormic',
  ],
  'IMP-D': [
    'halbrique',
    'sindoval',
    'trevaille',
    'mucarnet',
    'polvidre',
    'farandix',
    'clobestre',
    'unimarre',
  ],
  'IMP-E': [
    'gravinole',
    'stelpouin',
    'merladix',
    'cornufet',
    'vidranche',
    'plusquet',
    'avortine',
    'bramelis',
  ],
  'IMP-F': [
    'dolmirace',
    'quastrel',
    'fibrolin',
    'tanurelle',
    'jaspolet',
    'mirvadel',
    'colfrette',
    'endolvix',
  ],
  'IMP-G': [
    'spirandel',
    'woldrache',
    'klamuset',
    'trivolane',
    'escabrin',
    'pomelard',
    'virgulon',
    'naddrevin',
  ],
  'IMP-H': [
    'lobrisque',
    'feramond',
    'glissavet',
    'hourdelin',
    'mastupon',
    'ricolfane',
    'ulbervine',
    'tamberix',
  ],
}

/** Mots de remplissage des désignations, communs à toutes les imputations. */
const REMPLISSAGE = [
  'lot',
  'carton',
  'pack',
  'unite',
  'livraison',
  'recharge',
  'format',
  'standard',
]

interface Fournisseur {
  emetteur: string
  nom: string
  adresse: string[]
  pied: string[]
}

/** Fournisseurs fictifs : leur en-tête et leur pied de page sont sur TOUTES leurs factures. */
export const FOURNISSEURS: Record<string, Fournisseur> = {
  ombrelune: {
    emetteur: 'ombrelune',
    nom: 'Ombrelune Fournitures',
    adresse: [
      'Allée des Tilleuls fictifs',
      'Zone artisanale du Verger',
      'Capital social variable',
    ],
    pied: [
      'Règlement par virement sous trente jours',
      'Pénalités de retard et indemnité forfaitaire de recouvrement',
      'Escompte pour paiement anticipé : néant',
    ],
  },
  quintavelle: {
    emetteur: 'quintavelle',
    nom: 'Quintavelle Services',
    adresse: ['Chemin des Lavandières', 'Parc tertiaire des Ormeaux'],
    pied: [
      'Paiement à réception par prélèvement',
      'Conditions générales consultables sur demande',
    ],
  },
  brumaval: {
    emetteur: 'brumaval',
    nom: 'Brumaval Négoce',
    adresse: ['Quai des Mariniers', 'Entrepôt numéro sept'],
    pied: [
      'Règlement par chèque ou virement',
      'Réserve de propriété jusqu au paiement intégral',
    ],
  },
}

// --- Montants -------------------------------------------------------------

/** « 1 234,56 » (espace ordinaire pour les milliers, virgule décimale). */
export function formatMontant(x: number): string {
  const [ent, dec] = x.toFixed(2).split('.')
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec}`
}

const arrondi = (x: number) => Math.round(x * 100) / 100

// --- Construction d'une facture -------------------------------------------

interface LigneBrute {
  imputation: string
  designation: string
  qte: number
  pu: number
}

function ligneAleatoire(r: () => number, imputation: string): LigneBrute {
  const mots = melanger(r, VOCABULAIRE[imputation]).slice(0, entier(r, 2, 3))
  const debut = r() < 0.6 ? [choisir(r, REMPLISSAGE)] : []
  const designation = [...debut, ...mots]
    .join(' ')
    .replace(/^./, (c) => c.toUpperCase())
  return {
    imputation,
    designation,
    qte: entier(r, 1, 12),
    pu: arrondi(entier(r, 200, 20000) / 100),
  }
}

/** Colonnes (x) selon la mise en page. */
function colonnes(variante: Variante) {
  return variante === 'prixEloignes'
    ? { designation: 40, qte: 430, pu: 470, total: 525 }
    : { designation: 40, qte: 300, pu: 360, total: 440 }
}

/**
 * Construit une facture fictive : traces posées sur la page, vérité ligne à ligne,
 * texte connu. Pur (aucun PDF ici, voir `rendrePdf`).
 */
export function construireFacture(opts: {
  id: string
  fournisseur: Fournisseur
  date: string
  numero: number
  lignes: LigneBrute[]
  variante: Variante
}): FactureGeneree {
  const { fournisseur: f, variante } = opts
  const col = colonnes(variante)
  const traces: Trace[] = []
  let y = 800
  traces.push({ texte: f.nom, x: 40, y, taille: 14, gras: true })
  for (const l of f.adresse)
    traces.push({ texte: l, x: 40, y: (y -= 14), taille: 9 })
  const [aa, mm, jj] = opts.date.split('-')
  traces.push({
    texte: `Facture n° F-${aa}-${String(opts.numero).padStart(4, '0')}`,
    x: 360,
    y: 800,
    taille: 11,
    gras: true,
  })
  traces.push({ texte: `Date : ${jj}/${mm}/${aa}`, x: 360, y: 786, taille: 9 })
  traces.push({ texte: 'Client : Hôtel Exemple', x: 360, y: 772, taille: 9 })

  y = 680
  traces.push({
    texte: 'Désignation',
    x: col.designation,
    y,
    taille: 9,
    gras: true,
  })
  traces.push({ texte: 'Qté', x: col.qte, y, taille: 9, gras: true })
  traces.push({ texte: 'PU HT', x: col.pu, y, taille: 9, gras: true })
  traces.push({ texte: 'Total HT', x: col.total, y, taille: 9, gras: true })
  y -= 20

  const verite: LigneVerite[] = []
  let totalHt = 0
  for (const l of opts.lignes) {
    const montant = arrondi(l.qte * l.pu)
    totalHt = arrondi(totalHt + montant)
    verite.push({
      imputation: l.imputation,
      montant,
      designation: l.designation,
      mots: tokenize(l.designation),
    })
    let yMontants = y
    if (variante === 'deuxLignes') {
      const mots = l.designation.split(' ')
      const coupe = Math.max(1, Math.ceil(mots.length / 2))
      traces.push({
        texte: mots.slice(0, coupe).join(' '),
        x: col.designation,
        y,
        taille: 9,
      })
      if (mots.length > coupe)
        traces.push({
          texte: mots.slice(coupe).join(' '),
          x: col.designation,
          y: y - 11,
          taille: 9,
        })
      yMontants = y - 11
      y -= 28
    } else {
      traces.push({ texte: l.designation, x: col.designation, y, taille: 9 })
      y -= 16
    }
    traces.push({ texte: String(l.qte), x: col.qte, y: yMontants, taille: 9 })
    traces.push({
      texte: formatMontant(l.pu),
      x: col.pu,
      y: yMontants,
      taille: 9,
    })
    traces.push({
      texte: `${formatMontant(montant)} €`,
      x: col.total,
      y: yMontants,
      taille: 9,
    })
  }

  const tva = arrondi(totalHt * 0.2)
  y -= 14
  traces.push({ texte: 'Total HT', x: col.pu, y, taille: 9, gras: true })
  traces.push({
    texte: `${formatMontant(totalHt)} €`,
    x: col.total,
    y,
    taille: 9,
  })
  traces.push({ texte: 'TVA 20 %', x: col.pu, y: (y -= 14), taille: 9 })
  traces.push({ texte: `${formatMontant(tva)} €`, x: col.total, y, taille: 9 })
  traces.push({
    texte: 'Total TTC',
    x: col.pu,
    y: (y -= 14),
    taille: 9,
    gras: true,
  })
  traces.push({
    texte: `${formatMontant(arrondi(totalHt + tva))} €`,
    x: col.total,
    y,
    taille: 9,
    gras: true,
  })

  y = 90
  for (const l of f.pied)
    traces.push({ texte: l, x: 40, y: (y -= 12), taille: 8 })

  const codes = [...new Set(opts.lignes.map((l) => l.imputation))]
  return {
    id: opts.id,
    emetteur: f.emetteur,
    date: opts.date,
    codes,
    lignes: verite,
    variante,
    traces,
    texteConnu: texteLu(traces),
  }
}

/** Texte des traces dans l'ordre de lecture : lignes de haut en bas, puis de gauche à droite. */
function texteLu(traces: Trace[]): string {
  const parLigne = new Map<number, Trace[]>()
  for (const t of traces) {
    const l = parLigne.get(t.y) ?? []
    l.push(t)
    parLigne.set(t.y, l)
  }
  return [...parLigne.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, ts]) =>
      ts
        .sort((a, b) => a.x - b.x)
        .map((t) => t.texte)
        .join(' '),
    )
    .join('\n')
}

// --- Rendu PDF (pdf-lib) --------------------------------------------------

/** Rend une facture en PDF (une page A4), selon sa variante. Graine : ordre du `desordre`. */
export async function rendrePdf(
  facture: FactureGeneree,
  graine = 1,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const normale = await doc.embedFont(StandardFonts.Helvetica)
  const grasse = await doc.embedFont(StandardFonts.HelveticaBold)
  const page = doc.addPage([595, 842])
  const traces =
    facture.variante === 'desordre'
      ? melanger(hasard(graine), facture.traces)
      : facture.traces
  for (const t of traces) {
    const font: PDFFont = t.gras ? grasse : normale
    if (
      facture.variante === 'lettreParLettre' ||
      facture.variante === 'lettresEspacees'
    ) {
      const interlettre = facture.variante === 'lettresEspacees' ? 1.5 : 0
      let x = t.x
      for (const c of t.texte) {
        if (c !== ' ') page.drawText(c, { x, y: t.y, size: t.taille, font })
        x += font.widthOfTextAtSize(c, t.taille) + interlettre
      }
    } else {
      page.drawText(t.texte, { x: t.x, y: t.y, size: t.taille, font })
    }
  }
  return doc.save()
}

// --- Scénarios ------------------------------------------------------------

function dateDuJour(i: number): string {
  const d = new Date(Date.UTC(2026, 0, 5 + i))
  return d.toISOString().slice(0, 10)
}

function lignesPour(r: () => number, codes: string[]): LigneBrute[] {
  const lignes: LigneBrute[] = []
  for (const c of codes) {
    const n = choisirPondere(r, [1, 2, 3], [6, 3, 1])
    for (let k = 0; k < n; k++) lignes.push(ligneAleatoire(r, c))
  }
  // Une facture ne range pas ses lignes par imputation.
  return melanger(r, lignes)
}

function varianteAleatoire(r: () => number): Variante {
  return choisirPondere(r, VARIANTES, [4, 2, 2, 1, 1, 1])
}

/** Codes possibles chez Ombrelune et leur fréquence relative. */
const CODES_OMBRELUNE = ['IMP-A', 'IMP-B', 'IMP-C', 'IMP-D', 'IMP-E', 'IMP-F']
const POIDS_OMBRELUNE = [5, 4, 3, 2, 2, 1]
const CODES_QUINTAVELLE = ['IMP-A', 'IMP-G', 'IMP-H']

/** Nombre d'imputations d'une facture : majorité à 1, régulièrement 2 à 4. */
function nombreImputations(r: () => number): number {
  return choisirPondere(r, [1, 2, 3, 4], [60, 20, 12, 8])
}

function tirerCodes(
  r: () => number,
  codes: string[],
  poids: number[],
  n: number,
): string[] {
  const restants = [...codes]
  const p = [...poids]
  const out: string[] = []
  while (out.length < n && restants.length) {
    const c = choisirPondere(r, restants, p)
    const i = restants.indexOf(c)
    restants.splice(i, 1)
    p.splice(i, 1)
    out.push(c)
  }
  return out
}

/**
 * Scénario de l'utilisateur : `n` factures d'Ombrelune (6 imputations possibles) et
 * environ une facture de Quintavelle pour quatre, dans l'ordre des dates.
 */
export function scenarioUtilisateur(
  graine = 20261209,
  n = 80,
): FactureGeneree[] {
  const r = hasard(graine)
  const out: FactureGeneree[] = []
  let jour = 0
  let numero = 1
  for (let i = 0; i < n; i++) {
    const codes = tirerCodes(
      r,
      CODES_OMBRELUNE,
      POIDS_OMBRELUNE,
      nombreImputations(r),
    )
    out.push(
      construireFacture({
        id: `ombrelune-${i + 1}`,
        fournisseur: FOURNISSEURS.ombrelune,
        date: dateDuJour(jour++),
        numero: numero++,
        lignes: lignesPour(r, codes),
        variante: varianteAleatoire(r),
      }),
    )
    if (r() < 0.25) {
      const codesQ = tirerCodes(
        r,
        CODES_QUINTAVELLE,
        [3, 2, 2],
        choisirPondere(r, [1, 2], [3, 1]),
      )
      out.push(
        construireFacture({
          id: `quintavelle-${i + 1}`,
          fournisseur: FOURNISSEURS.quintavelle,
          date: dateDuJour(jour++),
          numero: numero++,
          lignes: lignesPour(r, codesQ),
          variante: varianteAleatoire(r),
        }),
      )
    }
  }
  return out
}

/**
 * 25 factures de Brumaval aux 4 mêmes imputations (A, B, C, D), puis UNE facture qui
 * n'a que l'imputation `derniere`. La question : le moteur propose-t-il cette seule
 * imputation, ou les quatre ?
 */
export function scenarioQuatrePuisUne(
  derniere = 'IMP-B',
  graine = 4011,
): FactureGeneree[] {
  const r = hasard(graine)
  const quatre = ['IMP-A', 'IMP-B', 'IMP-C', 'IMP-D']
  const out: FactureGeneree[] = []
  for (let i = 0; i < 25; i++)
    out.push(
      construireFacture({
        id: `brumaval-${i + 1}`,
        fournisseur: FOURNISSEURS.brumaval,
        date: dateDuJour(i),
        numero: i + 1,
        lignes: lignesPour(r, quatre),
        variante: varianteAleatoire(r),
      }),
    )
  out.push(
    construireFacture({
      id: 'brumaval-une',
      fournisseur: FOURNISSEURS.brumaval,
      date: dateDuJour(25),
      numero: 26,
      lignes: lignesPour(r, [derniere]),
      variante: 'simple',
    }),
  )
  return out
}
