/**
 * KanbanView button interaction tests.
 * Validates: Add task button flow, Cancel button, Enter key submission, empty-title guard, setup modal.
 */
import React from 'react';
import { cleanup, render, screen, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../AppContext';
import KanbanView from './KanbanView';

// ── Mocks ─────────────────────────────────────────────────────────────────

vi.mock('../lib/api', () => ({
  api: {
    getProjects: vi.fn().mockRejectedValue(new Error('offline')),
    getUsers: vi.fn().mockRejectedValue(new Error('offline')),
    getMe: vi.fn().mockRejectedValue(new Error('offline')),
    getColumns: vi.fn().mockRejectedValue(new Error('offline')),
    getTasks: vi.fn().mockRejectedValue(new Error('offline')),
    createTask: vi.fn().mockRejectedValue(new Error('offline')),
    updateTask: vi.fn().mockRejectedValue(new Error('offline')),
    deleteTask: vi.fn().mockRejectedValue(new Error('offline')),
    addComment: vi.fn().mockRejectedValue(new Error('offline')),
  },
}));

// Stub framer-motion so layoutId/etc. don't bleed into the DOM
vi.mock('framer-motion', async () => {
  const actual = await vi.importActual<typeof import('framer-motion')>('framer-motion');
  return {
    ...actual,
    motion: new Proxy(
      {},
      {
        get: (_t, tag: string) =>
          // eslint-disable-next-line react/display-name
          ({ children, layoutId: _l, ...rest }: React.HTMLAttributes<HTMLElement> & { layoutId?: string }) =>
            React.createElement(tag as string, rest, children),
      },
    ),
    AnimatePresence: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});

function mockLocalStorage() {
  const store: Record<string, string> = {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; },
    clear: () => { for (const k of Object.keys(store)) delete store[k]; },
    key: (i: number) => Object.keys(store)[i] ?? null,
    get length() { return Object.keys(store).length; },
  } as Storage);
}

async function renderKanban() {
  let result: ReturnType<typeof render>;
  await act(async () => {
    result = render(
      <AppProvider>
        <KanbanView />
      </AppProvider>,
    );
  });
  return result!;
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe('KanbanView buttons', () => {
  beforeEach(() => {
    mockLocalStorage();
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('keeps task ID search active when switching layouts', async () => {
    await renderKanban();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search board' }), {
      target: { value: '#000002' },
    });
    const list = screen.getByRole('button', { name: 'List' });
    fireEvent.click(list);
    expect(list).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Implement Dark Mode')).toBeInTheDocument();
    expect(screen.queryByText('Finalize core typography')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Board' }));
    expect(list).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Implement Dark Mode')).toBeInTheDocument();
  });

  it('opens the first column composer from New task', async () => {
    await renderKanban();
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    expect(screen.getByPlaceholderText('Task title…')).toHaveFocus();
  });

  it('renders the board header with active project name', async () => {
    await renderKanban();
    // Project name is in an h2
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Kanflow product launch');
  });

  it('renders all 4 column headers from the active project', async () => {
    await renderKanban();
    // Column headers are h3 elements
    const headings = screen.getAllByRole('heading', { level: 3 });
    const titles = headings.map((h) => h.textContent);
    expect(titles).toContain('To Do');
    expect(titles).toContain('In Progress');
    expect(titles).toContain('Review');
    expect(titles).toContain('Done');
  });

  it('"Add task" button shows the task input form', async () => {
    await renderKanban();
    // Each column has an "Add task" button (by accessible name matching the svg+text)
    const addButtons = screen.getAllByRole('button', { name: /Add task/i });
    expect(addButtons.length).toBeGreaterThan(0);

    await act(async () => { fireEvent.click(addButtons[0]); });

    expect(screen.getByPlaceholderText('Task title…')).toBeInTheDocument();
  });

  it('"Cancel" button hides the task input form', async () => {
    await renderKanban();

    const addButtons = screen.getAllByRole('button', { name: /Add task/i });
    await act(async () => { fireEvent.click(addButtons[0]); });

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    await act(async () => { fireEvent.click(cancelBtn); });

    expect(screen.queryByPlaceholderText('Task title…')).not.toBeInTheDocument();
  });

  it('submitting a task title via the confirm button adds the task to the board', async () => {
    await renderKanban();

    const addButtons = screen.getAllByRole('button', { name: /Add task/i });
    await act(async () => { fireEvent.click(addButtons[0]); });

    const input = screen.getByPlaceholderText('Task title…');
    await act(async () => { fireEvent.change(input, { target: { value: 'My new task' } }); });

    // The inline confirm "Add task" button (inside the form, not the column footer)
    const confirmBtns = screen.getAllByRole('button', { name: /^Add task$/i });
    // After opening the form, one of these is the confirm button
    const confirmBtn = confirmBtns.find((b) => !b.className.includes('w-full'));
    await act(async () => { fireEvent.click(confirmBtn ?? confirmBtns[0]); });

    expect(screen.queryByPlaceholderText('Task title…')).not.toBeInTheDocument();
    expect(screen.getByText('My new task')).toBeInTheDocument();
    expect(screen.getByDisplayValue('My new task')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI refine/i })).toBeInTheDocument();
  });

  it('pressing Enter in the task input submits the task and opens the setup modal', async () => {
    await renderKanban();

    const addButtons = screen.getAllByRole('button', { name: /Add task/i });
    await act(async () => { fireEvent.click(addButtons[0]); });

    const input = screen.getByPlaceholderText('Task title…');
    await act(async () => {
      fireEvent.change(input, { target: { value: 'Enter-submitted task' } });
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    });

    expect(screen.queryByPlaceholderText('Task title…')).not.toBeInTheDocument();
    expect(screen.getByText('Enter-submitted task')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Enter-submitted task')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI refine/i })).toBeInTheDocument();
  });

  it('empty title does not submit — input stays visible', async () => {
    await renderKanban();

    const addButtons = screen.getAllByRole('button', { name: /Add task/i });
    await act(async () => { fireEvent.click(addButtons[0]); });

    // Do not type anything — just click the confirm Add task button
    const confirmBtns = screen.getAllByRole('button', { name: /^Add task$/i });
    const confirmBtn = confirmBtns.find((b) => !b.className.includes('w-full'));
    await act(async () => { fireEvent.click(confirmBtn ?? confirmBtns[0]); });

    expect(screen.getByPlaceholderText('Task title…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /AI refine/i })).not.toBeInTheDocument();
  });

  it('clicking an existing card opens the task modal', async () => {
    await renderKanban();
    fireEvent.click(screen.getByRole('button', { name: 'Implement Dark Mode' }));
    const dialog = screen.getByRole('dialog', { name: 'Task details' });
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(screen.getByDisplayValue('Implement Dark Mode')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI refine/i })).toBeInTheDocument();
  });
});
