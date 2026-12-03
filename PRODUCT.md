# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: high school teachers** running a live geography game with their class. The teacher signs in, sets up a game (random or hand-picked countries, saved country sets, whole continents, round count, timer), projects it at the front of the room, and runs each round from that screen: start, end early, reveal, next round, then review past games and export CSVs.

**Players: high school students (roughly 14–18)** on school Chromebooks. They don't have accounts. They join with a 6-character code or a QR code, pick a nickname and an animal avatar, and race the clock to drop a pin on a 3D globe.

**Secondary: anyone practicing alone** in solo practice mode (`/practice`), most often students working at home. The product is classroom-first; practice is a side door, not the core.

## Product Purpose

Geo Map Quiz turns "find this country" into a short, shared, competitive moment in class. Everyone guesses at once, the class sees a heat map of where they all guessed, the teacher reveals the answer, and the leaderboard moves. Success means **teachers come back to it weekly** as a regular class routine, not a one-off novelty.

## Positioning

A live, projector-led class game rather than a solo quiz app. Its core is the shared reveal: an anonymous heat map of the whole class's guesses before the answer is shown. Scoring is by distance to the country's border, so a near miss still earns points (a guess inside the border, or within 25 km of it, scores the full 5,000). The teacher sets the pace of every round from the front of the room.

## Operating Context

- **Two screens at once:** the teacher's projector view (join code + QR, players, countdown, heat map, reveal, leaderboard, podium) and each student's own device (globe, pin, lock in, own result and rank).
- **Round phases:** lobby → question → heatmap → reveal → final. A round ends when the timer runs out, when every connected student has locked in, or when the teacher ends it.
- **Classroom realities:** shared Chromebooks, a projector viewed from across the room, limited class time, students who refresh or drop off and need to rejoin (refreshing puts them back in the game).
- **Teacher dashboard:** game history with labels, rename and delete, saved country sets, CSV export.

## Capabilities and Constraints

- **Stack (existing):** React + MapLibre GL globe on Cloudflare Workers; one Durable Object per party (WebSockets with hibernation, alarm-driven round timer); D1 for finished-game history. Served at geomapquiz.com.
- **Teacher auth:** Cloudflare Access (Zero Trust) on `/host` and `/api/host`; each teacher only sees and controls their own games.
- **No student accounts or personal data:** the only student identity is a random key in the browser plus a nickname. The join screen tells students not to use their full name. Teachers can lock the room or remove players.
- **No map labels before the reveal:** the globe is drawn from bundled Natural Earth shapes with no tile server and no labels, so the map never gives the answer away. Before the reveal, students get only the country's name and their own guess; individual results go only to the teacher's screen.
- **Scoring is server-side** and stays hidden until the reveal.
- **Limits:** 1–30 rounds, 10–180 s timer, up to 60 players per party. 197 countries are in the random pool (234 total).
- **Retention:** live state is deleted 6 h after a game ends (12 h if never finished); D1 keeps finished games' nicknames and scores for teacher review.
- **Practice mode** runs entirely in the browser (no server, no sign-in), uses the same pool and scoring, and keeps only a best score per region in localStorage.
- **Free for schools:** no paid tier and no ads aimed at students.

## Brand Commitments

- Name: **Geo Map Quiz** (previously Globe Guess and Daily Map Quiz). Domain: **geomapquiz.com**.

## Evidence on Hand

- Real content: country shapes and the play pool (`src/shared/countries.json`), the scoring formula (`src/shared/geo.ts`), end-to-end screenshots from `npm run test:e2e` (written to `.shots/`).
- **None yet:** teacher testimonials, school customers, usage numbers, or press. Future work must not make any of these up.

## Product Principles

1. **The class moment comes first.** Design for the projector and the shared reveal; individual devices support that moment rather than compete with it.
2. **Zero friction to join.** A code and a nickname, no accounts, and rejoining is automatic. Class time is the scarcest thing.
3. **Never give the answer away.** Nothing on screen (labels, results, scores) should give the answer away before the reveal.
4. **Protect students by default.** Collect nothing personal, keep anonymous what can be anonymous, and give the teacher control of the room.
5. **Built for routine.** Fast setup, saved sets, and history are what let a teacher make this a weekly habit.
