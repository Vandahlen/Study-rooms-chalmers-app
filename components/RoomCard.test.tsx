import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Linking } from 'react-native';
import { ThemeProvider } from 'kar-ui-kit';
import RoomCard, { formatTime, isEndOfDay } from './RoomCard';
import { I18nProvider } from '../i18n/I18nContext';
import { StudyRoom } from '../types/studyRoom';

const room: StudyRoom = {
  id: '1', name: 'Jupiter147', building: 'Jupiter', capacity: 0, hasWhiteboard: true,
  isShared: false, bookable: true, freeUntil: '2026-12-15T22:59:59.999Z',
};

test('formatTime is 24-hour HH:MM regardless of device locale', () => {
  const d = new Date(2026, 11, 15, 23, 5); // local 23:05
  expect(formatTime(d.toISOString())).toBe('23:05');
  expect(formatTime(new Date(2026, 11, 15, 9, 0).toISOString())).toBe('09:00');
});

test('unknown capacity (0 from TimeEdit) is hidden instead of "Plats för 0"', () => {
  let r!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    r = ReactTestRenderer.create(
      <ThemeProvider section="extra">
        <I18nProvider>
          <RoomCard room={room} />
        </I18nProvider>
      </ThemeProvider>,
    );
  });
  const text = JSON.stringify(r.toJSON());
  expect(text).not.toMatch(/Plats för 0|Fits 0/);
  expect(text).toContain('Jupiter147');
  ReactTestRenderer.act(() => r.unmount());
});

test('the book button opens the booking page; no link, no button', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const render = (r: StudyRoom) => {
    let tr!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      tr = ReactTestRenderer.create(
        <ThemeProvider section="extra">
          <I18nProvider>
            <RoomCard room={r} />
          </I18nProvider>
        </ThemeProvider>,
      );
    });
    return tr;
  };
  const buttons = (tr: ReactTestRenderer.ReactTestRenderer) =>
    tr.root.findAll((n) => typeof n.props.onPress === 'function', { deep: false });
  const [book] = buttons(render({ ...room, bookingUrl: 'https://te/book' }));
  ReactTestRenderer.act(() => book.props.onPress());
  expect(open).toHaveBeenCalledWith('https://te/book');
  expect(buttons(render(room))).toHaveLength(0);
  open.mockRestore();
});

test('a room free until 23:59 is free for the rest of the day', () => {
  expect(isEndOfDay(new Date(2026, 11, 15, 23, 59, 59, 999).toISOString())).toBe(true);
  expect(isEndOfDay(new Date(2026, 11, 15, 15, 0).toISOString())).toBe(false);
});
