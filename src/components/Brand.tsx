type BrandProps = {
  petName?: string
  memberNames?: string[]
}

export function Brand({ petName, memberNames = [] }: BrandProps) {
  return (
    <header className="app-header">
      <div className="wordmark" aria-label="Fethacat">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="m4 10 2-6 4 3h4l4-3 2 6v5c0 3-3.6 5-8 5s-8-2-8-5Z" />
            <path strokeLinecap="round" d="M8 13h.01M16 13h.01M10 16c1.4 1 2.6 1 4 0" />
          </svg>
        </span>
        <span>Fethacat</span>
      </div>

      {petName && (
        <div className="household-badge" aria-label={`${petName}'s household`}>
          <strong>{petName}</strong>
          {memberNames.length > 0 && <span>{memberNames.length} at home</span>}
        </div>
      )}
    </header>
  )
}
