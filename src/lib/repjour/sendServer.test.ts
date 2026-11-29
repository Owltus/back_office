import { beforeEach, describe, expect, it, vi } from 'vitest'

import { supabase } from '#/lib/supabase.ts'
import { buildRepjourPdf } from '#/lib/repjour/pdf.ts'
import { sendReportViaServer } from '#/lib/repjour/sendServer.ts'
import { MESSAGE_ENVOI_ECHOUE } from '#/lib/repjour/sendServerError.ts'
import type { EmailData } from '#/lib/repjour/reportHtml.ts'
import type { RepjourPdfData } from '#/lib/repjour/pdf.ts'

// Envoi du rapport côté serveur. Aucun e-mail réel : la fonction `send-report`
// est remplacée par `supabase.functions.invoke` (mock), et le PDF par un faux
// document jsPDF (`output` rend une data-URI fixe). Le HTML, lui, est réel.

vi.mock('#/lib/supabase.ts', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}))

vi.mock('#/lib/repjour/pdf.ts', () => ({
  buildRepjourPdf: vi.fn(async () => ({
    output: () => 'data:application/pdf;base64,UERGLUJBU0U2NA==',
  })),
}))

const invoke = vi.mocked(supabase.functions.invoke)

const KPI = { nuitees: 60, to: 75, pm: 120, revpar: 90, roomRevenue: 7200 }

/** Données minimales : 8 juillet 2026, un mercredi. */
const EMAIL_DATA = {
  realiseJour: KPI,
  realiseMTD: { ...KPI, nuitees: 500, roomRevenue: 60000 },
  projeteMois: { ...KPI, nuitees: 1800, roomRevenue: 216000 },
  budget: { room_revenue: 200000 },
  ecart: { nuitees: 100, to: 5, pm: 2, revpar: 7, roomRevenue: 16000 },
  dayOfMonth: 8,
  month: 7,
  year: 2026,
} as unknown as EmailData

const PDF_DATA = {} as RepjourPdfData

function entree(
  overrides: Partial<Parameters<typeof sendReportViaServer>[0]> = {},
) {
  return {
    emailData: EMAIL_DATA,
    pdfData: PDF_DATA,
    pdfTitle: 'Rep Jour 2026-07-08',
    ...overrides,
  }
}

/** Forme d'une FunctionsHttpError : `context` = la Response brute. */
function erreurHttp(status: number, corps: string): Error {
  return Object.assign(
    new Error('Edge Function returned a non-2xx status code'),
    {
      context: new Response(corps, { status }),
    },
  )
}

beforeEach(() => {
  invoke.mockReset()
  vi.restoreAllMocks()
})

describe('sendReportViaServer : ce qui part vers send-report', () => {
  it('appelle la fonction « send-report » une seule fois', async () => {
    invoke.mockResolvedValue({ data: { to: 1, cc: 0 }, error: null })

    await sendReportViaServer(entree())

    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke.mock.calls[0]?.[0]).toBe('send-report')
  })

  it('envoie la date du rapport en YYYY-MM-DD (mois et jour sur deux chiffres)', async () => {
    invoke.mockResolvedValue({ data: { to: 1 }, error: null })

    await sendReportViaServer(entree())

    const body = invoke.mock.calls[0]?.[1]?.body as Record<string, unknown>
    expect(body.date).toBe('2026-07-08')
  })

  it("construit l'objet => sujet « OKKO Nantes centre-ville - Rep Jour du <jour> », en français", async () => {
    invoke.mockResolvedValue({ data: { to: 1 }, error: null })

    await sendReportViaServer(entree())

    const body = invoke.mock.calls[0]?.[1]?.body as Record<string, unknown>
    expect(body.subject).toBe(
      'OKKO Nantes centre-ville - Rep Jour du mercredi 8 juillet 2026',
    )
  })

  it('transmet le PDF en base64 PUR (sans le préfixe data-URI) et son nom de fichier', async () => {
    invoke.mockResolvedValue({ data: { to: 1 }, error: null })

    await sendReportViaServer(entree())

    const body = invoke.mock.calls[0]?.[1]?.body as Record<string, unknown>
    expect(body.pdfBase64).toBe('UERGLUJBU0U2NA==')
    expect(body.pdfName).toBe('Rep Jour 2026-07-08.pdf')
  })

  it('le PDF est généré à partir des données PDF fournies, avec le titre donné', async () => {
    invoke.mockResolvedValue({ data: { to: 1 }, error: null })

    await sendReportViaServer(entree({ pdfTitle: 'Mon titre' }))

    expect(buildRepjourPdf).toHaveBeenCalledWith(PDF_DATA, 'Mon titre')
  })

  it('le corps HTML est un document complet (doctype, viewport, date, bloc de rapport)', async () => {
    invoke.mockResolvedValue({ data: { to: 1 }, error: null })

    await sendReportViaServer(entree())

    const body = invoke.mock.calls[0]?.[1]?.body as Record<string, unknown>
    const html = body.htmlBody as string
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
    )
    expect(html).toContain('<title>Rep Jour du mercredi 8 juillet 2026</title>')
    expect(html).toContain(
      'Veuillez trouver ci-joint le rapport du mercredi 8 juillet 2026.',
    )
  })
})

describe('sendReportViaServer : succès et message affiché', () => {
  it("ok, message « Envoyé à N destinataire(s) » quand il n'y a pas de copie", async () => {
    invoke.mockResolvedValue({
      data: { to: 3, cc: 0, testMode: false },
      error: null,
    })

    expect(await sendReportViaServer(entree())).toEqual({
      ok: true,
      message: 'Envoyé à 3 destinataire(s).',
    })
  })

  it('ajoute « (+N en copie) » quand il y a des copies', async () => {
    invoke.mockResolvedValue({ data: { to: 2, cc: 1 }, error: null })

    expect((await sendReportViaServer(entree())).message).toBe(
      'Envoyé à 2 destinataire(s) (+1 en copie).',
    )
  })

  it('ajoute le suffixe « mode test » quand la fonction est en testMode', async () => {
    invoke.mockResolvedValue({
      data: { to: 1, cc: 0, testMode: true },
      error: null,
    })

    expect((await sendReportViaServer(entree())).message).toBe(
      'Envoyé à 1 destinataire(s) — mode test (liste restreinte).',
    )
  })

  it('un compteur absent ou non numérique compte pour 0 (jamais « undefined »)', async () => {
    invoke.mockResolvedValue({ data: { to: '4', cc: null }, error: null })

    expect((await sendReportViaServer(entree())).message).toBe(
      'Envoyé à 0 destinataire(s).',
    )
  })

  it('une réponse sans données (data null, sans erreur) reste un succès à 0 destinataire', async () => {
    invoke.mockResolvedValue({ data: null, error: null })

    expect(await sendReportViaServer(entree())).toEqual({
      ok: true,
      message: 'Envoyé à 0 destinataire(s).',
    })
  })
})

describe('sendReportViaServer : erreurs', () => {
  it('erreur réseau / HTTP : ok=false, message du serveur si lisible', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})
    invoke.mockResolvedValue({
      data: null,
      error: erreurHttp(
        429,
        JSON.stringify({ error: 'Petit délai anti-doublon.' }),
      ),
    })

    expect(await sendReportViaServer(entree())).toEqual({
      ok: false,
      message: 'Petit délai anti-doublon.',
    })
    expect(journal).toHaveBeenCalledWith(
      '[repjour]',
      'Envoi serveur échoué :',
      'Edge Function returned a non-2xx status code',
    )
  })

  it('erreur HTTP sans message lisible : message générique', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    invoke.mockResolvedValue({
      data: null,
      error: erreurHttp(502, '<html>passerelle</html>'),
    })

    expect((await sendReportViaServer(entree())).message).toBe(
      MESSAGE_ENVOI_ECHOUE,
    )
  })

  it('corps 200 avec champ « error » : ok=false, message générique (le détail part en console)', async () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})
    invoke.mockResolvedValue({
      data: { error: 'Resend: domaine non vérifié' },
      error: null,
    })

    expect(await sendReportViaServer(entree())).toEqual({
      ok: false,
      message: MESSAGE_ENVOI_ECHOUE,
    })
    expect(journal).toHaveBeenCalledWith(
      '[repjour]',
      'Envoi serveur (fonction) échoué :',
      'Resend: domaine non vérifié',
    )
  })

  it("une exception levée par l'appel (pas une erreur renvoyée) n'est PAS rattrapée", async () => {
    invoke.mockRejectedValue(new Error('réseau coupé'))

    await expect(sendReportViaServer(entree())).rejects.toThrow('réseau coupé')
  })
})
