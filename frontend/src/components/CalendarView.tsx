import { useEffect, useRef, useState } from 'react';
import { addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, parseISO, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight, Download, FileUp, Monitor, Plus, RefreshCw, X } from 'lucide-react';
import { useApp } from '../AppContext';
import CalendarEventDialog, { localEvent, newEvent } from './CalendarEventDialog';
import { api, type PersonalEvent } from '../lib/api';
import { restoreCalendars, connectGoogle, connectMac, connectOutlook, googleId, importFile, outlookId, type CalendarItem, type CalendarSource } from '../lib/calendarSources';
import TaskModal from './TaskModal';
import CalendarIntegrationModal from './CalendarIntegrationModal';
import CalendarTimeline from './CalendarTimeline';
import './calendar.css';

export type Entry = CalendarItem & { label: string; taskId?: string; personal?: PersonalEvent };

const errors: Record<string, string> = {
  google_denied: 'Allow read access to your events when signing in to Google.',
  permission_denied: 'Allow calendar access in System Settings → Privacy & Security → Calendars.',
  reconnect: 'Connect this calendar again to renew access.',
  no_calendars: 'Add an account in Apple Calendar first.',
  canceled: 'Calendar selection canceled.',
  chooser_busy: 'Finish choosing a calendar in the open window.',
  invalid_file: 'Choose a valid iCalendar (.ics) file.',
  file_large: 'Choose a smaller calendar with fewer recurring events (5 MB maximum).',
  timeout: 'Calendar access timed out. Try again.',
};
const explain = (error: unknown) => errors[(error as Error)?.message] || 'Couldn’t open this calendar. Check your connection and try again.';

function Connect({ owner, close, add }: { owner: string; close: () => void; add: (source: CalendarSource) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [mac, setMac] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    api.localCalendarStatus().then(r => setMac(r.available)).catch(() => {});
  }, []);
  async function connect(label: string, open: () => Promise<CalendarSource>) {
    setBusy(label);
    setError('');
    try {
      const source = await open();
      if (dialog.current?.open) add(source);
    } catch (e) { setError(explain(e)); }
    finally { setBusy(''); }
  }
  return <dialog ref={dialog} onCancel={e => busy ? e.preventDefault() : close()} aria-labelledby="connect-title" className="cal-dialog kf-dialog custom-scrollbar">
    <header><h2 id="connect-title" className="text-xl font-semibold">Add calendar</h2>
      <button disabled={!!busy} aria-label="Close" onClick={close}><X size={18}/></button></header>
    <p>Calendars reconnect on reload. Mac selections stay with your account and imported files stay in this browser. Events are read-only.</p>
    {mac && <button disabled={!!busy} onClick={() => connect('Choose a calendar in the Mac window…', connectMac)}>
      <Monitor/><span>On this Mac<small>Apple Calendar, iCloud, Google or Exchange</small></span></button>}
    {googleId && <button disabled={!!busy} onClick={() => connect('Waiting for Google…', () => connectGoogle(owner))}>
      <CalendarDays/><span>Google Calendar<small>Sign in to show your primary calendar</small></span></button>}
    {outlookId && <button disabled={!!busy} onClick={() => connect('Waiting for Microsoft…', () => connectOutlook(owner))}>
      <CalendarDays/><span>Microsoft Outlook<small>Sign in with Microsoft 365 or Outlook.com</small></span></button>}
    <button disabled={!!busy} onClick={() => input.current?.click()}><FileUp/><span>Import .ics file<small>One-time snapshot from any calendar app</small></span></button>
    <input ref={input} hidden type="file" accept=".ics,text/calendar" onChange={e => {
      const file = e.target.files?.[0];
      if (file) void connect('Reading calendar…', () => importFile(file, owner));
      e.target.value = '';
    }}/>
    {(!googleId || !outlookId) && <p>For {[!googleId && 'Google', !outlookId && 'Outlook'].filter(Boolean).join(' or ')}, {mac ? 'choose a synced account on this Mac or import' : 'import'} an .ics file. Direct sign-in requires server setup.</p>}
    <div role="status">{busy || error}</div>
  </dialog>;
}

export default function CalendarView({ owner }: { owner: string }) {
  const [sources, setSources] = useState<CalendarSource[]>([]);
  const [restoring, setRestoring] = useState(true);
  const [warning, setWarning] = useState('');
  useEffect(() => {
    let canceled = false;
    restoreCalendars(owner).then(result => {
      if (canceled) return;
      setSources(result.sources);
      if (result.failed) setWarning('Some calendars could not be restored. Reopen Calendar to retry.');
      setRestoring(false);
    });
    return () => { canceled = true; };
  }, [owner]);

  async function remove(source: CalendarSource) {
    try {
      await source.remove?.();
      setSources(prev => prev.filter(item => item.id !== source.id));
    } catch {
      setWarning('Could not remove this calendar. Please try again.');
    }
  }
  const { tasks, projects } = useApp();
  const today = new Date();
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [day, select] = useState(today);
  const [project, filter] = useState('');
  const [modal, show] = useState<'add' | 'export'>();
  const [task, open] = useState<string>();
  const [focusTime, setFocusTime] = useState<Date>();
  const [draft, edit] = useState<PersonalEvent>();
  const [personal, setPersonal] = useState<Entry[]>([]);
  const [eventError, setEventError] = useState(false);
  const [revision, refresh] = useState(0);
  const [feeds, setFeeds] = useState<Record<string, { items: Entry[]; error?: string }>>({});
  const anchor = view === 'month' ? startOfMonth(day) : day;
  const first = +(view === 'day' ? startOfDay(day) : startOfWeek(anchor, { weekStartsOn: 1 }));
  const last = view === 'day' ? startOfDay(day) : endOfWeek(view === 'month' ? endOfMonth(day) : day, { weekStartsOn: 1 });
  const end = +addDays(startOfDay(last), 1);
  const days = eachDayOfInterval({ start: first, end: last });
  const move = (step: number) => select(view === 'month' ? addMonths(day, step) : addDays(day, step * days.length));
  const heading = view === 'month' ? format(day, 'MMMM yyyy') : view === 'day' ? format(day, 'MMM d, yyyy')
    : format(first, new Date(first).getFullYear() !== last.getFullYear() ? 'MMM d, yyyy' : 'MMM d')
      + ' – ' + format(last, isSameMonth(first, last) ? 'd, yyyy' : 'MMM d, yyyy');
  useEffect(() => {
    const controller = new AbortController();
    setEventError(false);
    api.calendarEvents(first, end, controller.signal).then(events => {
      if (!controller.signal.aborted) setPersonal(events.map(localEvent).map(personal => ({
        ...personal, personal, label: 'Kanflow',
      })));
    }).catch(() => { if (!controller.signal.aborted) setEventError(true); });
    return () => controller.abort();
  }, [first, end, revision]);

  useEffect(() => {
    const controller = new AbortController(); const { signal } = controller;
    setFeeds({});
    for (const source of sources) {
      source.load(first, end, signal).then(events => {
        const items = events.map(event => ({ ...event, label: source.label }));
        if (!signal.aborted) setFeeds(prev => ({ ...prev, [source.id]: { items } }));
      }).catch(e => {
        if (!signal.aborted) setFeeds(prev => ({ ...prev, [source.id]: { items: [], error: explain(e) } }));
      });
    }
    return () => controller.abort();
  }, [sources, revision, first, end]);

  const deadlines: Entry[] = tasks.filter(t => t.dueDate && (!project || t.projectId === project)).map(t => {
    const start = +parseISO(new Date(t.dueDate!).toISOString().slice(0, 10));
    return { taskId: t.id, start, end: +addDays(start, 1), allDay: true, title: t.title,
      label: projects.find(p => p.id === t.projectId)?.name ?? 'Task' };
  });
  const entries = [...deadlines, ...personal, ...Object.values(feeds).flatMap(f => f.items)]
    .sort((a,b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
  const agenda = days.map(date => {
    const until = +addDays(date, 1);
    return entries.filter(item => item.start < until && item.end > +date);
  });
  const selected = agenda[days.findIndex(date => isSameDay(date, day))];
  const count = deadlines.filter(item => view === 'month' ? isSameMonth(day, item.start) : item.start >= first && item.start < end).length;
  const nearest = !count && deadlines.sort((a,b) => Math.abs(a.start - +day) - Math.abs(b.start - +day))[0];
  return <>
    <section className="calendar-view">
      <header className="cal-header">
        <div><h2 className="text-[clamp(28px,4cqw,38px)] leading-tight tracking-[-.045em]">Calendar</h2>
          <p className="font-mono text-xs text-kf-slate mt-2">{count} task{count !== 1 && 's'} due {view === 'day' ? 'on this day' : 'this ' + view}
            {nearest && <button className="ml-3 underline" onClick={() => select(new Date(nearest.start))}>Jump to {format(nearest.start, 'MMM d, yyyy')}</button>}</p></div>
        <div className="flex flex-wrap gap-2">
          <button className="tool" title="Export tasks" onClick={() => show('export')}><Download size={15}/>Export tasks</button>
          <button className="tool" disabled={restoring} onClick={() => show('add')}><Plus size={16}/>Add calendar</button>
          <button className="kf-btn-primary text-xs px-4 font-semibold" onClick={() => edit(newEvent(day))}><Plus size={16}/>New event</button>
        </div>
      </header>
      <div className="cal-header">
        <div className="flex items-center gap-2">
          <button className="tool" aria-label={'Previous ' + view} onClick={() => move(-1)}><ChevronLeft size={16}/></button>
          <h3 aria-live="polite" className="text-center tracking-tight text-lg min-w-32">{heading}</h3>
          <button className="tool" aria-label={'Next ' + view} onClick={() => move(1)}><ChevronRight size={16}/></button>
          <button className="tool" onClick={() => select(today)}>Today</button>
        </div>
        <div className="cal-options">
          <div className="mode-switch" role="group" aria-label="Calendar view">
            {(['month', 'week', 'day'] as const).map(mode =>
              <button key={mode} aria-pressed={mode === view} onClick={() => setView(mode)}>
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>)}
          </div>
        <select className="tool max-w-full"  value={project} onChange={e => filter(e.target.value)} aria-label="Filter task deadlines">
          <option value="">All projects</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        </div>
      </div>
      {eventError && <p role="alert" className="mb-3 text-sm">Couldn’t load your Kanflow events. <button className="underline" onClick={() => refresh(n => n+1)}>Retry</button></p>}
      <div className="cal-layout">
        {view !== 'month' ? <CalendarTimeline days={days} selected={day} agenda={agenda} select={select} open={open} edit={edit} focusTime={focusTime}/>
          : <div className="cal-grid"  style={{ gridTemplateRows: '38px repeat('+days.length/7+', minmax(84px, 1fr))' }}>
          {days.slice(0,7).map(d => <div key={+d}>{format(d,'EEE')}</div>)}
          {days.map((date,i) => <button key={+date} className={isSameMonth(day,date) ? '' : 'outside'}
            aria-label={format(date,'PPPP') + ', ' + agenda[i].length + ' items'} aria-pressed={isSameDay(day,date)}
            aria-current={isSameDay(today,date) ? 'date' : undefined} onClick={() => select(date)}
            title="Double-click to create an event" onDoubleClick={() => edit(newEvent(date))}>
            <b>{date.getDate()}</b>
            {agenda[i].slice(0,2).map((item,j) => <span key={j} className={item.taskId ? 'deadline' : ''}>
              {!item.allDay && isSameDay(item.start,date) && format(item.start,'HH:mm ')}{item.title}</span>)}
            {agenda[i].length > 2 && <small>+{agenda[i].length-2} more</small>}
          </button>)}
        </div>}
        <aside className="cal-agenda">
          <h3>{format(day,'EEEE, MMM d')}</h3>
          {selected.map((item,i) => {
            const row = <><small>{item.taskId ? 'Due' : item.allDay ? 'All day' : [item.start,item.end].map(time => format(time,isSameDay(time,day)?'HH:mm':'MMM d HH:mm')).join(' – ')} · {item.label}</small>{item.title}</>;
            return item.personal ? <button key={i} onClick={() => edit(item.personal)}>{row}</button>
              : item.taskId ? <button className="deadline"  key={i} onClick={() => open(item.taskId)}>{row}</button> : <div key={i}>{row}</div>;
          })}
          {!selected.length && <p>{restoring || sources.some(s => !feeds[s.id]) ? 'Loading events…' : 'No events or tasks due.'}</p>}
          <footer>
            <header><h4>Calendars</h4><button aria-label="Refresh calendars" onClick={() => refresh(n => n+1)}><RefreshCw size={14}/></button></header>
            <div>Kanflow events</div>
            <div className="deadline">Task deadlines</div>
            {warning && <p role="alert">{warning}</p>}
            {sources.map(s => <div key={s.id}><span>{s.label}
              <small role="status">{!feeds[s.id] ? 'Loading…' : feeds[s.id].error}</small></span>
              <button aria-label={'Remove '+s.label} onClick={() => remove(s)}><X size={15}/></button></div>)}
            <button disabled={restoring} onClick={() => show('add')}><Plus size={14}/>Add calendar</button>
          </footer>
        </aside>
      </div>
    </section>
    {draft && <CalendarEventDialog event={draft} close={() => edit(undefined)} done={saved => {
      edit(undefined);
      if (saved) {
        select(new Date(saved.start));
        setFocusTime(saved.allDay ? undefined : new Date(saved.start));
      }
      setPersonal(prev => prev.filter(row => row.personal?.id !== draft.id).concat(
        saved ? [{...saved, label:'Kanflow', personal:saved}] : []));
      refresh(n => n+1);
    }}/>}
    {modal === 'add' && <Connect owner={owner} close={() => show(undefined)} add={source => {
      setSources(prev => [...prev.filter(s => s.id !== source.id), source]);
      show(undefined);
    }}/>}
    {modal === 'export' && <CalendarIntegrationModal onClose={() => show(undefined)}/>}
    {task && <TaskModal taskId={task} onClose={() => open(undefined)}/>}
  </>;
}
