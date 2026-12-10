# Fethacat

Answers one question: "Has anyone fed the cat yet?" A shared feeding log for a household.

Live: https://bl4ck3lk.github.io/fethacat/

Built at Supabase Builder Day.

## What it does

- You tap "I fed Miso". Everyone in the household sees "Fed by Jay at 7:15" at once.
- A feeding can have a short note, for example "half a can".
- You can undo your own entries.
- Others join the household with an 8-character invite code or an invite link.
- NFC: write the link `https://bl4ck3lk.github.io/fethacat/?tap=1` to a tag on the food
  container. A phone that touches the tag opens the app and logs a feeding. A second tap
  inside 2 minutes does not log a second feeding.

## How it uses Supabase

- **Auth:** anonymous sign-in. No email or password; the phone keeps the session.
- **Database:** `households`, `members`, and `feedings` with row-level security. A user
  reads and writes only the households they are a member of. The server sets the time and
  the author of each feeding.
- **Realtime:** the app subscribes to changes on `feedings`, so other phones update live.

The schema is in `supabase/migrations/`.

## Run it

```sh
npm install
npm run dev
```

The Supabase URL and publishable key in `src/supabase.ts` are public by design.

## Known limits

- A session lives on one phone. If you clear the browser data, you join again with the code.
- Anyone who has the invite code can join the household and read its log.
