/*
 * DATES D'UNE FACTURE LUES SUR LA PAGE (2026-12-18, demande utilisateur : « les
 * dates ne sont pas toujours dans un format classique… fais en sorte que cela
 * fonctionne pour tous les formats »). Logique PURE, sans XML (le XML, quand il
 * y en a un, fait foi et passe avant).
 *
 * 1. Toutes les dates du texte, quel que soit leur format : 07/12/2026,
 *    7.12.26, 07-12-2026, 2026-12-07, « 07 déc. 2026 », « 1er décembre
 *    2026 », « December 7, 2026 », « 7 Dec 2026 ». Une date collée à d'autres
 *    chiffres ou à un tiret (un numéro « LF-2026-12-07-1409270 ») n'en est pas
 *    une.
 * 2. Chacune est désignée par le libellé le plus proche AVANT elle (depuis la
 *    date précédente, 60 caractères au plus) : émission (« date d'émission »,
 *    « date de facture », « facture du »…), échéance (« échéance », « date
 *    limite », « règlement au », « payable le »…), à écarter (livraison,
 *    commande, période, exigibilité…), ou simple « date », « du », « le ».
 *    Des dates à la suite sous une ligne d'en-têtes (« Echéance Date base
 *    Règl. 08/01/2027 09/12/2026 ») prennent les libellés dans l'ordre.
 * 3. Émission : la première désignée comme telle, sinon la première « date »,
 *    « du » ou « le » qui n'est pas à écarter, sinon la première date qui
 *    n'est pas à écarter. Échéance : la première désignée comme telle, pas
 *    avant l'émission ; sinon d'après les conditions écrites (« à 30 jours »,
 *    « 45 jours fin de mois ») ; sinon rien.
 */

export interface DatesLues {
  /** aaaa-mm-jj, ou null. */
  emission: string | null
  echeance: string | null
}

type Sorte = 'emission' | 'echeance' | 'ecarter' | 'simple'

const MOIS: [RegExp, number][] = [
  [/^janv?|^jan(?:uary)?$/, 1],
  [/^f[eé]v|^feb/, 2],
  [/^mars?$|^mar(?:ch)?$/, 3],
  [/^avr|^apr/, 4],
  [/^mai$|^may$/, 5],
  [/^juin$|^june?$/, 6],
  [/^juil|^july?$/, 7],
  [/^ao[uû]|^aug/, 8],
  [/^sep/, 9],
  [/^oct/, 10],
  [/^nov/, 11],
  [/^d[eé]c|^dec/, 12],
]

const NOM_MOIS =
  'janv(?:ier)?|f[ée]vr?(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|ao[uû]t?|sept?(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:tember)?|october|november|dec(?:ember)?'

// Une date, en un seul motif à quatre formes (chiffres jj/mm/aa, ISO, jour +
// mois en lettres + année, mois en lettres + jour + année).
const DATE = new RegExp(
  [
    String.raw`(?<![\d\-/.])(\d{1,2})\s?[/.\-]\s?(\d{1,2})\s?[/.\-]\s?(\d{4}|\d{2})(?![\d\-/]|\.\d)`,
    String.raw`(?<![\d\-/.\w])(\d{4})-(\d{2})-(\d{2})(?![\d\-])`,
    String.raw`(?<![\d\w])(\d{1,2})(?:er)?[\s\-]+(${NOM_MOIS})\.?[\s\-,]+(\d{4})(?!\d)`,
    String.raw`(?<![\w])(${NOM_MOIS})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?!\d)`,
  ].join('|'),
  'giu',
)

function moisDe(nom: string): number | null {
  const n = nom.toLowerCase().replace(/\.$/, '')
  for (const [re, m] of MOIS) if (re.test(n)) return m
  return null
}

function iso(j: number, m: number, a: number): string | null {
  const annee = a < 100 ? 2000 + a : a
  if (annee < 2000 || annee > 2100 || m < 1 || m > 12 || j < 1) return null
  const jours = new Date(Date.UTC(annee, m, 0)).getUTCDate()
  if (j > jours) return null
  return `${annee}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`
}

interface DateTrouvee {
  date: string
  debut: number
  fin: number
}

/** Toutes les dates du texte, dans l'ordre. */
export function datesDuTexte(texte: string): DateTrouvee[] {
  const out: DateTrouvee[] = []
  DATE.lastIndex = 0
  for (const m of texte.matchAll(DATE)) {
    let d: string | null = null
    if (m[1] !== undefined) d = iso(+m[1], +m[2], +m[3])
    else if (m[4] !== undefined) d = iso(+m[6], +m[5], +m[4])
    else if (m[7] !== undefined) {
      const mo = moisDe(m[8])
      d = mo ? iso(+m[7], mo, +m[9]) : null
    } else if (m[10] !== undefined) {
      const mo = moisDe(m[10])
      d = mo ? iso(+m[11], mo, +m[12]) : null
    }
    if (d) out.push({ date: d, debut: m.index, fin: m.index + m[0].length })
  }
  return out
}

// Les libellés, du plus précis au plus vague. Le texte est mis en minuscules
// et les apostrophes courbes redressées avant la lecture.
const LIBELLES: [Sorte, RegExp][] = [
  [
    'echeance',
    /[ée]ch[ée]ance|date\s+(?:limite|de\s+(?:paiement|r[eè]glement))|(?:payable|[àa]\s+(?:r[ée]gler|payer))\s+(?:le|au|avant(?:\s+le)?|jusqu'au)|r[eè]glement\s+(?:au|le|avant)|due\s+(?:date|on|by)|payment\s+due|pay\s+by/g,
  ],
  [
    'ecarter',
    /livr|commande|order|p[ée]riode|period|exigibilit|bon\s+de|\bbl\b|naissance|valable|validit|devis|consommation|relev[ée]|index|\bau\b|\bto\b|jusqu|imprim|edit[ée]|[ée]dition|g[ée]n[ée]r[ée]/g,
  ],
  [
    'emission',
    /date\s+(?:d'?\s?[ée]mission|de\s+(?:la\s+)?factur(?:e|ation)|factur(?:e|ation)|d'?\s?[ée]tablissement)|factur(?:e|ée?)\s+(?:du|le)\b|[ée]mise?\s+le|invoice\s+date|date\s+of\s+(?:issue|invoice)|issue\s+date|issued\s+on/g,
  ],
  ['simple', /(?:date\s+)?base\s+r[eè]gl\w*|\bdated?\b|\bdu\b|\ble\b|\bon\b/g],
]

interface Libelle {
  sorte: Sorte
  debut: number
  fin: number
}

/** Les libellés d'une fenêtre de texte, dans l'ordre, sans chevauchement (un
 *  libellé précis cache le « date » vague qu'il contient). */
function libellesDe(fenetre: string): Libelle[] {
  const pris: Libelle[] = []
  for (const [sorte, re] of LIBELLES) {
    re.lastIndex = 0
    for (const m of fenetre.matchAll(re)) {
      const l = { sorte, debut: m.index, fin: m.index + m[0].length }
      if (pris.some((p) => l.debut < p.fin && p.debut < l.fin)) continue
      pris.push(l)
    }
  }
  return pris.sort((a, b) => a.debut - b.debut)
}

const FENETRE = 60

/** Ce que désigne une fenêtre : le libellé PRÉCIS le plus proche de la date
 *  (« Période : du … » est à écarter, « Date d'échéance : … » une échéance),
 *  sinon un libellé vague (« date », « du », « le »). */
function sorteDe(libs: Libelle[]): Sorte | null {
  for (let i = libs.length - 1; i >= 0; i--)
    if (libs[i].sorte !== 'simple') return libs[i].sorte
  return libs.length ? 'simple' : null
}

function normaliser(texte: string): string {
  return texte.toLowerCase().replace(/[’`´]/g, "'")
}

/** Dates désignées : chaque date avec ce que dit son libellé. */
export function datesDesignees(
  texte: string,
): { date: string; sorte: Sorte | null }[] {
  const t = normaliser(texte)
  const dates = datesDuTexte(t)
  const out: { date: string; sorte: Sorte | null }[] = []
  let i = 0
  while (i < dates.length) {
    // Les dates qui se suivent sans texte entre elles forment un groupe.
    let j = i
    while (
      j + 1 < dates.length &&
      /^\s*$/.test(t.slice(dates[j].fin, dates[j + 1].debut))
    )
      j++
    const avant = i ? dates[i - 1].fin : 0
    const fenetre = t.slice(
      Math.max(avant, dates[i].debut - FENETRE),
      dates[i].debut,
    )
    const libs = libellesDe(fenetre)
    const n = j - i + 1
    if (n > 1 && libs.length >= n) {
      // Ligne d'en-têtes puis ligne de valeurs : dans l'ordre.
      const derniers = libs.slice(-n)
      for (let k = 0; k < n; k++)
        out.push({ date: dates[i + k].date, sorte: derniers[k].sorte })
    } else {
      out.push({ date: dates[i].date, sorte: sorteDe(libs) })
      for (let k = i + 1; k <= j; k++)
        out.push({ date: dates[k].date, sorte: null })
    }
    i = j + 1
  }
  return out
}

function ajouterJours(date: string, n: number, finDeMois: boolean): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  if (finDeMois) d.setUTCMonth(d.getUTCMonth() + 1, 0)
  return d.toISOString().slice(0, 10)
}

/** Échéance d'après des conditions écrites (« payable à 30 jours », « 45
 *  jours fin de mois », « à réception »), comptée depuis l'émission. */
function echeanceDesConditions(t: string, emission: string): string | null {
  const m =
    /(?:payable|paiement|r[eè]glement|[ée]ch[ée]ance|conditions?|net|due|terms?)[^.\n]{0,40}?(?:[àa]|sous|dans\s+les|within|in)?\s*(\d{1,3})\s*(?:jours|j\.?|days)(\s+(?:fin\s+de\s+mois|f\.?\s?d\.?\s?m\.?|end\s+of\s+month))?/i.exec(
      t,
    )
  if (m) {
    const n = Number(m[1])
    if (n > 0 && n <= 120) return ajouterJours(emission, n, Boolean(m[2]))
  }
  if (/(?:payable|paiement|r[eè]glement)\s+(?:[àa]\s+)?r[ée]ception/i.test(t))
    return emission
  return null
}

/** Date d'émission et date d'échéance lues sur la page. */
export function datesLues(texte: string): DatesLues {
  const t = normaliser(texte)
  const d = datesDesignees(texte)
  const emission =
    d.find((x) => x.sorte === 'emission')?.date ??
    d.find((x) => x.sorte === 'simple')?.date ??
    d.find((x) => x.sorte === null)?.date ??
    null
  const echeance =
    d.find((x) => x.sorte === 'echeance' && (!emission || x.date >= emission))
      ?.date ?? (emission ? echeanceDesConditions(t, emission) : null)
  return { emission, echeance }
}
