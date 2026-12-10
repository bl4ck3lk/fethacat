import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Brand } from './components/Brand'
import { StatusPoster } from './components/StatusPoster'
import { supabase } from './supabase'

type Household = { id: string; pet_name: string; invite_code: string }
type Feeding = { id: string; fed_by: string; fed_at: string; note: string | null }

const NOTE_MAX = 200
// A second NFC tap inside this window does not log a second feeding.
const TAP_REPEAT_MS = 2 * 60 * 1000

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function isToday(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString()
}

function ago(iso: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ${minutes % 60} min ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

export default function App() {
  const [userId, setUserId] = useState<string | null>(null)
  const [household, setHousehold] = useState<Household | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadHousehold = useCallback(async () => {
    const { data: sessionData } = await supabase.auth.getSession()
    const uid = sessionData.session?.user.id ?? null
    setUserId(uid)
    if (!uid) {
      setHousehold(null)
      setLoading(false)
      return
    }
    const { data, error: queryError } = await supabase
      .from('members')
      .select('households(id, pet_name, invite_code)')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(1)
    if (queryError) setError(queryError.message)
    const row = data?.[0]?.households as Household | Household[] | undefined
    setHousehold((Array.isArray(row) ? row[0] : row) ?? null)
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadHousehold()
  }, [loadHousehold])

  if (loading) {
    return (
      <main className="shell">
        <p className="muted center">Loading…</p>
      </main>
    )
  }

  return (
    <main className="shell">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {household && userId ? (
        <Home household={household} userId={userId} />
      ) : (
        <Welcome onDone={loadHousehold} />
      )}
    </main>
  )
}

function Welcome({ onDone }: { onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<'create' | 'join'>(() =>
    new URLSearchParams(location.search).get('code') ? 'join' : 'create',
  )
  const [name, setName] = useState('')
  const [petName, setPetName] = useState('')
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('code') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const { data: sessionData } = await supabase.auth.getSession()
    if (!sessionData.session) {
      const { error: authError } = await supabase.auth.signInAnonymously()
      if (authError) {
        setError(authError.message)
        setBusy(false)
        return
      }
    }
    const { error: rpcError } =
      mode === 'create'
        ? await supabase.rpc('create_household', { p_pet_name: petName, p_display_name: name })
        : await supabase.rpc('join_household', { p_code: code, p_display_name: name })
    if (rpcError) {
      setError(rpcError.message)
      setBusy(false)
      return
    }
    await onDone()
  }

  return (
    <>
      <Brand />
      <header className="hero welcome-hero">
        <h1>Has anyone fed the cat yet?</h1>
        <p className="lede">
          One tap logs the meal. Everyone at home sees it at once, so the cat gets one dinner and
          nobody has to text.
        </p>
      </header>

      <StatusPoster
        state="fed"
        eyebrow="Example"
        title="Miso has eaten"
        detail="Fed by Jay at 7:15 · Half a can"
        badge="7:15"
        compact
      />

      <form className="card onboarding-card" onSubmit={submit}>
        <div className="tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'create'}
            className={mode === 'create' ? 'tab on' : 'tab'}
            onClick={() => setMode('create')}
          >
            Start a household
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'join'}
            className={mode === 'join' ? 'tab on' : 'tab'}
            onClick={() => setMode('join')}
          >
            Join with a code
          </button>
        </div>

        <label>
          Your name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Jay"
            maxLength={30}
            required
            autoComplete="given-name"
          />
        </label>

        {mode === 'create' ? (
          <label>
            Your cat's name
            <input
              value={petName}
              onChange={(e) => setPetName(e.target.value)}
              placeholder="Miso"
              maxLength={40}
              required
            />
          </label>
        ) : (
          <label>
            Invite code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="8 characters"
              maxLength={8}
              required
              autoCapitalize="characters"
              autoComplete="off"
              className="code-input"
            />
          </label>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <button className="primary" disabled={busy}>
          {busy ? 'One moment…' : mode === 'create' ? 'Start' : 'Join'}
        </button>
        <p className="muted small">No email or password. This phone remembers you.</p>
      </form>
    </>
  )
}

function Home({ household, userId }: { household: Household; userId: string }) {
  const [feedings, setFeedings] = useState<Feeding[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A failed action keeps its message until the next action. A refresh does not clear it.
  const [actionError, setActionError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const tapHandled = useRef(false)
  const refreshSeq = useRef(0)

  const refresh = useCallback(async () => {
    const seq = ++refreshSeq.current
    const [feedingResult, memberResult] = await Promise.all([
      supabase
        .from('feedings')
        .select('id, fed_by, fed_at, note')
        .eq('household_id', household.id)
        .order('fed_at', { ascending: false })
        .limit(50),
      supabase.from('members').select('user_id, display_name').eq('household_id', household.id),
    ])
    const failure = feedingResult.error ?? memberResult.error
    if (failure) {
      setError(failure.message)
      return null
    }
    const rows: Feeding[] = feedingResult.data ?? []
    // A newer refresh started while this one ran: do not overwrite its result.
    if (seq !== refreshSeq.current) return rows
    setError(null)
    setFeedings(rows)
    setNames(
      Object.fromEntries((memberResult.data ?? []).map((m) => [m.user_id, m.display_name])),
    )
    setNow(Date.now())
    setLoaded(true)
    return rows
  }, [household.id])

  const logFeeding = useCallback(
    async (text: string) => {
      setBusy(true)
      const { error: insertError } = await supabase
        .from('feedings')
        .insert({ household_id: household.id, note: text.trim() || null })
      setActionError(insertError ? `The feeding was not saved: ${insertError.message}` : null)
      if (!insertError) setNote('')
      await refresh()
      setBusy(false)
    },
    [household.id, refresh],
  )

  // First load. A link with ?tap=1 (an NFC tag) logs a feeding on open.
  useEffect(() => {
    void (async () => {
      const rows = await refresh()
      const params = new URLSearchParams(location.search)
      if (!rows || tapHandled.current || params.get('tap') !== '1') return
      tapHandled.current = true
      history.replaceState(null, '', location.pathname)
      const mine = rows.find((f) => f.fed_by === userId)
      if (mine && Date.now() - new Date(mine.fed_at).getTime() < TAP_REPEAT_MS) return
      await logFeeding('')
    })()
  }, [refresh, logFeeding, userId])

  // Live updates from other members, plus a refresh when the app returns to view.
  useEffect(() => {
    const channel = supabase
      .channel(`feedings:${household.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'feedings',
          filter: `household_id=eq.${household.id}`,
        },
        () => void refresh(),
      )
      // Delete events carry only the row id and cannot be filtered by household.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'feedings' }, () =>
        void refresh(),
      )
      // Refresh when the subscription connects or reconnects, to pick up missed changes.
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void refresh()
      })
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    const tick = setInterval(() => setNow(Date.now()), 30000)
    return () => {
      void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(tick)
    }
  }, [household.id, refresh])

  async function undo(id: string) {
    const { error: deleteError } = await supabase.from('feedings').delete().eq('id', id)
    setActionError(deleteError ? `The undo failed: ${deleteError.message}` : null)
    await refresh()
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(label)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      setActionError(`Copy failed. The ${label} is: ${text}`)
    }
  }

  const who = (id: string) => (id === userId ? 'you' : (names[id] ?? 'someone'))
  const last = feedings[0]
  const today = feedings.filter((f) => isToday(f.fed_at))
  const fedToday = today.length > 0
  const base = `${location.origin}${location.pathname}`

  return (
    <>
      <Brand petName={household.pet_name} memberNames={Object.values(names)} />

      {!loaded ? (
        <StatusPoster
          state="checking"
          eyebrow="Today's status"
          title="Checking the log…"
          detail="Looking for the latest feeding"
          live
        />
      ) : fedToday && last ? (
        <StatusPoster
          state="fed"
          eyebrow="Fed today"
          title={`${household.pet_name} has eaten`}
          detail={`Fed by ${who(last.fed_by)} · ${ago(last.fed_at, now)}${last.note ? ` · ${last.note}` : ''}`}
          badge={timeOf(last.fed_at)}
          live
        />
      ) : (
        <StatusPoster
          state="hungry"
          eyebrow="Today's status"
          title={`${household.pet_name} hasn't eaten yet`}
          detail={
            last
              ? `Last fed by ${who(last.fed_by)} · ${ago(last.fed_at, now)}`
              : 'No feedings logged so far'
          }
          badge="Now"
          live
        />
      )}

      {actionError && (
        <p className="error" role="alert">
          {actionError}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <form
        className="feeding-form"
        onSubmit={(e) => {
          e.preventDefault()
          void logFeeding(note)
        }}
      >
        <label>
          Note (optional)
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Half a can, dry food, meds…"
            maxLength={NOTE_MAX}
          />
        </label>
        <button className="primary big" disabled={busy}>
          {busy ? 'Logging…' : `I fed ${household.pet_name}`}
        </button>
      </form>

      <section className="card log-card">
        <div className="section-heading">
          <span className="stamp-label">Today</span>
          <h2>Feeding log</h2>
        </div>
        {today.length === 0 ? (
          <p className="muted">Nothing logged today.</p>
        ) : (
          <ul className="log">
            {today.map((f) => (
              <li key={f.id}>
                <span className="log-time">{timeOf(f.fed_at)}</span>
                <span className="log-body">
                  <strong>{who(f.fed_by)}</strong>
                  {f.note && <span className="log-note">{f.note}</span>}
                </span>
                {f.fed_by === userId && (
                  <button type="button" className="link" onClick={() => void undo(f.id)}>
                    Undo
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card share-card">
        <div className="section-heading">
          <span className="stamp-label">Household</span>
          <h2>Share access</h2>
        </div>
        <p className="muted small">Others join with this code. Share it only with people at home.</p>
        <p className="invite">{household.invite_code}</p>
        <div className="row">
          <button
            type="button"
            className="secondary"
            onClick={() => void copy('invite link', `${base}?code=${household.invite_code}`)}
          >
            {copied === 'invite link' ? 'Copied' : 'Copy invite link'}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => void copy('NFC tag link', `${base}?tap=1`)}
          >
            {copied === 'NFC tag link' ? 'Copied' : 'Copy NFC tag link'}
          </button>
        </div>
        <p className="muted small">
          NFC: write the tag link to a tag on the food container. A phone that touches the tag
          logs a feeding.
        </p>
      </section>
    </>
  )
}
