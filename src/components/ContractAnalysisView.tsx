import type { AnalysisItem, ChecklistItem, ContractAnalysis } from '../api/contracts'
import { riskLabel, riskTone, scoreTone } from '../lib/contracts'
import { formatDate } from '../lib/format'
import { purchaseErrorText } from '../native/purchaseLinks'

const ITEM_SECTIONS: Array<[keyof ContractAnalysis, string]> = [
  ['points', 'Aandachtspunten'],
  ['main_risks', 'Belangrijkste risico’s'],
  ['hidden_risks', 'Verborgen risico’s'],
  ['missing_parts', 'Ontbrekende onderdelen'],
  ['positive_points', 'Sterke punten'],
  ['advice_items', 'Adviezen'],
  ['improvement_advice', 'Verbeteradvies'],
]

const PRIORITY_TONES: Record<string, string> = { high: 'tone-red', medium: 'tone-orange', low: 'tone-green' }

/** De analyse van een contract of voorbeeldcontract (zelfde vorm als op de website). */
export function ContractAnalysisView({ analysis }: { analysis: ContractAnalysis }) {
  if (analysis.status === 'processing') {
    return (
      <section className="card" aria-live="polite">
        <h2>Je contract wordt geanalyseerd</h2>
        <div className="inline-progress" role="status">
          <span className="spinner" aria-hidden="true" />
          <p className="muted">Dit kan enkele ogenblikken duren. De resultaten verschijnen hier vanzelf.</p>
        </div>
      </section>
    )
  }

  if (analysis.status === 'missing') {
    return (
      <section className="card">
        <h2>Contractcontrole</h2>
        <p className="muted">Dit contract is nog niet geanalyseerd.</p>
      </section>
    )
  }

  const hasResult = analysis.score !== null || analysis.summary !== ''

  return (
    <>
      {analysis.status === 'failed' && (
        <p className="alert alert-error" role="alert">
          {purchaseErrorText(analysis.error_code, analysis.error) || 'De analyse kon niet worden uitgevoerd.'}
          {hasResult ? ' Hieronder staat de vorige analyse.' : ''}
        </p>
      )}

      {hasResult && (
        <section className="card">
          <h2>Contractcontrole</h2>
          <div className="contract-score">
            {analysis.score !== null && (
              <span className={`score ${scoreTone(analysis.score)}`} aria-label={`Score ${analysis.score} van 100`}>
                {analysis.score}
              </span>
            )}
            <div className="stack-tight">
              <span className={`badge ${riskTone(analysis.risk_key)}`}>Risico: {riskLabel(analysis.risk_key)}</span>
              <span className="list-sub">
                {[
                  analysis.confidence !== null ? `${analysis.confidence}% betrouwbaarheid` : '',
                  analysis.clauses_reviewed !== null ? `${analysis.clauses_reviewed} clausules beoordeeld` : '',
                  analysis.analyzed_at ? `laatst geanalyseerd ${formatDate(analysis.analyzed_at)}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          </div>
          {analysis.analyzed_at_requires_reanalysis && (
            <p className="field-hint">Van deze analyse is de datum onbekend. Analyseer het contract opnieuw voor een actuele beoordeling.</p>
          )}
          {analysis.summary && (
            <>
              <h3>Samenvatting</h3>
              <p>{analysis.summary}</p>
            </>
          )}
        </section>
      )}

      {ITEM_SECTIONS.map(([key, title]) => {
        const items = analysis[key] as AnalysisItem[]
        return items.length > 0 ? <ItemsCard key={key} title={title} items={items} /> : null
      })}

      {analysis.checklist_control.length > 0 && <ChecklistCard items={analysis.checklist_control} />}
    </>
  )
}

function ItemsCard({ title, items }: { title: string; items: AnalysisItem[] }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <ul className="stack">
        {items.map((item, index) => (
          <li key={index} className="advice">
            <div className="advice-head">
              <strong>{item.title}</strong>
              {item.priority_label && <span className={`badge ${PRIORITY_TONES[item.priority] ?? 'tone-neutral'}`}>{item.priority_label}</span>}
            </div>
            {item.description && <p>{item.description}</p>}
            {item.finding && (
              <p className="small">
                <strong>Bevinding:</strong> {item.finding}
              </p>
            )}
            {item.advice && (
              <p className="small">
                <strong>Advies:</strong> {item.advice}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ChecklistCard({ items }: { items: ChecklistItem[] }) {
  return (
    <section className="card">
      <h2>Checklistcontrole</h2>
      <ul className="stack">
        {items.map((item, index) => (
          <li key={index} className="advice">
            <div className="advice-head">
              <strong>{item.point}</strong>
              <span className="badge tone-neutral">{item.status_label}</span>
            </div>
            <p className="small">
              <strong>Bevinding:</strong> {item.finding}
            </p>
            <p className="small">
              <strong>Advies:</strong> {item.advice}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
