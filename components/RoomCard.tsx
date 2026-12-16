// study-rooms/components/RoomCard.tsx
/**
 * components/RoomCard.tsx
 *
 * One row in the study rooms list: name, building, capacity,
 * whiteboard flag, shared-room badge, and (for bookable rooms) a
 * free-until time plus a "Book this room" link. Shows the full card
 * in the feed - per the spec, nothing here requires "clicking in"
 * for full info.
 */
import React from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { ChalmersText, colors, radii, spacing, useTheme } from 'kar-ui-kit';
import { useI18n } from '../i18n/I18nContext';
import { StudyRoom } from '../types/studyRoom';

export interface RoomCardProps {
  room: StudyRoom;
  /** In one of the buildings the student's programme is taught in most. */
  nearProgramme?: boolean;
}

/** 24-hour "HH:MM" in the device's time zone, as Swedish students expect,
 * whatever locale the phone is set to (toLocaleTimeString gave "11:59 PM"). */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The repository caps "free until" at 23:59:59 when nothing else is booked today. */
export function isEndOfDay(iso: string): boolean {
  const d = new Date(iso);
  return d.getHours() === 23 && d.getMinutes() === 59;
}

const RoomCard: React.FC<RoomCardProps> = ({ room, nearProgramme = false }) => {
  const theme = useTheme();
  const { t } = useI18n();

  const handleBookPress = () => {
    if (room.bookingUrl) {
      Linking.openURL(room.bookingUrl);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.card }]}>
      <ChalmersText variant="heading2">{room.name}</ChalmersText>
      <ChalmersText variant="paragraph2" color={theme.subText}>
        {room.building}
      </ChalmersText>

      <View style={styles.metaRow}>
        {room.capacity > 0 && (
          <ChalmersText variant="caption1" color={theme.subText}>
            {t.studyRoomsCapacityLabel(room.capacity)}
          </ChalmersText>
        )}
        {room.hasWhiteboard && (
          <ChalmersText variant="caption1" color={theme.subText}>
            {t.studyRoomsWhiteboardBadge}
          </ChalmersText>
        )}
        {room.freeUntil && (
          <ChalmersText variant="caption1" color={colors.gron}>
            {isEndOfDay(room.freeUntil)
              ? t.studyRoomsFreeRestOfDay
              : t.studyRoomsFreeUntil(formatTime(room.freeUntil))}
          </ChalmersText>
        )}
      </View>

      {nearProgramme && (
        <View style={[styles.badge, { backgroundColor: theme.badgeBg }]}>
          <ChalmersText variant="caption2" color={theme.primary}>
            {t.studyRoomsNearProgramme}
          </ChalmersText>
        </View>
      )}

      {room.isShared && (
        <View style={[styles.badge, { backgroundColor: theme.badgeBg }]}>
          <ChalmersText variant="caption2" color={theme.subText}>
            {room.otherHalfFree ? t.studyRoomsOtherHalfFree : t.studyRoomsOtherHalfTaken}
          </ChalmersText>
        </View>
      )}

      {room.bookable && room.bookingUrl && (
        <Pressable
          onPress={handleBookPress}
          accessibilityRole="link"
          accessibilityLabel={t.studyRoomsBookAccessibilityLabel(room.name)}
        >
          <ChalmersText variant="paragraph2" color={theme.primary}>
            {t.studyRoomsBookButton}
          </ChalmersText>
        </Pressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: radii.card,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    marginTop: spacing.xs,
  },
});

export default RoomCard;
