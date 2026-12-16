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
  /** Where students book it; group rooms only, when configured. */
  bookingUrl?: string;
}

export interface TimeEditReservation {
  roomId: string;
  start: string;
  end: string;
}

export interface TimeEditCourse {
  code: string;
  name: string;
}

export interface TimeEditConfig {
  baseUrl: string;
  orgId: string;
  region: string;
  apiKey: string;
  roomTypeId: string;
  /** Values of the room-kind field that count as group rooms. */
  groupRoomKinds: string[];
  /**
   * Optional page students book group rooms on. TimeEdit has no per-room
   * booking link, so every group room links to the same page.
   */
  bookingUrl?: string;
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
  /** Course lookup by programme group; undefined = not configured. */
  courses?: {
    groupTypeId: number;
    groupCodeField: string;
    courseTypeId: number;
    codeField: string;
    nameField: string;
    startField: string;
    endField: string;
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
    bookingUrl: env('TIMEEDIT_BOOKING_URL') || undefined,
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
    courses: env('TIMEEDIT_COURSE_TYPE_ID')
      ? {
          groupTypeId: Number(required('TIMEEDIT_GROUP_TYPE_ID')),
          groupCodeField: required('TIMEEDIT_FIELD_GROUP_CODE'),
          courseTypeId: Number(required('TIMEEDIT_COURSE_TYPE_ID')),
          codeField: required('TIMEEDIT_FIELD_COURSE_CODE'),
          nameField: required('TIMEEDIT_FIELD_COURSE_NAME'),
          startField: required('TIMEEDIT_FIELD_COURSE_START'),
          endField: required('TIMEEDIT_FIELD_COURSE_END'),
        }
      : undefined,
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

// Token reuse happens in index.ts (cachingFetch), not here.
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
  return (await findGroupRooms(cfg, token, fetchFn)).map((o) => ({
    ...mapRoom(o, cfg.fields),
    bookingUrl: cfg.bookingUrl,
  }));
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

const COURSE_LOOKAHEAD_DAYS = 28;
const lookahead = (now: Date) => new Date(now.getTime() + COURSE_LOOKAHEAD_DAYS * 86400_000);

/**
 * Current courses of a programme group ("TKDAT-2" = Datateknik, year 2):
 * the course instances on the group's bookings in the next 4 weeks,
 * kept only if today falls between their start and end dates. That rule
 * also drops co-scheduled GU instances, which carry no dates.
 * Public schedule data only: no Student or Person objects are read, and
 * staff objects on the same bookings are ignored.
 */
// ponytail: one programme group = one year's common courses; electives
// booked without the group are missed. A per-student list needs the
// student's own registrations (personal data, server-side session check).
/** The programme group's bookings in [from, to]; null if the group is unknown. */
async function findGroupReservations(
  cfg: TimeEditConfig,
  token: string,
  groupCode: string,
  from: Date,
  to: Date,
  fetchFn: Fetch,
): Promise<TimeEditApiReservation[] | null> {
  const c = cfg.courses;
  if (!c) throw new Error('Programme group lookup not configured');
  const groups: TimeEditObject[] = await findAll(
    cfg, token, '/objects/find', { typeId: c.groupTypeId, active: true }, fetchFn,
  );
  const group = groups.find((g) => fieldValue(g, c.groupCodeField) === groupCode);
  if (!group) return null;
  return findAll(
    cfg,
    token,
    '/reservations/find',
    {
      date: {
        startDate: Math.floor(from.getTime() / 1000),
        endDate: Math.ceil(to.getTime() / 1000),
      },
      searchObjects: [{ objectId: group.id, typeId: c.groupTypeId }],
    },
    fetchFn,
  );
}

const objectIdsOfType = (reservations: TimeEditApiReservation[], typeId: number) => [
  ...new Set(reservations.flatMap((r) =>
    (r.objects ?? []).filter((o) => Number(o.typeId) === typeId).map((o) => Number(o.objectId))
  )),
];

export async function loadCourses(
  cfg: TimeEditConfig,
  token: string,
  groupCode: string,
  now: Date,
  fetchFn: Fetch = fetch,
): Promise<TimeEditCourse[]> {
  const c = cfg.courses;
  if (!c) throw new Error('Course lookup not configured');
  const reservations = (await findGroupReservations(cfg, token, groupCode, now, lookahead(now), fetchFn)) ?? [];
  const ids = objectIdsOfType(reservations, c.courseTypeId);
  if (ids.length === 0) return [];

  const instances: TimeEditObject[] = await findAll(
    cfg, token, '/objects/find', { typeId: c.courseTypeId, ids }, fetchFn,
  );
  const today = now.toISOString().slice(0, 10);
  const byCode = new Map<string, TimeEditCourse>();
  for (const o of instances) {
    const code = fieldValue(o, c.codeField);
    const from = fieldValue(o, c.startField);
    const to = fieldValue(o, c.endField);
    if (!code || !from || !to || today < from || today > to) continue;
    byCode.set(code, { code, name: fieldValue(o, c.nameField) ?? code });
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * Buildings a programme group is taught in over the next 4 weeks, most
 * booked first. Building names come from the same field as the rooms'
 * `building`, so the app can match them directly.
 */
export async function loadGroupBuildings(
  cfg: TimeEditConfig,
  token: string,
  groupCode: string,
  now: Date,
  fetchFn: Fetch = fetch,
): Promise<string[]> {
  const reservations = (await findGroupReservations(cfg, token, groupCode, now, lookahead(now), fetchFn)) ?? [];
  const roomType = Number(cfg.roomTypeId);
  const ids = objectIdsOfType(reservations, roomType);
  if (ids.length === 0) return [];
  const rooms: TimeEditObject[] = await findAll(
    cfg, token, '/objects/find', { typeId: roomType, ids }, fetchFn,
  );
  const building = new Map(rooms.map((o) => [Number(o.id), fieldValue(o, cfg.fields.building)]));
  const count = new Map<string, number>();
  for (const r of reservations) {
    for (const o of r.objects ?? []) {
      const b = Number(o.typeId) === roomType ? building.get(Number(o.objectId)) : undefined;
      if (b) count.set(b, (count.get(b) ?? 0) + 1);
    }
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([b]) => b);
}

/**
 * End of the programme group's last booking in [from, to] (e.g. this
 * week): null if it has none, undefined if the group is unknown. Used to
 * time the weekly evaluation.
 */
export async function loadLastClassEnd(
  cfg: TimeEditConfig,
  token: string,
  groupCode: string,
  from: Date,
  to: Date,
  fetchFn: Fetch = fetch,
): Promise<string | null | undefined> {
  const reservations = await findGroupReservations(cfg, token, groupCode, from, to, fetchFn);
  if (!reservations) return undefined;
  const end = Math.max(...reservations.map((r) => r.end).filter((e) => e * 1000 <= to.getTime()));
  return Number.isFinite(end) ? toIso(end) : null;
}
