/**
 * supabase/functions/timeedit-study-rooms/index.ts
 *
 * Edge function proxying TimeEdit for the study rooms module, so the
 * TimeEdit API key stays a Supabase secret instead of shipping in the app.
 *
 * POST { "action": "rooms" }
 *   -> TimeEditRoom[]
 * POST { "action": "reservations", "from": ISO, "to": ISO }
 *   -> TimeEditReservation[]   (window at most 7 days)
 * POST { "action": "openAreas" }
 *   -> TimeEditRoom[]   (first-come rooms, not booked)
 * POST { "action": "courses", "group": "TKDAT-2" }
 *   -> TimeEditCourse[]   (current courses of a programme group)
 * POST { "action": "buildings", "group": "TKDAT-2" }
 *   -> string[]   (buildings the group is taught in, most booked first)
 * POST { "action": "lastClass", "group": "TKDAT-2", "from": ISO, "to": ISO }
 *   -> { "end": ISO | null }   (end of the group's last booking in the window;
 *      null = no classes; 404 = unknown group)
 *
 * ponytail: courses has nothing to do with study rooms; it lives here so
 * both modules share one TimeEdit key and deploy. Split it out if either
 * module moves to another backend.
 *
 * Supabase verifies the caller's JWT before this runs (the anon key is
 * enough), so only clients of this project can reach it.
 */
import {
  authenticate,
  configFromEnv,
  loadCourses,
  loadGroupBuildings,
  loadLastClassEnd,
  loadOpenAreas,
  loadReservations,
  loadRooms,
} from './timeedit.ts';

// 7 days, plus the extra hour of a week in which summer time ends.
const MAX_WINDOW_MS = (7 * 24 + 1) * 60 * 60 * 1000;
const GROUP = /^[A-Z0-9]{2,12}-\d{1,2}$/;
const WINDOW_ACTIONS = ['reservations', 'lastClass'];
const GROUP_ACTIONS = ['courses', 'buildings', 'lastClass'];
const OTHER_ACTIONS = ['rooms', 'openAreas'];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body: { action?: string; from?: string; to?: string; group?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }

  const action = body.action ?? '';
  if (![...WINDOW_ACTIONS, ...GROUP_ACTIONS, ...OTHER_ACTIONS].includes(action)) {
    return json({ error: 'unknown action' }, 400);
  }
  const from = new Date(body.from ?? '');
  const to = new Date(body.to ?? '');
  if (WINDOW_ACTIONS.includes(action)) {
    const span = to.getTime() - from.getTime();
    if (Number.isNaN(span) || span < 0 || span > MAX_WINDOW_MS) {
      return json({ error: 'from/to must be ISO dates, from <= to, at most 7 days apart' }, 400);
    }
  }
  const group = body.group as string;
  if (GROUP_ACTIONS.includes(action) && (typeof body.group !== 'string' || !GROUP.test(group))) {
    return json({ error: 'group must be a programme group code like "TKDAT-2"' }, 400);
  }

  try {
    const cfg = configFromEnv((key) => Deno.env.get(key));
    const token = await authenticate(cfg);
    switch (action) {
      case 'reservations':
        return json(await loadReservations(cfg, token, from, to));
      case 'lastClass': {
        const end = await loadLastClassEnd(cfg, token, group, from, to);
        return end === undefined ? json({ error: 'unknown group' }, 404) : json({ end });
      }
      case 'courses':
        return json(await loadCourses(cfg, token, group, new Date()));
      case 'buildings':
        return json(await loadGroupBuildings(cfg, token, group, new Date()));
      case 'openAreas':
        return json(await loadOpenAreas(cfg, token));
      default:
        return json(await loadRooms(cfg, token));
    }
  } catch (err) {
    console.error(err);
    return json({ error: 'TimeEdit request failed' }, 502);
  }
}

if (import.meta.main) Deno.serve(handle);
