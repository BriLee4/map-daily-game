import { US_REGION } from "../../shared/pool";
import { viewAround, type View } from "../../shared/view";
import { allCountries, type CountryFeature } from "./countries";

export const WORLD = "World";

/** The places random games draw from in this region. Countries must be loaded. */
export function inRegion(region: string): CountryFeature[] {
  return allCountries().filter((c) => c.properties.pool && (region === WORLD || c.properties.continent === region));
}

/**
 * What the globe shows when a game about one region opens. Frames the whole region, not just the places
 * picked, so the opening view gives nothing away.
 * Built from label points (mid-country), as Russia and France reach far outside their region; the extra
 * margin keeps the outer coasts in view. The United States opens on the lower 48: Alaska and Hawaii are a
 * drag away.
 */
export function regionView(region: string | null | undefined): View | null {
  if (!region || region === WORLD) return null;
  const places = inRegion(region).map((c) => c.properties).filter((p) => p.id !== "US-AK" && p.id !== "US-HI");
  const view = viewAround(places.map((p) => [p.lx, p.ly]));
  if (!view) return null;
  if (region === US_REGION) return { ...view, radiusKm: view.radiusKm + 200, halfHeightKm: 1800 };
  return { ...view, radiusKm: view.radiusKm + 600 };
}
