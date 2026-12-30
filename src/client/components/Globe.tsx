import type * as GeoJSON from "geojson";
import { AttributionControl, Map as MLMap, Marker, NavigationControl, setWorkerUrl, type FilterSpecification, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 finds its web worker relative to its own module URL, which breaks once Vite
// pre-bundles / fingerprints it. The worker is self-contained, so hand Vite the file directly.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useId, useRef, useState } from "react";
import { bbox, haversineKm, type Position } from "../../shared/geo";
import { zoomFor } from "../../shared/view";
import { getCountry, loadCountries, type CountryCollection, type CountryFeature } from "../lib/countries";
import { usingKeyboard } from "../lib/keyboard";
import lakes from "../lib/lakes.json";
import { reducedMotion } from "../lib/motion";
import { regionView } from "../lib/regions";

export interface GlobeResultLine {
  guess: Position;
  nearest?: Position;
  score: number;
  mine?: boolean;
  /** player's avatar, drawn as a marker on the guess */
  avatar?: string;
}

export interface GlobeProps {
  /** student can click to place a pin */
  onPick?: (p: Position) => void;
  pin?: Position | null;
  /** draw the pin as this avatar instead of a plain dot */
  pinAvatar?: string;
  /** anonymous guess points for the heat map */
  heat?: Position[] | null;
  /** highlight this country (answer) */
  answerId?: string | null;
  /** dots (+ optional lines to the border) shown on reveal */
  results?: GlobeResultLine[];
  /** points the camera should frame (the answer country is added automatically) */
  focus?: Position[] | null;
  /** when this changes, return to the start view (e.g. new round) */
  resetKey?: string | number;
  /** region to open on and return to (default: the neutral world view) */
  startRegion?: string | null;
  /** key that hands in the pin while the globe has focus, and what it does ("locks it in") */
  submit?: { key: string; does: string; run: () => void };
  /** look-only globe (home page): no interaction, no controls, transparent background */
  decorative?: boolean;
  /** fly to this point at a zoom that shows the whole globe */
  lookAt?: Position | null;
  className?: string;
}

setWorkerUrl(workerUrl);

const DEFAULT_CENTER: Position = [10, 20];
const DEFAULT_ZOOM = 1.4;
/** Shift + arrow key: small steps, in px, for lining up the crosshair. */
const NUDGE: Record<string, [number, number]> = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, -15], ArrowDown: [0, 15] };
const degrees = (n: number, plus: string, minus: string) => `${Math.abs(Math.round(n))} degrees ${n < 0 ? minus : plus}`;

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function cssVar(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function baseStyle(countries: CountryCollection, decorative = false): StyleSpecification {
  return {
    version: 8,
    projection: { type: "globe" },
    sky: decorative
      ? { "sky-color": "rgba(0,0,0,0)", "horizon-color": cssVar("--horizon", "#3b6fb6"), "fog-color": cssVar("--horizon", "#3b6fb6"), "atmosphere-blend": 0.6 }
      : {
      "sky-color": cssVar("--sky", "#0b1530"),
      "horizon-color": cssVar("--horizon", "#3b6fb6"),
      "fog-color": cssVar("--horizon", "#3b6fb6"),
      "fog-ground-blend": 0.5,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0],
      },
    sources: {
      countries: { type: "geojson", data: countries as unknown as GeoJSON.FeatureCollection },
      lakes: { type: "geojson", data: lakes as GeoJSON.FeatureCollection },
      heat: { type: "geojson", data: EMPTY },
      pin: { type: "geojson", data: EMPTY },
      results: { type: "geojson", data: EMPTY },
    },
    layers: [
      { id: "ocean", type: "background", paint: { "background-color": cssVar("--ocean", "#1d4e89") } },
      { id: "land", type: "fill", source: "countries", paint: { "fill-color": cssVar("--land", "#e9e4d4") } },
      {
        id: "answer-fill",
        type: "fill",
        source: "countries",
        filter: ["==", ["get", "id"], ""],
        paint: { "fill-color": cssVar("--answer", "#22c55e"), "fill-opacity": 0.85 },
      },
      { id: "lakes", type: "fill", source: "lakes", paint: { "fill-color": cssVar("--ocean", "#1d4e89") } },
      { id: "lake-shores", type: "line", source: "lakes", paint: { "line-color": cssVar("--border", "#9a917a"), "line-width": 0.6 } },
      { id: "borders", type: "line", source: "countries", paint: { "line-color": cssVar("--border", "#9a917a"), "line-width": 0.6 } },
      {
        id: "answer-outline",
        type: "line",
        source: "countries",
        filter: ["==", ["get", "id"], ""],
        paint: { "line-color": cssVar("--answer-line", "#14532d"), "line-width": 2 },
      },
      {
        // halo so tiny answer countries (Vatican, Nauru…) are still visible when zoomed out
        id: "answer-halo",
        type: "circle",
        source: "results",
        filter: ["==", ["get", "kind"], "answer"],
        paint: {
          "circle-radius": 14,
          "circle-color": "rgba(0,0,0,0)",
          "circle-stroke-color": cssVar("--answer", "#22c55e"),
          "circle-stroke-width": 3,
        },
      },
      {
        id: "heat",
        type: "heatmap",
        source: "heat",
        paint: {
          "heatmap-weight": ["get", "w"],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 1.6, 6, 2],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 30, 4, 45, 8, 70],
          "heatmap-opacity": 0.85,
          "heatmap-color": [
            "interpolate", ["linear"], ["heatmap-density"],
            0, "rgba(0,0,0,0)",
            0.15, "#2b8a3e",
            0.35, "#69db7c",
            0.6, "#facc15",
            0.8, "#f97316",
            1, "#e03131",
          ],
        },
      },
      {
        id: "heat-points",
        type: "circle",
        source: "heat",
        paint: {
          "circle-radius": 3,
          "circle-color": "#fff",
          "circle-stroke-color": cssVar("--text", "#1A1815"),
          "circle-stroke-width": 1,
          "circle-opacity": ["interpolate", ["linear"], ["zoom"], 1, 0.3, 4, 1],
        },
      },
      {
        id: "result-lines",
        type: "line",
        source: "results",
        filter: ["==", ["get", "kind"], "line"],
        paint: {
          "line-color": ["case", ["get", "mine"], cssVar("--accent", "#2563eb"), "rgba(20,20,20,0.45)"],
          "line-width": ["case", ["get", "mine"], 3, 1.2],
          "line-dasharray": [2, 1],
        },
      },
      {
        id: "result-dots",
        type: "circle",
        source: "results",
        filter: ["==", ["get", "kind"], "guess"],
        paint: {
          "circle-radius": ["case", ["get", "mine"], 8, 5],
          "circle-color": [
            "interpolate", ["linear"], ["get", "score"],
            0, "#dc2626", 1500, "#f97316", 3500, "#facc15", 4999, "#84cc16", 5000, "#16a34a",
          ],
          "circle-stroke-color": ["case", ["get", "mine"], cssVar("--accent", "#2563eb"), cssVar("--surface", "#FFFDF8")],
          "circle-stroke-width": ["case", ["get", "mine"], 3, 1],
        },
      },
      {
        id: "pin",
        type: "circle",
        source: "pin",
        paint: {
          "circle-radius": 9,
          "circle-color": cssVar("--accent", "#2563eb"),
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 3,
        },
      },
    ],
  };
}

export function Globe({ onPick, pin, pinAvatar, heat, answerId, results, focus, resetKey, startRegion, submit, decorative, lookAt, className }: GlobeProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const startRef = useRef(startRegion);
  startRef.current = startRegion;
  const submitRef = useRef(submit);
  submitRef.current = submit;
  /** the globe has focus and is being used from the keyboard */
  const [keyboard, setKeyboard] = useState(false);
  const [dropped, setDropped] = useState("");
  const helpId = useId();

  useEffect(() => {
    let disposed = false;
    let map: MLMap | null = null;
    loadCountries().then((countries) => {
      if (disposed || !el.current) return;
      const m = new MLMap({
        container: el.current,
        style: baseStyle(countries, decorative),
        ...startCamera(el.current, startRef.current),
        ...(lookAt && { center: lookAt }),
        ...(decorative && { zoom: 0 }),
        minZoom: decorative ? -2 : 0.8,
        maxZoom: 9,
        interactive: !decorative,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      m.touchZoomRotate.disableRotation();
      m.keyboard.disableRotation();
      if (!decorative) {
        m.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
        m.addControl(new AttributionControl({ compact: true, customAttribution: "Borders: Natural Earth" }), "bottom-left");
        const canvas = m.getCanvas();
        canvas.setAttribute("role", "application"); // so screen readers pass the arrow keys on
        canvas.setAttribute("aria-label", "Globe");
        canvas.setAttribute("aria-describedby", helpId);
        canvas.addEventListener("focus", () => setKeyboard(usingKeyboard()));
        canvas.addEventListener("blur", () => setKeyboard(false));
        canvas.addEventListener("pointerdown", () => setKeyboard(false));
        canvas.addEventListener("keydown", (e) => onKey(e, m));
      }
      m.on("click", (e) => {
        // Ignore taps in space around the globe: off-surface points unproject to the horizon,
        // so they don't round-trip back to the pixel that was tapped.
        const back = m.project(e.lngLat);
        if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > 4) return;
        pickRef.current?.([e.lngLat.wrap().lng, e.lngLat.lat]);
      });
      if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = m;
      m.on("load", () => !disposed && setReady(true));
      map = m;
      mapRef.current = m;
    });
    /** MapLibre moves the view with the arrow keys and zooms with + and -; the rest is ours. */
    const onKey = (e: KeyboardEvent, m: MLMap) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "Tab" && e.key !== "Shift") setKeyboard(true);
      const step = e.shiftKey && NUDGE[e.key];
      if (step) {
        e.preventDefault();
        e.stopPropagation();
        m.panBy(step, { duration: 100 });
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (e.repeat || !pickRef.current) return;
        const { lng, lat } = m.getCenter().wrap();
        pickRef.current([lng, lat]);
        setDropped(`Pin dropped at ${degrees(lat, "north", "south")}, ${degrees(lng, "east", "west")}.`);
      } else if (!e.repeat && submitRef.current && e.key.toLowerCase() === submitRef.current.key) {
        e.preventDefault();
        submitRef.current.run();
      }
    };
    const ro = new ResizeObserver(() => mapRef.current?.resize());
    if (el.current) ro.observe(el.current);
    return () => {
      disposed = true;
      ro.disconnect();
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.getCanvas().style.cursor = onPick ? "crosshair" : "";
  }, [ready, onPick]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("pin") as GeoJSONSource).setData(
      pin && !pinAvatar ? { type: "FeatureCollection", features: [point(pin, {})] } : EMPTY,
    );
    if (!pin || !pinAvatar) return;
    const m = new Marker({ element: avatarEl(pinAvatar, "pin") }).setLngLat(pin).addTo(map);
    return () => void m.remove();
  }, [ready, pin, pinAvatar]);

  // Avatars on revealed guesses (HTML markers: emoji don't render through map glyphs).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const markers = (results ?? []).filter((r) => r.avatar).map((r) => {
      const el = avatarEl(r.avatar!, r.mine ? "result mine" : "result");
      el.style.borderColor = scoreColor(r.score);
      return new Marker({ element: el }).setLngLat(r.guess).addTo(map);
    });
    return () => markers.forEach((m) => m.remove());
  }, [ready, results]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("heat") as GeoJSONSource).setData({
      type: "FeatureCollection",
      // ~1 for a handful of guesses, ~0.5 for 20, ~0.35 for 40: keeps hot spots readable at any class size
      features: (heat ?? []).map((p, _, all) => point(p, { w: Math.max(0.3, Math.min(1, Math.sqrt(5 / all.length))) })),
    });
  }, [ready, heat]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const filter: FilterSpecification = ["==", ["get", "id"], answerId ?? ""];
    map.setFilter("answer-fill", filter);
    map.setFilter("answer-outline", filter);
    const features: GeoJSON.Feature[] = [];
    const country = answerId ? getCountry(answerId) : undefined;
    if (country) features.push(point([country.properties.lx, country.properties.ly], { kind: "answer" }));
    for (const r of results ?? []) {
      if (r.nearest && (r.nearest[0] !== r.guess[0] || r.nearest[1] !== r.guess[1]))
        features.push({
          type: "Feature",
          properties: { kind: "line", mine: !!r.mine },
          geometry: { type: "LineString", coordinates: [r.guess, r.nearest] },
        });
      features.push(point(r.guess, { kind: "guess", score: r.score, mine: !!r.mine }));
    }
    (map.getSource("results") as GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [ready, answerId, results]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || resetKey === undefined) return;
    map.resize(); // the footer may just have changed height
    map.flyTo({ ...startCamera(map.getContainer(), startRef.current), duration: 1200 });
    setDropped("");
    // The button a keyboard player pressed to get here is gone, so carry on from the globe.
    if (usingKeyboard() && pickRef.current && (!document.activeElement || document.activeElement === document.body)) map.getCanvas().focus({ preventScroll: true });
  }, [ready, resetKey]);

  const lookKey = lookAt ? lookAt.join(",") : "";
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !lookAt) return;
    showWhole(map, lookAt);
  }, [ready, lookKey]);

  // Camera: frame the guesses (and the answer, once revealed) so the class sees everything at once.
  const focusKey = JSON.stringify([focus ?? [], answerId ?? null]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || decorative) return; // the demo globe keeps its whole-globe view
    const pts: Position[] = [...(focus ?? [])];
    const c = answerId ? getCountry(answerId) : undefined;
    if (c) {
      pts.push(...corners(c));
    }
    if (pts.length === 0) return;
    map.resize(); // the reveal footer is taller, so measure the globe as it is now
    frame(map, pts);
  }, [ready, focusKey]);

  return (
    <div className={`globe ${className ?? ""}`}>
      <div ref={el} className="globe-map" />
      {!decorative && (
        <>
          {keyboard && onPick && <span className="crosshair" aria-hidden="true" />}
          <p id={helpId} className={keyboard && onPick ? "key-help" : "sr-only"}>
            <span><kbd>Arrow keys</kbd> move the globe</span> <span><kbd>+</kbd> <kbd>-</kbd> zoom</span>{" "}
            {onPick && <span><kbd>Enter</kbd> drops your pin</span>}{" "}
            {onPick && submit && <span><kbd>{submit.key.toUpperCase()}</kbd> {submit.does}</span>}
          </p>
          <span className="sr-only" role="status">{dropped}</span>
        </>
      )}
    </div>
  );
}

/** Where a round opens. A region fills most of the box, with some sea and context around it. */
function startCamera(box: HTMLElement, region: string | null | undefined): { center: Position; zoom: number } {
  const view = regionView(region);
  if (!view) return { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM };
  const tall = { ...view, radiusKm: view.halfHeightKm ?? view.radiusKm };
  const zoom = Math.min(zoomFor(view, 0.84 * box.clientWidth, 3.4), zoomFor(tall, 0.84 * box.clientHeight, 3.4));
  return { center: view.center, zoom };
}

function avatarEl(avatar: string, kind: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "avatar-marker " + kind;
  el.textContent = avatar;
  el.setAttribute("aria-hidden", "true");
  return el;
}

/** Same ramp as the result-dots layer. */
function scoreColor(score: number): string {
  const stops: [number, string][] = [[0, "#dc2626"], [1500, "#f97316"], [3500, "#facc15"], [4999, "#84cc16"], [5000, "#16a34a"]];
  return [...stops].reverse().find(([s]) => score >= s)?.[1] ?? stops[0][1];
}

/** South-west and north-east corners of a country, also when it crosses the date line (Alaska, Fiji). */
function corners({ geometry, properties: { lx, ly } }: CountryFeature): Position[] {
  let [w, s, e, n] = bbox(geometry);
  if (e - w > 180) {
    const lngs = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates)
      .flatMap(([ring]) => ring.map(([lng]) => lx + ((lng - lx + 540) % 360) - 180));
    w = lngs.reduce((a, b) => Math.min(a, b));
    e = lngs.reduce((a, b) => Math.max(a, b));
  }
  return e - w > 180 ? [[lx, ly]] : [[w, s], [e, n]];
}

function frame(map: MLMap, pts: Position[]) {
  // fitBounds is unreliable on the globe projection, so centre on the spherical midpoint of the
  // points and choose a zoom from the farthest point's distance to it.
  const r = Math.PI / 180;
  let x = 0, y = 0, z = 0;
  for (const [lng, lat] of pts) {
    x += Math.cos(lat * r) * Math.cos(lng * r);
    y += Math.cos(lat * r) * Math.sin(lng * r);
    z += Math.sin(lat * r);
  }
  const hyp = Math.hypot(x, y);
  const center: Position = hyp < 1e-9 && Math.abs(z) < 1e-9 ? pts[0] : [Math.atan2(y, x) / r, Math.atan2(z, hyp) / r];
  const farKm = Math.max(250, ...pts.map((p) => haversineKm(center, p)));
  // Put the farthest point ~85% of the way to the edge.
  const box = Math.min(map.getCanvas().clientWidth || 800, map.getCanvas().clientHeight || 600);
  const zoom = Math.max(0.9, zoomFor({ center, radiusKm: farKm }, 0.85 * box, 4.5));
  map.flyTo({ center, zoom, duration: 1600 });
}

/** Measured on-screen globe radius at the current zoom (a point 1° from the centre sits R·sin(1°) px away). */
function globeRadiusPx(map: MLMap): number {
  const c = map.getCenter();
  const c0 = map.project(c);
  const c1 = map.project([c.lng, Math.max(-89, Math.min(89, c.lat + (c.lat > 0 ? -1 : 1)))]);
  return Math.hypot(c1.x - c0.x, c1.y - c0.y) / Math.sin(Math.PI / 180);
}

/** Turn the globe to face `center`, zoomed so the whole globe fits the box. */
function showWhole(map: MLMap, center: Position) {
  const box = Math.min(map.getCanvas().clientWidth || 300, map.getCanvas().clientHeight || 300);
  const r = globeRadiusPx(map);
  const zoom = r > 0 ? map.getZoom() + Math.log2((0.46 * box) / r) : 0;
  map.flyTo({ center, zoom, duration: reducedMotion() ? 0 : 2400, essential: false });
}

function point(p: Position, properties: Record<string, unknown>): GeoJSON.Feature {
  return { type: "Feature", properties, geometry: { type: "Point", coordinates: p } };
}
