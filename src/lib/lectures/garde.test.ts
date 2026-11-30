import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  analyser,
  cle,
  constantesDe,
  type Signalement,
} from '#/lib/lectures/garde.ts'
import { CAS_CONNUS } from '#/lib/lectures/connus.ts'

// Garde-fou des lectures Supabase (voir CLAUDE.md, « Lectures Supabase »).
// Un cas connu est une lecture trop large qui existe déjà et qu'on a décidé de
// corriger plus tard. Le test échoue si une lecture nouvelle apparaît, ET si un
// cas connu disparaît sans être retiré de la liste (pour que la liste rétrécisse).

function fichiers(dossier: string): string[] {
  const sortie: string[] = []
  for (const nom of readdirSync(dossier)) {
    const chemin = join(dossier, nom)
    if (statSync(chemin).isDirectory()) {
      sortie.push(...fichiers(chemin))
    } else if (/\.(ts|tsx)$/.test(nom) && !/\.test\.(ts|tsx)$/.test(nom)) {
      sortie.push(chemin)
    }
  }
  return sortie
}

function scannerSrc(): Signalement[] {
  const racine = join(process.cwd(), 'src')
  const tous: Signalement[] = []
  // Le détecteur lui-même cite `.from('table')` dans ses commentaires : exclu.
  const contenus = fichiers(racine)
    .filter(
      (f) =>
        !relative(racine, f).split(sep).join('/').startsWith('lib/lectures/'),
    )
    .map((f) => ({
      rel: relative(process.cwd(), f).split(sep).join('/'),
      source: readFileSync(f, 'utf8'),
    }))
  // Constantes de tout le dépôt : `.from(PDJ_ADDON_TABLE)` renvoie vers leur valeur.
  const constantes = new Map<string, string>()
  for (const c of contenus) {
    for (const [nom, valeur] of constantesDe(c.source))
      constantes.set(nom, valeur)
  }
  for (const c of contenus) {
    tous.push(...analyser(c.rel, c.source, constantes))
  }
  return tous
}

describe('analyser : détection des lectures trop larges', () => {
  it('signale une lecture sans filtre ni limite', () => {
    const s = analyser(
      'x.ts',
      `const { data } = await supabase.from('pdj_addon_production').select('id, total')`,
    )
    expect(s).toEqual([
      { fichier: 'x.ts', table: 'pdj_addon_production', motif: 'sans-borne' },
    ])
  })

  it('ne signale pas une lecture bornée par une date', () => {
    const s = analyser(
      'x.ts',
      `supabase.from('rapro_rooms').select('room').eq('report_date', d)`,
    )
    expect(s).toEqual([])
  })

  it('signale une pagination sans filtre (range seul ne borne pas)', () => {
    const s = analyser(
      'x.ts',
      `supabase.from('caisse_sheets').select('id').range(0, 999)`,
    )
    expect(s).toEqual([
      { fichier: 'x.ts', table: 'caisse_sheets', motif: 'sans-borne' },
    ])
  })

  it('ne signale pas une pagination filtrée par date', () => {
    const s = analyser(
      'x.ts',
      `supabase.from('caisse_sheets').select('id').gte('report_date', a).range(0, 999)`,
    )
    expect(s).toEqual([])
  })

  it('signale select * même borné', () => {
    const s = analyser(
      'x.ts',
      `supabase.from('daily_reports').select('*').eq('report_date', d)`,
    )
    expect(s).toEqual([
      { fichier: 'x.ts', table: 'daily_reports', motif: 'select-etoile' },
    ])
  })

  it('ignore les écritures', () => {
    const s = analyser(
      'x.ts',
      `supabase.from('caisse_sheets').update({ status: 'validated' })`,
    )
    expect(s).toEqual([])
  })

  it("ignore supabase.storage.from('bucket')", () => {
    const s = analyser(
      'x.ts',
      `supabase.storage.from('classeur-images').download(p)`,
    )
    expect(s).toEqual([])
  })
})

describe('garde : lectures Supabase du source', () => {
  const trouvees = scannerSrc().map(cle)
  const connues = [...CAS_CONNUS]

  it('aucune lecture trop large nouvelle', () => {
    const nouvelles = trouvees.filter((c) => !connues.includes(c))
    expect(
      nouvelles,
      `Lecture trop large non connue. Bornez-la (période, limite, ou agrégat côté base). Voir CLAUDE.md « Lectures Supabase ».`,
    ).toEqual([])
  })

  it('la liste des cas connus est à jour (aucun cas corrigé oublié)', () => {
    const disparus = connues.filter((c) => !trouvees.includes(c))
    expect(
      disparus,
      `Cas connu corrigé : retirez-le de src/lib/lectures/connus.ts.`,
    ).toEqual([])
  })
})
