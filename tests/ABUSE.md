# Simulating the attacks (the "Securing it" section)

This is a runbook for the security demo. It covers how to simulate each attack, add the mitigation,
and collect the before/after evidence a panel wants to see.

**Rule of engagement:** run every simulation against an instance *you own* — your local dev server,
or your own deployed Geo Map Quiz. Never point a flood at a host you don't control. These scripts
target `BASE` (default `http://localhost:5173`).

There are two layers, tested in two different places.

---

## Layer 1 — app limits (tested locally, evidence from `tests/abuse.mjs`)

These attacks are defended inside the Worker / Durable Object, so you measure them against a local
server, in a script.

```bash
npm run dev                 # terminal 1
npm run test:abuse          # terminal 2 — runs all three scenarios
```

### Finding 2 — join-code flooding
A script that knows the 6-character code opens 60 WebSocket joins with made-up keys and fills the
game, so the real class sees "This game is full."

- **Before:** `joined 60 fake players` → `a real student joining now: BLOCKED`.
- **Mitigation:** cap *connections* per game (e.g. `2 × maxPlayers`) and rate-limit joins per client
  IP using `request.headers.get("cf-connecting-ip")`. Keep the IP limit generous — a whole class
  often shares one school IP (see the tradeoff note below). Add a teacher "remove players who
  haven't answered" button.
- **After:** re-run; the flood is refused past the cap and the real student still gets in.

### Finding 2b — zombie connections
Sockets that connect but never send `join` aren't counted against any limit.

- **Before:** `opened 200/200 sockets that never joined and were never refused`.
- **Mitigation:** count *all* accepted sockets toward the per-game cap, and close any socket that
  hasn't joined within a few seconds (a Durable Object alarm, or a check on the next event).
- **After:** re-run; unjoined sockets are capped and then closed.

### Finding 3 — message flooding
Every guess message persists the whole game state. One socket can send ~100k messages/second.

- **Before:** `sent 371400 messages in 3.0s (123800/s) on ONE socket, none rate-limited`.
- **Mitigation:** a per-socket token bucket (e.g. 10 messages/second); drop or disconnect past it.
  Only persist on a *changed, accepted* guess, not on every message.
- **After:** re-run; accepted messages are capped at the bucket rate.

> The script sends guesses before a round starts, so game logic already rejects them — but the
> server still parses and dispatches each one. That's the cost the token bucket removes.

---

## Layer 2 — edge rules (tested on the deployed site, evidence from the Cloudflare dashboard)

WAF, rate-limiting and Turnstile run at Cloudflare's edge, *before* the request reaches your Worker,
so a `localhost` test can't exercise them. Deploy first, then run these against your own
`*.workers.dev` or `geomapquiz.com`, and screenshot **Security → Events** for the slide.

### Request flooding (exhaust the Free plan's 100k requests/day)
Simulate with a simple load tool against a public route:

```bash
# install once: npm i -g autocannon
autocannon -c 50 -d 20 https://<your-app>/api/party/ABCDEF   # a code that doesn't exist is fine
```

- **Mitigation:** a Cloudflare **Rate limiting rule** on `/api/*` (e.g. > N requests/10s per IP → Block
  or Managed Challenge). Create it in the dashboard: Security → WAF → Rate limiting rules.
- **Evidence:** the run returns a wall of `429`s, and Security → Events lists them with your rule name.

### Bot / scripted mass joins
Point the Layer-1 `joinflood` scenario at the deployed URL instead of localhost:

```bash
BASE=https://<your-app> node tests/abuse.mjs joinflood
```

- **Mitigation:** put **Turnstile** on the student join step — the browser solves an invisible
  challenge, and the Worker verifies the token with siteverify before accepting a join. A non-browser
  script has no token and is refused.
- **Evidence:** the script's joins fail at the challenge; real phones still join.

---

## The tradeoff to state out loud (reflection section)

IP-based rate limiting and Turnstile both assume one user ≈ one client. A school often NATs its
whole network behind **one public IP**, so 400 students can look like 400 requests from a single
address. Set per-IP limits high enough for a large class, lean on the per-*game* connection cap
(which is naturally bounded by `maxPlayers`) as the primary control, and prefer Managed Challenge
over hard Block so a mistaken match self-heals. This is a good answer to "what happens with 400
students on one IP?" and "what's the weakest part of the design?"

---

## Evidence checklist for the talk

- [ ] `npm run test:abuse` output, before mitigations (the scary numbers)
- [ ] same output after mitigations (the flat numbers)
- [ ] Cloudflare Security → Events screenshot showing rate-limit `429`s by rule name
- [ ] Turnstile challenge screenshot + a real phone joining fine
- [ ] One line on the 400-students-one-IP tradeoff
