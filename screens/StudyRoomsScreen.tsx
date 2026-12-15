/**
 * screens/StudyRoomsScreen.tsx
 *
 * Top-level "Lediga grupprum" screen: owns tab/filter state via
 * useStudyRooms and renders the bookable-rooms / open-areas list.
 */
import React from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { ChalmersText, ChalmersButton, spacing, useTheme } from 'kar-ui-kit';
import { useI18n } from '../i18n/I18nContext';
import { useStudyRooms } from '../hooks/useStudyRooms';
import { IStudyRoomRepository, ProgrammeGroup, StudyRoom } from '../types/studyRoom';
import RoomCard from '../components/RoomCard';
import TabSwitcher from '../components/TabSwitcher';
import FilterBar from '../components/FilterBar';

export interface StudyRoomsScreenProps {
  /**
   * Must be a stable reference across renders (e.g. created once via
   * `useMemo`, module scope, or a ref) - not recreated inline on every
   * render (`repository={createMockStudyRoomRepository()}`), or the
   * fetch effect in `useStudyRooms` will re-trigger on every render.
   */
  repository: IStudyRoomRepository;
  /**
   * The student's programme year (code, not name). Rooms in the
   * buildings it is taught in are listed first. Omit to skip.
   */
  programme?: ProgrammeGroup | null;
}

const StudyRoomsScreen: React.FC<StudyRoomsScreenProps> = ({ repository, programme }) => {
  const theme = useTheme();
  const { t } = useI18n();
  const {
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
    reload,
  } = useStudyRooms({ repository, programme });

  return (
    <View style={styles.container}>
      <ChalmersText variant="heading1" style={styles.title}>
        {t.studyRoomsTitle}
      </ChalmersText>

      <TabSwitcher tab={tab} onChange={setTab} />

      <FilterBar
        search={filters.search}
        onSearchChange={setSearch}
        minCapacity={filters.minCapacity}
        onMinCapacityChange={setMinCapacity}
        whiteboardOnly={filters.whiteboardOnly}
        onWhiteboardOnlyChange={setWhiteboardOnly}
        sortOrder={sortOrder}
        onSortOrderChange={setSortOrder}
        showSort={tab === 'bookable'}
      />

      {loadState === 'loading' && (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.subText} />
        </View>
      )}

      {loadState === 'error' && (
        <View style={styles.centered}>
          <ChalmersText color={theme.subText}>{t.studyRoomsLoadError}</ChalmersText>
          <ChalmersButton label={t.studyRoomsTryAgain} onPress={reload} variant="secondary" />
        </View>
      )}

      {loadState === 'ready' && visibleRooms.length === 0 && (
        <View style={styles.centered}>
          <ChalmersText color={theme.subText}>{t.studyRoomsEmpty}</ChalmersText>
        </View>
      )}

      <FlatList
        data={visibleRooms}
        keyExtractor={(room: StudyRoom) => room.id}
        renderItem={({ item }) => (
          <RoomCard room={item} nearProgramme={nearProgramme.has(item.building)} />
        )}
        contentContainerStyle={styles.list}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.md,
  },
  title: {
    marginBottom: spacing.md,
  },
  centered: {
    alignItems: 'center',
    paddingVertical: spacing.lg,
    gap: spacing.sm,
  },
  list: {
    paddingBottom: spacing.lg,
  },
});

export default StudyRoomsScreen;
