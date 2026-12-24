import ICAL from 'ical.js';
import type { CalendarItem } from './calendarSources';

export function readCalendar(text: string, start: number, end: number): CalendarItem[] {
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== 'vcalendar') throw new Error('invalid_file');
  const events = root.getAllSubcomponents('vevent');
  const exceptions = new Map<string, ICAL.Component[]>();
  for (const component of events) {
    if (!component.hasProperty('recurrence-id')) continue;
    const uid = String(component.getFirstPropertyValue('uid'));
    const group = exceptions.get(uid) ?? [];
    group.push(component);
    exceptions.set(uid, group);
  }
  const items: CalendarItem[] = [];
  let iterations = 0;
  for (const component of events) {
    if (component.hasProperty('recurrence-id') || !component.hasProperty('dtstart')) continue;
    const event = new ICAL.Event(component, { exceptions: exceptions.get(String(component.getFirstPropertyValue('uid'))) ?? [] });
    const dates = event.iterator();
    for (let date = dates.next(); date; date = dates.next()) {
      if (++iterations > 100_000) throw new Error('file_large');
      if (+date.toJSDate() >= end) break;
      const occurrence = event.getOccurrenceDetails(date);
      if (occurrence.item.component.getFirstPropertyValue('status') === 'CANCELLED') continue;
      const from = +occurrence.startDate.toJSDate();
      const to = Math.max(from + 1, +occurrence.endDate.toJSDate());
      if (from < end && to > start) items.push({
        title: occurrence.item.summary || 'Busy', start: from, end: to, allDay: occurrence.startDate.isDate,
      });
    }
  }
  return items;
}
