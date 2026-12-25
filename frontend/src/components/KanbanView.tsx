import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import {
  Plus,
  CircleDashed, CircleCheck, CircleDot, ScanEye, Columns3, List, UserRound, ArrowDownWideNarrow, SlidersHorizontal, UserPlus,
  Calendar,
  MessageSquare,

  Sparkles,
  Link as LinkIcon,
  Filter,
  Trash2,
  ChevronDown,
  Search,
  X,
  LayoutGrid,
  Rows3,
} from 'lucide-react';
import { cn, formatDate } from '../lib/utils';
import Avatar from './Avatar';
import { motion, AnimatePresence } from 'framer-motion';
import { type Priority, type Task } from '../types';
import TaskModal from './TaskModal';
import InviteTeamModal from './InviteTeamModal';

// ── Board filter / view preferences ─────────────────────────────────────────

const VIEW_OPTIONS_KEY = 'kanflow:kanbanViewOptions';

type BoardSort = 'manual' | 'dueSoon' | 'priorityDesc';

interface BoardFilters {
  search: string;
  priority: { low: boolean; medium: boolean; high: boolean };
  assignee: 'any' | 'unassigned' | string;
  tagKeys: string[];
  hideCompleted: boolean;
  overdueOnly: boolean;
}

interface BoardViewOptions {
  cardDensity: 'comfortable' | 'compact';
  columnWidth: 'narrow' | 'medium' | 'wide';
  showTagsOnCards: boolean;
  showMetaOnCards: boolean;
  sortWithinColumn: BoardSort;
}

const DEFAULT_FILTERS: BoardFilters = {
  search: '',
  priority: { low: true, medium: true, high: true },
  assignee: 'any',
  tagKeys: [],
  hideCompleted: false,
  overdueOnly: false,
};

const DEFAULT_VIEW: BoardViewOptions = {
  cardDensity: 'comfortable',
  columnWidth: 'medium',
  showTagsOnCards: true,
  showMetaOnCards: true,
  sortWithinColumn: 'manual',
};

function filtersStorageKey(projectId: string) {
  return `kanflow:kanbanFilters:${projectId}`;
}

function loadViewOptions(): BoardViewOptions {
  if (typeof localStorage === 'undefined') return DEFAULT_VIEW;
  try {
    const raw = localStorage.getItem(VIEW_OPTIONS_KEY);
    if (!raw) return DEFAULT_VIEW;
    return { ...DEFAULT_VIEW, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_VIEW;
  }
}

function loadFiltersForProject(projectId: string): BoardFilters {
  if (typeof sessionStorage === 'undefined') return DEFAULT_FILTERS;
  try {
    const raw = sessionStorage.getItem(filtersStorageKey(projectId));
    if (!raw) return DEFAULT_FILTERS;
    const parsed = JSON.parse(raw) as Partial<BoardFilters>;
    return {
      ...DEFAULT_FILTERS,
      ...parsed,
      priority: { ...DEFAULT_FILTERS.priority, ...parsed.priority },
    };
  } catch {
    return DEFAULT_FILTERS;
  }
}

function taskMatchesFilters(
  task: Task,
  f: BoardFilters,
  doneColumnId: string | null,
  now: number,
  globalSearch: string,
): boolean {
  const qGlobal = globalSearch.trim().toLowerCase();
  if (qGlobal) {
    const hayG = `${task.title}\n${task.description}\n${task.tags.join(' ')}`.toLowerCase();
    if (!hayG.includes(qGlobal)) return false;
  }
  const q = f.search.trim().toLowerCase().replace(/^#(?=[a-f0-9]+$)/, '');
  if (q) {
    const hay = `${task.id}\n${task.title}\n${task.description}\n${task.tags.join(' ')}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }

  const allPri = f.priority.low && f.priority.medium && f.priority.high;
  if (!allPri && !f.priority[task.priority]) return false;

  if (f.assignee === 'unassigned') {
    if (task.assigneeId) return false;
  } else if (f.assignee !== 'any') {
    if (task.assigneeId !== f.assignee) return false;
  }

  if (f.tagKeys.length > 0) {
    const has = f.tagKeys.some((tag) => task.tags.includes(tag));
    if (!has) return false;
  }

  if (f.hideCompleted && doneColumnId != null && task.status === doneColumnId) return false;

  if (f.overdueOnly) {
    const done = doneColumnId != null && task.status === doneColumnId;
    if (!task.dueDate || task.dueDate >= now || done) return false;
  }

  return true;
}

function sortColumnTasks(tasks: Task[], sort: BoardSort): Task[] {
  const arr = [...tasks];
  if (sort === 'manual') {
    arr.sort((a, b) => a.createdAt - b.createdAt);
    return arr;
  }
  if (sort === 'dueSoon') {
    arr.sort((a, b) => {
      const ad = a.dueDate ?? Number.POSITIVE_INFINITY;
      const bd = b.dueDate ?? Number.POSITIVE_INFINITY;
      if (ad !== bd) return ad - bd;
      return a.createdAt - b.createdAt;
    });
    return arr;
  }
  const rank = (p: Priority) => (p === 'high' ? 0 : p === 'medium' ? 1 : 2);
  arr.sort((a, b) => {
    const pr = rank(a.priority) - rank(b.priority);
    if (pr !== 0) return pr;
    return a.createdAt - b.createdAt;
  });
  return arr;
}

function filtersActive(f: BoardFilters, globalSearch: string): boolean {
  if (globalSearch.trim()) return true;
  if (f.search.trim()) return true;
  if (!f.priority.low || !f.priority.medium || !f.priority.high) return true;
  if (f.assignee !== 'any') return true;
  if (f.tagKeys.length > 0) return true;
  if (f.hideCompleted) return true;
  if (f.overdueOnly) return true;
  return false;
}

function countActiveFilterBits(f: BoardFilters, globalSearch: string): number {
  let n = 0;
  if (globalSearch.trim()) n++;
  if (f.search.trim()) n++;
  if (!f.priority.low || !f.priority.medium || !f.priority.high) n++;
  if (f.assignee !== 'any') n++;
  if (f.tagKeys.length > 0) n++;
  if (f.hideCompleted) n++;
  if (f.overdueOnly) n++;
  return n;
}

const COLUMN_WIDTH: Record<BoardViewOptions['columnWidth'], string> = {
  narrow: 'w-[min(100%,17rem)]',
  medium: 'board-auto',
  wide: 'w-[min(100%,26rem)]',
};

export default function KanbanView({ onCalendar }: { onCalendar?: () => void } = {}) {
  const {
    tasks,
    projects,
    users,
    activeProjectId,
    addTask,
    deleteTask,
    globalSearchQuery,
    pendingOpenTaskId,
    clearPendingOpenTask,
    resolveTaskId,
  } = useApp();
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const focusNewTask = useCallback((input: HTMLInputElement | null) => {
    input?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, []);
  const [listMode, setListMode] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [isAddingTask, setIsAddingTask] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [filters, setFilters] = useState<BoardFilters>(DEFAULT_FILTERS);
  const [viewOptions, setViewOptions] = useState<BoardViewOptions>(() => loadViewOptions());
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const viewWrapRef = useRef<HTMLDivElement>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId);
  const doneColumnId = useMemo(() => {
    if (!activeProject?.columns.length) return null;
    const sorted = [...activeProject.columns].sort((a, b) => a.order - b.order);
    return sorted[sorted.length - 1]?.id ?? null;
  }, [activeProject]);

  useEffect(() => {
    if (!activeProjectId) return;
    setFilters(loadFiltersForProject(activeProjectId));
  }, [activeProjectId]);

  useEffect(() => {
    if (!activeProjectId) return;
    try {
      sessionStorage.setItem(filtersStorageKey(activeProjectId), JSON.stringify(filters));
    } catch {
      /* ignore */
    }
  }, [filters, activeProjectId]);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_OPTIONS_KEY, JSON.stringify(viewOptions));
    } catch {
      /* ignore */
    }
  }, [viewOptions]);

  useEffect(() => {
    if (!filterOpen && !viewOpen) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (filterWrapRef.current?.contains(t) || viewWrapRef.current?.contains(t)) return;
      setFilterOpen(false);
      setViewOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setFilterOpen(false); setViewOpen(false); }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', escape);
    };
  }, [filterOpen, viewOpen]);

  useEffect(() => {
    if (!pendingOpenTaskId || !activeProjectId) return;
    const resolved = resolveTaskId(pendingOpenTaskId);
    const t = tasks.find((x) => x.id === resolved || x.id === pendingOpenTaskId);
    if (!t || t.projectId !== activeProjectId) return;
    setSelectedTaskId(t.id);
    clearPendingOpenTask();
  }, [pendingOpenTaskId, activeProjectId, tasks, clearPendingOpenTask, resolveTaskId]);

  useEffect(() => {
    if (!selectedTaskId) return;
    const resolved = resolveTaskId(selectedTaskId);
    if (resolved === selectedTaskId) return;
    if (tasks.some((t) => t.id === resolved)) setSelectedTaskId(resolved);
  }, [selectedTaskId, tasks, resolveTaskId]);

  const now = Date.now();
  const projectTasks = useMemo(
    () => tasks.filter((t) => t.projectId === activeProjectId),
    [tasks, activeProjectId],
  );

  const filteredTasks = useMemo(
    () => projectTasks.filter((t) => taskMatchesFilters(t, filters, doneColumnId, now, globalSearchQuery)),
    [projectTasks, filters, doneColumnId, now, globalSearchQuery],
  );

  const allTags = useMemo(() => {
    const s = new Set<string>();
    for (const t of projectTasks) for (const tag of t.tags) s.add(tag);
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [projectTasks]);

  const teamMembers = useMemo(() => {
    if (!activeProject) return [];
    const ids = Array.from(new Set([activeProject.ownerId, ...(activeProject.memberIds ?? [])].filter(Boolean)));
    return ids
      .map((id) => users.find((u) => u.id === id))
      .filter((u): u is (typeof users)[number] => Boolean(u))
      .slice(0, 8);
  }, [activeProject, users]);

  const filterCount = countActiveFilterBits(filters, globalSearchQuery);
  const hasFilters = filtersActive(filters, globalSearchQuery);

  const clearFilters = useCallback(() => setFilters(DEFAULT_FILTERS), []);

  const toggleTagFilter = useCallback((tag: string) => {
    setFilters((prev) => ({
      ...prev,
      tagKeys: prev.tagKeys.includes(tag) ? prev.tagKeys.filter((x) => x !== tag) : [...prev.tagKeys, tag],
    }));
  }, []);

  if (!activeProject) {
    return (
      <div className="p-20 text-center text-kf-slate text-lg font-medium animate-pulse">
        Select or create a project to open the board.
      </div>
    );
  }

  const handleAddTask = (columnId: string) => {
    if (!newTaskTitle.trim()) return;
    const id = addTask({
      title: newTaskTitle,
      description: '',
      status: columnId,
      priority: 'medium',
      projectId: activeProjectId!,
      tags: [],
      dependencies: [],
    });
    setNewTaskTitle('');
    setIsAddingTask(null);
    setSelectedTaskId(id);
  };

  const overdue = projectTasks.filter(t => t.dueDate && t.dueDate < now && t.status !== doneColumnId).length;
  const completed = projectTasks.filter(t => t.status === doneColumnId).length;

  return (
    <div className="board h-full flex flex-col gap-5">
      <div className="flex flex-wrap justify-between items-end gap-4">
        <div className="min-w-0">
          <h2 className="text-[28px] md:text-[38px] leading-tight tracking-[-0.045em] break-words" title={activeProject.description}>{activeProject.name}</h2>
          <p className="font-mono text-xs text-kf-slate mt-2">
            {hasFilters && `${filteredTasks.length} of `}{projectTasks.length} tasks · {completed} completed · {overdue} overdue
          </p>
        </div>
        <div className="board-actions flex flex-wrap gap-3 items-center">
          <div className="mode-switch" role="group" aria-label="Task layout">
            <button aria-pressed={!listMode} onClick={() => setListMode(false)}><Columns3 size={15}/>Board</button>
            <button aria-pressed={listMode} onClick={() => setListMode(true)}><List size={15}/>List</button>
            {onCalendar && <button aria-pressed={false} onClick={onCalendar}><Calendar size={15}/>Calendar</button>}
          </div>
          <button className="kf-btn-primary text-xs font-semibold px-4" aria-label="New task" title="New task" disabled={!activeProject.columns.length}
            onClick={() => setIsAddingTask(activeProject.columns[0].id)}>
            <Plus size={16}/><span>New task</span>
          </button>
        </div>
      </div>
      <div className="board-tools">
        <label className="tool board-search">
          <Search size={15}/>
          <input type="search" aria-label="Search board" placeholder="Task or ID" value={filters.search}
            onChange={e => setFilters({ ...filters, search: e.target.value })}/>
        </label>
        <label className="tool hidden lg:flex">
          <UserRound size={14}/>
          <select aria-label="Filter by assignee" value={filters.assignee} onChange={e => setFilters({...filters, assignee: e.target.value})}>
            <option value="any">Assignee</option>
            <option value="unassigned">Unassigned</option>
            {users.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
          </select>
          <ChevronDown size={12}/>
        </label>
        <div ref={filterWrapRef}>
          <button
            type="button"
            aria-expanded={filterOpen}
            aria-haspopup="true"
            onClick={() => {
              setViewOpen(false);
              setFilterOpen((o) => !o);
            }}
            className={cn(
              'tool',
              hasFilters && '!border-kf-meta-blue-light/60 !bg-white/10',
            )}
          >
            <Filter size={16} />
            Filter
            {filterCount > 0 && (
              <span className="min-w-[1.25rem] h-5 px-1 rounded-full bg-kf-meta-blue-light text-kf-white text-[10px] font-bold flex items-center justify-center">
                {filterCount}
              </span>
            )}
          </button>
          {filterOpen && (
            <div
              role="region"
              aria-label="Board filters"
              className="board-popover absolute right-0 z-40 mt-2 w-[min(100vw-2rem,22rem)] rounded-2xl border border-kf-divider-gray bg-kf-white shadow-2xl p-4 text-kf-charcoal"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-kf-slate">Filters</span>
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  className="p-1 rounded-lg text-kf-icon-secondary hover:bg-kf-warm-gray hover:text-kf-charcoal"
                  aria-label="Close filters"
                >
                  <X size={16} />
                </button>
              </div>

              <span className="block text-[11px] font-medium text-kf-slate mb-2">Priority</span>
              <div className="flex flex-wrap gap-2 mb-4">
                {(['low', 'medium', 'high'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({
                        ...prev,
                        priority: { ...prev.priority, [p]: !prev.priority[p] },
                      }))
                    }
                    className={cn(
                      'px-3 py-1.5 rounded-full text-xs font-semibold capitalize border transition-colors',
                      filters.priority[p]
                        ? 'border-kf-meta-blue/40 bg-kf-baby-blue/50 text-kf-meta-blue'
                        : 'border-kf-divider-gray bg-kf-warm-gray text-kf-slate line-through decoration-kf-slate/50',
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>

              <label className="block text-[11px] font-medium text-kf-slate mb-1">Assignee</label>
              <select
                className="kf-input text-sm w-full mb-4"
                value={filters.assignee}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    assignee: e.target.value as BoardFilters['assignee'],
                  }))
                }
              >
                <option value="any">Anyone</option>
                <option value="unassigned">Unassigned</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>

              {allTags.length > 0 && (
                <>
                  <span className="block text-[11px] font-medium text-kf-slate mb-2">Tags (match any)</span>
                  <div className="flex flex-wrap gap-1.5 mb-4 max-h-24 overflow-y-auto custom-scrollbar pr-1">
                    {allTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTagFilter(tag)}
                        className={cn(
                          'text-[10px] font-medium px-2 py-1 rounded-full border transition-colors',
                          filters.tagKeys.includes(tag)
                            ? 'border-kf-meta-blue bg-kf-meta-blue text-kf-white'
                            : 'border-kf-divider-gray bg-kf-soft-gray text-kf-slate hover:border-kf-meta-blue/30',
                        )}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <label className="flex items-center gap-2 text-sm text-kf-charcoal mb-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-kf-divider-gray text-kf-meta-blue focus:ring-kf-meta-blue/30"
                  checked={filters.hideCompleted}
                  onChange={(e) => setFilters((p) => ({ ...p, hideCompleted: e.target.checked }))}
                />
                Hide completed column tasks
              </label>
              <label className="flex items-center gap-2 text-sm text-kf-charcoal mb-4 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-kf-divider-gray text-kf-meta-blue focus:ring-kf-meta-blue/30"
                  checked={filters.overdueOnly}
                  onChange={(e) => setFilters((p) => ({ ...p, overdueOnly: e.target.checked }))}
                />
                Overdue only
              </label>

              <div className="flex gap-2 pt-2 border-t border-kf-divider-gray">
                <button type="button" onClick={clearFilters} className="kf-btn-secondary text-xs !py-2 flex-1">
                  Reset filters
                </button>
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  className="kf-btn-primary text-xs !py-2 flex-1"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>

        <div ref={viewWrapRef}>
          <button
            type="button"
            aria-expanded={viewOpen}
            aria-haspopup="true"
            onClick={() => {
              setFilterOpen(false);
              setViewOpen((o) => !o);
            }}
            className="tool"
          >
            <SlidersHorizontal size={15} />
            View
            <ChevronDown size={16} className={cn('transition-transform', viewOpen && 'rotate-180')} />
          </button>
          {viewOpen && (
            <div
              role="region"
              aria-label="Board view options"
              className="board-popover absolute right-0 z-40 mt-2 w-[min(100vw-2rem,20rem)] rounded-2xl border border-kf-divider-gray bg-kf-white shadow-2xl p-4 text-kf-charcoal"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-kf-slate">View</span>
                <button
                  type="button"
                  onClick={() => setViewOpen(false)}
                  className="p-1 rounded-lg text-kf-icon-secondary hover:bg-kf-warm-gray"
                  aria-label="Close view options"
                >
                  <X size={16} />
                </button>
              </div>

              <span className="block text-[11px] font-medium text-kf-slate mb-1.5">Card density</span>
              <div className="flex rounded-xl border border-kf-divider-gray p-0.5 mb-4 bg-kf-soft-gray">
                <button
                  type="button"
                  onClick={() => setViewOptions((v) => ({ ...v, cardDensity: 'comfortable' }))}
                  className={cn(
                    'flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors',
                    viewOptions.cardDensity === 'comfortable'
                      ? 'bg-kf-white text-kf-charcoal shadow-sm'
                      : 'text-kf-slate hover:text-kf-charcoal',
                  )}
                >
                  <Rows3 size={14} />
                  Comfortable
                </button>
                <button
                  type="button"
                  onClick={() => setViewOptions((v) => ({ ...v, cardDensity: 'compact' }))}
                  className={cn(
                    'flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors',
                    viewOptions.cardDensity === 'compact'
                      ? 'bg-kf-white text-kf-charcoal shadow-sm'
                      : 'text-kf-slate hover:text-kf-charcoal',
                  )}
                >
                  <LayoutGrid size={14} />
                  Compact
                </button>
              </div>

              <label className="block text-[11px] font-medium text-kf-slate mb-1">Column width</label>
              <select
                className="kf-input text-sm w-full mb-4"
                value={viewOptions.columnWidth}
                onChange={(e) =>
                  setViewOptions((v) => ({
                    ...v,
                    columnWidth: e.target.value as BoardViewOptions['columnWidth'],
                  }))
                }
              >
                <option value="narrow">Narrow</option>
                <option value="medium">Medium</option>
                <option value="wide">Wide</option>
              </select>

              <label className="block text-[11px] font-medium text-kf-slate mb-1.5">Sort tasks in columns</label>
              <select
                className="kf-input text-sm w-full mb-4"
                value={viewOptions.sortWithinColumn}
                onChange={(e) =>
                  setViewOptions((v) => ({
                    ...v,
                    sortWithinColumn: e.target.value as BoardSort,
                  }))
                }
              >
                <option value="manual">Manual (created order)</option>
                <option value="dueSoon">Due date (soonest first)</option>
                <option value="priorityDesc">Priority (high first)</option>
              </select>

              <label className="flex items-center gap-2 text-sm mb-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-kf-divider-gray text-kf-meta-blue"
                  checked={viewOptions.showTagsOnCards}
                  onChange={(e) => setViewOptions((v) => ({ ...v, showTagsOnCards: e.target.checked }))}
                />
                Show tags on cards
              </label>
              <label className="flex items-center gap-2 text-sm mb-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded border-kf-divider-gray text-kf-meta-blue"
                  checked={viewOptions.showMetaOnCards}
                  onChange={(e) => setViewOptions((v) => ({ ...v, showMetaOnCards: e.target.checked }))}
                />
                Show due date and activity row
              </label>

              <button
                type="button"
                onClick={() => {
                  setViewOptions(DEFAULT_VIEW);
                  try {
                    localStorage.removeItem(VIEW_OPTIONS_KEY);
                  } catch {
                    /* ignore */
                  }
                }}
                className="mt-3 w-full kf-btn-secondary text-xs !py-2"
              >
                Reset view to defaults
              </button>
            </div>
          )}
        </div>
        <label className="tool hidden sm:flex">
          <ArrowDownWideNarrow size={15}/>
          <select aria-label="Sort tasks" value={viewOptions.sortWithinColumn}
            onChange={e => setViewOptions({...viewOptions, sortWithinColumn: e.target.value as BoardSort})}>
            <option value="manual">Manual</option>
            <option value="dueSoon">Due date</option>
            <option value="priorityDesc">Priority</option>
          </select>
          <ChevronDown size={12}/>
        </label>
        <button className="ml-auto flex items-center gap-2 text-xs text-kf-slate hover:text-kf-charcoal" onClick={() => setInviteOpen(true)} aria-label="Invite teammates">
          <span className="hidden sm:flex -space-x-1.5">
            {teamMembers.slice(0, 4).map(u => <Avatar key={u.id} name={u.name} src={u.avatar} className="size-7 text-[10px] border-2 border-kf-soft-gray"/>)}
          </span>
          <UserPlus size={16}/><span className="hidden xl:inline">Invite</span>
        </button>
      </div>

      <div className={cn("lanes custom-scrollbar", listMode && "list-mode")}>
        {activeProject.columns.map((column, index) => {
          const StatusIcon = column.id === doneColumnId ? CircleCheck : index === 0 ? CircleDashed : index === 1 ? CircleDot : ScanEye;
          const columnTasks = sortColumnTasks(
            filteredTasks.filter((t) => t.status === column.id),
            viewOptions.sortWithinColumn,
          );
          const totalInColumn = projectTasks.filter((t) => t.status === column.id).length;

          return (
            <div
              key={column.id}
              className={cn(COLUMN_WIDTH[viewOptions.columnWidth], 'lane')}
            >
              <div className="flex items-center justify-between mb-3 mt-1 px-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="icon-tile"><StatusIcon size={16}/></span>
                  <h3 className="font-medium text-sm text-kf-charcoal truncate">{column.title}</h3>
                  <span className="bg-kf-warm-gray text-kf-slate text-xs font-medium px-1.5 py-0.5 rounded-full border border-kf-divider-gray shrink-0">
                    {columnTasks.length}
                    {hasFilters && totalInColumn !== columnTasks.length ? (
                      <span className="text-kf-secondary-text font-normal">/{totalInColumn}</span>
                    ) : null}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={`New task in ${column.title}`}
                  onClick={() => setIsAddingTask(column.id)}
                  className="text-kf-slate hover:text-kf-charcoal p-2"
                >
                  <Plus size={16}/>
                </button>
              </div>

              <div className="lane-tasks space-y-2.5 custom-scrollbar">
                {isAddingTask === column.id && (
                  <div className="kf-card-elevated p-4 border-kf-meta-blue/25">
                    <input
                      ref={focusNewTask}
                      autoFocus
                      className="kf-input mb-4 text-sm"
                      placeholder="Task title…"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddTask(column.id)}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsAddingTask(null)}
                        className="kf-btn-secondary text-sm !py-2 !px-4"
                      >
                        Cancel
                      </button>
                      <button type="button" onClick={() => handleAddTask(column.id)} className="kf-btn-primary text-sm !py-2 !px-4">
                        Add task
                      </button>
                    </div>
                  </div>
                )}
                {columnTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    doneColumnId={doneColumnId}
                    density={viewOptions.cardDensity}
                    showTags={viewOptions.showTagsOnCards}
                    showMeta={viewOptions.showMetaOnCards}
                    onClick={() => setSelectedTaskId(task.id)}
                    onDelete={() => deleteTask(task.id)}
                  />
                ))}

                {isAddingTask !== column.id && (
                  <button
                    type="button"
                    onClick={() => setIsAddingTask(column.id)}
                    className="w-full py-3 min-h-[44px] flex items-center justify-center gap-2 text-xs text-kf-slate hover:bg-kf-white hover:text-kf-charcoal rounded-xl transition-colors group/addbtn"
                  >
                    <Plus size={18} className="group-hover/addbtn:scale-110 transition-transform" />
                    Add task
                  </button>
                )}
              </div>
            </div>
          );
        })}

      </div>

      <AnimatePresence>
        {selectedTaskId && <TaskModal taskId={selectedTaskId} onClose={() => setSelectedTaskId(null)} />}
      </AnimatePresence>

      {activeProjectId && (
        <InviteTeamModal open={inviteOpen} onClose={() => setInviteOpen(false)} projectId={activeProjectId} />
      )}
    </div>
  );
}

function TaskCard({
  task,
  doneColumnId,
  onClick,
  onDelete,
  density = 'comfortable',
  showTags = true,
  showMeta = true,
}: {
  task: Task;
  doneColumnId: string | null;
  onClick: () => void;
  onDelete: () => void;
  density?: 'comfortable' | 'compact';
  showTags?: boolean;
  showMeta?: boolean;
}) {
  const { users, tasks } = useApp();
  const assignee = users.find((u) => u.id === task.assigneeId);
  const compact = density === 'compact';

  const blockedBy = tasks.filter(
    (t) => task.dependencies?.includes(t.id) && doneColumnId != null && t.status !== doneColumnId,
  );
  const isBlocked = blockedBy.length > 0;
  const isDone = doneColumnId != null && task.status === doneColumnId;

  const overdue = task.dueDate && task.dueDate < Date.now() && !isDone;
  return (
    <motion.div layoutId={task.id} onClick={onClick}
      className={cn('task-card group', compact && 'compact')}>
      <div className="flex items-center gap-1 flex-wrap">
        {showTags && task.tags.map(tag => <span className="task-tag" key={tag}>{tag}</span>)}
        {task.aiSuggested && <Sparkles size={13} aria-label="AI suggested"/>}
        <span className="ml-auto font-mono text-[10px] text-kf-secondary-text" title={task.id}>
          #{task.id.slice(-6).toUpperCase()}
        </span>
      </div>
      <h4 className="font-medium text-[15px] leading-snug break-words">
        <button type="button" className="text-left" onClick={e => { e.stopPropagation(); onClick(); }}>{task.title}</button>
      </h4>
      {!compact && task.description && <p className="task-copy">{task.description}</p>}
      <div className="flex flex-wrap items-center gap-3 text-kf-icon-secondary text-[11px]">
        {showMeta && task.dueDate && (
          <span className={cn("flex items-center gap-1", overdue && "overdue")}>
            <Calendar size={12}/>{overdue ? 'Overdue · ' : 'Due '}{formatDate(task.dueDate).split(',')[0]}
          </span>
        )}
        <span className="flex items-center gap-1.5 capitalize">
          <span className={cn("priority-bars", task.priority)}><i/><i/><i/></span>{task.priority}
        </span>
        {isBlocked && <span className="flex items-center gap-1"><LinkIcon size={12}/>Blocked</span>}
      </div>
      <div className="task-footer">
        {assignee && <Avatar name={assignee.name} src={assignee.avatar} className="size-6 text-[9px]"/>}
        <span className="truncate">{assignee?.name ?? 'Unassigned'}</span>
        <button type="button" aria-label={`Delete ${task.title}`} onClick={e => { e.stopPropagation(); onDelete(); }}
          className="ml-auto p-1 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-kf-error pointer-coarse:opacity-100">
          <Trash2 size={13}/>
        </button>
        {showMeta && <>
          {!!task.dependencies.length && <><LinkIcon size={12}/>{task.dependencies.length}</>}
          <MessageSquare size={12}/>{task.comments.length}
        </>}
      </div>
    </motion.div>
  );
}
