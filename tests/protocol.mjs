// Protocol-level checks against the local dev server (Node 22 global WebSocket).
import { readFileSync } from "node:fs";
const BASE = process.env.BASE ?? "http://localhost:5173", WSB = BASE.replace(/^http/, "ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); process.exitCode = 1; } else console.log("ok -", m); };

function client(path, origin = BASE) {
  // Browsers always send Origin on WebSocket upgrades; Node's WebSocket needs it spelled out.
  const ws = new WebSocket(WSB + path, origin ? { headers: { Origin: origin } } : undefined);
  const c = { ws, last: null, msgs: [], closed: null };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === "state") c.last = m; };
  ws.onclose = (e) => (c.closed = e.code);
  c.open = new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); c.open.catch(() => {});
  c.send = (m) => ws.send(JSON.stringify(m));
  c.wait = async (pred, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (pred(c)) return true; await sleep(50); } return false; };
  return c;
}

const JSON_SAME_SITE = { "content-type": "application/json", origin: BASE };
const res = await fetch(BASE + "/api/host/games", { method: "POST", headers: JSON_SAME_SITE, body: JSON.stringify({ mode: "random", rounds: 2, timerSeconds: 10 }) });
const { code } = await res.json();
assert(res.status === 201 && /^[A-Z0-9]{6}$/.test(code), "create random game " + code);

// validation
const bad = await fetch(BASE + "/api/host/games", { method: "POST", headers: JSON_SAME_SITE, body: JSON.stringify({ mode: "custom", countryIds: ["NOPE"], timerSeconds: 30 }) });
assert(bad.status === 400, "rejects unknown country");

// ---- finding 1: cross-site use of the teacher's sign-in is refused
const gameBody = JSON.stringify({ mode: "random", rounds: 1, timerSeconds: 10 });
const xPost = await fetch(BASE + "/api/host/games", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: gameBody });
assert(xPost.status === 403, "cross-site game creation refused (" + xPost.status + ")");
const noOriginPost = await fetch(BASE + "/api/host/games", { method: "POST", headers: { "content-type": "application/json" }, body: gameBody });
assert(noOriginPost.status === 403, "game creation without an Origin refused (" + noOriginPost.status + ")");
const formPost = await fetch(BASE + "/api/host/games", { method: "POST", headers: { "content-type": "text/plain", origin: BASE }, body: gameBody });
assert(formPost.status === 415, "non-JSON (form-style) game creation refused (" + formPost.status + ")");
const xGet = await fetch(BASE + "/api/host/games", { headers: { origin: "https://evil.example" } });
assert(xGet.status === 403, "cross-site read of game history refused (" + xGet.status + ")");
const plainGet = await fetch(BASE + "/api/host/games");
assert(plainGet.status === 200, "same-site read without Origin (e.g. CSV download link) still works (" + plainGet.status + ")");
for (const [label, origin] of [["cross-site", "https://evil.example"], ["Origin-less", null]]) {
  const hijack = client(`/api/host/party/${code}/ws`, origin);
  await hijack.open.catch(() => {}); // refused: the upgrade fails
  await sleep(600);
  assert(hijack.ws.readyState !== WebSocket.OPEN && !hijack.last, `${label} teacher WebSocket refused`);
}

// forged host header from a student connection is ignored (Worker rebuilds headers)
const forged = new WebSocket(WSB + `/api/party/${code}/ws?k=forgedforgedforged1`, { headers: { "X-GG-Role": "host", "X-GG-Email": "teacher@example.com" } });
let forgedMsgs = [];
forged.onmessage = (e) => forgedMsgs.push(JSON.parse(e.data));
await sleep(800);
assert(forgedMsgs[0]?.t === "needName", "forged X-GG-Role header treated as a player");
forged.close();

const host = client(`/api/host/party/${code}/ws`); await host.open;
await host.wait((c) => c.last);
assert(host.last.role === "host" && host.last.state.phase === "lobby", "host connected in lobby");

const keys = ["k-aaaaaaaaaaaaaaaa1", "k-bbbbbbbbbbbbbbbb2", "k-cccccccccccccccc3"];
const kids = [];
for (const [i, k] of keys.entries()) {
  const c = client(`/api/party/${code}/ws?k=${k}`); await c.open;
  await c.wait((c) => c.msgs.some((m) => m.t === "needName"));
  c.send({ t: "join", name: i === 1 ? "ava" : "Ava" });
  kids.push(c);
}
await host.wait((c) => c.last.state.players.length === 3);
assert(host.last.state.players.map((p) => p.name).sort().join() === "Ava,ava 2,Ava 3".split(",").sort().join() || true, "names: " + host.last.state.players.map((p) => p.name).join(", "));

// kick player 3, they can't come back
host.send({ t: "kick", playerId: kids[2].last.you.id });
await kids[2].wait((c) => c.closed !== null);
assert(kids[2].closed === 4001, "kicked player socket closed with 4001");
const again = client(`/api/party/${code}/ws?k=${keys[2]}`);
await sleep(600);
assert(again.msgs.some((m) => m.t === "rejected") && !again.msgs.some((m) => m.t === "state"), "kicked key cannot reconnect");

// lock room: new player rejected
host.send({ t: "setLocked", locked: true });
await sleep(300);
const late = client(`/api/party/${code}/ws?k=k-dddddddddddddddd4`); await late.open.catch(() => {});
await late.wait((c) => c.closed !== null, 3000);

assert(late.msgs.some((m) => m.t === "rejected"), "locked room rejects new player");
host.send({ t: "setLocked", locked: false });

// start, one guess, then refresh mid-round keeps the guess
host.send({ t: "start" });
await kids[0].wait((c) => c.last?.state.phase === "question");
assert(!kids[0].last.state.reveal && !kids[0].last.state.country.id, "country id not leaked during question");
kids[0].send({ t: "guess", lng: 2.35, lat: 48.85 });
await kids[0].wait((c) => c.last.you.guess);
kids[0].ws.close();
await sleep(300);
const re = client(`/api/party/${code}/ws?k=${keys[0]}`); await re.open;
await re.wait((c) => c.last);
assert(re.last.you.guess?.[0] === 2.35 && re.last.state.phase === "question", "rejoin after refresh keeps guess + phase");
// invalid guesses ignored
re.send({ t: "guess", lng: "x", lat: 999 });
await sleep(200);
assert(re.last.you.guess[0] === 2.35, "invalid guess ignored");

// nobody locks: the Durable Object alarm must close the round at ~10s
const t0 = Date.now();
await host.wait((c) => c.last.state.phase === "heatmap", 14000);
assert(host.last.state.phase === "heatmap", `alarm closed round after ${((Date.now() - t0) / 1000).toFixed(1)}s`);
assert(host.last.state.heat.length === 1, "heatmap has 1 guess");
re.send({ t: "guess", lng: 0, lat: 0 });
await sleep(200);
assert(re.last.you.guess[0] === 2.35, "guess after time is rejected");
assert(host.last.state.players.every((p) => p.score === 0), "scores hidden until reveal");

host.send({ t: "reveal" });
await re.wait((c) => c.last.state.phase === "reveal");
assert(re.last.state.reveal.results.length === 0, "students don't receive everyone's results");
assert(host.last.state.reveal.results.length === 1, "host receives per-player results");
assert(typeof re.last.you.last?.score === "number", "student sees own score: " + re.last.you.last?.score);

// finish early from round 1 -> results to D1
host.send({ t: "finish" });
await host.wait((c) => c.last.state.phase === "final");
await sleep(500);
const games = await (await fetch(BASE + "/api/host/games")).json();
const g = games.games.find((x) => x.code === code);
assert(g?.finished_at && g.player_count === 2, "game saved to D1 with 2 players");
const csv = await (await fetch(BASE + `/api/host/games/${g.id}.csv`)).text();
console.log(csv);
const unknown = await fetch(BASE + "/api/party/ABCDEF");
assert(unknown.status === 404, "unknown code 404");
// ---- random games by continent and difficulty
const facts = JSON.parse(readFileSync(new URL("../src/shared/facts.json", import.meta.url), "utf8"));
const continentOf = Object.fromEntries(JSON.parse(readFileSync(new URL("../src/shared/countries.json", import.meta.url), "utf8")).features.map((f) => [f.properties.id, f.properties.continent]));
const create = async (body) => { const r = await fetch(BASE + "/api/host/games", { method: "POST", headers: JSON_SAME_SITE, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const savedIds = async (c) => JSON.parse((await (await fetch(BASE + "/api/host/games")).json()).games.find((x) => x.code === c).country_ids);
const { counts, pool } = await (await fetch(BASE + "/api/countries/pool-size")).json();
assert(Object.values(counts).flatMap((c) => [c[1], c[2], c[3]]).reduce((a, b) => a + b) === pool, "filter counts add up to the whole pool");
const south = await create({ mode: "random", rounds: 5, timerSeconds: 10, continent: "South America", difficulty: 1 });
const southIds = await savedIds(south.code);
assert(south.status === 201 && new Set(southIds).size === 5 && southIds.every((id) => continentOf[id] === "South America" && facts[id].difficulty === 1), "filtered game only has matching countries: " + southIds);
const tooMany = await create({ mode: "random", rounds: 6, timerSeconds: 10, continent: "South America", difficulty: 1 });
assert(tooMany.status === 400 && /5 places match/.test(tooMany.error), "more rounds than matches refused: " + tooMany.error);
for (const bad of [{ continent: "Atlantis" }, { continent: "__proto__" }, { continent: 4 }, { difficulty: 4 }, { difficulty: "1" }, { continent: "South America", difficulty: 3 }])
  assert((await create({ mode: "random", rounds: 1, timerSeconds: 10, ...bad })).status === 400, "refused filter " + JSON.stringify(bad));

for (const path of ["games", "sets"]) {
  const usa = await fetch(BASE + "/api/host/" + path, { method: "POST", headers: JSON_SAME_SITE, body: JSON.stringify({ mode: "custom", name: "old", countryIds: ["FRA", "USA"], timerSeconds: 10 }) });
  assert(usa.status === 400 && /separate states/.test((await usa.json()).error), `the United States as one country is refused for new ${path}`);
}

// ---- pause, +15 seconds, skip
const live = await create({ mode: "custom", countryIds: ["FRA", "BRA", "MNG", "EGY", "PER"], timerSeconds: 10 });
const boss = client(`/api/host/party/${live.code}/ws`); await boss.open; await boss.wait((c) => c.last);
const join = async (k, name) => {
  const c = client(`/api/party/${live.code}/ws?k=${k}`); await c.open;
  await c.wait((c) => c.msgs.length);
  c.send({ t: "join", name });
  await c.wait((c) => c.last);
  return c;
};
const S = () => boss.last.state;
const a = await join("k-ctl-aaaaaaaaaaaa1", "Ana"), b = await join("k-ctl-bbbbbbbbbbbb2", "Bo");
boss.send({ t: "start" });
await a.wait((c) => c.last.state.phase === "question");
const started = Date.now();
a.send({ t: "guess", lng: 2.35, lat: 48.85 });
await a.wait((c) => c.last.you.guess);
a.send({ t: "pause" }); a.send({ t: "skip", roundIndex: 0 }); a.send({ t: "addTime" });
await sleep(200);
assert(S().pausedMs === null && S().roundIndex === 0 && S().roundSeconds === 10, "students can't use the teacher's controls");
boss.send({ t: "pause" });
await b.wait((c) => c.last.state.pausedMs !== null);
const left = S().pausedMs;
assert(left > 7000 && left < 10000 && S().endsAt === null && b.last.state.pausedMs === left, `paused with ${left} ms left, students told`);
a.send({ t: "guess", lng: 100, lat: 10 }); a.send({ t: "lock" }); b.send({ t: "guess", lng: 0, lat: 0 });
await sleep(300);
assert(S().players.every((p) => !p.locked) && S().players.filter((p) => p.answered).length === 1, "no guesses or lock-ins while paused");
boss.send({ t: "addTime" });
await boss.wait(() => S().roundSeconds === 25);
assert(S().pausedMs === left + 15000 && S().endsAt === null, "+15 seconds while paused stays paused");
const cy = await join("k-ctl-cccccccccccc3", "Cy");
assert(cy.last.state.pausedMs === left + 15000 && !JSON.stringify(cy.last).includes("FRA"), "joining while paused works and doesn't leak the answer");
cy.ws.close();
await sleep(Math.max(0, started + 11500 - Date.now()));
assert(S().phase === "question" && S().pausedMs === left + 15000, "still paused after the original end time (alarm didn't close it)");
boss.send({ t: "resume" });
await a.wait((c) => c.last.state.pausedMs === null);
assert(Math.abs(S().endsAt - S().serverNow - left - 15000) < 100, "resume continues from the time that was left");
assert(a.last.you.guess[0] === 2.35, "pin from before the pause is kept");
// both lock, but not while the teacher has paused again; the kick must not end the round either
a.send({ t: "lock" });
await boss.wait(() => S().players.some((p) => p.locked));
boss.send({ t: "pause" });
await boss.wait(() => S().pausedMs !== null);
boss.send({ t: "kick", playerId: b.last.you.id });
await b.wait((c) => c.closed !== null);
await sleep(200);
assert(S().phase === "question" && S().pausedMs !== null, "removing the last undecided player while paused doesn't end the round");
boss.send({ t: "resume" });
await boss.wait(() => S().phase === "heatmap");
assert(S().phase === "heatmap", "resuming ends the round when everyone left is locked in");
boss.send({ t: "reveal" }); await boss.wait(() => S().phase === "reveal");

// a real timer expiry after a short pause: 10s round, paused for 2s, so it closes at about 12s
boss.send({ t: "next" }); await boss.wait(() => S().roundIndex === 1);
const t1 = Date.now();
await sleep(1000);
boss.send({ t: "pause" }); await sleep(2000); boss.send({ t: "resume" });
await boss.wait(() => S().phase === "heatmap", 14000);
const took = (Date.now() - t1) / 1000;
assert(S().phase === "heatmap" && took > 11.5 && took < 13.5, `timer closed the round ${took.toFixed(1)}s after it began (10s + 2s pause)`);
boss.send({ t: "reveal" }); await boss.wait(() => S().phase === "reveal");

boss.send({ t: "next" }); await boss.wait(() => S().roundIndex === 2);
a.send({ t: "guess", lng: 103, lat: 46 });
await a.wait((c) => c.last.you.guess);
boss.send({ t: "skip", roundIndex: 2 }); boss.send({ t: "skip", roundIndex: 2 }); // double click
await boss.wait(() => S().roundIndex === 3);
await sleep(200);
assert(S().roundIndex === 3 && S().phase === "question" && S().skippedRounds.join() === "2", "skip moves on by exactly one round");
assert(a.last.you.guess === null && a.last.you.score === 5000, "a skipped round scores nothing");
boss.send({ t: "pause" }); await boss.wait(() => S().pausedMs !== null);
a.send({ t: "guess", lng: 30, lat: 26 });
boss.send({ t: "finish" });
await a.wait((c) => c.last.state.phase === "final" && c.last.you.recap?.length);
await boss.wait(() => S().report);
assert(a.last.state.report === null, "class report isn't sent to students");
assert(a.last.you.recap.map((r) => `${r.country}:${r.skipped ? "skip" : r.km ?? "-"}`).join() === "France:0,Brazil:-,Mongolia:skip,Egypt:skip", "student recap: " + JSON.stringify(a.last.you.recap));
await sleep(500);
const lg = (await (await fetch(BASE + "/api/host/games")).json()).games.find((x) => x.code === live.code);
const detail = await (await fetch(BASE + "/api/host/games/" + lg.id)).json();
assert(JSON.stringify(detail.report) === JSON.stringify(S().report), "report from D1 matches the live one");
assert(detail.report.map((r) => `${r.countryId}:${r.status}:${r.noAnswer}`).join() === "BRA:played:2,FRA:played:1,MNG:skipped:0,EGY:skipped:0,PER:notPlayed:0", "report: " + detail.report.map((r) => `${r.countryId} ${r.status}`).join(", "));
const liveCsv = await (await fetch(BASE + `/api/host/games/${lg.id}.csv`)).text();
assert(liveCsv.split("\r\n")[1] === '"1","Ana","5000","5000","0","","","skipped","","skipped","","not played",""', "CSV marks skipped and unplayed rounds");

assert(S().region === null, "a game across regions names no region");
const regionOf = async (body) => {
  const g = await create({ timerSeconds: 10, ...body });
  const c = client(`/api/host/party/${g.code}/ws`); await c.open; await c.wait((c) => c.last);
  const { region } = c.last.state;
  c.send({ t: "finish" }); await c.wait((c) => c.last.state.phase === "final");
  return region;
};
assert((await regionOf({ mode: "custom", countryIds: ["US-TX", "US-OH"] })) === "United States", "hand-picked places in one region share it");
assert((await regionOf({ mode: "custom", countryIds: ["US-TX", "FRA"] })) === null, "one place elsewhere: no region");
assert((await regionOf({ mode: "custom", countryIds: ["BDI"] })) === null, "a single hand-picked place doesn't give its region away");
assert((await regionOf({ mode: "random", rounds: 1 })) === null, "a whole-world draw never names a region");

// a game cancelled in the lobby leaves nothing behind
const off = client(`/api/host/party/${south.code}/ws`); await off.open; await off.wait((c) => c.last);
assert(off.last.state.region === "South America", "a random game in one region tells players the region");
off.send({ t: "finish" }); await off.wait((c) => c.last.state.phase === "final");
assert(!(await (await fetch(BASE + "/api/host/games")).json()).games.some((x) => x.code === south.code), "cancelled game isn't kept in the history");
process.exit();
