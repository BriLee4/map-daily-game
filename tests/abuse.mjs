// Abuse / load simulation for Geo Map Quiz — APP LAYER (findings 2 and 3 of the security audit).
//
// WHAT THIS IS: it points the join-flood, zombie-connection and message-flood attacks at YOUR OWN
// server so you can measure them, add a mitigation, and re-run to show the before/after. It is for
// the instance named by BASE (default: your local dev server). Run it only against a server you
// own and control — never a shared host or anyone else's deployment.
//
// Edge-layer attacks (request flooding, bot joins) are NOT here: those are stopped by Cloudflare
// WAF / rate-limiting / Turnstile at the edge, so you run them against your deployed URL and read
// the evidence from the Cloudflare dashboard's Security Events. See tests/ABUSE.md.
//
// Usage:
//   npm run dev                       # in another terminal
//   node tests/abuse.mjs              # all scenarios against http://localhost:5173
//   node tests/abuse.mjs joinflood    # one scenario
//   BASE=http://localhost:5173 node tests/abuse.mjs
//
// Scenarios: joinflood | zombies | msgflood | all (default)

const BASE = process.env.BASE ?? "http://localhost:5173";
const WSB = BASE.replace(/^http/, "ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scenario = process.argv[2] ?? "all";

// A teacher game to attack. On localhost the dev teacher is auto-authorised (see auth.ts); against a
// deployed URL you'd instead paste a real join code, since /api/host needs a signed-in teacher.
async function createGame(countryIds = ["BRA"]) {
  const r = await fetch(`${BASE}/api/host/games`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ mode: "custom", countryIds, timerSeconds: 90 }),
  });
  if (!r.ok) throw new Error(`createGame ${r.status}: is the dev server up and the dev teacher set? ${await r.text()}`);
  return (await r.json()).code;
}

/** A scripted student. Each gets its own made-up key — exactly what an attacker controls. */
function student(code, key) {
  const ws = new WebSocket(`${WSB}/api/party/${code}/ws?k=${key}`);
  const s = { ws, key, joined: false, rejected: false, acceptedGuesses: 0, lastErr: null };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "needName") ws.send(JSON.stringify({ t: "join", name: key.slice(-8) }));
    if (m.t === "state" && m.you) s.joined = true;
    if (m.t === "error") s.lastErr = m.message;
    if (m.t === "rejected") { s.rejected = true; s.lastErr = m.message; }
  };
  s.open = new Promise((res) => { ws.onopen = res; ws.onclose = res; });
  s.open.catch?.(() => {});
  s.send = (m) => { try { ws.send(JSON.stringify(m)); } catch { /* closing */ } };
  return s;
}
const randKey = (i) => `attacker-${Date.now().toString(36)}-${String(i).padStart(4, "0")}-xxxxxxxx`;

// ---------------------------------------------------------------- finding 2: join-code flooding
async function joinflood() {
  console.log("\n=== Finding 2: join-code flooding ===");
  console.log("A script that knows the code opens many joins with made-up keys and fills the game.");
  const code = await createGame();
  const FAKES = 60; // the per-game player cap
  const bots = Array.from({ length: FAKES }, (_, i) => student(code, randKey(i)));
  await Promise.all(bots.map((b) => b.open));
  await sleep(2500);
  const joined = bots.filter((b) => b.joined).length;
  console.log(`  attacker joined ${joined} fake players`);

  // Now a real student from the class tries to join.
  const real = student(code, randKey(999));
  await real.open;
  await sleep(1500);
  console.log(`  a real student joining now: ${real.joined ? "GOT IN" : `BLOCKED — "${real.lastErr}"`}`);
  console.log(real.joined
    ? "  → not full yet; raise FAKES or lower the cap to see the lockout."
    : "  → IMPACT: the real class is locked out of their own game.");
  bots.concat(real).forEach((b) => b.ws.close());
  return { joined, realBlocked: !real.joined };
}

// ---------------------------------------------------------------- finding 2b: zombie connections
async function zombies() {
  console.log("\n=== Finding 2b: zombie connections (connect, never join) ===");
  console.log("Sockets that open but never send 'join' aren't counted against any limit today.");
  const code = await createGame();
  const N = 200;
  const conns = [];
  for (let i = 0; i < N; i++) {
    const ws = new WebSocket(`${WSB}/api/party/${code}/ws?k=${randKey(i)}`);
    ws.onerror = () => {};
    conns.push(ws);
    if (i % 25 === 0) await sleep(50);
  }
  await sleep(2500);
  const open = conns.filter((w) => w.readyState === WebSocket.OPEN).length;
  console.log(`  opened ${open}/${N} sockets that never joined and were never refused`);
  console.log("  → IMPACT: memory/connection pressure on one Durable Object with no cost to the attacker.");
  conns.forEach((w) => w.close());
  return { open };
}

// ---------------------------------------------------------------- finding 3: message flooding
async function msgflood() {
  console.log("\n=== Finding 3: message flooding (spam guesses) ===");
  console.log("Every guess message makes the Durable Object persist its whole state. One socket floods it.");
  const code = await createGame();
  const s = student(code, randKey(0));
  await s.open;
  await sleep(1000);
  if (!s.joined) { console.log("  couldn't join to flood; aborting"); s.ws.close(); return {}; }
  // The host hasn't started a round, so guesses are rejected by game logic — but the server still
  // parses and handles every message. We measure how many we can push through in a fixed window.
  const DURATION = 3000;
  const t0 = Date.now();
  let sent = 0;
  while (Date.now() - t0 < DURATION) {
    for (let i = 0; i < 200; i++) { s.send({ t: "guess", lng: Math.random() * 360 - 180, lat: Math.random() * 180 - 90 }); sent++; }
    await sleep(0); // yield
  }
  const secs = (Date.now() - t0) / 1000;
  console.log(`  sent ${sent} messages in ${secs.toFixed(1)}s (${Math.round(sent / secs)}/s) on ONE socket, none rate-limited`);
  console.log("  → IMPACT: unbounded message handling; with a started round each would be a storage write.");
  s.ws.close();
  return { sent, perSec: Math.round(sent / secs) };
}

const ALL = { joinflood, zombies, msgflood };
const run = scenario === "all" ? Object.values(ALL) : [ALL[scenario]];
if (run.includes(undefined)) { console.error(`Unknown scenario "${scenario}". Use: ${Object.keys(ALL).join(" | ")} | all`); process.exit(1); }
console.log(`Target: ${BASE}  (own-instance abuse simulation)`);
for (const fn of run) await fn();
console.log("\nDone. Add the mitigation, then re-run to fill the 'after' column.");
process.exit(0);
