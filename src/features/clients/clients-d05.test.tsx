import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import type { ClientListItem } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { TAGS } from '@/test/client-fixtures'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

// Task D05.1 (CW-ADR-034): Manage tags, Edit tags, Archive and Restore, and Export with a column picker.

const item = (over: Partial<ClientListItem> & { userId: string; name: string }): ClientListItem => ({
  goal: 'Fat loss',
  status: 'active',
  startedAt: '2026-03-02T00:00:00.000Z',
  coach: { userId: 'u2', displayName: 'Neha Kapoor', email: 'u2@example.test' },
  tags: [],
  compliance: null,
  needs: [],
  ...over,
})
const ACTIVE = [item({ userId: 'c1', name: 'Aisha Khan', tags: [{ id: 't1', name: 'VIP' }] }), item({ userId: 'c2', name: '=HYPERLINK("x")' })]
const ARCHIVED = [item({ userId: 'c3', name: 'Old Client', status: 'archived' })]

type Sent = Array<{ method: string; path: string; body: unknown }>

function serve() {
  const sent: Sent = []
  let tags = TAGS.map((t) => ({ ...t }))
  server.use(
    http.get(`${API}/v1/coach/clients`, ({ request }) => {
      const archived = new URL(request.url).searchParams.get('status') === 'archived'
      const rows = archived ? ARCHIVED : ACTIVE
      return HttpResponse.json({ total: rows.length, clients: rows })
    }),
    http.get(`${API}/v1/coach/clients/counts`, () => HttpResponse.json({ active: 2, invited: 0, archived: 1 })),
    http.get(`${API}/v1/coach/clients/overview`, () =>
      HttpResponse.json({ compliance: { both: null, training: null, nutrition: null }, touchpoints: { met: 0, of: 0 }, needs: { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 0 } }),
    ),
    http.get(`${API}/v1/coach/coaches`, () =>
      HttpResponse.json({ coaches: [{ id: 'm3', userId: 'u3', role: 'coach', status: 'active', displayName: 'Arjun Rao', email: 'u3@example.test', clientCount: 1 }] }),
    ),
    http.get(`${API}/v1/coach/tags`, () => HttpResponse.json({ tags })),
    http.post(`${API}/v1/coach/tags`, async ({ request }) => {
      const { name } = (await request.json()) as { name: string }
      sent.push({ method: 'POST', path: 'tags', body: { name } })
      if (tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) return HttpResponse.json({ error: { code: 'TAG_EXISTS', message: 'x' } }, { status: 409 })
      const tag = { id: `t${tags.length + 1}`, name, clientCount: 0 }
      tags = [...tags, tag]
      return HttpResponse.json({ tag }, { status: 201 })
    }),
    http.patch(`${API}/v1/coach/tags/:id`, async ({ request, params }) => {
      const { name } = (await request.json()) as { name: string }
      sent.push({ method: 'PATCH', path: `tags/${String(params.id)}`, body: { name } })
      tags = tags.map((t) => (t.id === params.id ? { ...t, name } : t))
      return HttpResponse.json({ tag: { id: params.id, name } })
    }),
    http.delete(`${API}/v1/coach/tags/:id`, ({ params }) => {
      sent.push({ method: 'DELETE', path: `tags/${String(params.id)}`, body: null })
      tags = tags.filter((t) => t.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.patch(`${API}/v1/coach/clients/:id/tags`, async ({ request, params }) => {
      sent.push({ method: 'PATCH', path: `clients/${String(params.id)}/tags`, body: await request.json() })
      return HttpResponse.json({ tags: [] })
    }),
    http.post(`${API}/v1/coach/clients/:id/archive`, ({ params }) => {
      sent.push({ method: 'POST', path: `clients/${String(params.id)}/archive`, body: null })
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/v1/coach/clients/:id/restore`, async ({ request, params }) => {
      sent.push({ method: 'POST', path: `clients/${String(params.id)}/restore`, body: await request.json() })
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/v1/coach/clients/export-audit`, async ({ request }) => {
      sent.push({ method: 'POST', path: 'export-audit', body: await request.json() })
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return sent
}

const auth = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

describe('Manage tags', () => {
  async function open(role = headCoach) {
    mockMe(role)
    const sent = serve()
    const user = userEvent.setup()
    renderApp('/clients', role === headCoach ? auth() : createFakeAuth({ accessToken: 'token', email: 'coach@example.test' }))
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('button', { name: 'Manage tags' }))
    const dialog = await screen.findByRole('dialog', { name: 'Manage tags' })
    await within(dialog).findByText('Competition')
    return { sent, user, dialog }
  }

  it('lists the gym tags with how many clients have each, and passes axe', async () => {
    const { dialog } = await open()
    expect(within(dialog).getByText('3 clients')).toBeInTheDocument()
    expect(within(dialog).getByText('0 clients')).toBeInTheDocument()
    expect(await axe(dialog)).toHaveNoViolations()
  })

  it('adds a tag', async () => {
    const { sent, user, dialog } = await open()
    await user.type(within(dialog).getByRole('textbox', { name: 'New tag' }), '  Prep  ')
    await user.click(within(dialog).getByRole('button', { name: 'Add tag' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'tags', body: { name: 'Prep' } }))
    expect(await within(dialog).findByText('Prep')).toBeInTheDocument()
  })

  it('says so when the name is taken, and keeps what was typed', async () => {
    const { user, dialog } = await open()
    await user.type(within(dialog).getByRole('textbox', { name: 'New tag' }), 'vip')
    await user.click(within(dialog).getByRole('button', { name: 'Add tag' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A tag with that name already exists.')
    expect(within(dialog).getByRole('textbox', { name: 'New tag' })).toHaveValue('vip')
  })

  it('lets the head coach rename a tag', async () => {
    const { sent, user, dialog } = await open()
    await user.click(within(dialog).getByRole('button', { name: 'Rename VIP' }))
    const box = within(dialog).getByRole('textbox', { name: 'New name for VIP' })
    await user.clear(box)
    await user.type(box, 'Gold')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'PATCH', path: 'tags/t1', body: { name: 'Gold' } }))
    expect(await within(dialog).findByText('Gold')).toBeInTheDocument()
  })

  it('asks before deleting a tag and says how many clients lose it', async () => {
    const { sent, user, dialog } = await open()
    await user.click(within(dialog).getByRole('button', { name: 'Delete VIP' }))
    expect(within(dialog).getByText(/It will be removed from 3 clients/)).toBeInTheDocument()
    expect(sent.some((s) => s.method === 'DELETE')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Delete VIP' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'DELETE', path: 'tags/t1', body: null }))
  })

  it('does not offer a plain coach rename or delete', async () => {
    const { dialog } = await open(coach)
    expect(within(dialog).getByText(/Only the head coach can rename or delete a tag/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Rename|Delete/ })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Add tag' })).toBeInTheDocument()
  })
})

describe('Edit tags, Archive and Restore from the menu', () => {
  it('edits the tags of one client: the ones it has are ticked, and Save sends the new set', async () => {
    mockMe(headCoach)
    const sent = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit tags' }))
    const dialog = await screen.findByRole('dialog', { name: 'Tags for Aisha Khan' })
    expect(await within(dialog).findByRole('checkbox', { name: /VIP/ })).toBeChecked()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /Competition/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'PATCH', path: 'clients/c1/tags', body: { tagIds: ['t1', 't2'] } }))
  })

  it('asks before archiving, then archives', async () => {
    mockMe(headCoach)
    const sent = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
    await user.click(await screen.findByRole('menuitem', { name: /Archive client/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Archive Aisha Khan?' })
    expect(sent.some((s) => s.path.endsWith('/archive'))).toBe(false)
    expect(await axe(dialog)).toHaveNoViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Archive client' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'clients/c1/archive', body: null }))
  })

  it('shows Restore, not Archive, for an archived client, and restores', async () => {
    mockMe(headCoach)
    const sent = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('radio', { name: /Archived/ }))
    await screen.findByText('Old Client')
    await user.click(screen.getByRole('button', { name: 'More for Old' }))
    expect(screen.queryByRole('menuitem', { name: /Archive client/ })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('menuitem', { name: 'Restore client' }))
    const dialog = await screen.findByRole('dialog', { name: 'Restore Old Client?' })
    await user.click(within(dialog).getByRole('button', { name: 'Restore client' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'clients/c3/restore', body: {} }))
  })
})

describe('Export', () => {
  let downloaded: string[]

  beforeEach(() => {
    downloaded = []
    // jsdom has no file download: catch the Blob the page makes and read its text
    URL.createObjectURL = vi.fn((blob: Blob) => {
      // read the raw bytes: Blob.text() would drop the byte-order mark the file starts with
      void blob.arrayBuffer().then((bytes) => downloaded.push(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)))
      return 'blob:test'
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  })
  afterEach(() => vi.restoreAllMocks())

  async function open() {
    mockMe(headCoach)
    const sent = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('button', { name: 'Export' }))
    const dialog = await screen.findByRole('dialog', { name: 'Export CSV' })
    return { sent, user, dialog }
  }

  it('lists every stored column, none switched off, the details unticked, and passes axe', async () => {
    const { dialog } = await open()
    const boxes = within(dialog).getAllByRole('checkbox')
    expect(boxes.filter((c) => (c as HTMLInputElement).disabled)).toHaveLength(0)
    expect(boxes).toHaveLength(24) // select all + 23 columns
    const ticked = boxes.filter((c) => (c as HTMLInputElement).checked).map((c) => c.closest('label')?.textContent)
    expect(ticked).not.toContain('Client Email')
    expect(ticked).toContain('Client Name')
    for (const label of ['Client Email', 'Phone Number', 'Birthday', 'Height', 'Weight', 'Sex', 'Address', 'Location'])
      expect(within(dialog).getByRole('checkbox', { name: label })).not.toBeChecked()
    for (const gone of ['Emergency Contact', 'T-Shirt Size', 'Workouts Completed', 'Last Consultation'])
      expect(within(dialog).queryByRole('checkbox', { name: new RegExp(gone) })).toBeNull()
    expect(await axe(dialog)).toHaveNoViolations()
  })

  it("builds the file on the server, for the clients on screen, when a client's own detail is ticked", async () => {
    const { user, dialog } = await open()
    let asked: URL | null = null
    server.use(
      http.get(`${API}/v1/coach/clients/export`, ({ request }) => {
        asked = new URL(request.url)
        return new HttpResponse('"Client Name","Phone Number"\r\n"Aisha Khan","+919999999999"\r\n', { headers: { 'content-type': 'text/csv' } })
      }),
    )
    await user.click(within(dialog).getByRole('checkbox', { name: 'Phone Number' }))
    await user.click(within(dialog).getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(downloaded).toHaveLength(1))
    const url = asked as unknown as URL
    expect(url.searchParams.get('fields')).toContain('phone')
    expect(url.searchParams.get('ids')?.split(',')).toHaveLength(2)
  })

  it('records the export first, then downloads the clients on screen with the columns picked', async () => {
    const { sent, user, dialog } = await open()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Select all' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Deselect all' }))
    for (const name of ['Client Name', 'Coach', 'Status', 'Tags', 'Goal']) await user.click(within(dialog).getByRole('checkbox', { name }))
    await user.click(within(dialog).getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(downloaded).toHaveLength(1))
    expect(sent).toContainEqual({ method: 'POST', path: 'export-audit', body: { scope: 'page', rowCount: 2, fields: ['name', 'coach', 'status', 'tags', 'goal'] } })
    const csv = downloaded[0] ?? ''
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.slice(1).split('\r\n')[0]).toBe('"Client Name","Coach","Status","Tags","Goal"')
    expect(csv).toContain('"Aisha Khan","Neha Kapoor","Active","VIP","Fat loss"')
  })

  it('writes a name that looks like a formula as plain text', async () => {
    const { user, dialog } = await open()
    await user.click(within(dialog).getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(downloaded).toHaveLength(1))
    expect(downloaded[0]).toContain(`"'=HYPERLINK(""x"")"`)
  })

  it('downloads nothing when the export cannot be recorded', async () => {
    const { user, dialog } = await open()
    server.use(http.post(`${API}/v1/coach/clients/export-audit`, () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })))
    await user.click(within(dialog).getByRole('button', { name: 'Export' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Nothing was downloaded')
    expect(downloaded).toEqual([])
  })

  it('asks the API for "all clients that match", with the filters and the columns, and downloads what it sends', async () => {
    const { user, dialog } = await open()
    let asked: URL | null = null
    server.use(
      http.get(`${API}/v1/coach/clients/export`, ({ request }) => {
        asked = new URL(request.url)
        return new HttpResponse('"Name"\r\n"Aisha Khan"\r\n', { headers: { 'content-type': 'text/csv' } })
      }),
    )
    await user.click(within(dialog).getByRole('radio', { name: /All clients that match the filters/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Export' }))
    await waitFor(() => expect(downloaded).toEqual(['"Name"\r\n"Aisha Khan"\r\n']))
    expect(asked).not.toBeNull()
    const url = asked as unknown as URL
    expect(url.searchParams.get('status')).toBe('active')
    expect(url.searchParams.get('fields')).toBe('clientId,name,coach,coachEmail,status,started,archived,timezone,referredBy,bestStreak,tags,goal,streak,training,nutrition')
  })

  it('says to wait when "export all" is rate limited', async () => {
    const { user, dialog } = await open()
    server.use(http.get(`${API}/v1/coach/clients/export`, () => HttpResponse.json({ error: { code: 'RATE_LIMITED', message: 'x' } }, { status: 429 })))
    await user.click(within(dialog).getByRole('radio', { name: /All clients that match the filters/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Export' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Wait a moment and try again')
    expect(downloaded).toEqual([])
  })

  it('needs at least one column', async () => {
    const { user, dialog } = await open()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Select all' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Deselect all' }))
    expect(within(dialog).getByRole('button', { name: 'Export' })).toBeDisabled()
  })
})
