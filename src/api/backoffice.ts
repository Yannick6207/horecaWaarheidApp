/**
 * Backoffice-notities, alleen voor beheerders (permissions.notes). Endpoints
 * (plugin: includes/api/api-routes-backoffice.php, sinds 838944b):
 * - GET  /backoffice?week_start=&status=&priority=&category=&due_date=&sort=
 * - POST /backoffice/tasks              nieuwe taak
 * - POST /backoffice/tasks/{id}         taak bijwerken
 * - POST /backoffice/tasks/{id}/status  status (todo, in_progress, done)
 * - POST /backoffice/tasks/{id}/delete
 * - POST /backoffice/notes              nieuwe notitie (title en content verplicht)
 * - POST /backoffice/notes/{id}
 * - POST /backoffice/notes/{id}/delete
 *
 * Elke POST geeft het overzicht terug voor de meegegeven week_start, met
 * `message`. Validatie: 400 hw_backoffice_<sleutel> met de tekst van de website
 * (titel verplicht, einddatum niet in het verleden, bij "Deze week" binnen de
 * week, bij "Later gepland" na de week). Onbekend id: 404.
 */
import { apiRequest } from './client'

export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type PlanningPeriod = 'this_week' | 'upcoming'

export interface BackofficeOption {
  key: string
  label: string
}

export interface BackofficeTask {
  id: number
  title: string
  description: string
  status: TaskStatus
  status_label: string
  /** low, normal, high, urgent */
  priority: string
  priority_label: string
  category: string
  category_label: string
  planning_period: PlanningPeriod
  planning_period_label: string
  /** YYYY-MM-DD of null */
  due_date: string | null
  due_date_label: string
  created_by_name: string
  created_at_label: string
  updated_at_label: string
  completed_at_label: string
}

export interface BackofficeNote {
  id: number
  title: string
  content: string
  created_by_name: string
  created_at_label: string
  updated_at_label: string
}

export interface BackofficeFilters {
  status: string
  priority: string
  category: string
  due_date: string
  /** newest, oldest, priority, due_date */
  sort: string
  week_start: string
}

export interface BackofficeOverview {
  week: {
    number: number
    label: string
    start_date: string
    end_date: string
    previous_start_date: string
    next_start_date: string
    is_current: boolean
  }
  filters: BackofficeFilters
  stats: { open: number; in_progress: number; done: number; urgent: number }
  this_week_tasks: BackofficeTask[]
  upcoming_tasks: BackofficeTask[]
  done_tasks: BackofficeTask[]
  notes: BackofficeNote[]
  options: {
    statuses: BackofficeOption[]
    priorities: BackofficeOption[]
    categories: BackofficeOption[]
    planning_periods: BackofficeOption[]
    sorts: BackofficeOption[]
  }
  due_date_limits: {
    this_week: { min: string; max: string }
    upcoming: { min: string; max: null }
  }
}

export interface BackofficeResult extends BackofficeOverview {
  message: string
  task_id?: number
  note_id?: number
}

export interface TaskInput {
  title: string
  description: string
  status: TaskStatus
  priority: string
  category: string
  planning_period: PlanningPeriod
  /** YYYY-MM-DD of leeg */
  due_date: string
  week_start: string
}

export interface NoteInput {
  title: string
  content: string
}

export type OverviewQuery = Partial<Omit<BackofficeFilters, 'due_date'>>

const clean = (query: OverviewQuery) => Object.fromEntries(Object.entries(query).filter(([, v]) => v)) as Record<string, string>

export const backofficeApi = {
  overview: (query: OverviewQuery, signal?: AbortSignal) => apiRequest<BackofficeOverview>('/backoffice', { query: clean(query), signal }),
  saveTask: (id: number | null, input: TaskInput) =>
    apiRequest<BackofficeResult>(id ? `/backoffice/tasks/${id}` : '/backoffice/tasks', { method: 'POST', body: input }),
  setTaskStatus: (id: number, status: TaskStatus, weekStart: string) =>
    apiRequest<BackofficeResult>(`/backoffice/tasks/${id}/status`, { method: 'POST', body: { status, week_start: weekStart } }),
  deleteTask: (id: number, weekStart: string) =>
    apiRequest<BackofficeResult>(`/backoffice/tasks/${id}/delete`, { method: 'POST', body: { week_start: weekStart } }),
  saveNote: (id: number | null, input: NoteInput, weekStart: string) =>
    apiRequest<BackofficeResult>(id ? `/backoffice/notes/${id}` : '/backoffice/notes', { method: 'POST', body: { ...input, week_start: weekStart } }),
  deleteNote: (id: number, weekStart: string) =>
    apiRequest<BackofficeResult>(`/backoffice/notes/${id}/delete`, { method: 'POST', body: { week_start: weekStart } }),
}

/** Lege taak voor het formulier "Nieuwe taak", zoals de standaard op de website. */
export function emptyTask(weekStart: string): TaskInput {
  return { title: '', description: '', status: 'todo', priority: 'normal', category: 'other', planning_period: 'this_week', due_date: '', week_start: weekStart }
}

export function taskToInput(task: BackofficeTask, weekStart: string): TaskInput {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    category: task.category,
    planning_period: task.planning_period,
    due_date: task.due_date ?? '',
    week_start: weekStart,
  }
}

export function priorityTone(priority: string): string {
  if (priority === 'urgent') return 'tone-red'
  if (priority === 'high') return 'tone-orange'
  return 'tone-neutral'
}
