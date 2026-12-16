// study-rooms/i18n/translations.ts
/**
 * i18n/translations.ts
 *
 * Every user-facing string in the study-rooms module, in English and
 * Swedish.
 */

export type Language = 'en' | 'sv';

export interface Translation {
  studyRoomsTitle: string;
  studyRoomsTabBookable: string;
  studyRoomsTabOpen: string;
  studyRoomsSearchPlaceholder: string;
  studyRoomsCapacityAny: string;
  studyRoomsCapacityAtLeast: (capacity: number) => string;
  studyRoomsCapacityLabel: (capacity: number) => string;
  studyRoomsWhiteboardBadge: string;
  studyRoomsNearProgramme: string;
  studyRoomsFreeUntil: (time: string) => string;
  studyRoomsFreeRestOfDay: string;
  studyRoomsOtherHalfFree: string;
  studyRoomsOtherHalfTaken: string;
  studyRoomsBookButton: string;
  studyRoomsBookAccessibilityLabel: (room: string) => string;
  studyRoomsLoadError: string;
  studyRoomsTryAgain: string;
  studyRoomsEmpty: string;
  studyRoomsSortLongest: string;
  studyRoomsSortSoonest: string;
}

export const translations: Record<Language, Translation> = {
  en: {
    studyRoomsTitle: 'Free study rooms',
    studyRoomsTabBookable: 'Group rooms',
    studyRoomsTabOpen: 'Open areas',
    studyRoomsSearchPlaceholder: 'Search by building or room',
    studyRoomsCapacityAny: 'Any size',
    studyRoomsCapacityAtLeast: (capacity) => `${capacity}+`,
    studyRoomsCapacityLabel: (capacity) => `Fits ${capacity}`,
    studyRoomsWhiteboardBadge: 'Whiteboard',
    studyRoomsNearProgramme: 'Near your programme',
    studyRoomsFreeUntil: (time) => `Free until ${time}`,
    studyRoomsFreeRestOfDay: 'Free for the rest of the day',
    studyRoomsOtherHalfFree: 'Shared room · other half free',
    studyRoomsOtherHalfTaken: 'Shared room · other half taken',
    studyRoomsBookButton: 'Book this room ->',
    studyRoomsBookAccessibilityLabel: (room) => `Book ${room} in TimeEdit`,
    studyRoomsLoadError: "Couldn't load study rooms.",
    studyRoomsTryAgain: 'Try again',
    studyRoomsEmpty: 'No rooms match your filters right now.',
    studyRoomsSortLongest: 'Longest available',
    studyRoomsSortSoonest: 'Soonest to fill up',
  },
  sv: {
    studyRoomsTitle: 'Lediga grupprum',
    studyRoomsTabBookable: 'Grupprum',
    studyRoomsTabOpen: 'Öppna ytor',
    studyRoomsSearchPlaceholder: 'Sök på byggnad eller rum',
    studyRoomsCapacityAny: 'Valfri storlek',
    studyRoomsCapacityAtLeast: (capacity) => `${capacity}+`,
    studyRoomsCapacityLabel: (capacity) => `Plats för ${capacity}`,
    studyRoomsWhiteboardBadge: 'Whiteboard',
    studyRoomsNearProgramme: 'Nära ditt program',
    studyRoomsFreeUntil: (time) => `Ledigt fram till ${time}`,
    studyRoomsFreeRestOfDay: 'Ledigt resten av dagen',
    studyRoomsOtherHalfFree: 'Delat grupprum · andra halvan ledig',
    studyRoomsOtherHalfTaken: 'Delat grupprum · andra halvan upptagen',
    studyRoomsBookButton: 'Boka rummet ->',
    studyRoomsBookAccessibilityLabel: (room) => `Boka ${room} i TimeEdit`,
    studyRoomsLoadError: 'Kunde inte hämta lediga grupprum.',
    studyRoomsTryAgain: 'Försök igen',
    studyRoomsEmpty: 'Inga rum matchar dina filter just nu.',
    studyRoomsSortLongest: 'Längst tillgänglighet',
    studyRoomsSortSoonest: 'Snarast ledigt',
  },
};
