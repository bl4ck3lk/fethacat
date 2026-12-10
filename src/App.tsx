import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from './supabase'

type Household = { id: string; invite_code: string }
type Cat = { id: string; name: string }
type Feeding = {
  id: string
  cat_id: string
  fed_by: string
  fed_at: string
  note: string | null
  // The server sets this when the feeding came through the household's tag link.
  via_tag: boolean
}

const NOTE_MAX = 200
// A second NFC tap inside this window does not log a second feeding.
const TAP_REPEAT_MS = 2 * 60 * 1000

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function isToday(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString()
}

function listNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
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
      .select('households(id, invite_code)')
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
        <Home household={household} userId={userId} onRemoved={loadHousehold} />
      ) : (
        <Welcome onDone={loadHousehold} />
      )}
    </main>
  )
}

function Welcome({ onDone }: { onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<'create' | 'join' | 'move'>(() => {
    const params = new URLSearchParams(location.search)
    return params.get('code') || params.get('tag') ? 'join' : 'create'
  })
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
    // A wrong code gives no error from the server: join returns null and move returns false.
    let failure: string | null
    if (mode === 'create') {
      const { error: rpcError } = await supabase.rpc('create_household', {
        p_pet_name: petName,
        p_display_name: name,
      })
      failure = rpcError?.message ?? null
    } else if (mode === 'join') {
      const { data, error: rpcError } = await supabase.rpc('join_household', {
        p_code: code,
        p_display_name: name,
      })
      failure = rpcError?.message ?? (data ? null : 'Invite code not found.')
    } else {
      const { data, error: rpcError } = await supabase.rpc('claim_transfer_code', { p_code: code })
      failure = rpcError?.message ?? (data ? null : 'Move code not found or expired.')
    }
    if (failure) {
      setError(failure)
      setBusy(false)
      return
    }
    await onDone()
  }

  function switchMode(next: 'create' | 'join' | 'move') {
    setMode(next)
    setError(null)
  }

  return (
    <>
      <header className="hero">
        <p className="brand">Fethacat</p>
        <h1>Has anyone fed the cat yet?</h1>
        <p className="lede">
          One tap logs the meal. Everyone at home sees it at once, so the cat gets one dinner and
          nobody has to text.
        </p>
      </header>

      <section className="status fed sample" aria-label="Example">
        <p className="status-label">Example</p>
        <p className="status-main">Fed by Jay at 7:15</p>
        <p className="status-sub">“Half a can, she left the rest”</p>
      </section>

      <form className="card" onSubmit={submit}>
        {mode === 'move' ? (
          <>
            <h2>Move from another phone</h2>
            <p className="muted small">
              On the old phone, open Fethacat and tap “Get a move code”. Type that code here. Your
              name and your feedings move to this phone.
            </p>
          </>
        ) : (
          <div className="tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'create'}
              className={mode === 'create' ? 'tab on' : 'tab'}
              onClick={() => switchMode('create')}
            >
              Start a household
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'join'}
              className={mode === 'join' ? 'tab on' : 'tab'}
              onClick={() => switchMode('join')}
            >
              Join with a code
            </button>
          </div>
        )}

        {mode !== 'move' && (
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
        )}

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
            <span className="muted small hint">You can add more cats after this step.</span>
          </label>
        ) : (
          <label>
            {mode === 'join' ? 'Invite code' : 'Move code'}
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
          {busy ? 'One moment…' : mode === 'create' ? 'Start' : mode === 'join' ? 'Join' : 'Move'}
        </button>
        {mode === 'move' ? (
          <button type="button" className="link" onClick={() => switchMode('create')}>
            Back
          </button>
        ) : (
          <>
            <p className="muted small">No email or password. This phone remembers you.</p>
            <button type="button" className="link" onClick={() => switchMode('move')}>
              New phone? Move from another phone
            </button>
          </>
        )}
      </form>
    </>
  )
}

function Home({
  household,
  userId,
  onRemoved,
}: {
  household: Household
  userId: string
  onRemoved: () => Promise<void>
}) {
  const [feedings, setFeedings] = useState<Feeding[]>([])
  const [cats, setCats] = useState<Cat[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  // Cats that the next feeding leaves out. The default is to feed every cat.
  const [skipped, setSkipped] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [newCat, setNewCat] = useState('')
  const [moveCode, setMoveCode] = useState<string | null>(null)
  // The first member started the household. Only that member can make tag links.
  const [starterId, setStarterId] = useState<string | null>(null)
  const [tagToken, setTagToken] = useState<string | null>(null)
  // The code changes when the starter removes a member.
  const [inviteCode, setInviteCode] = useState(household.invite_code)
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
    const [feedingResult, memberResult, catResult, householdResult] = await Promise.all([
      supabase
        .from('feedings')
        .select('id, cat_id, fed_by, fed_at, note, via_tag')
        .eq('household_id', household.id)
        .order('fed_at', { ascending: false })
        .limit(200),
      supabase
        .from('members')
        .select('user_id, display_name')
        .eq('household_id', household.id)
        .order('created_at')
        .order('user_id'),
      supabase
        .from('cats')
        .select('id, name')
        .eq('household_id', household.id)
        .order('created_at')
        .order('id'),
      supabase.from('households').select('invite_code').eq('id', household.id).maybeSingle(),
    ])
    const failure =
      feedingResult.error ?? memberResult.error ?? catResult.error ?? householdResult.error
    if (failure) {
      setError(failure.message)
      return null
    }
    // This user is no longer a member, so the household is not readable.
    if (!householdResult.data) {
      await onRemoved()
      return null
    }
    const rows: Feeding[] = feedingResult.data ?? []
    const catRows: Cat[] = catResult.data ?? []
    // A newer refresh started while this one ran: do not overwrite its result.
    if (seq !== refreshSeq.current) return { rows, catRows }
    setError(null)
    setFeedings(rows)
    setCats(catRows)
    setNames(
      Object.fromEntries((memberResult.data ?? []).map((m) => [m.user_id, m.display_name])),
    )
    setStarterId(memberResult.data?.[0]?.user_id ?? null)
    setInviteCode(householdResult.data.invite_code)
    setNow(Date.now())
    setLoaded(true)
    return { rows, catRows }
  }, [household.id, onRemoved])

  // One row per cat in one request: the rows share the same fed_at.
  const logFeeding = useCallback(
    async (text: string, catIds: string[]) => {
      if (catIds.length === 0) return
      setBusy(true)
      const { error: insertError } = await supabase.from('feedings').insert(
        catIds.map((catId) => ({
          household_id: household.id,
          cat_id: catId,
          note: text.trim() || null,
        })),
      )
      setActionError(insertError ? `The feeding was not saved: ${insertError.message}` : null)
      if (!insertError) {
        setNote('')
        setSkipped([])
      }
      await refresh()
      setBusy(false)
    },
    [household.id, refresh],
  )

  // The server checks the token, leaves out repeat taps, and marks the rows "via tag".
  const logTagFeeding = useCallback(
    async (token: string) => {
      setBusy(true)
      const { data, error: rpcError } = await supabase.rpc('log_tag_feeding', { p_token: token })
      const failure =
        rpcError?.message ?? (data === null ? 'this tag is not for your household.' : null)
      setActionError(failure ? `The feeding was not saved: ${failure}` : null)
      await refresh()
      setBusy(false)
    },
    [refresh],
  )

  // First load. A tag link logs a feeding for every cat on open: ?tag=TOKEN with the
  // "via tag" mark, or ?tap=1 (the older link) without it.
  useEffect(() => {
    void (async () => {
      const result = await refresh()
      const params = new URLSearchParams(location.search)
      const token = params.get('tag')
      if (!result || tapHandled.current || (!token && params.get('tap') !== '1')) return
      tapHandled.current = true
      history.replaceState(null, '', location.pathname)
      if (token) {
        await logTagFeeding(token)
        return
      }
      // Leave out each cat that this user fed inside the repeat window.
      const recent = new Set(
        result.rows
          .filter(
            (f) =>
              f.fed_by === userId && Date.now() - new Date(f.fed_at).getTime() < TAP_REPEAT_MS,
          )
          .map((f) => f.cat_id),
      )
      await logFeeding(
        '',
        result.catRows.filter((c) => !recent.has(c.id)).map((c) => c.id),
      )
    })()
  }, [refresh, logFeeding, logTagFeeding, userId])

  useEffect(() => {
    if (starterId !== userId) return
    void (async () => {
      const { data, error: rpcError } = await supabase.rpc('tag_link_token', {
        p_household_id: household.id,
      })
      if (rpcError) setActionError(`No tag link: ${rpcError.message}`)
      else setTagToken(data as string)
    })()
  }, [starterId, userId, household.id])

  // Live updates from other members, plus a refresh when the app returns to view.
  useEffect(() => {
    const channel = supabase
      .channel(`household:${household.id}`)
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cats' }, () =>
        void refresh(),
      )
      // A household changes when the invite code changes.
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'households',
          filter: `id=eq.${household.id}`,
        },
        () => void refresh(),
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

  async function undo(ids: string[]) {
    const { error: deleteError } = await supabase.from('feedings').delete().in('id', ids)
    setActionError(deleteError ? `The undo failed: ${deleteError.message}` : null)
    await refresh()
  }

  async function addCat(event: FormEvent) {
    event.preventDefault()
    const name = newCat.trim()
    if (!name) return
    const { error: insertError } = await supabase
      .from('cats')
      .insert({ household_id: household.id, name })
    setActionError(insertError ? `The cat was not added: ${insertError.message}` : null)
    if (!insertError) setNewCat('')
    await refresh()
  }

  async function removeCat(cat: Cat) {
    if (!confirm(`Remove ${cat.name}? This also deletes the feeding log of ${cat.name}.`)) return
    const { error: deleteError } = await supabase.from('cats').delete().eq('id', cat.id)
    setActionError(deleteError ? `The cat was not removed: ${deleteError.message}` : null)
    await refresh()
  }

  async function removeMember(id: string, name: string) {
    if (
      !confirm(
        `Remove ${name}? ${name} loses access now and the invite code changes. The feedings that ${name} logged stay in the log.`,
      )
    )
      return
    const { error: rpcError } = await supabase.rpc('remove_member', {
      p_household_id: household.id,
      p_user_id: id,
    })
    setActionError(rpcError ? `${name} was not removed: ${rpcError.message}` : null)
    await refresh()
  }

  async function getMoveCode() {
    const { data, error: rpcError } = await supabase.rpc('create_transfer_code')
    setActionError(rpcError ? `No move code: ${rpcError.message}` : null)
    setMoveCode(rpcError ? null : (data as string))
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

  const isStarter = starterId === userId
  const others = Object.entries(names).filter(([id]) => id !== userId)
  const who = (id: string) => (id === userId ? 'you' : (names[id] ?? 'someone'))
  const catName = (id: string) => cats.find((c) => c.id === id)?.name ?? 'a cat'
  const lastFor = (catId: string) => feedings.find((f) => f.cat_id === catId)
  const viaTag = (f: Feeding) => (f.via_tag ? ' · via tag' : '')
  // With one cat there is no checkbox, so that cat is always selected.
  const selected = cats.length === 1 ? cats : cats.filter((c) => !skipped.includes(c.id))
  const allFedToday =
    cats.length > 0 &&
    cats.every((c) => {
      const last = lastFor(c.id)
      return last !== undefined && isToday(last.fed_at)
    })
  const everyone = cats.length === 1 ? cats[0].name : 'the cats'
  const feedLabel =
    selected.length === 0
      ? 'Choose a cat'
      : selected.length === cats.length && cats.length > 2
        ? `I fed all ${cats.length} cats`
        : `I fed ${listNames(selected.map((c) => c.name))}`

  // Today's meals: rows with the same person and the same time are one meal.
  const meals: { key: string; first: Feeding; ids: string[]; catIds: string[] }[] = []
  for (const f of feedings) {
    if (!isToday(f.fed_at)) continue
    const key = `${f.fed_by}|${f.fed_at}`
    const meal = meals.find((m) => m.key === key)
    if (meal) {
      meal.ids.push(f.id)
      meal.catIds.push(f.cat_id)
    } else {
      meals.push({ key, first: f, ids: [f.id], catIds: [f.cat_id] })
    }
  }
  const base = `${location.origin}${location.pathname}`
  const only = cats.length === 1 ? lastFor(cats[0].id) : undefined

  return (
    <>
      <header className="top">
        <p className="brand">Fethacat</p>
        <p className="muted small">{Object.values(names).join(' · ')}</p>
      </header>

      <section className={allFedToday ? 'status fed' : 'status hungry'} aria-live="polite">
        <p className="status-label">Has anyone fed {everyone} yet?</p>
        {!loaded ? (
          <p className="status-main">Checking…</p>
        ) : cats.length > 1 ? (
          <ul className="cat-status">
            {cats.map((c) => {
              const last = lastFor(c.id)
              const fed = last !== undefined && isToday(last.fed_at)
              return (
                <li key={c.id} className={fed ? 'is-fed' : 'is-hungry'}>
                  <span className="cat-name">{c.name}</span>
                  <span className="cat-state">
                    {fed && last
                      ? `Fed by ${who(last.fed_by)} at ${timeOf(last.fed_at)}`
                      : 'Not yet today'}
                    <span className="cat-sub">
                      {last
                        ? `${fed ? '' : `Last fed by ${who(last.fed_by)}, `}${ago(last.fed_at, now)}${viaTag(last)}`
                        : 'No feedings logged so far'}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        ) : only && isToday(only.fed_at) ? (
          <>
            <p className="status-main">
              Fed by {who(only.fed_by)} at {timeOf(only.fed_at)}
            </p>
            <p className="status-sub">
              {ago(only.fed_at, now)}
              {viaTag(only)}
              {only.note ? ` · “${only.note}”` : ''}
            </p>
          </>
        ) : (
          <>
            <p className="status-main">Not yet today</p>
            <p className="status-sub">
              {only
                ? `Last fed by ${who(only.fed_by)}, ${ago(only.fed_at, now)}${viaTag(only)}`
                : 'No feedings logged so far'}
            </p>
          </>
        )}
      </section>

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
        className="card"
        onSubmit={(e) => {
          e.preventDefault()
          void logFeeding(
            note,
            selected.map((c) => c.id),
          )
        }}
      >
        {cats.length > 1 && (
          <fieldset className="chips">
            <legend>Who ate?</legend>
            {cats.map((c) => (
              <label key={c.id} className="chip">
                <input
                  type="checkbox"
                  checked={!skipped.includes(c.id)}
                  onChange={(e) =>
                    setSkipped((prev) =>
                      e.target.checked ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                    )
                  }
                />
                {c.name}
              </label>
            ))}
          </fieldset>
        )}
        <label>
          Note (optional)
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Half a can, dry food, meds given…"
            maxLength={NOTE_MAX}
          />
        </label>
        <button className="primary big" disabled={busy || !loaded || selected.length === 0}>
          {busy ? 'Logging…' : feedLabel}
        </button>
      </form>

      <section className="card">
        <h2>Today</h2>
        {meals.length === 0 ? (
          <p className="muted">Nothing logged today.</p>
        ) : (
          <ul className="log">
            {meals.map((m) => (
              <li key={m.key}>
                <span className="log-time">{timeOf(m.first.fed_at)}</span>
                <span className="log-body">
                  <span>
                    <strong>{who(m.first.fed_by)}</strong>
                    {m.first.via_tag && <span className="tag-mark">via tag</span>}
                  </span>
                  {cats.length > 1 && (
                    <span className="log-cats">{listNames(m.catIds.map(catName))}</span>
                  )}
                  {m.first.note && <span className="log-note">{m.first.note}</span>}
                </span>
                {m.first.fed_by === userId && (
                  <button type="button" className="link" onClick={() => void undo(m.ids)}>
                    Undo
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Cats</h2>
        <ul className="log">
          {cats.map((c) => (
            <li key={c.id}>
              <span className="log-body">
                <strong>{c.name}</strong>
              </span>
              {isStarter && cats.length > 1 && (
                <button type="button" className="link" onClick={() => void removeCat(c)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        <form className="row" onSubmit={addCat}>
          <input
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            placeholder="Another cat's name"
            aria-label="Another cat's name"
            maxLength={40}
            required
          />
          <button className="secondary add">Add</button>
        </form>
      </section>

      <section className="card">
        <h2>Share with your household</h2>
        <p className="muted small">Others join with this code. Share it only with people at home.</p>
        <p className="invite">{inviteCode}</p>
        <div className="row">
          <button
            type="button"
            className="secondary"
            onClick={() => void copy('invite link', `${base}?code=${inviteCode}`)}
          >
            {copied === 'invite link' ? 'Copied' : 'Copy invite link'}
          </button>
          {tagToken && (
            <button
              type="button"
              className="secondary"
              onClick={() => void copy('NFC tag link', `${base}?tag=${tagToken}`)}
            >
              {copied === 'NFC tag link' ? 'Copied' : 'Copy NFC tag link'}
            </button>
          )}
        </div>
        {tagToken && (
          <p className="muted small">
            NFC: write the tag link to a tag at the feeding spot. A phone that touches the tag logs
            a feeding for every cat, marked “via tag”. Only you can copy this link here. The mark is
            not proof: a person who touched the tag can save the link.
          </p>
        )}
      </section>

      {isStarter && others.length > 0 && (
        <section className="card">
          <h2>People</h2>
          <ul className="log">
            {others.map(([id, name]) => (
              <li key={id}>
                <span className="log-body">
                  <strong>{name}</strong>
                </span>
                <button type="button" className="link" onClick={() => void removeMember(id, name)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <p className="muted small">
            A removed person loses access, and the invite code changes. Their feedings stay in the
            log.
          </p>
        </section>
      )}

      <section className="card">
        <h2>Move to a new phone</h2>
        {moveCode ? (
          <>
            <p className="invite">{moveCode}</p>
            <p className="muted small">
              On the new phone, open Fethacat, tap “New phone? Move from another phone”, and type
              this code. It works once and for 10 minutes. After the move, this phone has no access
              to the household.
            </p>
            <button type="button" className="secondary" onClick={() => void getMoveCode()}>
              Get a new code
            </button>
          </>
        ) : (
          <>
            <p className="muted small">
              A one-time code moves your name and your feedings to another phone.
            </p>
            <button type="button" className="secondary" onClick={() => void getMoveCode()}>
              Get a move code
            </button>
          </>
        )}
      </section>
    </>
  )
}
