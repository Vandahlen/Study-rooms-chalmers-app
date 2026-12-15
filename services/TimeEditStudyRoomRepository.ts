/**
 * services/TimeEditStudyRoomRepository.ts
 *
 * TimeEdit-backed IStudyRoomRepository, prepared ahead of API access.
 *
 * Split in two so only the TimeEdit-specific part is left to write:
 * - `loadRooms` / `loadReservations` (injected): fetch the plain shapes
 *   below. `createHttpTimeEditLoaders` gets them from any backend that
 *   implements docs/backend-contract.md (e.g. the bundled Supabase
 *   `timeedit-study-rooms` edge function).
 * - `buildAvailableRooms` (done, tested): turns rooms + reservations
 *   into the StudyRoom list the screen renders.
 */
import { IStudyRoomRepository, StudyRoom, ProgrammeGroup } from '../types/studyRoom';

/** A bookable room as TimeEdit describes it, minus live availability. */
export interface TimeEditRoom {
  id: string;
  name: string;
  building: string;
  capacity: number;
  hasWhiteboard: boolean;
  bookingUrl?: string;
  /** For shared rooms split into two bookable halves: the other half's id. */
  otherHalfId?: string;
}

/** One booking/lecture occupying a room. ISO 8601 timestamps. */
export interface TimeEditReservation {
  roomId: string;
  start: string;
  end: string;
}

export interface TimeEditLoaders {
  loadRooms(): Promise<TimeEditRoom[]>;
  /** Reservations overlapping [from, to]. */
  loadReservations(from: Date, to: Date): Promise<TimeEditReservation[]>;
  /**
   * Open/first-come rooms. Not booked, so listed as directory info
   * (`bookable: false`, no `freeUntil`). Optional: without it the
   * "open areas" tab is empty.
   */
  loadOpenAreas?(): Promise<TimeEditRoom[]>;
  /** Buildings of a programme group code ("TKDAT-2"), most used first. */
  loadGroupBuildings?(group: string): Promise<string[]>;
  now?: () => Date;
}

// ponytail: availability window ends at local midnight; switch to the
// rooms' real closing hours if TimeEdit exposes them.
function endOfDay(now: Date): Date {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return end;
}

/**
 * Rooms free right now, each with `freeUntil` = start of its next
 * reservation (or the window end). Rooms occupied right now are left
 * out - the screen lists free rooms only.
 */
export function buildAvailableRooms(
  rooms: TimeEditRoom[],
  reservations: TimeEditReservation[],
  now: Date,
  windowEnd: Date,
): StudyRoom[] {
  const nowMs = now.getTime();

  const isOccupied = (roomId: string) =>
    reservations.some(
      (r) =>
        r.roomId === roomId &&
        new Date(r.start).getTime() <= nowMs &&
        new Date(r.end).getTime() > nowMs,
    );

  const nextStart = (roomId: string): number => {
    let next = windowEnd.getTime();
    for (const r of reservations) {
      const start = new Date(r.start).getTime();
      if (r.roomId === roomId && start > nowMs && start < next) next = start;
    }
    return next;
  };

  return rooms
    .filter((room) => !isOccupied(room.id))
    .map((room) => ({
      id: room.id,
      name: room.name,
      building: room.building,
      capacity: room.capacity,
      hasWhiteboard: room.hasWhiteboard,
      isShared: room.otherHalfId !== undefined,
      ...(room.otherHalfId !== undefined && {
        otherHalfFree: !isOccupied(room.otherHalfId),
      }),
      bookable: true,
      freeUntil: new Date(nextStart(room.id)).toISOString(),
      bookingUrl: room.bookingUrl,
    }));
}

export class TimeEditStudyRoomRepository implements IStudyRoomRepository {
  constructor(private readonly loaders: TimeEditLoaders) {}

  async getProgrammeBuildings({ programme, year }: ProgrammeGroup): Promise<string[]> {
    return this.loaders.loadGroupBuildings?.(`${programme}-${year}`) ?? [];
  }

  async getRooms(): Promise<StudyRoom[]> {
    const now = (this.loaders.now ?? (() => new Date()))();
    const windowEnd = endOfDay(now);
    const [rooms, reservations, openAreas] = await Promise.all([
      this.loaders.loadRooms(),
      this.loaders.loadReservations(now, windowEnd),
      this.loaders.loadOpenAreas?.() ?? [],
    ]);
    return [
      ...buildAvailableRooms(rooms, reservations, now, windowEnd),
      ...openAreas.map(
        (room): StudyRoom => ({
          id: room.id,
          name: room.name,
          building: room.building,
          capacity: room.capacity,
          hasWhiteboard: room.hasWhiteboard,
          isShared: false,
          bookable: false,
          freeUntil: null,
        }),
      ),
    ];
  }
}

export function createTimeEditStudyRoomRepository(
  loaders: TimeEditLoaders,
): IStudyRoomRepository {
  return new TimeEditStudyRoomRepository(loaders);
}

/**
 * Loaders that POST to any backend endpoint speaking the study rooms
 * contract (docs/backend-contract.md): `{ action: 'rooms' }`,
 * `{ action: 'reservations', from, to }`, `{ action: 'openAreas' }` and
 * `{ action: 'buildings', group }`. The TimeEdit key stays on that
 * backend. With the bundled Supabase edge function:
 *
 *   createHttpTimeEditLoaders({
 *     url: `${SUPABASE_URL}/functions/v1/timeedit-study-rooms`,
 *     headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
 *   })
 */
export function createHttpTimeEditLoaders(opts: {
  url: string;
  headers?: Record<string, string>;
}): TimeEditLoaders {
  const call = async <T>(body: object): Promise<T> => {
    const res = await fetch(opts.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...opts.headers },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Study rooms backend failed: ${res.status}`);
    return res.json();
  };
  return {
    loadRooms: () => call<TimeEditRoom[]>({ action: 'rooms' }),
    loadReservations: (from, to) =>
      call<TimeEditReservation[]>({
        action: 'reservations',
        from: from.toISOString(),
        to: to.toISOString(),
      }),
    loadOpenAreas: () => call<TimeEditRoom[]>({ action: 'openAreas' }),
    loadGroupBuildings: (group) => call<string[]>({ action: 'buildings', group }),
  };
}
