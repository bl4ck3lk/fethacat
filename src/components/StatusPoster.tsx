import { CatIllustration } from './CatIllustration'

type StatusPosterProps = {
  state: 'checking' | 'fed' | 'hungry'
  eyebrow: string
  title: string
  detail?: string
  badge?: string
  compact?: boolean
  live?: boolean
}

export function StatusPoster({
  state,
  eyebrow,
  title,
  detail,
  badge,
  compact = false,
  live = false,
}: StatusPosterProps) {
  return (
    <section
      className={`status-poster status-poster-${state}${compact ? ' status-poster-compact' : ''}`}
      aria-live={live ? 'polite' : undefined}
    >
      <div className="status-sun" aria-hidden="true" />
      <div className="status-poster-top">
        <span className="stamp-label">{eyebrow}</span>
        {badge && <span className="status-badge">{badge}</span>}
      </div>
      <p className="status-poster-title">{title}</p>
      {detail && <p className="status-poster-detail">{detail}</p>}
      <CatIllustration mood={state === 'fed' ? 'content' : 'waiting'} />
      {!compact && <p className="status-edge-note">Shared log<br />Live for everyone</p>}
    </section>
  )
}
