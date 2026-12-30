import countriesData from "../shared/countries.json";
import type { CountryGeometry } from "../shared/geo";
import { getFacts, type Difficulty } from "../shared/facts";
import { countPool, filterPool } from "../shared/filter";
import { LIMITS, type GameSettings } from "../shared/protocol";
import { LEGACY_USA } from "../shared/pool";
import { buildReport, isScored, type RoundEntry } from "../shared/report";
import { authenticateTeacher } from "./auth";
import type { InitParams } from "./party";

export { Party } from "./party";

interface CountryFeature {
  properties: { id: string; name: string; continent: string; pool: boolean };
  geometry: CountryGeometry;
}
const COUNTRIES = (countriesData as unknown as { features: CountryFeature[] }).features;
const BY_ID = new Map(COUNTRIES.map((f) => [f.properties.id, f]));
/** Name for an id that may come from an old game: the United States used to be one round. */
const placeName = (id: string) => BY_ID.get(id)?.properties.name ?? (id === LEGACY_USA ? "United States" : id);
const POOL = COUNTRIES.filter((f) => f.properties.pool).map(({ properties: { id, continent } }) => ({
  id, continent, difficulty: getFacts(id)?.difficulty ?? (3 as const),
}));
const POOL_COUNTS = countPool(POOL);

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const err = (message: string, status = 400) => json({ error: message }, status);

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // One canonical address: Access protects geomapquiz.com/host, and one origin keeps the sign-in
    // cookie and same-origin checks simple.
    if (url.hostname === "www.geomapquiz.com") {
      url.hostname = "geomapquiz.com";
      return Response.redirect(url.toString(), 301);
    }
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

    try {
      // ----------------------------------------------------------- student (public) routes
      let m = path.match(/^\/api\/party\/([A-Za-z0-9]{6})(\/ws)?$/);
      if (m) {
        const code = m[1].toUpperCase();
        if (!CODE_RE.test(code)) return err("Unknown game code", 404);
        const stub = env.PARTY.getByName(code);
        if (m[2]) return stub.fetch(forward(request, "player"));
        const info = await stub.summary();
        if (!info.exists) return err("No game with that code", 404);
        return json({ code, phase: info.phase, locked: info.locked });
      }

      // ----------------------------------------------------------- teacher routes (Access-protected)
      if (path.startsWith("/api/host/")) {
        // Block cross-site use of the teacher's sign-in cookie (CSRF and cross-site WebSocket
        // hijacking) before anything else: see sameOriginOk.
        if (!sameOriginOk(request, url)) return err("Cross-site request refused", 403);
        const auth = await authenticateTeacher(request, env);
        if (!auth.ok) return err(auth.message, auth.status);
        const email = auth.email;

        if (path === "/api/host/me") return json({ email });

        if (path === "/api/host/games" && request.method === "POST") return createGame(request, env, email);

        if (path === "/api/host/games" && request.method === "GET") {
          const { results } = await env.DB.prepare(
            `SELECT id, code, label, created_at, finished_at, mode, timer_seconds, country_ids, player_count
             FROM games WHERE owner_email = ? ORDER BY created_at DESC LIMIT 100`,
          ).bind(email).all();
          return json({ games: results });
        }

        m = path.match(/^\/api\/host\/games\/([A-Za-z0-9-]+)(\.csv)?$/);
        if (m && request.method === "GET") return gameDetail(env, email, m[1], !!m[2]);
        if (m && !m[2] && request.method === "PATCH") return renameGame(request, env, email, m[1]);
        if (m && !m[2] && request.method === "DELETE") return deleteGame(env, email, m[1]);

        if (path === "/api/host/sets" && request.method === "GET") {
          const { results } = await env.DB.prepare(
            `SELECT id, name, country_ids, created_at FROM country_sets WHERE owner_email = ? ORDER BY created_at DESC LIMIT 200`,
          ).bind(email).all();
          return json({ sets: results });
        }
        if (path === "/api/host/sets" && request.method === "POST") return createSet(request, env, email);
        m = path.match(/^\/api\/host\/sets\/([A-Za-z0-9-]+)$/);
        if (m && request.method === "DELETE") {
          const r = await env.DB.prepare(`DELETE FROM country_sets WHERE id = ? AND owner_email = ?`).bind(m[1], email).run();
          return r.meta.changes ? json({ ok: true }) : err("Not found", 404);
        }

        m = path.match(/^\/api\/host\/party\/([A-Za-z0-9]{6})\/ws$/);
        if (m) {
          const stub = env.PARTY.getByName(m[1].toUpperCase());
          const info = await stub.summary();
          if (!info.exists) return err("No game with that code", 404);
          if (info.ownerEmail !== email) return err("This game belongs to another teacher", 403);
          return stub.fetch(forward(request, "host", email));
        }
        return err("Not found", 404);
      }

      if (path === "/api/countries/pool-size") return json({ pool: POOL.length, all: COUNTRIES.length, counts: POOL_COUNTS });
      return err("Not found", 404);
    } catch (e) {
      console.error(e);
      return err("Server error", 500);
    }
  },
} satisfies ExportedHandler<Env>;

/**
 * Teacher routes are authorised by the Cloudflare Access cookie, which browsers may attach to
 * requests started by other websites (Access leaves its SameSite attribute unset by default, and
 * WebSocket upgrades are not covered by CORS). So:
 * - anything that changes state or opens a live connection (non-GET, or a WebSocket upgrade) must
 *   carry an Origin header equal to this site's origin. Browsers always send Origin on these.
 * - a plain GET is refused only when it names a different Origin (same-site navigations and
 *   downloads, like the CSV link, may send none).
 */
function sameOriginOk(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin");
  const changesState = request.method !== "GET" || request.headers.get("upgrade")?.toLowerCase() === "websocket";
  if (changesState) return origin === url.origin;
  return origin === null || origin === url.origin;
}

/** Re-create the request for the Durable Object with only the headers we vouch for. */
function forward(request: Request, role: "host" | "player", email?: string): Request {
  const headers = new Headers();
  for (const h of ["upgrade", "connection", "sec-websocket-key", "sec-websocket-version", "sec-websocket-protocol", "sec-websocket-extensions"]) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("X-GG-Role", role);
  if (email) headers.set("X-GG-Email", email);
  return new Request(request.url, { method: "GET", headers });
}

/** Parses a JSON body, or returns the error response. A JSON content type can't be sent by a plain
 * cross-site HTML form (defence in depth on top of sameOriginOk). */
async function readJson<T>(request: Request): Promise<T | Response> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return err("Expected a JSON request", 415);
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as T) : err("Invalid JSON");
  } catch {
    return err("Invalid JSON");
  }
}

const MAX_LABEL = 60;
/** Trimmed, length-capped label; "" means none. */
function cleanLabel(v: unknown): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) : "";
}

function validCountryIds(v: unknown): string[] | string {
  if (!Array.isArray(v)) return "Pick at least one place";
  const ids = v.map(String);
  if (ids.length < LIMITS.minRounds || ids.length > LIMITS.maxRounds) return `Pick ${LIMITS.minRounds}–${LIMITS.maxRounds} places`;
  if (ids.includes(LEGACY_USA)) return "The United States is now played as separate states. Remove it and pick the states you want.";
  const unknown = ids.find((id) => !BY_ID.has(id));
  if (unknown) return `Unknown place id ${unknown}`;
  if (new Set(ids).size !== ids.length) return "Each place can only be used once";
  return ids;
}

async function renameGame(request: Request, env: Env, email: string, id: string): Promise<Response> {
  const body = await readJson<{ label?: unknown }>(request);
  if (body instanceof Response) return body;
  const label = cleanLabel(body.label);
  const r = await env.DB.prepare(`UPDATE games SET label = ? WHERE id = ? AND owner_email = ?`)
    .bind(label || null, id, email).run();
  return r.meta.changes ? json({ label }) : err("Not found", 404);
}

/** Only finished games can be deleted: a live game still writes its results here when it ends. */
async function deleteGame(env: Env, email: string, id: string): Promise<Response> {
  const game = await env.DB.prepare(`SELECT finished_at FROM games WHERE id = ? AND owner_email = ?`)
    .bind(id, email).first<{ finished_at: number | null }>();
  if (!game) return err("Not found", 404);
  if (!game.finished_at) return err("Finish the game before deleting it", 409);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM game_players WHERE game_id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM games WHERE id = ? AND owner_email = ?`).bind(id, email),
  ]);
  return json({ ok: true });
}

async function createSet(request: Request, env: Env, email: string): Promise<Response> {
  const body = await readJson<{ name?: unknown; countryIds?: unknown }>(request);
  if (body instanceof Response) return body;
  const name = cleanLabel(body.name);
  if (!name) return err("Give the set a name");
  const ids = validCountryIds(body.countryIds);
  if (typeof ids === "string") return err(ids);
  const set = { id: crypto.randomUUID(), name, country_ids: JSON.stringify(ids), created_at: Date.now() };
  await env.DB.prepare(`INSERT INTO country_sets (id, owner_email, name, country_ids, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(set.id, email, set.name, set.country_ids, set.created_at).run();
  return json({ set }, 201);
}

async function createGame(request: Request, env: Env, email: string): Promise<Response> {
  const body = await readJson<{ mode?: string; countryIds?: unknown; rounds?: unknown; timerSeconds?: unknown; label?: unknown; continent?: unknown; difficulty?: unknown }>(request);
  if (body instanceof Response) return body;
  const timerSeconds = Math.round(Number(body.timerSeconds));
  if (!(timerSeconds >= LIMITS.minTimer && timerSeconds <= LIMITS.maxTimer))
    return err(`Timer must be ${LIMITS.minTimer}–${LIMITS.maxTimer} seconds`);

  let countryIds: string[];
  if (body.mode === "custom") {
    const ids = validCountryIds(body.countryIds);
    if (typeof ids === "string") return err(ids);
    countryIds = ids;
  } else if (body.mode === "random") {
    const rounds = Math.round(Number(body.rounds));
    if (!(rounds >= LIMITS.minRounds && rounds <= LIMITS.maxRounds))
      return err(`Rounds must be ${LIMITS.minRounds}–${LIMITS.maxRounds}`);
    const continent = body.continent ?? null, difficulty = body.difficulty ?? null;
    if (continent !== null && !(typeof continent === "string" && Object.hasOwn(POOL_COUNTS, continent))) return err("Unknown region");
    if (difficulty !== null && difficulty !== 1 && difficulty !== 2 && difficulty !== 3) return err("Difficulty must be 1, 2 or 3");
    const matching = filterPool(POOL, { continent, difficulty: difficulty as Difficulty | null }, random);
    if (matching.length === 0) return err("No places match. Try another region or difficulty.");
    if (rounds > matching.length)
      return err(matching.length === 1 ? "Only 1 place matches, so play 1 round" : `Only ${matching.length} places match, so play at most ${matching.length} rounds`);
    countryIds = sample(matching, rounds);
  } else {
    return err("mode must be 'random' or 'custom'");
  }

  const settings: GameSettings = { mode: body.mode, countryIds, timerSeconds };
  const countries = countryIds.map((id) => {
    const f = BY_ID.get(id)!;
    return { id, name: f.properties.name, geometry: f.geometry };
  });

  // Players' globes open on this region. A single hand-picked place would be given away by it, and so would
  // a whole-world draw that happens to land in one region.
  const regions = new Set(countryIds.map((id) => BY_ID.get(id)!.properties.continent));
  const region = body.mode === "random" ? (body.continent as string | undefined) ?? null
    : countryIds.length > 1 && regions.size === 1 ? [...regions][0] : null;

  const label = cleanLabel(body.label);
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = randomCode();
    const params: InitParams = { code, ownerEmail: email, settings, countries, label: label || null, region };
    if (await env.PARTY.getByName(code).init(params)) return json({ code }, 201);
  }
  return err("Couldn't allocate a game code, try again", 503);
}

async function gameDetail(env: Env, email: string, id: string, csv: boolean): Promise<Response> {
  const game = await env.DB.prepare(`SELECT * FROM games WHERE id = ? AND owner_email = ?`).bind(id, email).first<{
    id: string; code: string; created_at: number; country_ids: string;
  }>();
  if (!game) return err("Not found", 404);
  const { results: players } = await env.DB.prepare(
    `SELECT rank, player_name, total_score, round_scores FROM game_players WHERE game_id = ? ORDER BY rank, player_name`,
  ).bind(id).all<{ rank: number; player_name: string; total_score: number; round_scores: string }>();
  const countries = (JSON.parse(game.country_ids) as string[]).map((c) => ({ id: c, name: placeName(c) }));
  const countryNames = countries.map((c) => c.name);
  const entries = players.map((p) => JSON.parse(p.round_scores) as RoundEntry[]);

  if (!csv) return json({ game: { ...game, countries: countryNames }, players, report: buildReport(countries, entries) });

  const q = (v: unknown) => {
    const s = String(v ?? "");
    // quote, and neutralise spreadsheet formula injection from nicknames
    return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
  };
  const header = ["Rank", "Nickname", "Total", ...countryNames.flatMap((n, i) => [`R${i + 1} ${n} score`, `R${i + 1} km`])];
  const lines = [header.map(q).join(",")];
  // Blank = this student didn't guess. Rounds that never counted say so instead of looking like misses.
  const cells = (e: RoundEntry): (string | number)[] =>
    e === null ? ["", ""] : isScored(e) ? [e.score, e.km] : [{ skipped: "skipped", notPlayed: "not played", nobody: "" }[e.none], ""];
  players.forEach((p, i) =>
    lines.push([p.rank, p.player_name, p.total_score, ...entries[i].flatMap(cells)].map(q).join(",")));
  const date = new Date(game.created_at).toISOString().slice(0, 10);
  return new Response(lines.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="geo-map-quiz-${date}-${game.code}.csv"`,
    },
  });
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

function sample<T>(arr: T[], n: number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, Math.min(n, a.length));
}
