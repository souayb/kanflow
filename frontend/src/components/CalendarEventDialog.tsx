import { useEffect, useRef, useState } from 'react';
import { addDays, addHours, format, isSameDay, parseISO, setHours, startOfDay } from 'date-fns';
import { LockKeyhole, Trash2, X } from 'lucide-react';
import { api, type PersonalEvent } from '../lib/api';

const dateString = (date: Date | number) => format(date, 'yyyy-MM-dd');
const clock = (date: Date | number) => format(date, 'HH:mm');

export function newEvent(date: Date, allDay = false, slot = false): PersonalEvent {
  const now = new Date();
  const start = slot ? date : setHours(startOfDay(date), isSameDay(date, now) ? Math.min(23, now.getHours()+1) : 9);
  return { id: crypto.randomUUID(), title: '', notes: '', allDay,
    start: +start, end: +addHours(start, 1) };
}

// Date-only values travel as midnight UTC, independently of the viewer's time zone.
export function localEvent(event: PersonalEvent) {
  const local = (ms: number) => +parseISO(new Date(ms).toISOString().slice(0,10));
  return event.allDay ? { ...event, start: local(event.start), end: local(event.end) } : event;
}

type Props = {
  event: PersonalEvent;
  close: () => void;
  done: (saved?: PersonalEvent) => void;
};

export default function CalendarEventDialog({event, close, done}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editing = !!event.title;
  const [title, setTitle] = useState(event.title);
  const [notes, setNotes] = useState(event.notes);
  const [allDay, setAllDay] = useState(event.allDay);
  const [from, setFrom] = useState(dateString(event.start));
  const [to, setTo] = useState(dateString(event.allDay ? event.end - 1 : event.end));
  const [startTime, setStartTime] = useState(event.allDay ? '09:00' : clock(event.start));
  const [endTime, setEndTime] = useState(event.allDay ? '10:00' : clock(event.end));
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  async function submit() {
    setError('');
    if (busy) return;
    if (confirm) {
      setBusy(true);
      try { await api.deleteCalendarEvent(event.id); done(); }
      catch { setError('Couldn’t delete the event. Try again.'); }
      finally { setBusy(false); }
      return;
    }
    const start = allDay ? Date.parse(from) : +parseISO(from + 'T' + startTime);
    const end = allDay ? Date.parse(to) + 86400000 : +parseISO(to + 'T' + endTime);
    if (!title.trim()) return setError('Enter an event title.');
    if (!(end > start)) return setError('Choose an end after the start.');
    if (!allDay && (clock(start) !== startTime || clock(end) !== endTime))
      return setError('That time falls in a daylight saving gap. Choose another time.');
    const saved = { id:event.id, title:title.trim(), notes:notes.trim(), start, end, allDay };
    setBusy(true);
    try { await api.saveCalendarEvent(saved); done(localEvent(saved)); }
    catch { setError('Couldn’t save your event. Check your connection and try again.'); }
    finally { setBusy(false); }
  }

  return <dialog className="cal-dialog event-dialog kf-dialog custom-scrollbar" ref={dialog} aria-labelledby="event-heading"
    onCancel={e => busy ? e.preventDefault() : close()}>
    <header><h2 id="event-heading" className="text-xl font-semibold">{confirm ? 'Delete event?' : editing ? 'Edit event' : 'New event'}</h2>
      <button aria-label="Close" disabled={busy} onClick={close}><X size={18}/></button></header>
    <form onSubmit={e => { e.preventDefault(); void submit(); }}>
      {confirm ? <p>“{event.title}” will be removed from your Kanflow calendar.</p> : <>
        <label>Event title<input autoFocus className="kf-input" placeholder="Add a title" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)}/></label>
        <label className="event-check"><input type="checkbox" checked={allDay} onChange={e => {
          if (e.target.checked && endTime === '00:00' && to > from) setTo(dateString(addDays(parseISO(to), -1)));
          setAllDay(e.target.checked);
        }}/>All day</label>
        <div className="event-fields">
          <label>Starts<input className="kf-input" required type="date" value={from} onChange={e => {
            const next = e.target.value;
            if (next && (to === from || next > to)) setTo(next);
            setFrom(next);
          }}/></label>
          {!allDay && <label>Start time<input className="kf-input" type="time" required value={startTime} onChange={e => {
            const time = e.target.value;
            if (time && from && from === to && time >= endTime) {
              const later = addHours(parseISO(from + 'T' + time), 1);
              setEndTime(clock(later)); setTo(dateString(later));
            }
            setStartTime(time);
          }}/></label>}
        </div>
        <div className="event-fields">
          <label>{allDay ? 'Last day' : 'Ends'}<input className="kf-input" type="date" required min={from} value={to} onChange={e => setTo(e.target.value)}/></label>
          {!allDay && <label>End time<input className="kf-input" type="time" required value={endTime} onChange={e => setEndTime(e.target.value)}/></label>}
        </div>
        <label>Notes<textarea className="kf-input" rows={2} placeholder="Optional" maxLength={4000} value={notes} onChange={e => setNotes(e.target.value)}/></label>
        <small className="flex items-center gap-2"><LockKeyhole size={13}/>Private to you in Kanflow</small>
      </>}
      {error && <div role="alert">{error}</div>}
      <footer>
        {editing && !confirm && <button type="button" className="mr-auto" aria-label="Delete event" disabled={busy} onClick={() => {setConfirm(true);setError('');}}><Trash2 size={16}/></button>}
        <button type="button" className="tool" disabled={busy} onClick={() => confirm ? setConfirm(false) : close()}>Cancel</button>
        <button className="kf-btn-primary text-xs font-semibold" type="submit" disabled={busy}>{busy ? 'Working…' : confirm ? 'Delete' : editing ? 'Save changes' : 'Create event'}</button>
      </footer>
    </form>
  </dialog>;
}
