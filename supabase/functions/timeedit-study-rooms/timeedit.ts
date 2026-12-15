/**
 * supabase/functions/timeedit-study-rooms/timeedit.ts
 *
 * Server-side TimeEdit client (Deno). The API key never leaves the
 * edge function: the app only ever sees the mapped rooms/reservations.
 *
 * Docs: https://developer.timeedit.com/reference/introduction
 * - POST {base}/organizations/{orgId}/api-keys/authenticate
 *   (Authorization: Api-Key <key>, X-Region) -> { token } (short-lived JWT)
 * - POST {base}/objects/find, {base}/reservations/find (Bearer token),
 *   paginated via page/limit -> { results, page, totalPages }
 *
 * Room name/building/capacity are custom TimeEdit fields, so their ids
 * are per-organization config (find them with discover.ts).
 */

// Mirror of TimeEditRoom/TimeEditReservation in
// services/TimeEditStudyRoomRepository.ts (the app side). Duplicated
// because the edge function is deployed on its own, without the app.
export interface TimeEditRoom {
  id: string;
  name: string;
  building: string;
  capacity: number;
  hasWhiteboard: boolean;
}

export interface TimeEditReservation {
  roomId: string;
  start: string;
  end: string;
}

export interface TimeEditConfig {
  baseUrl: string;
  orgId: string;
  region: string;
  apiKey: string;
  roomTypeId: string;
  /** Values of the room-kind field that count as group rooms. */
  groupRoomKinds: string[];
  /** Room kinds listed as open, first-come areas (not booked). Empty = none. */
  openAreaKinds: string[];
  fields: {
    name: string;
    building: string;
    capacity: string;
    /** Room kind ("Lokaltyp" at Chalmers), filtered by groupRoomKinds. */
    kind: string;
    /** Optional booking-page field; when set, only student-bookable rooms are kept. */
    bookingPage?: string;
    /**
     * Optional: a checkbox field, or a multi-value equipment list in which
     * a "whiteboard" entry counts. Without it every room reports none.
     */
    whiteboard?: string;
  };
}

type Env = (key: string) => string | undefined;

export function configFromEnv(env: Env): TimeEditConfig {
  const required = (key: string): string => {
    const value = env(key);
    if (!value) throw new Error(`Missing secret ${key}`);
    return value;
  };
  return {
    baseUrl: env('TIMEEDIT_BASE_URL') || 'https://api.timeedit.net/v1',
    orgId: required('TIMEEDIT_ORG_ID'),
    region: env('TIMEEDIT_REGION') || 'EU_EES',
    apiKey: required('TIMEEDIT_API_KEY'),
    roomTypeId: required('TIMEEDIT_ROOM_TYPE_ID'),
    groupRoomKinds: required('TIMEEDIT_GROUP_ROOM_KINDS').split(',').map((k) => k.trim()),
    openAreaKinds: (env('TIMEEDIT_OPEN_AREA_KINDS') ?? '')
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean),
    fields: {
      name: required('TIMEEDIT_FIELD_NAME'),
      building: required('TIMEEDIT_FIELD_BUILDING'),
      capacity: required('TIMEEDIT_FIELD_CAPACITY'),
      kind: required('TIMEEDIT_FIELD_ROOM_KIND'),
      bookingPage: env('TIMEEDIT_FIELD_BOOKING_PAGE') || undefined,
      whiteboard: env('TIMEEDIT_FIELD_WHITEBOARD') || undefined,
    },
  };
}

type Fetch = typeof fetch;

async function postJson(
  fetchFn: Fetch,
  url: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<any> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    // Path only, never headers: they carry the key/token.
    throw new Error(`TimeEdit ${new URL(url).pathname} failed: ${res.status}`);
  }
  return res.json();
}

// ponytail: authenticates on every invocation; cache the token in module
// scope until it expires if the 20 req/s org-wide rate limit gets tight.
export async function authenticate(cfg: TimeEditConfig, fetchFn: Fetch = fetch): Promise<string> {
  const { token } = await postJson(
    fetchFn,
    `${cfg.baseUrl}/organizations/${cfg.orgId}/api-keys/authenticate`,
    { Authorization: `Api-Key ${cfg.apiKey}`, 'X-Region': cfg.region },
  );
  return token;
}

/** POSTs a /find endpoint page by page and returns every result. */
export async function findAll(
  cfg: TimeEditConfig,
  token: string,
  path: string,
  body: Record<string, unknown>,
  fetchFn: Fetch = fetch,
): Promise<any[]> {
  const results: any[] = [];
  for (let page = 1; ; page++) {
    const res = await postJson(
      fetchFn,
      `${cfg.baseUrl}${path}`,
      { Authorization: `Bearer ${token}` },
      { ...body, page, limit: 1000 },
    );
    results.push(...res.results);
    if (page >= (res.totalPages ?? 1)) return results;
  }
}

interface TimeEditObject {
  id: number;
  types?: (number | string)[];
  fields?: { fieldId: number | string; values: string[] }[];
}

function fieldValues(obj: TimeEditObject, fieldId: string | undefined): string[] {
  if (!fieldId) return [];
  return obj.fields?.find((f) => String(f.fieldId) === fieldId)?.values ?? [];
}

const fieldValue = (obj: TimeEditObject, fieldId: string | undefined) =>
  fieldValues(obj, fieldId)[0];

export function mapRoom(obj: TimeEditObject, fields: TimeEditConfig['fields']): TimeEditRoom {
  const whiteboard = fieldValues(obj, fields.whiteboard).some((v) =>
    /^(true|1|yes)$|whiteboard/i.test(v.trim()),
  );
  return {
    id: String(obj.id),
    name: fieldValue(obj, fields.name) ?? String(obj.id),
    building: fieldValue(obj, fields.building) ?? '',
    capacity: Number(fieldValue(obj, fields.capacity)) || 0,
    hasWhiteboard: whiteboard,
  };
}

/**
 * Group rooms students can book: room kind is one of groupRoomKinds and,
 * when a booking-page field is configured, it names a student page.
 */
// ponytail: "(stud)" is how Chalmers names its student booking pages
// ("Bokning lokaler normal (stud)"). Make it config if another site differs.
export function isStudentGroupRoom(obj: TimeEditObject, cfg: TimeEditConfig): boolean {
  if (!fieldValues(obj, cfg.fields.kind).some((k) => cfg.groupRoomKinds.includes(k))) return false;
  if (!cfg.fields.bookingPage) return true;
  return fieldValues(obj, cfg.fields.bookingPage).some((p) => p.includes('(stud)'));
}

interface TimeEditApiReservation {
  begin: number;
  end: number;
  objects?: { objectId: number | string; typeId: number | string }[];
}

// ponytail: TimeEdit documents begin/end as "UNIX timestamp" without a
// unit; its examples are seconds. Switch to ms here if dates land in 1970.
const toIso = (unix: number) => new Date(unix * 1000).toISOString();

/**
 * One entry per listed room a reservation occupies. Matched on room id,
 * not type: Chalmers' rooms are searched as type "Lokal" but each object
 * is tagged with a subtype ("Hel lokal"), which is what reservations carry.
 */
export function mapReservations(
  reservations: TimeEditApiReservation[],
  roomIds: Set<string>,
): TimeEditReservation[] {
  return reservations.flatMap((r) =>
    (r.objects ?? [])
      .filter((o) => roomIds.has(String(o.objectId)))
      .map((o) => ({ roomId: String(o.objectId), start: toIso(r.begin), end: toIso(r.end) })),
  );
}

async function findRooms(
  cfg: TimeEditConfig,
  token: string,
  fetchFn: Fetch,
  keep: (o: TimeEditObject) => boolean,
) {
  const objects: TimeEditObject[] = await findAll(
    cfg,
    token,
    '/objects/find',
    { typeId: Number(cfg.roomTypeId), active: true },
    fetchFn,
  );
  return objects.filter(keep);
}

const findGroupRooms = (cfg: TimeEditConfig, token: string, fetchFn: Fetch) =>
  findRooms(cfg, token, fetchFn, (o) => isStudentGroupRoom(o, cfg));

export async function loadRooms(cfg: TimeEditConfig, token: string, fetchFn: Fetch = fetch) {
  return (await findGroupRooms(cfg, token, fetchFn)).map((o) => mapRoom(o, cfg.fields));
}

/**
 * First-come rooms ("Grupprum först till kvarn" at Chalmers). Listed as
 * directory info only: TimeEdit almost never books them (10 bookings on 4
 * of 110 rooms in a sampled week), so no availability is computed.
 */
export async function loadOpenAreas(cfg: TimeEditConfig, token: string, fetchFn: Fetch = fetch) {
  if (cfg.openAreaKinds.length === 0) return [];
  const rooms = await findRooms(cfg, token, fetchFn, (o) =>
    fieldValues(o, cfg.fields.kind).some((k) => cfg.openAreaKinds.includes(k)),
  );
  return rooms.map((o) => mapRoom(o, cfg.fields));
}

export async function loadReservations(
  cfg: TimeEditConfig,
  token: string,
  from: Date,
  to: Date,
  fetchFn: Fetch = fetch,
): Promise<TimeEditReservation[]> {
  const rooms = await findGroupRooms(cfg, token, fetchFn);
  if (rooms.length === 0) return [];
  const reservations = await findAll(
    cfg,
    token,
    '/reservations/find',
    {
      date: {
        startDate: Math.floor(from.getTime() / 1000),
        endDate: Math.ceil(to.getTime() / 1000),
      },
      searchObjects: rooms.map((o) => ({
        objectId: o.id,
        typeId: Number(o.types?.[0] ?? cfg.roomTypeId),
      })),
    },
    fetchFn,
  );
  return mapReservations(reservations, new Set(rooms.map((o) => String(o.id))));
}
