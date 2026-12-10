# Fethacat

Answers one question: "Has anyone fed the cat yet?" A shared feeding log for a household.

Live: https://bl4ck3lk.github.io/fethacat/

Built at Supabase Builder Day.

## What it does

- You tap "I fed Miso". Everyone in the household sees "Fed by Jay at 7:15" at once.
- A household can have several cats. One tap feeds all of them; untick a cat to leave it out.
  Only the person who started the household can remove a cat.
- A feeding can have a short note, for example "half a can".
- You can undo your own entries.
- Others join the household with an 8-character invite code or an invite link.
- The person who started the household can remove a member, for example a sitter after a trip.
  The invite code then changes, and the feedings of that member stay in the log.
- NFC: the person who started the household taps "Copy NFC tag link" and writes that link to a
  tag at the feeding spot. A phone that touches the tag opens the app and logs a feeding for
  every cat, marked "via tag". A second tap inside 2 minutes does not log a second feeding.
- New phone: the old phone gives a one-time move code, valid for 10 minutes. The new phone
  takes over your name and your feedings, and the old phone loses access.

## How it uses Supabase

- **Auth:** anonymous sign-in. No email or password; the phone keeps the session.
- **Database:** `households`, `members`, `cats`, and `feedings` with row-level security. A user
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

- A session lives in one browser. If you clear the browser data without a move code, you
  join again with the invite code as a new member.
- Anyone who has the invite code can join the household, read its log, and log feedings.
- If the person who started the household loses their phone without a move code, nobody can
  remove members or cats, or copy the tag link.
- The "via tag" mark is not proof of presence. The tag holds a normal link with a secret
  token, so a person who touched the tag once can save the link and use it from anywhere.
- A user can try 10 wrong invite codes or move codes per hour. There is no CAPTCHA on
  anonymous sign-in; Supabase limits those sign-ins per IP address.
