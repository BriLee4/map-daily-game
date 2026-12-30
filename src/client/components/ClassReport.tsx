import { hardestIds, type RoundReport } from "../../shared/report";
import { fmt } from "./bits";

/** Per-place class results, hardest first. No names, so it's fine to project. */
export function ClassReport({ report, onReplay }: { report: RoundReport[]; onReplay: (countryIds: string[]) => void }) {
  if (!report.some((r) => r.status === "played" && r.players > 0)) return null;
  const hardest = hardestIds(report);
  return (
    <section className="class-report">
      <table>
        <caption>How the class did, hardest first</caption>
        <thead>
          <tr>
            <th scope="col">Place</th>
            <th scope="col">Got it right</th>
            <th scope="col">Average distance</th>
            <th scope="col">Average points</th>
            <th scope="col">No answer</th>
          </tr>
        </thead>
        <tbody>
          {report.map((r) => (
            <tr key={r.round} className={r.status}>
              <th scope="row">{r.country} <span className="muted">round {r.round}</span></th>
              {r.status === "played" ? (
                <>
                  <td>{r.correct} of {r.players}</td>
                  <td>{r.avgKm === null ? "no pins" : `${fmt(r.avgKm)} km`}</td>
                  <td>{fmt(r.avgScore)}</td>
                  <td>{r.noAnswer}</td>
                </>
              ) : (
                <td colSpan={4} className="muted">{r.status === "skipped" ? "Skipped, nobody scored" : "Not played"}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted report-note">Distance is averaged over the pins that were dropped. No answer counts as 0 points.</p>
      {hardest.length > 0 ? (
        <button className="btn" onClick={() => onReplay(hardest)}>
          {hardest.length === 1 ? "Replay the hardest one" : `Replay the ${hardest.length} hardest`}
        </button>
      ) : (
        <p>Everyone got every place right!</p>
      )}
    </section>
  );
}
