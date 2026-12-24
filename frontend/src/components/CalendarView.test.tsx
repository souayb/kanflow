import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../lib/api';
import { localEvent, newEvent } from './CalendarEventDialog';
import CalendarView from './CalendarView';
import { positionEvents } from './CalendarTimeline';

const {load} = vi.hoisted(() => ({load:vi.fn(async () => [])}));
vi.mock('../lib/api', () => ({api: {
  calendarEvents: vi.fn(async () => []),
  saveCalendarEvent: vi.fn(async () => {}),
}}));
vi.mock('../AppContext', () => ({useApp: () => ({tasks:[], projects:[]})}));
vi.mock('../lib/calendarSources', () => ({
  restoreCalendars: async () => ({sources:[{id:'one', label:'Work', load}]}),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('preserves the date across views and requests exact local ranges across New Year', async () => {
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date(2026,11,31,12));
  render(<CalendarView owner="test"/>);
  const click = (name:string) => fireEvent.click(screen.getByRole('button',{name}));
  await waitFor(() => expect(load).toHaveBeenCalled());
  click('Week');
  expect(screen.getByText('Dec 28, 2026 – Jan 3, 2027')).toBeTruthy();
  expect(load).toHaveBeenLastCalledWith(+new Date(2026,11,28), +new Date(2027,0,4), expect.anything());
  click('Next week');
  click('Day');
  expect(load).toHaveBeenLastCalledWith(+new Date(2027,0,7), +new Date(2027,0,8), expect.anything());
  click('Previous day');
  expect(screen.getByText('Jan 6, 2027')).toBeTruthy();
  click('Today');
  click('Month');
  await screen.findByText('December 2026');
});

it('clips overnight events and allocates lanes only while events overlap', () => {
  const day = new Date(2026,11,24);
  const event = (a:number,b:number) => ({
    title:'Review',label:'Work',allDay:false,
    start:+new Date(2026,11,24,a),end:+new Date(2026,11,24,b),
  });
  const blocks = positionEvents(day,[event(-2,10),event(9,11),event(11,25)]);
  expect(blocks.map(({start,end,lane,lanes}) => [start,end,lane,lanes])).toEqual([
    [0,600,0,2],[540,660,1,2],[660,1440,0,1],
  ]);
});

it('creates an inclusive multi-day event on the selected calendar dates', async () => {
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date(2026,2,28,12));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  render(<CalendarView owner="test"/>);
  fireEvent.click(screen.getByRole('button',{name:'New event'}));
  fireEvent.change(screen.getByLabelText('Event title'), {target:{value:'  Offsite  '}});
  fireEvent.click(screen.getByLabelText('All day'));
  fireEvent.change(screen.getByLabelText('Last day'), {target:{value:'2026-03-29'}});
  fireEvent.click(screen.getByRole('button',{name:'Create event'}));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.saveCalendarEvent).toHaveBeenCalledWith(expect.objectContaining({
    title:'Offsite', allDay:true, start:Date.UTC(2026,2,28), end:Date.UTC(2026,2,30),
  }));
  const event = vi.mocked(api.saveCalendarEvent).mock.calls[0][0];
  expect(localEvent(event).end).toBe(+new Date(2026,2,30));
});

it('defaults to an hour from the clicked slot, including overnight', () => {
  const event = newEvent(new Date(2026,11,24,23,30),false,true);
  expect(event.end).toBe(+new Date(2026,11,25,0,30));
});
