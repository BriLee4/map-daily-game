import { getFacts } from "../../shared/facts";
import { getCountry } from "../lib/countries";
import { flagEmoji } from "../lib/flags";
import { knownNeighbours } from "../lib/hints";

const MAX_NEIGHBOURS = 4;
// No neighbour we list, but not free of land borders either: Cyprus is divided, the island of Saint
// Martin is shared, and Greenland meets Canada on Hans Island.
const BORDER_NOT_LISTED = new Set(["CYP", "SXM", "MAF", "GRL"]);

/** Short "what is this place" lines shown whenever an answer is revealed. */
export function CountryFacts({ id }: { id: string }) {
  const facts = getFacts(id);
  const country = getCountry(id);
  if (!facts || !country) return null;
  const flag = flagEmoji(facts.iso2);
  const borders = borderText(id);
  return (
    <div className="country-facts">
      {flag && <span className="country-flag" aria-hidden="true">{flag}</span>}
      <div>
        <p>
          {facts.capital && <>Capital: <strong>{facts.capital}</strong> · </>}
          {country.properties.continent}
        </p>
        {borders && <p>{borders}</p>}
      </div>
    </div>
  );
}

function borderText(id: string): string | null {
  const names = knownNeighbours(id).map((n) => getCountry(n)?.properties.name).filter((n) => n !== undefined);
  if (names.length === 0) return BORDER_NOT_LISTED.has(id) ? null : "No land borders";
  // "and 1 more" is no shorter than the name itself
  const shown = names.length <= MAX_NEIGHBOURS + 1 ? names : names.slice(0, MAX_NEIGHBOURS);
  const rest = names.length - shown.length;
  if (rest > 0) return `Borders ${shown.join(", ")} and ${rest} more`;
  return `Borders ${shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ` : ""}${shown[shown.length - 1]}`;
}
