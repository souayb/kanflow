import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addDays, format, isSameDay } from 'date-fns';
import { newEvent } from './CalendarEventDialog';
import type { PersonalEvent } from '../lib/api';
import type { Entry } from './CalendarView';

const percent = (minutes: number) => minutes / (24 * 60) * 100 + '%';
const minute = (time: number) => new Date(time).getHours() * 60 + new Date(time).getMinutes();
const hourHeight = 56;
const hours = Array.from({ length: 24 }, (_, i) => i);

export function positionEvents(date: Date, entries: Entry[]) {
  const tomorrow = +addDays(date, 1);
  const blocks = entries.filter(e => !e.allDay).map(event => {
    const start = event.start <= +date ? 0 : minute(event.start);
    const end = event.end >= tomorrow ? 1440 : minute(event.end);
    return { event, start, end: Math.max(start + 24, end), lane: 0, lanes: 1 };
  }).sort((a,b) => a.start - b.start || b.end - a.end);

  // Overlapping groups share a width. Reuse a lane as soon as its last event ends.
  let group = 0;
  let ends: number[] = [];
  function finish(until: number) {
    for (let i = group; i < until; i++) blocks[i].lanes = ends.length;
    group = until;
    ends = [];
  }
  blocks.forEach((block, i) => {
    if (ends.every(end => end <= block.start)) finish(i);
    const free = ends.findIndex(end => end <= block.start);
    block.lane = free < 0 ? ends.length : free;
    ends[block.lane] = block.end;
  });
  finish(blocks.length);
  return blocks;
}

type Props = {
  days: Date[];
  selected: Date;
  focusTime?: Date;
  agenda: Entry[][];
  select: (date: Date) => void;
  edit: (event: PersonalEvent) => void;
  open: (id: string) => void;
};

export default function CalendarTimeline({days, selected, agenda, select, open, edit, focusTime}: Props) {
  const scroll = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const first = +days[0];
  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node) return;
    const focus = focusTime && days.some(day => isSameDay(day, focusTime));
    node.scrollTop = (focus ? Math.max(0, focusTime.getHours() - 1) : 8) * hourHeight;
    node.parentElement?.style.setProperty('--gutter', (node.offsetWidth - node.clientWidth) + 'px');
  }, [first, days.length, focusTime]);

  return <section className={'cal-time ' + (days.length === 1 ? 'single' : 'week')} aria-label="Schedule">
    <div className="time-dates">
      <small>Local</small>
      {days.map((date,i) => <button key={+date} aria-pressed={isSameDay(date,selected)}
        aria-current={isSameDay(date,now) ? 'date' : undefined} aria-label={format(date,'PPPP')}
        onClick={() => select(date)}>
        {format(date,days.length === 1 ? 'EEEE' : 'EEE')} <b>{date.getDate()}</b>
        {!!agenda[i].length && <i/>}
      </button>)}
    </div>
    <div className="time-all">
      <small>All day</small>
      {days.map((date,i) => <div key={+date} data-active={isSameDay(date,selected)} title="Create all-day event"
        onClick={e => { if (e.target === e.currentTarget) { select(date); edit(newEvent(date, true)); } }}>
        {agenda[i].filter(e => e.allDay).map((event,j) =>
          <button key={j} className={event.taskId ? 'deadline' : ''} title={event.title + ' · ' + event.label}
            onClick={() => { select(date); if (event.taskId) open(event.taskId); else if (event.personal) edit(event.personal); }}>{event.title}</button>)}
      </div>)}
    </div>
    <div className="time-scroll custom-scrollbar" ref={scroll} tabIndex={0} aria-label="Hourly schedule">
      <div className="time-hours" style={{height: 24 * hourHeight, backgroundSize: '100% ' + hourHeight + 'px'}}>
        <div>{hours.map(hour => <small key={hour} style={{height:hourHeight}}>{String(hour).padStart(2,'0')}:00</small>)}</div>
        {days.map((date,i) => <div key={+date} className="time-column" data-active={isSameDay(date,selected)}
          title="Create event" onClick={e => {
            select(date);
            if (e.target !== e.currentTarget) return;
            const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
            const slot = new Date(date);
            slot.setMinutes(Math.min(47, Math.floor(y / hourHeight * 2)) * 30);
            edit(newEvent(slot, false, true));
          }}>
          {positionEvents(date, agenda[i]).map(({event,start,end,lane,lanes},j) => {
            const times = format(event.start,'HH:mm') + ' – ' + format(event.end,'HH:mm');
            return <button key={j} onClick={() => { if (event.personal) edit(event.personal); }} title={times + ' · ' + event.title + ' · ' + event.label}
              style={{ top: percent(start), height: percent(end - start),
                left: lane * 100 / lanes + '%', width: 'calc(' + 100 / lanes + '% - 2px)' }}>
              <div className="time-label"><strong>{event.title}</strong>
                {end - start >= 42 && <span>{times}</span>}</div>
            </button>;
          })}
          {isSameDay(now,date) && <div className="time-now" style={{top:percent(minute(+now))}}/>}
        </div>)}
      </div>
    </div>
  </section>;
}
