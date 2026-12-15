# Study rooms: backend contract

What a backend must provide so this module shows live free group rooms.
The bundled Supabase function (`supabase/functions/timeedit-study-rooms`)
is one implementation; any backend can replace it.

There are two ways to plug in:

- **Option A: implement this HTTP endpoint** and pass its URL and
  headers to `createHttpTimeEditLoaders`. The module then works out which
  rooms are free and until when.
- **Option B: implement `IStudyRoomRepository` in the host**
  (`getRooms(): Promise<StudyRoom[]>`, see `types/studyRoom.ts`) and skip
  this endpoint.

## Endpoint (option A)

`POST <url>` with `Content-Type: application/json`. Any auth headers
the backend needs are passed through unchanged.

### Request: `{ "action": "rooms" }`

Response `200`: every bookable group room.

```json
[
  {
    "id": "123",
    "name": "EG-3213",
    "building": "EDIT-huset",
    "capacity": 6,
    "hasWhiteboard": true,
    "bookingUrl": "https://...",
    "otherHalfId": "124"
  }
]
```

`bookingUrl` and `otherHalfId` are optional. `otherHalfId` is set only
for shared rooms that are split into two bookable halves.

### Request: `{ "action": "reservations", "from": ISO, "to": ISO }`

Response `200`: every booking or lecture overlapping `[from, to]` in those
rooms. If one booking occupies several rooms, it appears once per room.

```json
[
  { "roomId": "123", "start": "2026-09-16T10:00:00.000Z", "end": "2026-09-16T12:00:00.000Z" }
]
```

The app asks for "now until local midnight". The bundled function
rejects windows longer than 7 days.

### Request: `{ "action": "openAreas" }`

Response `200`: open, first-come study rooms that aren't booked, in the
same shape as `rooms` (without `bookingUrl`/`otherHalfId`). The app lists
them as directory info, with no availability. Optional: a backend
without such rooms returns `[]`.

### Request: `{ "action": "courses", "group": "TKDAT-2" }`

Not used by study rooms: the agila module's course lookup shares this
function (one TimeEdit key, one deploy). See agila's
docs/backend-contract.md. Response `200`: `[{ "code", "name" }]`, the
courses of that programme year running today; `[]` for an unknown group.
Optional: disabled when `TIMEEDIT_COURSE_TYPE_ID` is unset.

### Request: `{ "action": "buildings", "group": "TKDAT-2" }`

Optional (`getProgrammeBuildings`). Response `200`: building names, most
used first, where the programme group is taught in the next 4 weeks.
Names must match the rooms' `building`. `[]` for an unknown group. The
app lists rooms in the first 3 buildings first.

### Request: `{ "action": "lastClass", "group": "TKDAT-2", "from": ISO, "to": ISO }`

For agila's evaluation timing (see agila's docs/backend-contract.md).
Response `200 { "end": ISO | null }`: end of the group's last booking
that ends inside the window (at most 7 days + 1 hour), `null` without
classes. `404` for an unknown group.

### Errors

Any non-2xx status. The app shows its own error state with a retry and
never displays the body.

## Rules the backend must enforce

- **Secrets stay server-side.** The TimeEdit API key (or whatever the
  source of room data is) never reaches the app.
- **Read-only.** The endpoint only reads, and it returns no personal
  data: no booker names, no course or student details.
- **Rate limiting.** TimeEdit allows 20 requests/second per organization
  across all its API keys, so a backend serving many students should
  cache room lists and reservations briefly instead of calling TimeEdit
  per app open.
