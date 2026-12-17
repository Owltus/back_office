import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fc, test } from '@fast-check/vitest'

import {
  BUCKETS,
  REF_PROD,
  COMPTES,
  EXCLUES,
  SCHEMAS,
  argumentsDump,
  arretAvantCopie,
  derniereMigration,
  insertionComptes,
  lectureComptes,
  migrationsNonLivrees,
  viderNosTables,
  lignesQuiBloquentCopie,
} from './copier-prod-plan.mjs'

// Oracle : le plan (étape 14, D21-D23) — sessions et jetons jamais copiés,
// comptes copiés, prod seulement LUE, rien ne commence sans base locale,
// sans Mailpit ni sur un arbre sale.

describe('vidage avant chargement', () => {
  // Oracle : incident du 2026-10-31 — une migration avait posé des
  // périodicités, le COPY de la prod butait sur la clé unique.
  it('vide nos seuls schémas, jamais auth ni storage', () => {
    const sql = viderNosTables()
    for (const s of SCHEMAS) expect(sql).toContain(`'${s}'`)
    expect(sql).not.toMatch(/'auth'|'storage'/)
    expect(sql).toMatch(/truncate table/)
  })

  it('le chargement vide avant de copier, dans la même transaction', () => {
    const script = readFileSync(
      new URL('./copier-prod.mjs', import.meta.url),
      'utf8',
    )
    const vide = script.indexOf('viderNosTables(),')
    const copie = script.indexOf("readFileSync(join(travail, 'donnees.sql')")
    expect(vide).toBeGreaterThan(-1)
    expect(vide).toBeLessThan(copie)
  })
})

describe('ce qui est copié', () => {
  it('les comptes copiés prennent le mot de passe des comptes de test (audit run-2 du 2026-11-18)', () => {
    const sql = readFileSync('supabase/anonymiser.sql', 'utf8')
    const seed = readFileSync('supabase/seed/generer.ts', 'utf8')
    const motSeed = /MOT_DE_PASSE = '([^']+)'/.exec(seed)?.[1]
    expect(motSeed).toBeTruthy()
    expect(sql).toContain(
      `set encrypted_password = extensions.crypt('${motSeed}'`,
    )
  })

  it('le planning du staff est copié tel quel, vrais noms compris (décision du 2026-10-27)', () => {
    // Aucune table du planning n'est exclue de la copie…
    expect(EXCLUES.some((t) => t.includes('planning'))).toBe(false)
    expect(SCHEMAS).toContain('public')
    // … et l'anonymisation n'en touche aucune (commentaires ôtés : seul le
    // SQL qui s'exécute compte).
    const sql = readFileSync('supabase/anonymiser.sql', 'utf8')
      .split('\n')
      .map((l) => l.replace(/--.*$/, ''))
      .join('\n')
    expect(sql).not.toMatch(/planning_/i)
  })

  it('nos schémas seulement ; de auth, les comptes et rien d’autre', () => {
    expect(SCHEMAS).toEqual(['public', 'private'])
    expect(COMPTES).toEqual(['auth.users', 'auth.identities'])
  })

  it('sessions et jetons ne sont même pas lisibles par le script', () => {
    for (const t of [
      'auth.sessions',
      'auth.refresh_tokens',
      'auth.one_time_tokens',
      'auth.mfa_factors',
    ])
      expect(() => lectureComptes(t)).toThrow('non autorisée')
    expect(lectureComptes('auth.users')).toBe(
      "select coalesce(json_agg(t), '[]'::json) as lignes from auth.users t",
    )
  })

  it('réinsertion : délimiteur absent du JSON, quel qu’il soit', () => {
    const sql0 = insertionComptes('auth.identities', '[]')
    expect(sql0).toContain(
      'json_populate_recordset(null::auth.identities, $c$[]$c$::json);',
    )
    // Colonnes calculées et identités « always » jamais insérées.
    expect(sql0).toContain("is_generated = 'NEVER'")
    expect(sql0).toContain("identity_generation, '') <> 'ALWAYS'")
    expect(sql0).toContain('insert into auth.identities (%s)')
    const piege = '[{"x":"$c$ et $cx$"}]'
    const sql = insertionComptes('auth.users', piege)
    expect(sql).toContain('$cxx$' + piege + '$cxx$')
    expect(() => insertionComptes('auth.sessions', '[]')).toThrow()
  })

  test.prop([fc.string()])(
    'le JSON est toujours repris intact entre ses délimiteurs',
    (json) => {
      const sql = insertionComptes('auth.users', json)
      const m = /\$(c+x*)\$([\s\S]*)\$\1\$::json\);\n/.exec(sql)
      expect(m?.[2]).toBe(json)
      expect(json.includes(`$${m?.[1]}$`)).toBe(false)
    },
  )

  it('la commande ne fait que LIRE : dump de données, chaque exclusion passée', () => {
    const a = argumentsDump('f.sql')
    expect(a.slice(0, 5)).toEqual([
      'supabase',
      'db',
      'dump',
      '--linked',
      '--data-only',
    ])
    expect(a.join(' ')).not.toMatch(/push|repair|reset|deploy|secrets/)
    for (const t of EXCLUES) expect(a.join(' ')).toContain(`-x ${t}`)
    expect(a.slice(-2)).toEqual(['-f', 'f.sql'])
  })
})

describe('arretAvantCopie', () => {
  const sain = {
    baseLocaleJoignable: true,
    mailpitBranche: true,
    arbrePropre: true,
  }
  it('sain : on peut copier', () => expect(arretAvantCopie(sain)).toBeNull())
  it.each([
    [{ baseLocaleJoignable: false }, 'db:start'],
    [{ mailpitBranche: false }, 'Mailpit'],
    [{ arbrePropre: false }, 'commitez'],
  ])('%o → arrêt', (m, mot) =>
    expect(arretAvantCopie({ ...sain, ...m })).toContain(mot),
  )

  test.prop([fc.boolean(), fc.boolean(), fc.boolean()])(
    'copie permise SEULEMENT si tout est vrai',
    (a, b, c) => {
      expect(
        arretAvantCopie({
          baseLocaleJoignable: a,
          mailpitBranche: b,
          arbrePropre: c,
        }) === null,
      ).toBe(a && b && c)
    },
  )
})

describe('lignesQuiBloquentCopie', () => {
  it('seul ce qui est sous supabase/ bloque la copie', () => {
    expect(
      lignesQuiBloquentCopie(
        [
          ' D design/dashboard-mockup.png',
          ' M src/lib/x.ts',
          '?? notes.txt',
          ' M supabase/migrations/20261217130000_a.sql',
          '?? supabase/migrations/20261218100000_b.sql',
          'R  supabase/seed.sql -> doc/seed.sql',
          '?? "supabase/fonction avec espace.sql"',
          '',
        ].join('\n'),
      ),
    ).toEqual([
      ' M supabase/migrations/20261217130000_a.sql',
      '?? supabase/migrations/20261218100000_b.sql',
      'R  supabase/seed.sql -> doc/seed.sql',
      '?? "supabase/fonction avec espace.sql"',
    ])
    expect(
      lignesQuiBloquentCopie(' D design/dashboard-mockup.png\r\n'),
    ).toEqual([])
  })
})

describe('valeurs figées', () => {
  it('bucket, exclusions, référence', () => {
    expect(BUCKETS).toEqual(['classeur-images'])
    expect(EXCLUES).toEqual([])
    expect(REF_PROD).toMatch(/^[a-z]{20}$/)
  })

  it('réinsertion : le SQL complet, colonnes ordinaires seulement', () => {
    expect(insertionComptes('auth.users', '[1]').split('\n')).toEqual([
      'create temp table _comptes on commit drop as select * from json_populate_recordset(null::auth.users, $c$[1]$c$::json);',
      'do $do$ declare cols text; begin',
      "  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols",
      "  from information_schema.columns where table_schema = 'auth' and table_name = 'users'",
      "    and is_generated = 'NEVER' and coalesce(identity_generation, '') <> 'ALWAYS';",
      "  execute format('insert into auth.users (%s) select %s from _comptes', cols, cols);",
      'end $do$;',
      'drop table _comptes;',
    ])
  })
})

describe('versions', () => {
  it('seules les versions de 14 chiffres exactement comptent', () => {
    expect(
      derniereMigration([
        'x20991231000000',
        '209912310000001',
        '20261013000000',
      ]),
    ).toBe('20261013000000')
  })

  it('sans version prod connue : tout est à rejouer ; noms mal formés ignorés', () => {
    expect(
      migrationsNonLivrees(
        ['b20261020000000_a.sql', '20261020000000_a.sql', '20261013000000.sql'],
        null,
      ),
    ).toEqual(['20261020000000_a.sql'])
  })

  it('dernière migration de la prod', () => {
    expect(
      derniereMigration(['20261013000001', '20261013000000', 'pasuneversion']),
    ).toBe('20261013000001')
    expect(derniereMigration([])).toBeNull()
  })

  it('migrations non livrées = plus récentes que la prod, triées', () => {
    const f = [
      '20261101000000_b.sql',
      '20261013000000_baseline.sql',
      '20261013000001_hors_public.sql',
      'README.md',
      '20261020000000_a.sql',
    ]
    expect(migrationsNonLivrees(f, '20261013000001')).toEqual([
      '20261020000000_a.sql',
      '20261101000000_b.sql',
    ])
    expect(migrationsNonLivrees(f, '20261101000000')).toEqual([])
  })
})
