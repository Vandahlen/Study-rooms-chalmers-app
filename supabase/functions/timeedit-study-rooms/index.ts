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
 *
 * Supabase verifies the caller's JWT before this runs (the anon key is
 * enough), so only clients of this project can reach it.
 */
import { authenticate, configFromEnv, loadOpenAreas, loadReservations, loadRooms } from './timeedit.ts';

const MAX_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body: { action?: string; from?: string; to?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }

  let from: Date | undefined;
  let to: Date | undefined;
  if (body.action === 'reservations') {
    from = new Date(body.from ?? '');
    to = new Date(body.to ?? '');
    const span = to.getTime() - from.getTime();
    if (Number.isNaN(span) || span < 0 || span > MAX_WINDOW_MS) {
      return json({ error: 'from/to must be ISO dates, from <= to, at most 7 days apart' }, 400);
    }
  } else if (body.action !== 'rooms' && body.action !== 'openAreas') {
    return json({ error: 'action must be "rooms", "reservations" or "openAreas"' }, 400);
  }

  try {
    const cfg = configFromEnv((key) => Deno.env.get(key));
    const token = await authenticate(cfg);
    if (from && to) return json(await loadReservations(cfg, token, from, to));
    return json(
      body.action === 'openAreas' ? await loadOpenAreas(cfg, token) : await loadRooms(cfg, token),
    );
  } catch (err) {
    console.error(err);
    return json({ error: 'TimeEdit request failed' }, 502);
  }
}

if (import.meta.main) Deno.serve(handle);
