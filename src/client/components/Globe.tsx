import type * as GeoJSON from "geojson";
import { Map as MLMap, Marker, NavigationControl, setWorkerUrl, type FilterSpecification, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre 6 finds its web worker relative to its own module URL, which breaks once Vite
// pre-bundles / fingerprints it. The worker is self-contained, so hand Vite the file directly.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import { bbox, haversineKm, type Position } from "../../shared/geo";
import { getCountry, loadCountries, type CountryCollection } from "../lib/countries";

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
  /** the pin is shown but the server hasn't confirmed it yet */
  pinPending?: boolean;
  /** anonymous guess points for the heat map */
  heat?: Position[] | null;
  /** highlight this country (answer) */
  answerId?: string | null;
  /** dots (+ optional lines to the border) shown on reveal */
  results?: GlobeResultLine[];
  /** points the camera should frame (the answer country is added automatically) */
  focus?: Position[] | null;
  /** when this changes, return to the neutral world view (e.g. new round) */
  resetKey?: string | number;
  /**
   * Quiz mode: countries light up under the cursor and a click/tap picks the whole country
   * (instead of dropping a pin).
   */
  onPickCountry?: (id: string) => void;
  /** country picked but not yet submitted (quiz) */
  selectedId?: string | null;
  /** quiz feedback: the right country (green) and a wrong pick (dark) */
  correctId?: string | null;
  wrongId?: string | null;
  /** frame this country like a revealed answer (quiz feedback after a wrong pick) */
  frameId?: string | null;
  /** look-only globe (home page): no interaction, no controls, transparent background */
  decorative?: boolean;
  /** fly to this point at a zoom that shows the whole globe */
  lookAt?: Position | null;
  className?: string;
}

setWorkerUrl(workerUrl);

const DEFAULT_CENTER: Position = [10, 20];
const DEFAULT_ZOOM = 1.4;
/** share of the map box's short side the whole globe fills at the start of a round */
const NEUTRAL_FILL = 0.9;

function neutralZoom(map: MLMap, n: { zoom: number; box: number } | null): number {
  if (!n) return DEFAULT_ZOOM;
  const box = Math.min(map.getCanvas().clientWidth || n.box, map.getCanvas().clientHeight || n.box);
  return n.zoom + Math.log2(box / n.box);
}

/** Guess quality on reveal, far → inside, drawn from the palette: red, orange, mustard, sea-green. */
const RESULT_STOPS: [number, string][] = [[0, "#C93F22"], [1500, "#E07A2C"], [3500, "#E8B23A"], [4999, "#5E9E5A"], [5000, "#2F8F6B"]];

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
      // promoteId lets the quiz hover use feature-state, which restyles one country without a style reload
      countries: { type: "geojson", data: countries as unknown as GeoJSON.FeatureCollection, promoteId: "id" },
      heat: { type: "geojson", data: EMPTY },
      pin: { type: "geojson", data: EMPTY },
      results: { type: "geojson", data: EMPTY },
    },
    layers: [
      { id: "ocean", type: "background", paint: { "background-color": cssVar("--ocean", "#1d4e89") } },
      { id: "land", type: "fill", source: "countries", paint: { "fill-color": cssVar("--land", "#e9e4d4") } },
      // quiz mode: hover (feature-state), selection and right/wrong feedback (filters set from props)
      {
        id: "hover-fill",
        type: "fill",
        source: "countries",
        paint: {
          "fill-color": cssVar("--accent", "#DE4A2C"),
          "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.4, 0],
        },
      },
      {
        id: "selected-fill",
        type: "fill",
        source: "countries",
        filter: ["==", ["get", "id"], ""],
        paint: { "fill-color": cssVar("--accent", "#DE4A2C"), "fill-opacity": 0.85 },
      },
      {
        id: "wrong-fill",
        type: "fill",
        source: "countries",
        filter: ["==", ["get", "id"], ""],
        paint: { "fill-color": cssVar("--wrong", "#D62828"), "fill-opacity": 0.9 },
      },
      {
        id: "correct-fill",
        type: "fill",
        source: "countries",
        filter: ["==", ["get", "id"], ""],
        paint: { "fill-color": cssVar("--good", "#2F8F6B"), "fill-opacity": 0.9 },
      },
      {
        id: "answer-fill",
        type: "fill",
        source: "countries",
        filter: ["==", ["get", "id"], ""],
        paint: { "fill-color": cssVar("--answer", "#22c55e"), "fill-opacity": 0.85 },
      },
      { id: "borders", type: "line", source: "countries", paint: { "line-color": cssVar("--border", "#9a917a"), "line-width": 0.6 } },
      {
        // thick ink border around the hovered country, and around a picked / right / wrong one
        id: "hover-outline",
        type: "line",
        source: "countries",
        paint: {
          "line-color": cssVar("--text", "#33251A"),
          "line-width": 3,
          "line-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 1, 0],
        },
      },
      {
        id: "pick-outline",
        type: "line",
        source: "countries",
        filter: ["==", ["get", "id"], ""],
        paint: { "line-color": cssVar("--text", "#33251A"), "line-width": 3 },
      },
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
            ...RESULT_STOPS.flat(),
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

export function Globe({
  onPick, pin, pinAvatar, pinPending, heat, answerId, results, focus, resetKey, decorative, lookAt, className,
  onPickCountry, selectedId, correctId, wrongId, frameId,
}: GlobeProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  // The "whole world" zoom for this box: measured once the map loads, then rescaled on resize,
  // so a 1366x768 Chromebook and a phone both get a globe that fills ~90% of the short side.
  const neutral = useRef<{ zoom: number; box: number } | null>(null);
  const pickCountryRef = useRef(onPickCountry);
  pickCountryRef.current = onPickCountry;
  const setHoverRef = useRef<(id: string) => void>(() => {});

  useEffect(() => {
    let disposed = false;
    let map: MLMap | null = null;
    loadCountries().then((countries) => {
      if (disposed || !el.current) return;
      const m = new MLMap({
        container: el.current,
        style: baseStyle(countries, decorative),
        center: lookAt ?? DEFAULT_CENTER,
        zoom: decorative ? 0 : DEFAULT_ZOOM,
        minZoom: decorative ? -2 : 0.8,
        maxZoom: 9,
        interactive: !decorative,
        attributionControl: decorative ? false : { compact: true, customAttribution: "Borders: Natural Earth" },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      m.touchZoomRotate.disableRotation();
      if (!decorative) m.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
      m.on("click", (e) => {
        // Ignore taps in space around the globe: off-surface points unproject to the horizon,
        // so they don't round-trip back to the pixel that was tapped.
        const back = m.project(e.lngLat);
        if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > 4) return;
        if (pickCountryRef.current) {
          const id = countryAt(m, e.point);
          if (id) pickCountryRef.current(id);
          return;
        }
        pickRef.current?.([e.lngLat.wrap().lng, e.lngLat.lat]);
      });
      if (!decorative) {
        // Keyboard play: MapLibre already pans with the arrow keys and zooms with +/- when the
        // canvas has focus; a crosshair marks the centre and Enter/Space drops the pin there.
        const reticle = document.createElement("div");
        reticle.className = "globe-reticle";
        reticle.setAttribute("aria-hidden", "true");
        m.getCanvasContainer().appendChild(reticle);
        m.getCanvas().addEventListener("keydown", (e) => {
          if ((e.key === "Enter" || e.key === " ") && pickRef.current) {
            e.preventDefault();
            const c = m.getCenter();
            pickRef.current([c.wrap().lng, c.lat]);
          }
        });
      }
      // Quiz mode: light up the country under the cursor (mouse/trackpad only; taps just select).
      let hovered = "";
      const setHover = (id: string) => {
        if (id === hovered) return;
        if (hovered) m.setFeatureState({ source: "countries", id: hovered }, { hover: false });
        if (id) m.setFeatureState({ source: "countries", id }, { hover: true });
        hovered = id;
        if (pickCountryRef.current) m.getCanvas().style.cursor = id ? "pointer" : "";
      };
      setHoverRef.current = setHover;
      m.on("mousemove", (e) => {
        if (!pickCountryRef.current) return setHover("");
        const back = m.project(e.lngLat);
        setHover(Math.hypot(back.x - e.point.x, back.y - e.point.y) > 4 ? "" : countryAt(m, e.point));
      });
      m.on("mouseout", () => setHover(""));
      m.on("dragstart", () => setHover(""));
      if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = m;
      m.on("load", () => {
        if (disposed) return;
        if (!decorative) {
          const box = Math.min(m.getCanvas().clientWidth || 600, m.getCanvas().clientHeight || 600);
          const r = limbRadiusPx(m);
          const zoom = r > 0 ? m.getZoom() + Math.log2((NEUTRAL_FILL * box) / 2 / r) : DEFAULT_ZOOM;
          neutral.current = { zoom, box };
          m.jumpTo({ zoom });
        }
        setReady(true);
      });
      map = m;
      mapRef.current = m;
    });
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
    map.getContainer().classList.toggle("pickable", !!onPick);
    map.getCanvas().setAttribute(
      "aria-label",
      onPick
        ? "Globe. Arrow keys turn it, plus and minus zoom, Enter drops your pin at the crosshair."
        : "Globe",
    );
    if (!onPickCountry) setHoverRef.current("");
  }, [ready, onPick, onPickCountry]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter("selected-fill", ["==", ["get", "id"], selectedId ?? ""]);
    map.setFilter("correct-fill", ["==", ["get", "id"], correctId ?? ""]);
    map.setFilter("wrong-fill", ["==", ["get", "id"], wrongId ?? ""]);
    const outlined = [selectedId, correctId, wrongId].filter((x): x is string => !!x);
    map.setFilter("pick-outline", ["in", ["get", "id"], ["literal", outlined]]);
  }, [ready, selectedId, correctId, wrongId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("pin") as GeoJSONSource).setData(
      pin && !pinAvatar ? { type: "FeatureCollection", features: [point(pin, {})] } : EMPTY,
    );
    if (!pin || !pinAvatar) return;
    const m = new Marker({ element: avatarEl(pinAvatar, pinPending ? "pin pending" : "pin"), anchor: "bottom", offset: TIP_OFFSET }).setLngLat(pin).addTo(map);
    return () => void m.remove();
  }, [ready, pin, pinAvatar, pinPending]);

  // Avatars on revealed guesses (HTML markers: emoji don't render through map glyphs).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const markers = (results ?? []).filter((r) => r.avatar).map((r) => {
      const el = avatarEl(r.avatar!, r.mine ? "result mine" : "result");
      (el.firstElementChild as HTMLElement).style.borderColor = scoreColor(r.score);
      return new Marker({ element: el, anchor: "bottom", offset: TIP_OFFSET }).setLngLat(r.guess).addTo(map);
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
    map.flyTo({ center: DEFAULT_CENTER, zoom: neutralZoom(map, neutral.current), duration: 1200 });
  }, [ready, resetKey]);

  const lookKey = lookAt ? lookAt.join(",") : "";
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !lookAt) return;
    showWhole(map, lookAt);
  }, [ready, lookKey]);

  // Camera: frame the guesses (and the answer, once revealed) so the class sees everything at once.
  const framed = answerId ?? frameId ?? null;
  const focusKey = JSON.stringify([focus ?? [], framed]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || decorative) return; // the demo globe keeps its whole-globe view
    const pts: Position[] = [...(focus ?? [])];
    const c = framed ? getCountry(framed) : undefined;
    if (c) {
      const [w, s, e, n] = bbox(c.geometry);
      if (e - w > 180) pts.push([c.properties.lx, c.properties.ly]);
      else pts.push([w, s], [e, n]);
    }
    if (pts.length === 0) return;
    frame(map, pts);
  }, [ready, focusKey]);

  return <div ref={el} className={`globe ${className ?? ""}`} />;
}

/** Id of the country drawn under a screen point, or "" over the ocean. */
function countryAt(map: MLMap, point: { x: number; y: number }): string {
  const f = map.queryRenderedFeatures([point.x, point.y], { layers: ["land"] })[0];
  return (f?.properties?.id as string | undefined) ?? "";
}

/** half the tip dot: puts the dot's centre, not its bottom edge, on the coordinate */
const TIP_OFFSET: [number, number] = [0, 4];

/**
 * An avatar on a stem: the badge floats above the guess and the stem's tip sits exactly on the
 * point being judged, so the emoji never hides a small country or the border it's aiming at.
 */
function avatarEl(avatar: string, kind: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "avatar-pin " + kind;
  el.setAttribute("aria-hidden", "true");
  const badge = document.createElement("div");
  badge.className = "avatar-marker " + kind;
  badge.textContent = avatar;
  const stem = document.createElement("div");
  stem.className = "pin-stem";
  el.append(badge, stem);
  return el;
}

/** Same ramp as the result-dots layer. */
function scoreColor(score: number): string {
  return [...RESULT_STOPS].reverse().find(([s]) => score >= s)?.[1] ?? RESULT_STOPS[0][1];
}

const MARKER_ROOM = 32;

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
  const h = map.getCanvas().clientHeight || 600;
  const w = map.getCanvas().clientWidth || 800;
  // Measure the globe's on-screen radius at the current zoom (a point 1° from the centre sits
  // R·sin(1°) px away), then pick the zoom where the farthest point lands ~85% of the way to the edge.
  const c0 = map.project(map.getCenter());
  const c1 = map.project([map.getCenter().lng, Math.max(-89, Math.min(89, map.getCenter().lat + (map.getCenter().lat > 0 ? -1 : 1)))]);
  const radiusNow = Math.hypot(c1.x - c0.x, c1.y - c0.y) / Math.sin(Math.PI / 180);
  const theta = Math.min(farKm / 6371, Math.PI / 2 - 0.15); // past ~80° the whole hemisphere is the target
  // the farthest point lands ~80% of the way to the edge, less a marker's width (avatar pins
  // are up to 42px), so the student's own guess is never cut off on a narrow phone
  const targetRadius = Math.max(60, 0.8 * (Math.min(w, h) / 2) - MARKER_ROOM) / Math.sin(theta);
  const zoom = radiusNow > 0 ? map.getZoom() + Math.log2(targetRadius / radiusNow) : 1.4;
  map.flyTo({ center, zoom: Math.max(0.9, Math.min(4.5, zoom)), duration: 1600 });
}

/** Measured on-screen globe radius at the current zoom (a point 1° from the centre sits R·sin(1°) px away). */
function globeRadiusPx(map: MLMap): number {
  const c = map.getCenter();
  const c0 = map.project(c);
  const c1 = map.project([c.lng, Math.max(-89, Math.min(89, c.lat + (c.lat > 0 ? -1 : 1)))]);
  return Math.hypot(c1.x - c0.x, c1.y - c0.y) / Math.sin(Math.PI / 180);
}

/**
 * The globe's visible radius on screen: the farthest any surface point projects from the centre.
 * (The camera has perspective, so the edge sits inside R; sampling the limb measures what you see.)
 */
function limbRadiusPx(map: MLMap): number {
  const c = map.getCenter();
  const c0 = map.project(c);
  const dir = c.lat > 0 ? -1 : 1;
  let max = 0;
  for (let t = 40; t <= 89; t += 1) {
    const p = map.project([c.lng, c.lat + dir * t]);
    max = Math.max(max, Math.hypot(p.x - c0.x, p.y - c0.y));
  }
  return max;
}

const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Turn the globe to face `center`, zoomed so the whole globe fits the box. */
function showWhole(map: MLMap, center: Position) {
  const box = Math.min(map.getCanvas().clientWidth || 300, map.getCanvas().clientHeight || 300);
  const r = globeRadiusPx(map);
  const zoom = r > 0 ? map.getZoom() + Math.log2((0.46 * box) / r) : 0;
  map.flyTo({ center, zoom, duration: prefersReducedMotion() ? 0 : 2400, essential: false });
}

function point(p: Position, properties: Record<string, unknown>): GeoJSON.Feature {
  return { type: "Feature", properties, geometry: { type: "Point", coordinates: p } };
}
