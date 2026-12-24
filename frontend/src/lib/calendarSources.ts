/// <reference types="google.accounts" />
import { parseISO } from 'date-fns';
import { createStore, del, get, set, keys } from 'idb-keyval';
import { api } from './api';

export type CalendarItem = { title: string; start: number; end: number; allDay: boolean };
export type CalendarSource = {
  id: string;
  kind: 'mac' | 'google' | 'outlook' | 'file';
  label: string;
  load: (start: number, end: number, signal: AbortSignal) => Promise<CalendarItem[]>;
  remove?: () => Promise<unknown>;
};

export const googleId = import.meta.env.VITE_GOOGLE_CALENDAR_CLIENT_ID;
export const outlookId = import.meta.env.VITE_MICROSOFT_CALENDAR_CLIENT_ID;

export async function connectMac(): Promise<CalendarSource> {
  return macSource(await api.chooseCalendar());
}

function macSource({ id, label }: { id: string; label: string }): CalendarSource {
  return { id, label, kind: 'mac', load: (start, end, signal) => api.localEvents(id, start, end, signal),
    remove: () => api.removeCalendar(id) };
}

async function readJson<T>(url: URL, token: string, signal: AbortSignal): Promise<T> {
  const result = await fetch(url, { signal, cache: 'no-store', redirect: 'error',
    headers: { Authorization: 'Bearer ' + token } });
  if (!result.ok) throw new Error(result.status === 401 ? 'reconnect' : 'calendar_failed');
  return result.json();
}

type GoogleTime = { date?: string; dateTime?: string };
type GoogleEvent = { summary?: string; start: GoogleTime; end: GoogleTime; status?: string };
export function googleItem(event: GoogleEvent): CalendarItem {
  const date = (time: GoogleTime) => +parseISO(time.date ?? time.dateTime ?? '');
  return { title: event.summary || 'Busy', start: date(event.start), end: date(event.end), allDay: !!event.start.date };
}

export async function connectGoogle(owner: string): Promise<CalendarSource> {
  if (!window.google?.accounts?.oauth2) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('provider_unavailable'));
      document.head.append(script);
    });
  }
  const scope = 'https://www.googleapis.com/auth/calendar.events.readonly';
  const grant = await new Promise<{ token: string; expires: number }>((resolve, reject) => {
    google.accounts.oauth2.initTokenClient({
      client_id: googleId, scope, include_granted_scopes: false,
      callback: result => result.access_token && google.accounts.oauth2.hasGrantedAllScopes(result, scope)
        ? resolve({ token: result.access_token, expires: Date.now() + Number(result.expires_in) * 1000 }) : reject(new Error('google_denied')),
      error_callback: () => reject(new Error('canceled')),
    }).requestAccessToken();
  });
  sessionStorage.setItem(googleKey(owner), JSON.stringify(grant));
  return googleSource(owner);
}

const googleKey = (owner: string) => JSON.stringify(['kanflow.google', googleId, owner]);

function googleSource(owner: string): CalendarSource {
  return {
    remove: async () => sessionStorage.removeItem(googleKey(owner)),
    id: 'google', label: 'Google Calendar', kind: 'google',
    async load(start, end, signal) {
      const grant = JSON.parse(sessionStorage.getItem(googleKey(owner)) || 'null');
      if (!grant?.token || !(grant.expires > Date.now())) throw new Error('reconnect');
      const token = grant.token;
      const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
      url.search = new URLSearchParams({
        timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(),
        singleEvents: 'true', maxResults: '2500', fields: 'nextPageToken,items(summary,start,end,status)',
      }).toString();
      const items: CalendarItem[] = [];
      while (true) {
        const page = await readJson<{ items?: GoogleEvent[]; nextPageToken?: string }>(url, token, signal);
        items.push(...(page.items ?? []).filter(e => e.status !== 'cancelled').map(googleItem));
        if (!page.nextPageToken) return items;
        url.searchParams.set('pageToken', page.nextPageToken);
      }
    },
  };
}

type GraphEvent = { subject?: string; start: { dateTime: string }; end: { dateTime: string }; isAllDay: boolean; isCancelled?: boolean };
export function outlookItem(event: GraphEvent): CalendarItem {
  // Graph returns UTC when no Prefer timezone header is sent. All-day dates are floating.
  const date = (s: string) => +parseISO(event.isAllDay ? s.slice(0, 10) : /(Z|[+-]\d{2}:\d{2})$/i.test(s) ? s : s + 'Z');
  return { title: event.subject || 'Busy', start: date(event.start.dateTime), end: date(event.end.dateTime), allDay: event.isAllDay };
}

async function outlookClient() {
  const { PublicClientApplication } = await import('@azure/msal-browser');
  const app = new PublicClientApplication({
    auth: { clientId: outlookId, authority: 'https://login.microsoftonline.com/common',
      redirectUri: window.location.origin + '/calendar-auth.html' },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await app.initialize();
  return app;
}

const scopes = ['Calendars.ReadBasic'];
const outlookKey = (owner: string) => JSON.stringify(['kanflow.outlook', outlookId, owner]);

export async function connectOutlook(owner: string): Promise<CalendarSource> {
  const app = await outlookClient();
  const { account } = await app.loginPopup({ scopes, prompt: 'select_account' });
  if (!account) throw new Error('canceled');
  sessionStorage.setItem(outlookKey(owner), account.homeAccountId);
  return outlookSource(owner, app, account.homeAccountId);
}

function outlookSource(owner: string, app: Awaited<ReturnType<typeof outlookClient>>, accountId: string): CalendarSource {
  const account = app.getAccount({ homeAccountId: accountId });
  return {
    id: 'outlook', label: 'Microsoft Outlook', kind: 'outlook',
    async load(start, end, signal) {
      if (!account) throw new Error('reconnect');
      const { accessToken } = await app.acquireTokenSilent({ account, scopes }).catch(() => { throw new Error('reconnect'); });
      let url = new URL('https://graph.microsoft.com/v1.0/me/calendarView');
      url.search = new URLSearchParams({
        startDateTime: new Date(start).toISOString(), endDateTime: new Date(end).toISOString(),
        $select: 'subject,start,end,isAllDay,isCancelled', $top: '500',
      }).toString();
      const items: CalendarItem[] = [];
      while (true) {
        if (url.origin !== 'https://graph.microsoft.com') throw new Error('calendar_failed');
        const page = await readJson<{ value: GraphEvent[]; '@odata.nextLink'?: string }>(url, accessToken, signal);
        items.push(...page.value.filter(e => !e.isCancelled).map(outlookItem));
        const next = page['@odata.nextLink'];
        if (!next) return items;
        url = new URL(next);
      }
    },
    async remove() {
      if (account) await app.clearCache({ account });
      sessionStorage.removeItem(outlookKey(owner));
    },
  };
}

// Store snapshots separately so removing one calendar cannot overwrite another tab's changes.
let store: ReturnType<typeof createStore> | undefined;
const fileStore = () => store ??= createStore('kanflow-calendar-files', 'snapshots');

export async function importFile(file: File, owner: string): Promise<CalendarSource> {
  if (file.size > 5_000_000) throw new Error('file_large');
  const text = await file.text();
  if (!/^BEGIN:VCALENDAR\s*$/im.test(text)) throw new Error('invalid_file');
  await set([owner, file.name], text, fileStore());
  return fileSource(owner, file.name);
}

function fileSource(owner: string, name: string): CalendarSource {
  return {
    id: 'file:' + name, label: name, kind: 'file',
    remove: () => del([owner, name], fileStore()),
    async load(start, end, signal) {
      const text = await get<string>([owner, name], fileStore());
      if (!text || signal.aborted) throw new Error('reconnect');
      return new Promise<CalendarItem[]>((resolve, reject) => {
        const reader = new Worker(new URL('./calendar.worker.ts', import.meta.url), { type: 'module' });
        function stop() {
          clearTimeout(timer);
          reader.terminate();
          signal.removeEventListener('abort', cancel);
        }
        function cancel() { stop(); reject(new Error('canceled')); }
        const timer = setTimeout(() => { stop(); reject(new Error('file_large')); }, 8000);
        signal.addEventListener('abort', cancel);
        reader.onmessage = ({ data }) => { stop(); data.error ? reject(new Error(data.error)) : resolve(data.items); };
        reader.onerror = () => { stop(); reject(new Error('invalid_file')); };
        reader.postMessage({ text, start, end });
      });
    },
  };
}


export async function clearCalendarSession(owner: string) {
  sessionStorage.removeItem(googleKey(owner));
  const accountId = sessionStorage.getItem(outlookKey(owner));
  sessionStorage.removeItem(outlookKey(owner));
  if (accountId && outlookId) await outlookSource(owner, await outlookClient(), accountId).remove?.();
}

export async function restoreCalendars(owner: string) {
  const results = await Promise.allSettled([
    api.localCalendarStatus().then(async status =>
      status.available ? (await api.savedMacCalendars()).map(macSource) : []),
    keys<[string, string]>(fileStore()).then(list => list
      .filter(([user]) => user === owner).map(([,name]) => fileSource(owner, name))),
    (async () => googleId && sessionStorage.getItem(googleKey(owner)) ? [googleSource(owner)] : [])(),
    (async () => {
      const id = outlookId && sessionStorage.getItem(outlookKey(owner));
      return id ? [outlookSource(owner, await outlookClient(), id)] : [];
    })(),
  ]);
  return {
    sources: results.flatMap(result => result.status === 'fulfilled' ? result.value : []),
    failed: results.some(result => result.status === 'rejected'),
  };
}
