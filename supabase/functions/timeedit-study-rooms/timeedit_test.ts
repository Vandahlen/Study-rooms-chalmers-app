// deno test supabase/functions/timeedit-study-rooms
// (named *_test.ts so jest's *.test.ts pattern leaves it to Deno)
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { configFromEnv, findAll, loadReservations, mapRoom } from './timeedit.ts';
import { handle } from './index.ts';

const env: Record<string, string> = {
  TIMEEDIT_ORG_ID: 'org1',
  TIMEEDIT_API_KEY: 'secret-key',
  TIMEEDIT_ROOM_TYPE_ID: '7',
  TIMEEDIT_FIELD_NAME: '10',
  TIMEEDIT_FIELD_BUILDING: '11',
  TIMEEDIT_FIELD_CAPACITY: '12',
  TIMEEDIT_FIELD_WHITEBOARD: '13',
};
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

Deno.test('mapRoom reads custom fields by id', () => {
  const room = mapRoom(
    {
      id: 42,
      fields: [
        { fieldId: 10, values: ['EG-3213'] },
        { fieldId: 11, values: ['EDIT-huset'] },
        { fieldId: 12, values: ['6'] },
        { fieldId: 13, values: ['true'] },
      ],
    },
    cfg.fields,
  );
  assertEquals(room, { id: '42', name: 'EG-3213', building: 'EDIT-huset', capacity: 6, hasWhiteboard: true });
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

Deno.test('loadReservations searches room objects and keeps only room entries', async () => {
  const { fn, calls } = fakeFetch({
    '/objects/find': [{ results: [{ id: 1 }, { id: 2 }], totalPages: 1 }],
    '/reservations/find': [
      {
        results: [
          {
            begin: 1789552800, // 2026-09-16T10:00:00Z
            end: 1789556400,
            objects: [
              { objectId: 1, typeId: 7 },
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
    { objectId: 1, typeId: 7 },
    { objectId: 2, typeId: 7 },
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
});
