import { expect, it } from 'vitest';
import { googleItem, outlookItem } from './calendarSources';
import { readCalendar } from './readCalendar';

it('keeps calendar dates local and converts timed events to the same instant', () => {
  const holiday = googleItem({start: { date: '2026-03-29' }, end: { date: '2026-03-30' }});
  expect(holiday.start).toBe(+new Date(2026, 2, 29));
  expect(holiday.end).toBe(+new Date(2026, 2, 30));
  const google = googleItem({start: { dateTime: '2026-06-10T09:00:00+02:00' }, end: { dateTime: '2026-06-10T10:00:00+02:00' }});
  const outlook = outlookItem({start: { dateTime: '2026-06-10T07:00:00.0000000' }, end: { dateTime: '2026-06-10T10:00:00+02:00' }, isAllDay: false});
  expect(outlook).toEqual(google);
  expect(outlook.start).toBe(Date.UTC(2026, 5, 10, 7));
});

it('expands weekly events, excluding skipped dates, cancellations and events ending at the range start', () => {
  const items = readCalendar(`BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:meeting
DTSTART:20261202T090000Z
DTEND:20261202T093000Z
RRULE:FREQ=WEEKLY;COUNT=5
EXDATE:20261209T090000Z
SUMMARY:Meeting
END:VEVENT
BEGIN:VEVENT
UID:cancelled
STATUS:CANCELLED
DTSTART:20261210T090000Z
END:VEVENT
BEGIN:VEVENT
UID:trip
SUMMARY:Trip
DTSTART;VALUE=DATE:20261129
DTEND;VALUE=DATE:20261204
END:VEVENT
END:VCALENDAR`, Date.UTC(2026,11,2,9,30), Date.UTC(2026,11,23,9));
  expect(items.map(i => i.title)).toEqual(['Meeting','Trip']);
  expect(items[0].start).toBe(Date.UTC(2026,11,16,9));
  expect(items[1].allDay).toBe(true);
  expect(items[1].end).toBe(+new Date(2026,11,4));
});
