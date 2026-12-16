<!-- study-rooms/README.md -->
# Free Study Rooms Module

> **Embedding in Kårappen:** see `docs/INTEGRATION.md` in agila-chalmers-app, one page for all three modules.

Standalone React Native (TypeScript) package for Chalmers Studentkår
that lists bookable group rooms and first-come-first-served open study
areas, live from Chalmers' TimeEdit through a Supabase edge function. A
host app integrates it by rendering `StudyRoomsScreen` with a repository.
The same edge function also serves the weekly evaluation's courses and
timing (agila-chalmers-app).

## Folder structure

```
study-rooms/
├── package.json / tsconfig.json / babel.config.js / jest.config.js
├── i18n/
│   ├── translations.ts                # this module's own EN/SV copy only
│   └── I18nContext.tsx
├── components/
│   ├── TabSwitcher.tsx                # Group rooms / Open areas toggle
│   ├── FilterBar.tsx                  # search + building/size/whiteboard filters
│   └── RoomCard.tsx                   # one room row, full info, no "click in"
├── types/
│   └── studyRoom.ts                   # StudyRoom, IStudyRoomRepository
├── services/
│   ├── roomFilters.ts                 # pure filter/sort logic
│   ├── TimeEditStudyRoomRepository.ts # live rooms over the edge function (default)
│   ├── MockStudyRoomRepository.ts     # reads fixtures/rooms.json (tests, offline dev)
│   └── fixtures/
│       └── rooms.json                 # editable mock room list
├── hooks/
│   └── useStudyRooms.ts               # fetch + tab + filter state
├── screens/
│   └── StudyRoomsScreen.tsx           # top-level screen
├── example/
│   └── ExampleUsage.tsx               # host wiring: live TimeEdit, mock without .env
├── supabase/functions/timeedit-study-rooms/
│   ├── index.ts                       # the edge function: actions, caching
│   └── timeedit.ts                    # TimeEdit API calls and mapping (Deno tests beside it)
└── docs/
    └── backend-contract.md            # what another backend must provide
```

## Why this is a separate folder from `agila`

It type-checks and tests independently; Kårappen, not `agila`, is the
host that embeds it. Chalmers-branded UI primitives (`ChalmersText`,
`ChalmersButton`, theme tokens) are **not** copied in here - every
component imports them directly from the shared `kar-ui-kit` package
(`file:../kar-ui-kit`), the same one `agila` uses. `i18n/translations.ts`
still stays local, since it only carries this module's own `studyRooms*`
keys, not `agila`'s unrelated evaluation copy.

## Repository pattern (the TimeEdit seam)

Every component and hook depends only on `IStudyRoomRepository`, so the
data source is swapped without touching them:

```ts
interface IStudyRoomRepository {
  getRooms(): Promise<StudyRoom[]>;
}
```

Live data (what `example/ExampleUsage.tsx` uses when `.env` has the
Supabase settings):

```ts
createTimeEditStudyRoomRepository(
  createHttpTimeEditLoaders({
    url: `${SUPABASE_URL}/functions/v1/timeedit-study-rooms`,
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
  }),
)
```

A host with another backend points `url`/`headers` at its own endpoint
implementing [docs/backend-contract.md](docs/backend-contract.md), or
implements `IStudyRoomRepository` directly.

## TimeEdit (Supabase edge function)

The app never holds the TimeEdit API key. It calls the
`timeedit-study-rooms` edge function (`supabase/functions/`), which keeps
the key as a Supabase secret, talks to the
[TimeEdit API](https://developer.timeedit.com/reference/introduction)
and returns only mapped rooms/reservations.

Setup, once:

1. `cp supabase/functions/.env.example supabase/functions/.env` and fill
   in `TIMEEDIT_API_KEY`. Chalmers' organization id and field ids are
   already in the example. The file is gitignored.
2. Optional, to re-check the ids or set up another site:
   ```bash
   deno run --allow-net --allow-env --env-file=supabase/functions/.env supabase/functions/timeedit-study-rooms/discover.ts
   ```
   It lists the object types; set `TIMEEDIT_ROOM_TYPE_ID` and run again
   to list that type's fields.
3. Deploy to the shared Supabase project:
   ```bash
   npx supabase secrets set --env-file supabase/functions/.env --project-ref <ref>
   npx supabase functions deploy timeedit-study-rooms --project-ref <ref>
   ```

Tests: `cd supabase/functions/timeedit-study-rooms && deno test --allow-env`.

To hand-edit the mock room list (buildings, sizes, whiteboards, shared
status), just edit `services/fixtures/rooms.json` - no code changes
needed.

## Running

```bash
npm install
npm test        # jest
npm run typecheck  # tsc --noEmit
```

## Known gaps / extension points

- **Program-based building sort** - pass `programme={{ programme:
  'TKDAT', year: 2 }}` (the code, not the name) and rooms in the 3
  buildings that programme year is taught in most (from TimeEdit, next 4
  weeks) come first. Not "near my next lecture"; electives aren't counted.
- **TimeEdit** - verified against Chalmers' production API (the key
  doesn't work on the test environment). Lists the 134 group rooms on
  student booking pages, and the 110 "Grupprum först till kvarn" rooms
  in the "Open areas" tab. TimeEdit has no per-room booking link, so
  every group room's "Book" button opens the student booking page
  (`TIMEEDIT_BOOKING_URL`). Not mapped yet: shared-room halves (only 13
  room halves exist).
- **No live occupancy for open areas** - first-come rooms aren't booked
  (TimeEdit had 10 bookings on 4 of the 110 in a sampled week), so the
  "Open areas" tab is directory info (building/size/whiteboard) only.
- **Mock data** - `createMockStudyRoomRepository()` and
  `services/fixtures/rooms.json` remain for tests and for running
  without Supabase settings; the app uses TimeEdit otherwise.
- **Dedicated building filter chip** - there's no separate filter
  chip for building name; free-text search covers building/room name
  lookup instead. Could be added later if wanted.
- **No auth/session identity** - `IStudyRoomRepository` assumes an
  already-configured client, same as `weekly-evaluation`. A real
  TimeEdit integration requiring per-user identity would add that as
  a new parameter to the repository factory, not something this
  interface currently provides.
