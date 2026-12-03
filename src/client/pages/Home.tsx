import { lazy, Suspense, useState } from "react";
import { navigate } from "../lib/router";

// The globe (MapLibre + country shapes) loads after the join form, so typing a code is never held up.
const HomeGlobe = lazy(() => import("../components/HomeGlobe"));

export function Home() {
  const [code, setCode] = useState("");
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  return (
    <div className="home">
      <div className="home-text">
        <h1 className="logo">Geo Map Quiz</h1>
        <p className="muted">Find the country on the globe. Closest guess wins.</p>
        <form
          className="card join-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean.length === 6) navigate(`/play/${clean}`);
          }}
        >
          <label htmlFor="code">Game code</label>
          <input
            id="code"
            className="code-input"
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            autoFocus
            value={clean}
            onChange={(e) => setCode(e.target.value)}
            placeholder="______"
            aria-describedby="code-help"
          />
          <p id="code-help" className="field-help" aria-live="polite">
            {clean.length === 0
              ? "It's the 6-character code on the board."
              : clean.length < 6
                ? `${6 - clean.length} more to go`
                : "Ready! Press Join."}
          </p>
          <button className="btn btn-primary btn-lg" disabled={clean.length !== 6}>Join game</button>
        </form>
        <div className="home-links">
          <a className="practice-link" href="/practice" onClick={(e) => { e.preventDefault(); navigate("/practice"); }}>
            Practice on your own →
          </a>
          <a className="teacher-link" href="/host">I'm a teacher →</a>
        </div>
      </div>
      <Suspense fallback={<div className="home-globe" aria-hidden="true" />}>
        <HomeGlobe />
      </Suspense>
    </div>
  );
}
