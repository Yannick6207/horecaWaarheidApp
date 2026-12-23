import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backofficeApi, type BackofficeOverview, type BackofficeTask } from '../api/backoffice'
import { ApiError } from '../api/http'
import { NotesPage } from './NotesPage'

vi.mock('../api/backoffice', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/backoffice')>()),
  backofficeApi: { overview: vi.fn(), saveTask: vi.fn(), setTaskStatus: vi.fn(), deleteTask: vi.fn(), saveNote: vi.fn(), deleteNote: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(backofficeApi)

const task: BackofficeTask = {
  id: 5,
  title: 'Factuurmail testen',
  description: 'Regel 1\nRegel 2',
  status: 'todo',
  status_label: 'Te doen',
  priority: 'urgent',
  priority_label: 'Urgent',
  category: 'email',
  category_label: 'E-mail',
  planning_period: 'this_week',
  planning_period_label: 'Deze week',
  due_date: '2026-12-24',
  due_date_label: '24 december 2026',
  created_by_name: 'Beheerder',
  created_at_label: '21 december 2026 10:00',
  updated_at_label: '21 december 2026 10:00',
  completed_at_label: '',
}

const overview: BackofficeOverview = {
  week: { number: 52, label: 'Week 52 · 21 december t/m 27 december 2026', start_date: '2026-12-21', end_date: '2026-12-27', previous_start_date: '2026-12-14', next_start_date: '2026-12-28', is_current: true },
  filters: { status: '', priority: '', category: '', due_date: '', sort: 'newest', week_start: '' },
  stats: { open: 1, in_progress: 0, done: 0, urgent: 1 },
  this_week_tasks: [task],
  upcoming_tasks: [],
  done_tasks: [],
  notes: [{ id: 3, title: 'Leveranciers', content: 'Bel Sligro', created_by_name: 'Beheerder', created_at_label: '20 december 2026 09:00', updated_at_label: '20 december 2026 09:00' }],
  options: {
    statuses: [
      { key: 'todo', label: 'Te doen' },
      { key: 'in_progress', label: 'Bezig' },
      { key: 'done', label: 'Afgerond' },
    ],
    priorities: [
      { key: 'normal', label: 'Normaal' },
      { key: 'urgent', label: 'Urgent' },
    ],
    categories: [
      { key: 'email', label: 'E-mail' },
      { key: 'other', label: 'Overig' },
    ],
    planning_periods: [
      { key: 'this_week', label: 'Deze week' },
      { key: 'upcoming', label: 'Later gepland' },
    ],
    sorts: [{ key: 'newest', label: 'Nieuwste eerst' }],
  },
  due_date_limits: { this_week: { min: '2026-12-23', max: '2026-12-27' }, upcoming: { min: '2026-12-28', max: null } },
}

let container: HTMLDivElement
let root: Root

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter>
        <NotesPage />
      </MemoryRouter>,
    )
  })
}

const button = (label: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)

async function type(selector: string, value: string) {
  const el = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  api.overview.mockResolvedValue(overview)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

describe('NotesPage', () => {
  it('toont week, tellers, taken en notities', async () => {
    await mount()

    expect(container.textContent).toContain('Week 52')
    expect(container.textContent).toContain('Factuurmail testen')
    expect(container.textContent).toContain('Bel Sligro')
    expect(button('Deze week')).toBeUndefined() // alleen buiten de huidige week
  })

  it('vorige week en een filter halen het overzicht opnieuw op', async () => {
    await mount()

    await act(async () => button('Vorige week')!.click())
    expect(api.overview).toHaveBeenLastCalledWith(expect.objectContaining({ week_start: '2026-12-14' }), expect.anything())

    const select = container.querySelector<HTMLSelectElement>('#filter-category')!
    await act(async () => {
      select.value = 'email'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(api.overview).toHaveBeenLastCalledWith(expect.objectContaining({ week_start: '2026-12-14', category: 'email' }), expect.anything())
  })

  it('afronden zet de status en toont de melding van de server', async () => {
    api.setTaskStatus.mockResolvedValue({ ...overview, message: 'Taak is afgerond.' })
    await mount()

    await act(async () => button('Afronden')!.click())
    expect(api.setTaskStatus).toHaveBeenCalledWith(5, 'done', '2026-12-21')
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Taak is afgerond.')
    expect(api.overview).toHaveBeenCalledTimes(2)
  })

  it('nieuwe taak: stuurt de velden met de week mee; een fout van de server blijft in beeld', async () => {
    api.saveTask.mockRejectedValueOnce(new ApiError(400, 'hw_backoffice_due_date_this_week', 'Kies bij Deze week alleen een einddatum binnen de geselecteerde week.'))
    api.saveTask.mockResolvedValueOnce({ ...overview, message: 'Taak succesvol toegevoegd.', task_id: 6 })
    await mount()

    await act(async () => button('Nieuwe taak')!.click())
    await type('#task-title', 'Nieuwe taak voor de app')
    await type('#task-due', '2026-12-24')
    await act(async () => container.querySelector<HTMLFormElement>('#task-title')!.form!.requestSubmit())

    expect(api.saveTask).toHaveBeenCalledWith(null, expect.objectContaining({ title: 'Nieuwe taak voor de app', due_date: '2026-12-24', planning_period: 'this_week', week_start: '2026-12-21' }))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('binnen de geselecteerde week')
    expect(container.querySelector('#task-title')).not.toBeNull()

    await act(async () => container.querySelector<HTMLFormElement>('#task-title')!.form!.requestSubmit())
    expect(container.querySelector('#task-title')).toBeNull()
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Taak succesvol toegevoegd.')
  })

  it('notitie verwijderen vraagt eerst om bevestiging', async () => {
    api.deleteNote.mockResolvedValue({ ...overview, notes: [], message: 'Notitie is verwijderd.' })
    await mount()

    const noteItem = Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes('Bel Sligro'))!
    await act(async () => Array.from(noteItem.querySelectorAll('button')).find((b) => b.textContent === 'Verwijderen')!.click())
    expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain('Leveranciers')
    expect(api.deleteNote).not.toHaveBeenCalled()

    await act(async () => button('Ja, verwijderen')!.click())
    expect(api.deleteNote).toHaveBeenCalledWith(3, '2026-12-21')
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
  })
})
