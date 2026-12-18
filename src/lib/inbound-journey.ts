import { appApiUrl } from "@/lib/public-api";
import { readPageAttribution } from "@/lib/attribution";

const STORAGE_KEY = "binahub.inboundJourney.v1";
const JOURNEY_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type StoredJourney = { id: string; expiresAt: number; touch?: string };
let inMemory: StoredJourney | undefined;
let registeredPage = false;
type JourneyEvent = "landing_view" | "catalog_view" | "catalog_module_selected" | "assessment_started" | "inquiry_started";

export function readInboundJourneyId(search = typeof window === "undefined" ? "" : window.location.search) {
  if (typeof window === "undefined") return undefined;
  const incoming = new URLSearchParams(search).get("bh_journey")?.trim();
  if (incoming && UUID.test(incoming)) {
    if (inMemory?.id !== incoming) storeInboundJourneyId(incoming);
    return incoming;
  }
  try {
    const stored = inMemory || JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null") as StoredJourney | null;
    if (stored && UUID.test(stored.id) && stored.expiresAt > Date.now()) return stored.id;
    window.localStorage.removeItem(STORAGE_KEY);
  } catch { /* Storage is optional; tracking will still work without it. */ }
  return undefined;
}

export function storeInboundJourneyId(id: string, touch = inMemory?.touch) {
  if (typeof window === "undefined" || !UUID.test(id)) return;
  inMemory = { id, touch, expiresAt: Date.now() + JOURNEY_TTL_MS };
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(inMemory)); }
  catch { /* Private-mode storage failure must never affect the public journey. */ }
}

function ensureJourney() {
  const attribution = readPageAttribution(window.location.href, registeredPage ? "" : document.referrer);
  registeredPage = true;
  const prior = readInboundJourneyId();
  const params = new URLSearchParams(window.location.search);
  const touch = (attribution.utmSource || attribution.utmCampaign)
    ? JSON.stringify([attribution.utmSource, attribution.utmMedium, attribution.utmCampaign, attribution.utmContent])
    : undefined;
  const storedTouch = inMemory?.touch || (() => {
    try { return (JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") as StoredJourney | null)?.touch; }
    catch { return undefined; }
  })();
  const id = !prior || (touch && touch !== storedTouch && !UUID.test(params.get("bh_journey") || ""))
    ? crypto.randomUUID() : prior;
  if (id !== inMemory?.id || touch !== storedTouch && touch) storeInboundJourneyId(id, touch);
  return { id, attribution };
}

export function withInboundJourney(destination: string) {
  const { id, attribution } = ensureJourney();
  const url = new URL(destination, window.location.origin);
  url.searchParams.set("bh_journey", id);
  if (!url.searchParams.has("utm_source") && attribution.utmSource) url.searchParams.set("utm_source", attribution.utmSource);
  if (!url.searchParams.has("utm_medium") && attribution.utmMedium) url.searchParams.set("utm_medium", attribution.utmMedium);
  return url.toString();
}

export async function recordInboundJourneyEvent(eventType: JourneyEvent, moduleCodes: string[] = []) {
  if (typeof window === "undefined") return undefined;
  const { id, attribution } = ensureJourney();
  const response = await fetch(appApiUrl("/api/acquisition/journey"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "omit",
    keepalive: true,
    body: JSON.stringify({
      journeyId: id,
      eventType,
      routePath: window.location.pathname,
      attribution,
      moduleCodes,
    }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || typeof payload.journeyId !== "string") return undefined;
  return payload.journeyId as string;
}
