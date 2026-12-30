import { getFacts } from "../../shared/facts";
import { getCountry } from "../lib/countries";

/** Short "what is this place" line shown whenever an answer is revealed. */
export function CountryFacts({ id }: { id: string }) {
  const facts = getFacts(id);
  const country = getCountry(id);
  if (!facts || !country) return null;
  return (
    <p className="country-facts">
      {facts.capital && <>Capital: <strong>{facts.capital}</strong> · </>}
      {country.properties.continent}
    </p>
  );
}
