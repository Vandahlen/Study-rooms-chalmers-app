/**
 * example/ExampleUsage.tsx
 *
 * Illustrative standalone wiring, not a required file. Shows how a
 * host app would render StudyRoomsScreen inside this package's own
 * Theme/I18n providers.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import StudyRoomsScreen from '../screens/StudyRoomsScreen';
import { createMockStudyRoomRepository } from '../services/MockStudyRoomRepository';
import {
  createHttpTimeEditLoaders,
  createTimeEditStudyRoomRepository,
} from '../services/TimeEditStudyRoomRepository';
import fixtureRooms from '../services/fixtures/rooms.json';
import { StudyRoom } from '../types/studyRoom';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@env';
import { ThemeProvider, ChalmersBackground } from 'kar-ui-kit';
import { I18nProvider } from '../i18n/I18nContext';

// Live TimeEdit rooms through the Supabase edge function when .env has the
// Supabase settings; the bundled mock rooms otherwise.
// ponytail: open/first-come areas still come from the fixture; TimeEdit's
// "Grupprum först till kvarn" rooms could replace them.
const repository =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createTimeEditStudyRoomRepository(
        createHttpTimeEditLoaders({
          url: `${SUPABASE_URL}/functions/v1/timeedit-study-rooms`,
          headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
          openAreas: (fixtureRooms as StudyRoom[]).filter((r) => !r.bookable),
        }),
      )
    : createMockStudyRoomRepository();

// Section drives the accent colour. `extra` is inferred from the karapp's
// own 'Det lilla extra' tab, not measured - the host should pass its own
// section when it embeds this module.
function StudyRoomsExample(): React.JSX.Element {
  return (
    <SafeAreaProvider>
    <ThemeProvider section="extra">
      <ChalmersBackground>
      <I18nProvider>
        <SafeAreaView style={styles.safeArea}>
          <StudyRoomsScreen repository={repository} />
        </SafeAreaView>
      </I18nProvider>
      </ChalmersBackground>
    </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
});

export default StudyRoomsExample;
