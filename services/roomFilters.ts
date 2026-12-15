/**
 * services/roomFilters.ts
 *
 * Pure filtering/sorting over a StudyRoom list, kept separate from
 * useStudyRooms so this logic is unit-testable without rendering
 * React.
 */
import { StudyRoom } from '../types/studyRoom';

export interface RoomFilters {
  search: string;
  minCapacity: number | null;
  whiteboardOnly: boolean;
}

export const DEFAULT_ROOM_FILTERS: RoomFilters = {
  search: '',
  minCapacity: null,
  whiteboardOnly: false,
};

export function filterRooms(rooms: StudyRoom[], filters: RoomFilters): StudyRoom[] {
  const search = filters.search.trim().toLowerCase();

  return rooms.filter((room) => {
    if (
      search &&
      !room.building.toLowerCase().includes(search) &&
      !room.name.toLowerCase().includes(search)
    ) {
      return false;
    }
    if (filters.minCapacity !== null && room.capacity < filters.minCapacity) {
      return false;
    }
    if (filters.whiteboardOnly && !room.hasWhiteboard) {
      return false;
    }
    return true;
  });
}

export function sortByLongestAvailable(rooms: StudyRoom[]): StudyRoom[] {
  return [...rooms].sort((a, b) => {
    if (a.freeUntil === null && b.freeUntil === null) return 0;
    if (a.freeUntil === null) return 1;
    if (b.freeUntil === null) return -1;
    return new Date(b.freeUntil).getTime() - new Date(a.freeUntil).getTime();
  });
}

export type SortOrder = 'longest' | 'soonest';

export function sortBySoonestToFillUp(rooms: StudyRoom[]): StudyRoom[] {
  return [...rooms].sort((a, b) => {
    if (a.freeUntil === null && b.freeUntil === null) return 0;
    if (a.freeUntil === null) return 1;
    if (b.freeUntil === null) return -1;
    return new Date(a.freeUntil).getTime() - new Date(b.freeUntil).getTime();
  });
}

export function sortRoomsBy(rooms: StudyRoom[], order: SortOrder): StudyRoom[] {
  return order === 'soonest' ? sortBySoonestToFillUp(rooms) : sortByLongestAvailable(rooms);
}

/** How many of the programme's most-used buildings count as "yours". */
export const PROGRAMME_BUILDINGS = 3;

/**
 * Rooms in the programme's top buildings first, keeping the incoming
 * order (e.g. availability) within each part. Stable sort.
 */
// ponytail: top-3 cut-off; weight by distance to the next lecture if
// students want "near my next class" instead of "near my programme".
export const topProgrammeBuildings = (buildings: string[]) =>
  new Set(buildings.slice(0, PROGRAMME_BUILDINGS));

export function programmeBuildingsFirst(rooms: StudyRoom[], buildings: string[]): StudyRoom[] {
  const top = topProgrammeBuildings(buildings);
  if (top.size === 0) return rooms;
  return [...rooms].sort((a, b) => Number(top.has(b.building)) - Number(top.has(a.building)));
}
