import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { DailyCard } from "../components/DailyCard";
import { navigate } from "../lib/router";

// The globe (MapLibre + country shapes) loads after the text, so typing a code is never held up.
const HomeGlobe = lazy(() => import("../components/HomeGlobe"));

export function Home() {
  const [code, setCode] = useState("");
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  const input = useRef<HTMLInputElement>(null);
  // On a laptop or Chromebook a student can type the code straight away. On a touch screen focusing
  // would open the keyboard over the page, so there they tap the box.
  useEffect(() => {
    if (matchMedia("(hover: hover) and (pointer: fine)").matches) input.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main className="home">
      <div className="home-text">
        <h1 className="logo">Geo Map Quiz</h1>
        <p className="muted">Find the place on the globe. Closest guess wins.</p>
        <DailyCard />
        <form
          className="card join-form home-join"
          onSubmit={(e) => {
            e.preventDefault();
            if (clean.length === 6) navigate(`/play/${clean}`);
          }}
        >
          <label htmlFor="code">Got a game code from your teacher?</label>
          <div className="home-join-row">
            <input
              ref={input}
              id="code"
              className="code-input"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              value={clean}
              onChange={(e) => setCode(e.target.value)}
              placeholder="ABC123"
            />
            <button className="btn btn-primary" disabled={clean.length !== 6}>Join game</button>
          </div>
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
    </main>
  );
}
