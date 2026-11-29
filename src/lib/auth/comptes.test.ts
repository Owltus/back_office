import { beforeEach, describe, expect, it, vi } from 'vitest'

import { etat, reinitialiser } from '#/lib/auth/testClientSupabase.ts'
import {
  annulerCompteCree,
  creerCompteAuth,
  definirGrade,
  definirMotDePasse,
  enregistrerNoms,
  enregistrerOrdrePages,
  inscrireProfil,
  lirePermissionsCompte,
  listerProfils,
  poserPermission,
  retirerPermission,
  supprimerCompte,
} from '#/lib/auth/comptes.ts'

// Client Supabase factice : chaque appel est enregistré dans `etat.journal`.
vi.mock('#/lib/supabase.ts', async () =>
  (await import('#/lib/auth/testClientSupabase.ts')).mockSupabase(),
)

const COLONNES_PROFILS =
  'id,email,display_name,first_name,last_name,role,created_at,page_order'

beforeEach(() => {
  reinitialiser()
})

describe('listerProfils', () => {
  it('lit les colonnes explicites, ancienneté croissante', async () => {
    etat.reponse = { data: [{ id: 'u1' }], error: null }
    const lignes = await listerProfils()
    expect(lignes).toEqual([{ id: 'u1' }])
    expect(etat.journal).toEqual([
      ['from', 'profiles'],
      ['select', COLONNES_PROFILS],
      ['order', 'created_at', { ascending: true }],
    ])
  })

  it('propage l’erreur telle quelle (throw)', async () => {
    const erreur = { message: 'permission denied', code: '42501' }
    etat.reponse = { data: null, error: erreur }
    await expect(listerProfils()).rejects.toBe(erreur)
  })
})

describe('creerCompteAuth', () => {
  it('invoke create-user avec le payload exact', async () => {
    etat.reponse = { data: { userId: 'u9' }, error: null }
    const res = await creerCompteAuth({
      email: 'a@b.fr',
      password: 'Secret123456',
      displayName: 'Jean Dupont',
    })
    expect(res).toEqual({ data: { userId: 'u9' }, error: null })
    expect(etat.journal).toEqual([
      [
        'invoke',
        'create-user',
        {
          body: {
            email: 'a@b.fr',
            password: 'Secret123456',
            displayName: 'Jean Dupont',
          },
        },
      ],
    ])
  })

  it('rend l’erreur de l’Edge Function sans la transformer', async () => {
    const erreur = new Error('Edge Function returned a non-2xx status code')
    etat.reponse = { data: null, error: erreur }
    const res = await creerCompteAuth({
      email: 'a@b.fr',
      password: 'x',
      displayName: 'a',
    })
    expect(res.error).toBe(erreur)
  })
})

describe('inscrireProfil', () => {
  it('insère la ligne profiles avec le grade choisi', async () => {
    etat.reponse = { data: null, error: null }
    const res = await inscrireProfil({
      id: 'u9',
      email: 'a@b.fr',
      display_name: 'Jean Dupont',
      first_name: 'Jean',
      last_name: 'Dupont',
      role: 'admin',
    })
    expect(res.error).toBeNull()
    expect(etat.journal).toEqual([
      ['from', 'profiles'],
      [
        'insert',
        {
          id: 'u9',
          email: 'a@b.fr',
          display_name: 'Jean Dupont',
          first_name: 'Jean',
          last_name: 'Dupont',
          role: 'admin',
        },
      ],
    ])
  })

  it('rend l’erreur de la base', async () => {
    const erreur = { message: 'duplicate key', code: '23505' }
    etat.reponse = { data: null, error: erreur }
    const res = await inscrireProfil({
      id: 'u9',
      email: 'a@b.fr',
      display_name: 'a',
      first_name: '',
      last_name: '',
      role: 'utilisateur',
    })
    expect(res.error).toBe(erreur)
  })
})

describe('annulerCompteCree', () => {
  it('invoke create-user en rollback', async () => {
    etat.reponse = { data: null, error: null }
    await annulerCompteCree('u9')
    expect(etat.journal).toEqual([
      ['invoke', 'create-user', { body: { rollbackUserId: 'u9' } }],
    ])
  })
})

describe('lirePermissionsCompte', () => {
  it('lit page et level du seul compte demandé', async () => {
    etat.reponse = {
      data: [{ page: 'repjour', level: 'lecture' }],
      error: null,
    }
    const res = await lirePermissionsCompte('u1')
    expect(res.data).toEqual([{ page: 'repjour', level: 'lecture' }])
    expect(etat.journal).toEqual([
      ['from', 'user_page_permissions'],
      ['select', 'page, level'],
      ['eq', 'user_id', 'u1'],
    ])
  })

  it('rend l’erreur de lecture', async () => {
    const erreur = { message: 'boom' }
    etat.reponse = { data: null, error: erreur }
    const res = await lirePermissionsCompte('u1')
    expect(res.error).toBe(erreur)
  })
})

describe('retirerPermission / poserPermission', () => {
  it('retirer appelle remove_page_permission', async () => {
    etat.reponse = { data: null, error: null }
    await retirerPermission('u1', 'repjour')
    expect(etat.journal).toEqual([
      ['rpc', 'remove_page_permission', { p_user: 'u1', p_page: 'repjour' }],
    ])
  })

  it('poser appelle set_page_permission avec le niveau', async () => {
    etat.reponse = { data: null, error: null }
    await poserPermission('u1', 'pdj', 'ecriture')
    expect(etat.journal).toEqual([
      [
        'rpc',
        'set_page_permission',
        { p_user: 'u1', p_page: 'pdj', p_level: 'ecriture' },
      ],
    ])
  })

  it('propage l’erreur RPC telle quelle', async () => {
    const erreur = { message: 'refus' }
    etat.reponse = { data: null, error: erreur }
    const res = await poserPermission('u1', 'pdj', 'gestion')
    expect(res.error).toBe(erreur)
  })
})

describe('enregistrerNoms', () => {
  it('met à jour les trois noms de la seule ligne du compte', async () => {
    etat.reponse = { data: null, error: null }
    await enregistrerNoms('u1', {
      first_name: 'Jean',
      last_name: 'Dupont',
      display_name: 'Jean Dupont',
    })
    expect(etat.journal).toEqual([
      ['from', 'profiles'],
      [
        'update',
        {
          first_name: 'Jean',
          last_name: 'Dupont',
          display_name: 'Jean Dupont',
        },
      ],
      ['eq', 'id', 'u1'],
    ])
  })
})

describe('enregistrerOrdrePages', () => {
  it('écrit le tableau complet page_order sur la ligne du compte', async () => {
    etat.reponse = { data: null, error: null }
    await enregistrerOrdrePages('u1', ['pdj', 'repjour'])
    expect(etat.journal).toEqual([
      ['from', 'profiles'],
      ['update', { page_order: ['pdj', 'repjour'] }],
      ['eq', 'id', 'u1'],
    ])
  })
})

describe('definirGrade', () => {
  it('appelle set_user_grade', async () => {
    etat.reponse = { data: null, error: null }
    await definirGrade('u1', 'admin')
    expect(etat.journal).toEqual([
      ['rpc', 'set_user_grade', { p_user: 'u1', p_grade: 'admin' }],
    ])
  })

  it('propage l’erreur (dernier admin, par exemple)', async () => {
    const erreur = { message: 'dernier admin' }
    etat.reponse = { data: null, error: erreur }
    const res = await definirGrade('u1', 'utilisateur')
    expect(res.error).toBe(erreur)
  })
})

describe('definirMotDePasse', () => {
  it('appelle admin_update_password avec les deux paramètres nommés', async () => {
    etat.reponse = { data: null, error: null }
    await definirMotDePasse('u1', 'Nouveau123456')
    expect(etat.journal).toEqual([
      [
        'rpc',
        'admin_update_password',
        { target_user_id: 'u1', new_password: 'Nouveau123456' },
      ],
    ])
  })
})

describe('supprimerCompte', () => {
  it('invoke delete-user avec le userId', async () => {
    etat.reponse = { data: { warning: 'x' }, error: null }
    const res = await supprimerCompte('u1')
    expect(res.data).toEqual({ warning: 'x' })
    expect(etat.journal).toEqual([
      ['invoke', 'delete-user', { body: { userId: 'u1' } }],
    ])
  })
})
