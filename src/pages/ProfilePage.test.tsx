import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { profileApi, type GuidelineRow, type ProfileField, type ProfileOverview } from '../api/profile'
import { ProfilePage } from './ProfilePage'

vi.mock('../api/profile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/profile')>()),
  profileApi: { get: vi.fn(), save: vi.fn() },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(profileApi)

const field = (key: string, label: string, value: string, extra: Partial<ProfileField> = {}): ProfileField => ({
  key,
  label,
  kind: 'text',
  value,
  edit_value: value,
  display_value: value,
  options: [],
  maxlength: null,
  placeholder: '',
  ...extra,
})

const scale = { marker: 0, green_start: 0, green_end: 0, orange_start: 0, orange_end: 0, red_start: 0, red_end: 100 }

const row = (key: string, label: string, extra: Partial<GuidelineRow> = {}): GuidelineRow => ({
  key,
  label,
  direction: 'max',
  guideline_label: 'Max. 35%',
  meaning: 'Betekenis van ' + label,
  importance: 'Belangrijk omdat.',
  calculation: 'Berekening: a gedeeld door b.',
  current: null,
  current_label: 'Nog geen data',
  difference: 'Voer eerst cijfers in',
  guidance: 'Er is nog geen KPI-status beschikbaar.',
  status: 'Nog geen data',
  tone: 'neutral',
  scale,
  ...extra,
})

const profile: ProfileOverview = {
  fields: [
    field('bedrijfsnaam', 'Bedrijfsnaam', 'Horecawaarheid Demo'),
    field('kvk_nummer', 'KVK-nummer', '', { kind: 'digits', maxlength: 8 }),
    field('horecatype', 'Horecatype', 'restaurant', {
      kind: 'select',
      display_value: 'Restaurant',
      options: [
        { key: 'restaurant', label: 'Restaurant' },
        { key: 'cafe', label: 'Cafe' },
      ],
    }),
    field('plaats', 'Plaats', '', { placeholder: 'Bijv. Arnhem' }),
    field('gemiddelde_maandomzet', 'Gemiddelde maandomzet', '€ 18.000', { kind: 'money', edit_value: '18000' }),
  ],
  guidelines: {
    type: 'restaurant',
    type_label: 'Restaurant',
    has_latest_entry: true,
    rows: [
      row('foodcost_percentage', 'Inkoopkosten', {
        current: 30,
        current_label: '30,0%',
        difference: 'Nog 5,0% ruimte',
        guidance: 'Je zit binnen de richtlijn.',
        status: 'Goed',
        tone: 'green',
        scale: { marker: 68.6, green_start: 0, green_end: 73.1, orange_start: 73.1, orange_end: 80, red_start: 80, red_end: 100 },
      }),
      row('huur_percentage', 'Huurkosten'),
    ],
  },
}

let container: HTMLDivElement
let root: Root

const norm = (value: string | null | undefined) => (value ?? '').replace(/\s/g, ' ')
const text = () => norm(container.textContent)

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}

async function mount() {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    )
  })
  await flush()
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label)
  if (!found) throw new Error(`Knop "${label}" ontbreekt in: ${container.textContent}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await flush()
}

const input = (name: string) => container.querySelector<HTMLInputElement & HTMLSelectElement>(`[name="${name}"]`)!

async function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

async function submit() {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

beforeEach(() => {
  api.get.mockReset()
  api.save.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('ProfilePage', () => {
  it('laadstatus, daarna de gegevens en de richtlijnen met meter en uitleg', async () => {
    let resolve!: (value: ProfileOverview) => void
    api.get.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    await mount()
    expect(text()).toContain('Bedrijfsprofiel laden…')

    await act(async () => resolve(profile))
    await flush()

    const details = Array.from(container.querySelectorAll('.profile-details > div')).map((d) => norm(d.textContent))
    expect(details).toEqual(['BedrijfsnaamHorecawaarheid Demo', 'KVK-nummerNiet ingevuld', 'HorecatypeRestaurant', 'PlaatsNiet ingevuld', 'Gemiddelde maandomzet€ 18.000'])
    expect(text()).toContain('Restaurant richtlijnen op basis van je laatste invoer.')

    const cards = container.querySelectorAll('.guideline')
    expect(cards).toHaveLength(2)
    expect(cards[0].classList.contains('tone-green')).toBe(true)
    expect(norm(cards[0].textContent)).toContain('Huidig30,0%Nog 5,0% ruimteRichtlijnMax. 35%')
    const meter = cards[0].querySelector<HTMLElement>('[role="meter"]')!
    expect(meter.getAttribute('aria-valuetext')).toBe('30,0% ten opzichte van Max. 35%')
    expect(meter.style.getPropertyValue('--marker')).toBe('68.6%')
    expect(meter.style.getPropertyValue('--orange-end')).toBe('80%')
    expect(cards[0].querySelector('summary')?.textContent).toBe('Uitleg')
    // Zonder data geen meter, wel de status.
    expect(cards[1].querySelector('[role="meter"]')).toBeNull()
    expect(cards[1].classList.contains('tone-neutral')).toBe(true)
    expect(norm(cards[1].textContent)).toContain('Nog geen data')
  })

  it('bewerken met de invoerwaarden, opslaan en het nieuwe profiel tonen', async () => {
    api.get.mockResolvedValueOnce(profile)
    api.save.mockResolvedValueOnce({
      ...profile,
      fields: profile.fields.map((f) => (f.key === 'plaats' ? { ...f, value: 'Zwolle', edit_value: 'Zwolle', display_value: 'Zwolle' } : f)),
      guidelines: { ...profile.guidelines, type: 'cafe', type_label: 'Cafe' },
      message: 'Bedrijfsprofiel is opgeslagen.',
    })
    await mount()

    await click(button('Bedrijfsprofiel bewerken'))
    expect(input('gemiddelde_maandomzet').value).toBe('18000')
    expect(input('gemiddelde_maandomzet').inputMode).toBe('decimal')
    expect(input('kvk_nummer').maxLength).toBe(8)
    expect(input('kvk_nummer').inputMode).toBe('numeric')
    expect(input('plaats').value).toBe('')
    expect(input('plaats').placeholder).toBe('Bijv. Arnhem')
    expect(input('kvk_nummer').hasAttribute('placeholder')).toBe(false)
    expect(input('horecatype').tagName).toBe('SELECT')

    await type(input('plaats'), 'Zwolle')
    await type(input('horecatype'), 'cafe')
    await submit()

    expect(api.save).toHaveBeenCalledWith(
      { bedrijfsnaam: 'Horecawaarheid Demo', kvk_nummer: '', horecatype: 'cafe', plaats: 'Zwolle', gemiddelde_maandomzet: '18000' },
      expect.any(AbortSignal),
    )
    expect(container.querySelector('form')).toBeNull()
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Bedrijfsprofiel is opgeslagen.')
    expect(text()).toContain('PlaatsZwolle')
    expect(text()).toContain('Cafe richtlijnen')
  })

  it('veldfouten van de server onder de velden; typen haalt de fout weg', async () => {
    api.get.mockResolvedValueOnce(profile)
    api.save.mockRejectedValueOnce(
      new ApiError(400, 'hw_profile_invalid', 'Controleer de gemarkeerde velden.', { fields: { plaats: 'Gebruik alleen tekst, geen cijfers.' } }),
    )
    await mount()

    await click(button('Bedrijfsprofiel bewerken'))
    await type(input('plaats'), 'Arnhem2')
    await submit()

    expect(container.querySelector('form')).not.toBeNull()
    expect(container.querySelector('p.alert-error')?.textContent).toBe('Controleer de gemarkeerde velden.')
    expect(input('plaats').getAttribute('aria-invalid')).toBe('true')
    expect(input('plaats').closest('label')?.querySelector('.field-error')?.textContent).toBe('Gebruik alleen tekst, geen cijfers.')

    await type(input('plaats'), 'Arnhem')
    expect(input('plaats').closest('label')?.querySelector('.field-error')).toBeNull()
  })

  it('annuleren gaat terug naar de weergave zonder op te slaan', async () => {
    api.get.mockResolvedValueOnce(profile)
    await mount()

    await click(button('Bedrijfsprofiel bewerken'))
    await type(input('plaats'), 'Zwolle')
    await click(button('Annuleren'))

    expect(api.save).not.toHaveBeenCalled()
    expect(container.querySelector('form')).toBeNull()
    expect(text()).toContain('PlaatsNiet ingevuld')
  })

  it('lege status zonder velden', async () => {
    api.get.mockResolvedValueOnce({ ...profile, fields: [], guidelines: { ...profile.guidelines, rows: [] } }).mockResolvedValueOnce(profile)
    await mount()

    expect(text()).toContain('Geen profielgegevens')
    await click(button('Opnieuw proberen'))
    expect(api.get).toHaveBeenCalledTimes(2)
    expect(button('Bedrijfsprofiel bewerken')).toBeTruthy()
  })

  it('foutstatus met opnieuw proberen', async () => {
    api.get.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Geen verbinding met de server.')).mockResolvedValueOnce(profile)
    await mount()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Geen verbinding')

    await click(button('Opnieuw proberen'))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelectorAll('.guideline')).toHaveLength(2)
  })

  it('na een 401 niets tonen (AuthContext stuurt naar /login)', async () => {
    api.get.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(text()).not.toContain('Opnieuw proberen')
    expect(container.querySelector('.profile-details')).toBeNull()
  })

  it('na een 401 bij opslaan geen melding', async () => {
    api.get.mockResolvedValueOnce(profile)
    api.save.mockRejectedValueOnce(new ApiError(401, 'hw_api_token_expired', 'Log in om verder te gaan.'))
    await mount()

    await click(button('Bedrijfsprofiel bewerken'))
    await submit()
    expect(container.querySelector('.alert')).toBeNull()
  })
})
