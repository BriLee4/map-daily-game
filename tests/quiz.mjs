// Quiz-format protocol checks against the local dev server (Node 22 global WebSocket).
const BASE = process.env.BASE ?? "http://localhost:5173", WSB = BASE.replace(/^http/, "ws");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.error("FAIL:", m); process.exitCode = 1; } else console.log("ok -", m); };

function client(path) {
  const ws = new WebSocket(WSB + path, { headers: { Origin: BASE } });
  const c = { ws, last: null, msgs: [] };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === "state") c.last = m; };
  c.open = new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  c.send = (m) => ws.send(JSON.stringify(m));
  c.wait = async (pred, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (pred(c)) return true; await sleep(30); } return false; };
  return c;
}

const COUNTRIES = ["FRA", "BRA", "JPN"];
const res = await fetch(BASE + "/api/host/games", {
  method: "POST", headers: { "content-type": "application/json", origin: BASE },
  body: JSON.stringify({ format: "quiz", mode: "custom", countryIds: COUNTRIES, timerSeconds: 10 }),
});
const { code } = await res.json();
assert(res.status === 201, "create quiz " + code);
const badFormat = await fetch(BASE + "/api/host/games", {
  method: "POST", headers: { "content-type": "application/json", origin: BASE },
  body: JSON.stringify({ format: "bingo", mode: "random", rounds: 2, timerSeconds: 10 }),
});
assert(badFormat.status === 400, "rejects unknown format");

const host = client(`/api/host/party/${code}/ws`); await host.open;
await host.wait((c) => c.last);
assert(host.last.state.format === "quiz" && host.last.state.phase === "lobby", "host sees a quiz lobby");

const a = client(`/api/party/${code}/ws?k=quiz-aaaaaaaaaaaaaaa1`); await a.open;
const b = client(`/api/party/${code}/ws?k=quiz-bbbbbbbbbbbbbbb2`); await b.open;
await sleep(300);
a.send({ t: "join", name: "Ana" }); b.send({ t: "join", name: "Ben" });
await a.wait((c) => c.last?.you); await b.wait((c) => c.last?.you);

host.send({ t: "start" });
await a.wait((c) => c.last?.state.phase === "quiz" && c.last.you.quiz?.question);
await b.wait((c) => c.last?.you.quiz?.question);
const qa = a.last.you.quiz;
assert(qa.total === 3 && qa.index === 0 && qa.question.name && !qa.feedback, "student A gets question 1 with a name only");
assert(!JSON.stringify(a.last).match(/"(FRA|BRA|JPN)"/), "no country id leaks before answering");

const nameToId = { France: "FRA", Brazil: "BRA", Japan: "JPN" };
// A answers every question right; B answers wrong, then times out on nothing (we skip), then right.
async function answer(c, pickRight) {
  const q = c.last.you.quiz.question;
  const id = pickRight ? nameToId[q.name] : (nameToId[q.name] === "FRA" ? "DEU" : "FRA");
  c.send({ t: "quizAnswer", countryId: id });
  await c.wait((x) => x.last.you.quiz.feedback);
  return c.last.you.quiz.feedback;
}

const fa = await answer(a, true);
assert(fa.correct && fa.score > 900 && fa.score <= 1000, `fast correct answer scores near max (${fa.score})`);
assert(fa.answerId === nameToId[fa.name], "answer id is sent with the feedback");
a.send({ t: "quizAnswer", countryId: "FRA" });
await sleep(200);
assert(a.last.you.quiz.feedback.score === fa.score, "answering twice is ignored");

const fb = await answer(b, false);
assert(!fb.correct && fb.score === 0 && fb.pickedId, "wrong country scores 0");

await host.wait((c) => c.last.state.players.every((p) => p.progress?.done === 1));
const hp = host.last.state.players;
assert(hp.find((p) => p.name === "Ana").progress.correct === 1 && hp.find((p) => p.name === "Ben").progress.correct === 0, "teacher sees per-student progress");
assert(hp[0].name === "Ana", "live leaderboard puts the correct student first");

// A goes on at their own pace while B is still on feedback
a.send({ t: "quizNext" });
await a.wait((c) => c.last.you.quiz.index === 1 && c.last.you.quiz.question);
assert(b.last.you.quiz.index === 0, "students move independently");
await sleep(1500);
const slow = await answer(a, true);
assert(slow.correct && slow.score < fa.score && slow.score >= 500, `slower correct answer scores less (${slow.score})`);
a.send({ t: "quizNext" });
await a.wait((c) => c.last.you.quiz.index === 2 && c.last.you.quiz.question);
await answer(a, true);
a.send({ t: "quizNext" });
await a.wait((c) => c.last.you.quiz.done);
assert(a.last.you.quiz.done && a.last.you.quiz.correct === 3 && a.last.you.quiz.history.length === 3, "student A finished 3/3");

// late joiner starts straight away
const late = client(`/api/party/${code}/ws?k=quiz-ccccccccccccccc3`); await late.open;
await late.wait((c) => c.msgs.some((m) => m.t === "needName"));
late.send({ t: "join", name: "Cal" });
await late.wait((c) => c.last?.you.quiz?.question);
assert(late.last.you.quiz.question, "late joiner starts the quiz immediately");

host.send({ t: "finish" });
await a.wait((c) => c.last.state.phase === "final");
assert(a.last.state.phase === "final" && a.last.you.rank === 1, "teacher ends the quiz; A ranks 1st");

await sleep(500);
const games = await (await fetch(BASE + "/api/host/games")).json();
const g = games.games.find((x) => x.code === code);
assert(g?.format === "quiz" && g.finished_at, "game saved to history as a quiz");
const csv = await (await fetch(BASE + `/api/host/games/${g.id}.csv`)).text();
assert(csv.split("\r\n")[0].includes("France correct") && csv.includes('"Ana"'), "CSV has quiz columns");
console.log(csv.split("\r\n").slice(0, 2).join("\n"));

for (const c of [host, a, b, late]) c.ws.close();

// ---- lockdown: leaving the quiz is flagged to the teacher
{
  const r = await fetch(BASE + "/api/host/games", {
    method: "POST", headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ format: "quiz", lockdown: true, mode: "custom", countryIds: ["FRA", "BRA"], timerSeconds: 10 }),
  });
  const { code } = await r.json();
  const host = client(`/api/host/party/${code}/ws`); await host.open;
  const s = client(`/api/party/${code}/ws?k=lock-sssssssssssss1`); await s.open;
  await s.wait((c) => c.msgs.some((m) => m.t === "needName"));
  s.send({ t: "join", name: "Sam" });
  await s.wait((c) => c.last?.you);
  assert(s.last.state.lockdown === true, "students are told the quiz is in lockdown");
  s.send({ t: "away", reason: "tab" });
  await sleep(300);
  assert(!host.last.state.players[0].away, "leaving before the quiz starts isn't counted");

  host.send({ t: "start" });
  await s.wait((c) => c.last.you.quiz?.question);
  s.send({ t: "away", reason: "tab" });
  await host.wait((c) => c.last.state.players[0].away?.now);
  assert(host.last.state.players[0].away.count === 1 && host.last.state.players[0].away.now, "teacher sees the student away now");
  s.send({ t: "away", reason: "focus" });
  await sleep(200);
  assert(host.last.state.players[0].away.count === 1, "repeated away while already away counts once");
  s.send({ t: "back" });
  await host.wait((c) => !c.last.state.players[0].away.now);
  s.send({ t: "away", reason: "fullscreen" }); s.send({ t: "back" });
  await host.wait((c) => c.last.state.players[0].away.count === 2);
  assert(host.last.state.players[0].away.count === 2 && !host.last.state.players[0].away.now && s.last.you.awayCount === 2, "second exit counted; student back");

  host.send({ t: "finish" });
  await s.wait((c) => c.last.state.phase === "final");
  await sleep(500);
  const g = (await (await fetch(BASE + "/api/host/games")).json()).games.find((x) => x.code === code);
  const csv = await (await fetch(BASE + `/api/host/games/${g.id}.csv`)).text();
  assert(csv.includes("Times left quiz") && csv.split("\r\n")[1].includes('"Sam","0","0","2"'), "CSV records times left quiz");
  host.ws.close(); s.ws.close();

  // a quiz without lockdown ignores away messages
  const r2 = await fetch(BASE + "/api/host/games", {
    method: "POST", headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({ format: "quiz", mode: "custom", countryIds: ["FRA"], timerSeconds: 10 }),
  });
  const code2 = (await r2.json()).code;
  const h2 = client(`/api/host/party/${code2}/ws`); await h2.open;
  const s2 = client(`/api/party/${code2}/ws?k=lock-ttttttttttttt2`); await s2.open;
  await s2.wait((c) => c.msgs.some((m) => m.t === "needName"));
  s2.send({ t: "join", name: "Tia" });
  await h2.wait((c) => c.last?.state.players.length === 1);
  h2.send({ t: "start" });
  await s2.wait((c) => c.last?.you.quiz?.question);
  s2.send({ t: "away", reason: "tab" });
  await sleep(300);
  assert(h2.last.state.lockdown === false && !h2.last.state.players[0].away, "no lockdown: leaving isn't tracked");
  h2.ws.close(); s2.ws.close();
}
