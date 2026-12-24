import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { importFile, restoreCalendars } from './calendarSources';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

it('restores a snapshot for its owner only and forgets it on removal', async () => {
  vi.spyOn(api, 'localCalendarStatus').mockResolvedValue({available: false});
  await importFile({ name: 'week.ics', size: 30, text: async () => 'BEGIN:VCALENDAR\nEND:VCALENDAR' } as File, 'alice');
  expect((await restoreCalendars('bob')).sources).toEqual([]);
  const {sources, failed} = await restoreCalendars('alice');
  expect(failed).toBe(false);
  expect(sources.map(s => s.label)).toEqual(['week.ics']);
  await sources[0].remove!();
  expect((await restoreCalendars('alice')).sources).toEqual([]);
});

it('restores native selections without opening the picker', async () => {
  vi.spyOn(api, 'localCalendarStatus').mockResolvedValue({available: true});
  vi.spyOn(api, 'savedMacCalendars').mockResolvedValue([{id: 'abc', label: 'Work'}]);
  const read = vi.spyOn(api, 'localEvents').mockResolvedValue([]);
  const remove = vi.spyOn(api, 'removeCalendar').mockResolvedValue(null);
  const {sources} = await restoreCalendars('bob');
  const signal = new AbortController().signal;
  await sources[0].load(1, 5, signal);
  expect(read).toHaveBeenCalledWith('abc', 1, 5, signal);
  await sources[0].remove!();
  expect(remove).toHaveBeenCalledWith('abc');
});

it('restores Google in the same tab until expiry or logout', async () => {
  vi.stubEnv('VITE_GOOGLE_CALENDAR_CLIENT_ID', 'test-client');
  vi.resetModules();
  const provider = await import('./calendarSources');
  const client = await import('./api');
  vi.spyOn(client.api, 'localCalendarStatus').mockResolvedValue({available: false});
  vi.stubGlobal('google', {accounts: {oauth2: {
    initTokenClient: ({callback}: {callback: (v: unknown) => void}) => ({
      requestAccessToken: () => callback({access_token: 'fake-token', expires_in: 3600}),
    }),
    hasGrantedAllScopes: () => true,
  }}});
  await provider.connectGoogle('alice');
  expect((await provider.restoreCalendars('bob')).sources).toHaveLength(0);
  const {sources} = await provider.restoreCalendars('alice');
  expect(sources[0].kind).toBe('google');
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3700000);
  await expect(sources[0].load(1, 5, new AbortController().signal)).rejects.toThrow('reconnect');
  await provider.clearCalendarSession('alice');
  expect((await provider.restoreCalendars('alice')).sources).toHaveLength(0);
});
