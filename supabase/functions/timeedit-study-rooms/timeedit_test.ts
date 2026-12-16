// deno test supabase/functions/timeedit-study-rooms
// (named *_test.ts so jest's *.test.ts pattern leaves it to Deno)
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import {
  configFromEnv,
  findAll,
  isStudentGroupRoom,
  loadCourses,
  loadGroupBuildings,
  loadLastClassEnd,
  loadOpenAreas,
  loadReservations,
  loadRooms,
  mapRoom,
} from './timeedit.ts';
import { cachingFetch, handle } from './index.ts';

const env: Record<string, string> = {
  TIMEEDIT_ORG_ID: 'org1',
  TIMEEDIT_API_KEY: 'secret-key',
  // Chalmers' real ids, as found by discover.ts
  TIMEEDIT_ROOM_TYPE_ID: '4',
  TIMEEDIT_GROUP_ROOM_KINDS: 'Grupprum, Grupprum + Datorer',
  TIMEEDIT_OPEN_AREA_KINDS: 'Grupprum först till kvarn',
  TIMEEDIT_FIELD_NAME: '7',
  TIMEEDIT_FIELD_BUILDING: '38',
  TIMEEDIT_FIELD_CAPACITY: '41',
  TIMEEDIT_FIELD_ROOM_KIND: '14',
  TIMEEDIT_FIELD_BOOKING_PAGE: '48',
  TIMEEDIT_FIELD_WHITEBOARD: '37',
  TIMEEDIT_BOOKING_URL: 'https://te/book',
  TIMEEDIT_GROUP_TYPE_ID: '8',
  TIMEEDIT_FIELD_GROUP_CODE: '34',
  TIMEEDIT_COURSE_TYPE_ID: '10',
  TIMEEDIT_FIELD_COURSE_CODE: '28',
  TIMEEDIT_FIELD_COURSE_NAME: '16',
  TIMEEDIT_FIELD_COURSE_START: '29',
  TIMEEDIT_FIELD_COURSE_END: '30',
};

/** A TimeEdit room object shaped like Chalmers' data. */
const roomObj = (id: number, kind: string, bookingPage: string[], equipment: string[] = []) => ({
  id,
  types: [14], // "Hel lokal": the subtype each room object actually carries
  fields: [
    { fieldId: 7, values: [`R${id}`] },
    { fieldId: 38, values: ['Kuggen'] },
    { fieldId: 41, values: ['6'] },
    { fieldId: 14, values: [kind] },
    { fieldId: 48, values: bookingPage },
    { fieldId: 37, values: equipment },
  ],
});
const cfg = configFromEnv((k) => env[k]);

Deno.test('config requires secrets', () => {
  assertEquals(cfg.region, 'EU_EES');
  // An empty line in .env (as shipped in .env.example) means "use the default".
  const blank = configFromEnv((k) => (k === 'TIMEEDIT_BASE_URL' || k === 'TIMEEDIT_REGION' ? '' : env[k]));
  assertEquals([blank.baseUrl, blank.region], ['https://api.timeedit.net/v1', 'EU_EES']);
  let msg = '';
  try {
    configFromEnv(() => undefined);
  } catch (e) {
    msg = (e as Error).message;
  }
  assertEquals(msg, 'Missing secret TIMEEDIT_ORG_ID');
});

Deno.test('mapRoom reads custom fields and finds a whiteboard in the equipment list', () => {
  const room = mapRoom(roomObj(42, 'Grupprum', [], ['digital skärm', 'Whiteboard']), cfg.fields);
  assertEquals(room, { id: '42', name: 'R42', building: 'Kuggen', capacity: 6, hasWhiteboard: true });
  assertEquals(mapRoom(roomObj(43, 'Grupprum', [], ['Krittavlor']), cfg.fields).hasWhiteboard, false);
});

Deno.test('only group rooms on a student booking page are kept', () => {
  const kept = (o: ReturnType<typeof roomObj>) => isStudentGroupRoom(o, cfg);
  assertEquals(kept(roomObj(1, 'Grupprum', ['Bokning lokaler normal (stud)'])), true);
  assertEquals(kept(roomObj(2, 'Grupprum + Datorer', ['Bokning lokaler biblioteken (stud)'])), true);
  assertEquals(kept(roomObj(3, 'Grupprum', ['Bokning lokaler personal (anst)'])), false); // staff only
  assertEquals(kept(roomObj(4, 'Grupprum', [])), false); // not bookable
  assertEquals(kept(roomObj(5, 'Hörsal', ['Bokning lokaler normal (stud)'])), false); // lecture hall
  assertEquals(kept(roomObj(6, 'Grupprum först till kvarn', [])), false); // first-come, not booked
});

/** Fake TimeEdit: answers by path, records request bodies. */
function fakeFetch(pages: Record<string, any[]>) {
  const calls: { path: string; body: any }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace('/v1', '');
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ path, body });
    const page = pages[path]?.[(body?.page ?? 1) - 1];
    if (!page) return new Response('nope', { status: 500 });
    return new Response(JSON.stringify(page));
  }) as typeof fetch;
  return { fn, calls };
}

Deno.test('findAll follows every page', async () => {
  const { fn, calls } = fakeFetch({
    '/objects/find': [
      { results: [{ id: 1 }], page: 1, totalPages: 2 },
      { results: [{ id: 2 }], page: 2, totalPages: 2 },
    ],
  });
  const all = await findAll(cfg, 'tok', '/objects/find', { typeId: 7 }, fn);
  assertEquals(all.map((o) => o.id), [1, 2]);
  assertEquals(calls.map((c) => c.body.page), [1, 2]);
});

Deno.test('loadRooms returns only student group rooms', async () => {
  const { fn } = fakeFetch({
    '/objects/find': [{
      results: [roomObj(1, 'Grupprum', ['Bokning lokaler normal (stud)']), roomObj(2, 'Hörsal', [])],
      totalPages: 1,
    }],
  });
  const rooms = await loadRooms(cfg, 'tok', fn);
  assertEquals(rooms.map((r) => [r.id, r.bookingUrl]), [['1', 'https://te/book']]);
});

Deno.test('loadOpenAreas returns only first-come rooms, and none when unconfigured', async () => {
  const { fn, calls } = fakeFetch({
    '/objects/find': [{
      results: [
        roomObj(1, 'Grupprum', ['Bokning lokaler normal (stud)']),
        roomObj(2, 'Grupprum först till kvarn', []),
      ],
      totalPages: 1,
    }],
  });
  assertEquals((await loadOpenAreas(cfg, 'tok', fn)).map((r) => [r.id, r.bookingUrl]), [['2', undefined]]);

  const none = configFromEnv((k) => (k === 'TIMEEDIT_OPEN_AREA_KINDS' ? '' : env[k]));
  const before = calls.length;
  assertEquals(await loadOpenAreas(none, 'tok', fn), []);
  assertEquals(calls.length, before); // no TimeEdit call at all
});

Deno.test('loadReservations searches the group rooms by their own type and matches by id', async () => {
  const { fn, calls } = fakeFetch({
    '/objects/find': [{
      results: [
        roomObj(1, 'Grupprum', ['Bokning lokaler normal (stud)']),
        roomObj(2, 'Grupprum', ['Bokning lokaler normal (stud)']),
        roomObj(3, 'Hörsal', []),
      ],
      totalPages: 1,
    }],
    '/reservations/find': [
      {
        results: [
          {
            begin: 1789552800, // 2026-09-16T10:00:00Z
            end: 1789556400,
            objects: [
              { objectId: 1, typeId: 14 }, // carries the subtype, not 4
              { objectId: 99, typeId: 3 }, // a teacher, not a room
            ],
          },
        ],
        totalPages: 1,
      },
    ],
  });
  const from = new Date('2026-09-16T08:00:00Z');
  const to = new Date('2026-09-16T21:59:59Z');
  const res = await loadReservations(cfg, 'tok', from, to, fn);

  assertEquals(res, [
    { roomId: '1', start: '2026-09-16T10:00:00.000Z', end: '2026-09-16T11:00:00.000Z' },
  ]);
  const search = calls.find((c) => c.path === '/reservations/find')!.body;
  assertEquals(search.date, { startDate: 1789545600, endDate: 1789595999 });
  assertEquals(search.searchObjects, [
    { objectId: 1, typeId: 14 },
    { objectId: 2, typeId: 14 },
  ]);
});

Deno.test('TimeEdit errors never echo the key', async () => {
  const { fn } = fakeFetch({});
  const err = await assertRejects(() => findAll(cfg, 'tok', '/objects/find', {}, fn));
  assertEquals((err as Error).message, 'TimeEdit /v1/objects/find failed: 500');
});

const post = (body: unknown) =>
  handle(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }));

Deno.test('handler rejects bad input before calling TimeEdit', async () => {
  assertEquals((await post({ action: 'drop tables' })).status, 400);
  assertEquals((await post({ action: 'reservations', from: 'x', to: 'y' })).status, 400);
  assertEquals(
    (await post({ action: 'reservations', from: '2026-09-01T00:00:00Z', to: '2026-10-01T00:00:00Z' })).status,
    400,
  );
  assertEquals((await handle(new Request('http://x'))).status, 405);
  assertEquals((await post({ action: 'courses' })).status, 400);
  assertEquals((await post({ action: 'courses', group: 'cid jakobah' })).status, 400);
  assertEquals((await post({ action: 'buildings' })).status, 400);
  assertEquals((await post({ action: 'lastClass', group: 'TKDAT-2' })).status, 400); // no window
  assertEquals(
    (await post({ action: 'lastClass', from: '2026-12-14T00:00:00Z', to: '2026-12-21T00:00:00Z' })).status,
    400, // no group
  );
});

Deno.test('loadCourses: current courses of the group, no GU or finished instances, no staff', async () => {
  const course = (id: number, code: string, name: string, start = '', end = '') => ({
    id,
    fields: [
      { fieldId: 28, values: [code] },
      { fieldId: 16, values: [name] },
      { fieldId: 29, values: [start] },
      { fieldId: 30, values: [end] },
    ],
  });
  const bodies: any[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace('/v1', '');
    const body = JSON.parse(init.body as string);
    bodies.push({ path, body });
    const results =
      path === '/reservations/find'
        ? [{ begin: 0, end: 0, objects: [
            { objectId: 501, typeId: 10 }, { objectId: 502, typeId: 10 },
            { objectId: 503, typeId: 10 }, { objectId: 504, typeId: 10 },
            { objectId: 77, typeId: 3 }, // staff: must not be looked up
          ] }]
        : body.typeId === 8
        ? [{ id: 935, fields: [{ fieldId: 34, values: ['TKDAT-2'] }] },
           { id: 957, fields: [{ fieldId: 34, values: ['TKDAT-1'] }] }]
        : [
            course(501, 'TIF085', 'Fysik för ingenjörer', '2026-11-02', '2027-01-17'),
            course(502, 'DAT038', 'Datastrukturer och algoritmer', '2026-11-02', '2027-01-17'),
            course(503, 'DIT183GU-1', 'Datastrukturer och algoritmer'), // GU, no dates
            course(504, 'DAT395', 'Grundläggande programutveckling', '2026-08-31', '2026-11-01'),
          ];
    return new Response(JSON.stringify({ results, totalPages: 1 }));
  }) as typeof fetch;

  const courses = await loadCourses(cfg, 'tok', 'TKDAT-2', new Date('2026-12-15T12:00:00Z'), fn);
  assertEquals(courses, [
    { code: 'DAT038', name: 'Datastrukturer och algoritmer' },
    { code: 'TIF085', name: 'Fysik för ingenjörer' },
  ]);
  assertEquals(bodies[1].body.searchObjects, [{ objectId: 935, typeId: 8 }]);
  assertEquals(bodies[2].body.ids, [501, 502, 503, 504]); // not 77
  assertEquals(await loadCourses(cfg, 'tok', 'NOPE-9', new Date(), fn), []);
});

Deno.test('loadGroupBuildings ranks the group\'s buildings by bookings', async () => {
  const room = (id: number, building: string) => ({ id, fields: [{ fieldId: 38, values: [building] }] });
  const bodies: any[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace('/v1', '');
    const body = JSON.parse(init.body as string);
    bodies.push({ path, body });
    const results =
      path === '/reservations/find'
        ? [
            { begin: 0, end: 0, objects: [{ objectId: 1, typeId: 4 }, { objectId: 77, typeId: 3 }] },
            { begin: 0, end: 0, objects: [{ objectId: 2, typeId: 4 }] },
            { begin: 0, end: 0, objects: [{ objectId: 3, typeId: 4 }] },
          ]
        : body.typeId === 8
        ? [{ id: 935, fields: [{ fieldId: 34, values: ['TKDAT-2'] }] }]
        : [room(1, 'EDIT-huset'), room(2, 'Fysik-Huset'), room(3, 'Fysik-Huset')];
    return new Response(JSON.stringify({ results, totalPages: 1 }));
  }) as typeof fetch;

  assertEquals(await loadGroupBuildings(cfg, 'tok', 'TKDAT-2', new Date(), fn), ['Fysik-Huset', 'EDIT-huset']);
  assertEquals(bodies[2].body, { typeId: 4, ids: [1, 2, 3], page: 1, limit: 1000 }); // no staff id
});

Deno.test('loadLastClassEnd returns the latest booking end inside the window, or null', async () => {
  const sec = (iso: string) => Date.parse(iso) / 1000;
  const fn = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace('/v1', '');
    const body = JSON.parse(init.body as string);
    const results =
      path === '/reservations/find'
        ? [
            { begin: sec('2026-12-17T08:00:00Z'), end: sec('2026-12-17T10:00:00Z'), objects: [] },
            { begin: sec('2026-12-18T11:00:00Z'), end: sec('2026-12-18T13:00:00Z'), objects: [] },
            // overlaps the window end: not "this week's" last class
            { begin: sec('2026-12-20T22:00:00Z'), end: sec('2026-12-21T01:00:00Z'), objects: [] },
          ].filter((r) => r.end > body.date.startDate && r.begin < body.date.endDate)
        : body.typeId === 8
        ? [{ id: 935, fields: [{ fieldId: 34, values: ['TKDAT-2'] }] }]
        : [];
    return new Response(JSON.stringify({ results, totalPages: 1 }));
  }) as typeof fetch;
  const from = new Date('2026-12-14T00:00:00Z');
  const to = new Date('2026-12-21T00:00:00Z');

  assertEquals(await loadLastClassEnd(cfg, 'tok', 'TKDAT-2', from, to, fn), '2026-12-18T13:00:00.000Z');
  assertEquals(await loadLastClassEnd(cfg, 'tok', 'NOPE-1', from, to, fn), undefined);
  // the window's only booking overlaps its end -> no class this week
  assertEquals(
    await loadLastClassEnd(cfg, 'tok', 'TKDAT-2', new Date('2026-12-20T00:00:00Z'), to, fn),
    null,
  );
});

Deno.test('cachingFetch reuses tokens and objects until they expire, never errors', async () => {
  let t = 0;
  const calls: string[] = [];
  let fail = false;
  const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp }))}.s`;
  const f = cachingFetch(((input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    calls.push(path);
    if (fail) return Promise.resolve(new Response('no', { status: 500 }));
    const body = path.endsWith('/authenticate') ? { token: jwt(24 * 3600) } : { results: [] };
    return Promise.resolve(new Response(JSON.stringify(body)));
  }) as typeof fetch, () => t);
  const call = (path: string, body = '{}') => f(`https://te/v1${path}`, { method: 'POST', body });

  await call('/organizations/o/api-keys/authenticate');
  await call('/organizations/o/api-keys/authenticate');
  await call('/objects/find');
  await call('/objects/find');
  await call('/objects/find', '{"page":2}'); // other body, other entry
  await call('/reservations/find');
  t = 2 * 60 * 1000; // bookings expire after a minute, objects don't
  await call('/reservations/find');
  await call('/objects/find');
  assertEquals(calls.length, 5);

  t = 24 * 3600 * 1000; // token expired (exp minus margin)
  fail = true;
  assertEquals((await call('/organizations/o/api-keys/authenticate')).status, 500);
  assertEquals((await call('/organizations/o/api-keys/authenticate')).status, 500); // error not cached
  assertEquals(calls.length, 7);
});
