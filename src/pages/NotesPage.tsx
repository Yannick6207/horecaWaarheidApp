import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  backofficeApi,
  emptyTask,
  priorityTone,
  taskToInput,
  type BackofficeNote,
  type BackofficeOverview,
  type BackofficeTask,
  type NoteInput,
  type OverviewQuery,
  type TaskInput,
  type TaskStatus,
} from '../api/backoffice'
import { isApiError } from '../api/http'
import { FullPageSpinner } from '../components/FullPageSpinner'

type Editor = { kind: 'task'; id: number | null; input: TaskInput } | { kind: 'note'; id: number | null; input: NoteInput }
type PendingDelete = { kind: 'task' | 'note'; id: number; title: string }
type Notice = { tone: 'success' | 'error'; text: string }

const errorText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback)

/**
 * Notities (backoffice) voor beheerders, zoals de pagina Notities op de website:
 * weekplanning met taken (Deze week, Later gepland, Afgerond), filters,
 * tellers en algemene notities.
 */
export function NotesPage() {
  const [query, setQuery] = useState<OverviewQuery>({ sort: 'newest' })
  const [reloadKey, setReloadKey] = useState(0)
  const [data, setData] = useState<BackofficeOverview | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoadError(null)
    backofficeApi
      .overview(query, controller.signal)
      .then(setData)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoadError(errorText(err, 'De notities konden niet geladen worden.'))
      })
    return () => controller.abort()
  }, [query, reloadKey])

  const weekStart = data?.week.start_date ?? ''

  /** Na een wijziging: melding tonen en het overzicht met de huidige filters opnieuw ophalen. */
  const mutate = async (action: () => Promise<{ message: string }>, onDone?: () => void) => {
    setBusy(true)
    setNotice(null)
    try {
      const result = await action()
      setNotice({ tone: 'success', text: result.message })
      onDone?.()
      setReloadKey((k) => k + 1)
    } catch (err) {
      setNotice({ tone: 'error', text: errorText(err, 'Dat is niet gelukt. Probeer het opnieuw.') })
    } finally {
      setBusy(false)
    }
  }

  const setStatus = (task: BackofficeTask, status: TaskStatus) => void mutate(() => backofficeApi.setTaskStatus(task.id, status, weekStart))

  if (!data) {
    return (
      <main className="content">
        <div className="page-header">
          <h1>Notities</h1>
        </div>
        {loadError ? (
          <section className="card">
            <p className="alert alert-error" role="alert">
              {loadError}
            </p>
            <button className="button button-primary" type="button" onClick={() => setReloadKey((k) => k + 1)}>
              Opnieuw proberen
            </button>
          </section>
        ) : (
          <FullPageSpinner label="Notities laden…" />
        )}
      </main>
    )
  }

  const filter = (key: keyof OverviewQuery, value: string) => setQuery((q) => ({ ...q, [key]: value }))

  return (
    <main className="content">
      <div className="page-header">
        <h1>Notities</h1>
        <button className="button button-primary" type="button" onClick={() => setEditor({ kind: 'task', id: null, input: emptyTask(weekStart) })}>
          Nieuwe taak
        </button>
      </div>

      {notice && (
        <p className={`alert ${notice.tone === 'error' ? 'alert-error' : 'alert-success'}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </p>
      )}

      <section className="card" aria-labelledby="notes-week-title">
        <h2 id="notes-week-title">{data.week.label}</h2>
        <div className="button-row">
          <button className="button button-secondary button-small" type="button" onClick={() => filter('week_start', data.week.previous_start_date)}>
            Vorige week
          </button>
          {!data.week.is_current && (
            <button className="button button-secondary button-small" type="button" onClick={() => filter('week_start', '')}>
              Deze week
            </button>
          )}
          <button className="button button-secondary button-small" type="button" onClick={() => filter('week_start', data.week.next_start_date)}>
            Volgende week
          </button>
        </div>
        <dl className="details">
          <div>
            <dt>Openstaande taken</dt>
            <dd>{data.stats.open}</dd>
          </div>
          <div>
            <dt>Taken in uitvoering</dt>
            <dd>{data.stats.in_progress}</dd>
          </div>
          <div>
            <dt>Afgeronde taken</dt>
            <dd>{data.stats.done}</dd>
          </div>
          <div>
            <dt>Urgente taken</dt>
            <dd>{data.stats.urgent}</dd>
          </div>
        </dl>
      </section>

      <section className="card" aria-labelledby="notes-filter-title">
        <h2 id="notes-filter-title">Filters</h2>
        <div className="form-grid">
          <SelectField id="filter-status" label="Status" value={query.status ?? ''} onChange={(v) => filter('status', v)} options={data.options.statuses} empty="Alle statussen" />
          <SelectField id="filter-priority" label="Prioriteit" value={query.priority ?? ''} onChange={(v) => filter('priority', v)} options={data.options.priorities} empty="Alle prioriteiten" />
          <SelectField id="filter-category" label="Categorie" value={query.category ?? ''} onChange={(v) => filter('category', v)} options={data.options.categories} empty="Alle categorieen" />
          <SelectField id="filter-sort" label="Sorteren" value={query.sort ?? 'newest'} onChange={(v) => filter('sort', v)} options={data.options.sorts} />
        </div>
      </section>

      {editor?.kind === 'task' && (
        <TaskForm
          editor={editor}
          data={data}
          busy={busy}
          onChange={(input) => setEditor({ ...editor, input })}
          onCancel={() => setEditor(null)}
          onSubmit={() => void mutate(() => backofficeApi.saveTask(editor.id, { ...editor.input, week_start: weekStart }), () => setEditor(null))}
        />
      )}

      <TaskSection title="Deze week" empty="Geen taken voor deze week." tasks={data.this_week_tasks} busy={busy} onEdit={(t) => setEditor({ kind: 'task', id: t.id, input: taskToInput(t, weekStart) })} onStatus={setStatus} onDelete={(t) => setPendingDelete({ kind: 'task', id: t.id, title: t.title })} />
      <TaskSection title="Later gepland" empty="Geen later geplande taken." tasks={data.upcoming_tasks} busy={busy} onEdit={(t) => setEditor({ kind: 'task', id: t.id, input: taskToInput(t, weekStart) })} onStatus={setStatus} onDelete={(t) => setPendingDelete({ kind: 'task', id: t.id, title: t.title })} />
      <TaskSection title="Afgerond" empty="Deze week is nog niets afgerond." tasks={data.done_tasks} busy={busy} onEdit={(t) => setEditor({ kind: 'task', id: t.id, input: taskToInput(t, weekStart) })} onStatus={setStatus} onDelete={(t) => setPendingDelete({ kind: 'task', id: t.id, title: t.title })} />

      <section className="card" aria-labelledby="notes-notes-title">
        <div className="page-header">
          <h2 id="notes-notes-title">Notities</h2>
          <button className="button button-secondary button-small" type="button" onClick={() => setEditor({ kind: 'note', id: null, input: { title: '', content: '' } })}>
            Nieuwe notitie
          </button>
        </div>
        {editor?.kind === 'note' && (
          <NoteForm
            editor={editor}
            busy={busy}
            onChange={(input) => setEditor({ ...editor, input })}
            onCancel={() => setEditor(null)}
            onSubmit={() => void mutate(() => backofficeApi.saveNote(editor.id, editor.input, weekStart), () => setEditor(null))}
          />
        )}
        {data.notes.length === 0 ? (
          <p className="muted">Nog geen notities.</p>
        ) : (
          <ul className="list">
            {data.notes.map((note) => (
              <NoteItem
                key={note.id}
                note={note}
                busy={busy}
                onEdit={() => setEditor({ kind: 'note', id: note.id, input: { title: note.title, content: note.content } })}
                onDelete={() => setPendingDelete({ kind: 'note', id: note.id, title: note.title })}
              />
            ))}
          </ul>
        )}
      </section>

      {pendingDelete && (
        <ConfirmDelete
          item={pendingDelete}
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() =>
            void mutate(
              () => (pendingDelete.kind === 'task' ? backofficeApi.deleteTask(pendingDelete.id, weekStart) : backofficeApi.deleteNote(pendingDelete.id, weekStart)),
              () => setPendingDelete(null),
            )
          }
        />
      )}
    </main>
  )
}

function SelectField({ id, label, value, onChange, options, empty }: { id: string; label: string; value: string; onChange: (v: string) => void; options: Array<{ key: string; label: string }>; empty?: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

function TaskSection({ title, empty, tasks, busy, onEdit, onStatus, onDelete }: { title: string; empty: string; tasks: BackofficeTask[]; busy: boolean; onEdit: (t: BackofficeTask) => void; onStatus: (t: BackofficeTask, s: TaskStatus) => void; onDelete: (t: BackofficeTask) => void }) {
  return (
    <section className="card" aria-label={title}>
      <h2>
        {title} <span className="badge tone-neutral">{tasks.length}</span>
      </h2>
      {tasks.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="list">
          {tasks.map((task) => (
            <li key={task.id} className="stack">
              <div className="contract-row">
                <span className="contract-row-main">
                  <strong>{task.title}</strong>
                  <span className="list-sub">
                    {task.category_label} · Einddatum: {task.due_date_label}
                    {task.created_by_name ? ` · ${task.created_by_name}` : ''}
                  </span>
                </span>
                <span className="contract-row-badges">
                  <span className={`badge ${task.status === 'done' ? 'tone-green' : task.status === 'in_progress' ? 'tone-orange' : 'tone-neutral'}`}>{task.status_label}</span>
                  <span className={`badge ${priorityTone(task.priority)}`}>{task.priority_label}</span>
                </span>
              </div>
              {task.description && <p className="small notes-text">{task.description}</p>}
              <div className="button-row">
                {task.status === 'done' ? (
                  <button className="button button-secondary button-small" type="button" disabled={busy} onClick={() => onStatus(task, 'todo')}>
                    Heropenen
                  </button>
                ) : (
                  <>
                    <button className="button button-primary button-small" type="button" disabled={busy} onClick={() => onStatus(task, 'done')}>
                      Afronden
                    </button>
                    {task.status === 'todo' && (
                      <button className="button button-secondary button-small" type="button" disabled={busy} onClick={() => onStatus(task, 'in_progress')}>
                        Bezig
                      </button>
                    )}
                  </>
                )}
                <button className="button button-secondary button-small" type="button" disabled={busy} onClick={() => onEdit(task)}>
                  Bewerken
                </button>
                <button className="button button-link button-small" type="button" disabled={busy} onClick={() => onDelete(task)}>
                  Verwijderen
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function TaskForm({ editor, data, busy, onChange, onCancel, onSubmit }: { editor: Extract<Editor, { kind: 'task' }>; data: BackofficeOverview; busy: boolean; onChange: (input: TaskInput) => void; onCancel: () => void; onSubmit: () => void }) {
  const { input } = editor
  const set = <K extends keyof TaskInput>(key: K, value: TaskInput[K]) => onChange({ ...input, [key]: value })
  const limits = data.due_date_limits[input.planning_period]
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit()
  }

  return (
    <section className="card" aria-labelledby="task-form-title">
      <h2 id="task-form-title">{editor.id ? 'Taak bewerken' : 'Nieuwe taak'}</h2>
      <form className="form" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="task-title">Titel</label>
          <input id="task-title" required value={input.title} onChange={(e) => set('title', e.target.value)} />
        </div>
        <div className="form-grid">
          <SelectField id="task-status" label="Status" value={input.status} onChange={(v) => set('status', v as TaskStatus)} options={data.options.statuses} />
          <SelectField id="task-priority" label="Prioriteit" value={input.priority} onChange={(v) => set('priority', v)} options={data.options.priorities} />
          <SelectField id="task-category" label="Categorie" value={input.category} onChange={(v) => set('category', v)} options={data.options.categories} />
          <SelectField id="task-planning" label="Planning" value={input.planning_period} onChange={(v) => set('planning_period', v as TaskInput['planning_period'])} options={data.options.planning_periods} />
          <div className="field">
            <label htmlFor="task-due">Einddatum</label>
            <input id="task-due" type="date" value={input.due_date} min={limits.min || undefined} max={limits.max || undefined} onChange={(e) => set('due_date', e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="task-description">Omschrijving</label>
          <textarea id="task-description" rows={5} value={input.description} onChange={(e) => set('description', e.target.value)} />
        </div>
        <div className="button-row">
          <button className="button button-primary" type="submit" disabled={busy || !input.title.trim()}>
            {busy ? 'Opslaan…' : editor.id ? 'Taak opslaan' : 'Taak toevoegen'}
          </button>
          <button className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>
            Annuleren
          </button>
        </div>
      </form>
    </section>
  )
}

function NoteForm({ editor, busy, onChange, onCancel, onSubmit }: { editor: Extract<Editor, { kind: 'note' }>; busy: boolean; onChange: (input: NoteInput) => void; onCancel: () => void; onSubmit: () => void }) {
  const { input } = editor
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit()
  }

  return (
    <form className="form" aria-label={editor.id ? 'Notitie bewerken' : 'Nieuwe notitie'} onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="note-title">Titel</label>
        <input id="note-title" required value={input.title} onChange={(e) => onChange({ ...input, title: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="note-content">Inhoud</label>
        <textarea id="note-content" required rows={5} value={input.content} onChange={(e) => onChange({ ...input, content: e.target.value })} />
      </div>
      <div className="button-row">
        <button className="button button-primary" type="submit" disabled={busy || !input.title.trim() || !input.content.trim()}>
          {busy ? 'Opslaan…' : 'Notitie opslaan'}
        </button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>
          Annuleren
        </button>
      </div>
    </form>
  )
}

function NoteItem({ note, busy, onEdit, onDelete }: { note: BackofficeNote; busy: boolean; onEdit: () => void; onDelete: () => void }) {
  return (
    <li className="stack">
      <strong>{note.title}</strong>
      <span className="list-sub">
        Bijgewerkt op {note.updated_at_label}
        {note.created_by_name ? ` · ${note.created_by_name}` : ''}
      </span>
      <p className="small notes-text">{note.content}</p>
      <div className="button-row">
        <button className="button button-secondary button-small" type="button" disabled={busy} onClick={onEdit}>
          Bewerken
        </button>
        <button className="button button-link button-small" type="button" disabled={busy} onClick={onDelete}>
          Verwijderen
        </button>
      </div>
    </li>
  )
}

function ConfirmDelete({ item, busy, onCancel, onConfirm }: { item: PendingDelete; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const cancelButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancelButton.current?.focus()
  }, [])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !busy) onCancel()
  }
  const what = item.kind === 'task' ? 'taak' : 'notitie'

  return (
    <div className="dialog-backdrop" onKeyDown={onKeyDown}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="notes-delete-title" aria-describedby="notes-delete-text">
        <h2 id="notes-delete-title">{item.kind === 'task' ? 'Taak verwijderen?' : 'Notitie verwijderen?'}</h2>
        <p id="notes-delete-text">
          Weet je zeker dat je de {what} <strong>{item.title}</strong> wilt verwijderen? Dit kan niet ongedaan worden gemaakt.
        </p>
        <div className="stack">
          <button className="button button-danger" type="button" disabled={busy} onClick={onConfirm}>
            {busy ? 'Verwijderen…' : 'Ja, verwijderen'}
          </button>
          <button ref={cancelButton} className="button button-secondary" type="button" disabled={busy} onClick={onCancel}>
            Annuleren
          </button>
        </div>
      </div>
    </div>
  )
}
