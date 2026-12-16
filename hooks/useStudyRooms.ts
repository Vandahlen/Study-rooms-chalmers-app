/**
 * hooks/useStudyRooms.ts
 *
 * All data-fetching, tab, and filter state for the study rooms
 * screen. StudyRoomsScreen only renders what this hook exposes - it
 * holds no business logic of its own.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { IStudyRoomRepository, ProgrammeGroup, StudyRoom } from '../types/studyRoom';
import {
  DEFAULT_ROOM_FILTERS,
  RoomFilters,
  SortOrder,
  filterRooms,
  programmeBuildingsFirst,
  sortRoomsBy,
  topProgrammeBuildings,
} from '../services/roomFilters';

export type LoadState = 'loading' | 'ready' | 'error';
export type RoomTab = 'bookable' | 'open';

export interface UseStudyRoomsArgs {
  /**
   * Must be a stable reference across renders (e.g. created once via
   * `useMemo`, module scope, or a ref) - not recreated inline on every
   * render (`repository={createMockStudyRoomRepository()}`). A new
   * identity each render recreates `load`, which re-runs the fetch
   * effect, which triggers a re-render, in an infinite loop.
   */
  repository: IStudyRoomRepository;
  /** When set, rooms in this programme year's buildings are listed first. */
  programme?: ProgrammeGroup | null;
}

export function useStudyRooms({ repository, programme }: UseStudyRoomsArgs) {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [rooms, setRooms] = useState<StudyRoom[]>([]);
  const [tab, setTab] = useState<RoomTab>('bookable');
  const [filters, setFilters] = useState<RoomFilters>(DEFAULT_ROOM_FILTERS);
  const [sortOrder, setSortOrder] = useState<SortOrder>('longest');
  const [programmeBuildings, setProgrammeBuildings] = useState<string[]>([]);
  const code = programme?.programme ?? null;
  const year = programme?.year ?? null;

  useEffect(() => {
    setProgrammeBuildings([]);
    if (!code || year === null || !repository.getProgrammeBuildings) return;
    let current = true;
    // A failed lookup just means no programme sort; the list still works.
    repository
      .getProgrammeBuildings({ programme: code, year })
      .then((b) => current && setProgrammeBuildings(b))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [repository, code, year]);

  const load = useCallback(async () => {
    setLoadState('loading');
    try {
      const fetched = await repository.getRooms();
      setRooms(fetched);
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, [repository]);

  useEffect(() => {
    load();
  }, [load]);

  // Availability goes stale while the app sits in the background: refetch
  // quietly on return, keeping the current list if that fails.
  useEffect(() => {
    let previous = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      if (/inactive|background/.test(String(previous)) && next === 'active') {
        repository.getRooms().then(setRooms, () => {});
      }
      previous = next;
    });
    return () => sub.remove();
  }, [repository]);

  const setSearch = useCallback((search: string) => {
    setFilters((prev) => ({ ...prev, search }));
  }, []);

  const setMinCapacity = useCallback((minCapacity: number | null) => {
    setFilters((prev) => ({ ...prev, minCapacity }));
  }, []);

  const setWhiteboardOnly = useCallback((whiteboardOnly: boolean) => {
    setFilters((prev) => ({ ...prev, whiteboardOnly }));
  }, []);

  const visibleRooms = useMemo(() => {
    const wantBookable = tab === 'bookable';
    const scoped = rooms.filter((room) => room.bookable === wantBookable);
    const filtered = filterRooms(scoped, filters);
    const sorted = wantBookable ? sortRoomsBy(filtered, sortOrder) : filtered;
    return programmeBuildingsFirst(sorted, programmeBuildings);
  }, [rooms, tab, filters, sortOrder, programmeBuildings]);

  /** Buildings whose rooms get the "near your programme" tag. */
  const nearProgramme = useMemo(() => topProgrammeBuildings(programmeBuildings), [programmeBuildings]);

  return {
    loadState,
    tab,
    setTab,
    filters,
    setSearch,
    setMinCapacity,
    setWhiteboardOnly,
    sortOrder,
    setSortOrder,
    visibleRooms,
    nearProgramme,
    reload: load,
  };
}
