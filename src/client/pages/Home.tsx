import { lazy, Suspense, useState } from "react";
import { navigate } from "../lib/router";

// The globe (MapLibre + country shapes) loads after the join form, so typing a code is never held up.
const HomeGlobe = lazy(() => import("../components/HomeGlobe"));

export function Home() {
  // "Fix the code" on the not-found screen comes back here with the code still filled in
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get("code") ?? "");
  const clean = codeFrom(code);
  // Codes never use 0/O, 1/I or L (see the worker's CODE_ALPHABET), so any of those is a misread.
  const misread = /[01OIL]/.test(clean);
  return (
    <div className="home">
      <div className="home-text">
        <h1 className="logo">Geo Map Quiz</h1>
        <p className="muted">Find the country on the globe. Closest guess wins.</p>
        <form
          className="card join-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean.length === 6 && !misread) navigate(`/play/${clean}`);
          }}
        >
          <label htmlFor="code">Game code</label>
          <input
            id="code"
            className="code-input"
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            // on touch screens an autofocused field throws up the keyboard over the Join button
            autoFocus={matchMedia("(pointer: fine)").matches}
            value={clean}
            onChange={(e) => setCode(e.target.value)}
            placeholder="______"
            aria-describedby="code-help"
            aria-invalid={misread || undefined}
          />
          <p id="code-help" className={`field-help ${misread ? "error" : ""}`} aria-live="polite">
            {misread
              ? "Codes never use 0, O, 1, I or L. Check the board again."
              : clean.length === 0
              ? "It's the 6-character code on the board."
              : clean.length < 6
                ? `${6 - clean.length} more to go`
                : "Ready! Press Join."}
          </p>
          <button className="btn btn-primary btn-lg" disabled={clean.length !== 6 || misread}>Join game</button>
        </form>
        <div className="home-links">
          <a className="practice-link" href="/practice" onClick={(e) => { e.preventDefault(); navigate("/practice"); }}>
            Practice on your own →
          </a>
        </div>
        <section className="teacher-pitch" aria-labelledby="teacher-pitch-title">
          <h2 id="teacher-pitch-title">For teachers</h2>
          <p>Run a live game from your projector. Students join with a code, so nobody needs an account. Free for schools.</p>
          <a className="teacher-link" href="/host">Set up a game →</a>
        </section>
      </div>
      <Suspense fallback={<div className="home-globe" aria-hidden="true" />}>
        <HomeGlobe />
      </Suspense>
    </div>
  );
}

/** Accepts a typed code or a pasted join link (geomapquiz.com/join/ABC123) and keeps just the code. */
function codeFrom(raw: string): string {
  const fromLink = raw.match(/\/(?:join|play)\/([A-Za-z0-9]{6})/)?.[1];
  return (fromLink ?? raw).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}
