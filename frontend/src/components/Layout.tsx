import React from 'react';
import {
  LayoutDashboard,
  Kanban,
  BarChart3,
  Bell,
  Search,
  X,
  LogOut,
  Menu,
  Github,
  Calendar,
  MessageSquare,
  Target,
  Clock,
  UserPlus,
  Users,
  GitPullRequest,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../AppContext';
import { cn } from '../lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import ThemeToggle from './ThemeToggle';
import TeamChatDock from './TeamChatDock';
import ProfileDropdown from './ProfileDropdown';
import ProjectsSidebarBlock from './ProjectsSidebarBlock';
import LayoutSearchResults from './LayoutSearchResults';
import AdminCreateUserModal from './AdminCreateUserModal';
import CalendarIntegrationModal from './CalendarIntegrationModal';
import GithubIntegrationModal from './GithubIntegrationModal';
import { useAuth } from './AuthProvider';
import type { AppView } from '../App';

interface LayoutProps {
  children: React.ReactNode;
  currentView: AppView;
  onViewChange: (view: AppView) => void;
}

export default function Layout({ children, currentView, onViewChange }: LayoutProps) {
  const {
    notifications,
    markNotificationAsRead,
    globalSearchQuery,
    setGlobalSearchQuery,
    openTaskOnBoard,
    githubStatus,
    refreshGithubStatus,
    currentUser,
    apiOnline,
  } = useApp();
  const { logout } = useAuth();
  const [isNotificationsOpen, setIsNotificationsOpen] = React.useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(() => window.innerWidth >= 900);
  const [adminUserModalOpen, setAdminUserModalOpen] = React.useState(false);
  const [calendarModalOpen, setCalendarModalOpen] = React.useState(false);
  const [githubResult, setGithubResult] = React.useState(() => new URLSearchParams(location.search).get('github'));
  const [githubModalOpen, setGithubModalOpen] = React.useState(Boolean(githubResult));
  React.useEffect(() => {
    if (!githubResult) return;
    const url = new URL(location.href);
    url.searchParams.delete('github');
    history.replaceState(history.state, '', url);
  }, [githubResult]);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const searchInput = React.useRef<HTMLInputElement>(null);
  const closeSearch = () => { setSearchOpen(false); setGlobalSearchQuery(''); };
  React.useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);
  React.useEffect(() => {
    setSearchOpen(false);
    contentRef.current?.scrollTo?.(0, 0);
  }, [currentView]);

  React.useEffect(() => {
    const desktop = window.matchMedia('(min-width: 900px)');
    const syncSidebar = () => setIsSidebarOpen(desktop.matches);
    desktop.addEventListener('change', syncSidebar);
    return () => desktop.removeEventListener('change', syncSidebar);
  }, []);
  const myNotifications = React.useMemo(
    () =>
      !currentUser?.id ? notifications : notifications.filter((n) => n.userId === currentUser.id),
    [notifications, currentUser?.id],
  );
  const unreadCount = myNotifications.filter((n) => !n.read).length;

  return (
    <div className="flex h-dvh bg-kf-soft-gray text-kf-charcoal font-sans overflow-hidden">
      <aside
        className={cn(
          'border-r border-kf-divider-gray bg-kf-sidebar overflow-y-auto no-scrollbar flex flex-col shrink-0 z-40 fixed min-[900px]:relative h-full shadow-[var(--shadow-kf-subtle)]',
          isSidebarOpen ? 'w-60 min-[900px]:w-[224px]' : 'w-0 -translate-x-full md:w-0 invisible border-none',
        )}
      >
        <div className="p-3 pt-5">
          <ProfileDropdown />
          <nav className="space-y-1 mt-6" aria-label="Primary" onClick={() => {
            if (window.innerWidth < 900) setIsSidebarOpen(false);
          }}>
            <div className="section-label mb-2">Workspace</div>
            <SidebarItem
              icon={<LayoutDashboard size={20} strokeWidth={1.75} />}
              label="Dashboard"
              active={currentView === 'dashboard'}
              onClick={() => onViewChange('dashboard')}
            />
            <SidebarItem
              icon={<Kanban size={20} strokeWidth={1.75} />}
              label="Board"
              active={currentView === 'kanban'}
              onClick={() => onViewChange('kanban')}
            />
            <SidebarItem
              icon={<Calendar size={20} strokeWidth={1.75} />}
              label="Calendar"
              active={currentView === 'calendar'}
              onClick={() => onViewChange('calendar')}
            />
            <SidebarItem
              icon={<Users size={20} strokeWidth={1.75} />}
              label="Collaboration"
              active={currentView === 'collaboration'}
              onClick={() => onViewChange('collaboration')}
            />
            <SidebarItem
              icon={<GitPullRequest size={20} strokeWidth={1.75} />}
              label="Reviews"
              active={currentView === 'reviews'}
              onClick={() => onViewChange('reviews')}
            />
            <SidebarItem
              icon={<BarChart3 size={20} strokeWidth={1.75} />}
              label="Reporting"
              active={currentView === 'reporting'}
              onClick={() => onViewChange('reporting')}
            />
            <SidebarItem
              icon={<Target size={20} strokeWidth={1.75} />}
              label="Personal todos"
              active={currentView === 'todos'}
              onClick={() => onViewChange('todos')}
            />
            <SidebarItem
              icon={<Clock size={20} strokeWidth={1.75} />}
              label="Time"
              active={currentView === 'time'}
              onClick={() => onViewChange('time')}
            />
          </nav>
        </div>

        <div className="px-3">
          <ProjectsSidebarBlock onSelectProject={() => { onViewChange('kanban'); if (window.innerWidth < 900) setIsSidebarOpen(false); }} />

          <div className="px-1 py-4">
            <div className="section-label mb-3">Integrations</div>
            <div className="space-y-4">
              <div className="rounded-xl border border-kf-divider-gray bg-kf-soft-gray/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded-[10px] bg-kf-warm-gray border border-kf-divider-gray text-kf-icon-secondary shrink-0">
                      <Github size={14} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-kf-slate truncate">GitHub</div>
                      <div className="text-[10px] text-kf-secondary-text truncate">
                        {githubStatus.connected
                          ? `${githubStatus.owner}/${githubStatus.repo} · ${githubStatus.defaultBranch}`
                          : githubStatus.configured
                            ? 'Connection failed'
                          : apiOnline
                            ? 'Connect a repo'
                            : 'API offline'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshGithubStatus()}
                    className="p-2 text-kf-slate hover:text-kf-meta-blue"
                    aria-label="Refresh GitHub connection"
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
                <div className="flex items-center gap-1.5 mt-2">
                  <span
                    className={cn(
                      'w-1.5 h-1.5 rounded-full',
                      githubStatus.connected ? 'bg-kf-success' : 'bg-kf-warning',
                    )}
                  />
                  <span className="text-[10px] uppercase tracking-wide text-kf-slate">
                    {githubStatus.connected ? 'Connected' : 'Disconnected'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setGithubModalOpen(true)}
                    className="ml-auto text-[10px] font-medium text-kf-meta-blue hover:underline"
                  >
                    {githubStatus.configured ? 'Manage' : 'Connect'}
                  </button>
                </div>
              </div>
              <button type="button" className="w-full" onClick={() => setCalendarModalOpen(true)}>
                <ConnectorItem icon={<Calendar size={14} />} label="Task dates" status="Export" />
              </button>
              <ConnectorItem icon={<MessageSquare size={14} />} label="Team chat" status="Top bar" />
            </div>
          </div>
        </div>

        <div className="mt-auto p-4 border-t border-kf-divider-gray flex items-center gap-3">
          <button
            type="button"
            onClick={logout}
            className="kf-nav-link text-xs text-kf-secondary-text hover:text-kf-error inline-flex items-center gap-2"
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>

      <main className="workspace flex-1 flex flex-col overflow-hidden relative min-w-0">
        {isSidebarOpen && (
          <div
            className="min-[900px]:hidden absolute inset-0 bg-kf-overlay backdrop-blur-sm z-30"
            onClick={() => setIsSidebarOpen(false)}
            aria-hidden
          />
        )}

        <header className="workspace-header h-14 px-3 sm:px-5 lg:px-7 flex items-center justify-between z-10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => { closeSearch(); setIsSidebarOpen(!isSidebarOpen); }}
              className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-[12px] hover:bg-kf-warm-gray transition-colors text-kf-slate"
              aria-label="Toggle menu"
              aria-expanded={isSidebarOpen}
            >
              <Menu size={22} strokeWidth={1.75} />
            </button>
            <h1 className="font-mono text-xs text-kf-slate truncate">
              <span className="brand-prefix">Kanflow &nbsp;/&nbsp;</span> <span className="text-kf-charcoal capitalize">{currentView === 'kanban' ? 'Board' : currentView}</span>
            </h1>
          </div>

          <div className="workspace-actions flex items-center gap-2 lg:gap-3 shrink-0">
            <button type="button" className="compact-search" aria-label="Search all projects" aria-expanded={searchOpen}
              onClick={() => searchOpen ? closeSearch() : setSearchOpen(true)}>
              {searchOpen ? <X size={18}/> : <Search size={18}/>}
            </button>
            {searchOpen && <div className="search-dismiss" onClick={closeSearch}/>}
            <div className={cn("workspace-search relative group min-w-0", searchOpen && 'expanded')}
              onKeyDown={e => { if (e.key === 'Escape') closeSearch(); }}>
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-kf-icon-secondary pointer-events-none"
                size={18}
                strokeWidth={1.75}
              />
              <input
                type="search" ref={searchInput} aria-label="Search tasks across projects"
                placeholder="Search all projects…"
                className="kf-input pl-10 pr-4 py-2 text-sm w-full rounded-full border-kf-divider-gray"
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                aria-autocomplete="list"
                aria-controls="kanflow-global-search-results"
              />
              <LayoutSearchResults
                query={globalSearchQuery}
                open={globalSearchQuery.trim().length > 0}
                onClose={() => setGlobalSearchQuery('')}
                onPickTask={(id) => {
                  openTaskOnBoard(id);
                  closeSearch();
                }}
              />
            </div>

            {currentUser?.role === 'Admin' && (
              <button
                type="button"
                aria-label="Create database user"
                title={apiOnline ? 'Create database user' : 'API offline — connect server to create users'}
                disabled={!apiOnline}
                onClick={() => apiOnline && setAdminUserModalOpen(true)}
                className="admin-action flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-kf-meta-blue hover:bg-kf-baby-blue/40 rounded-full border border-kf-meta-blue/25 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <UserPlus size={16} strokeWidth={1.75} />
                <span>User</span>
              </button>
            )}

            <TeamChatDock onOpen={closeSearch} />
            <ThemeToggle />
            <div className="relative">
              <button
                type="button"
                className="relative bg-kf-white border border-kf-divider-gray p-2 flex items-center justify-center text-kf-icon-secondary hover:bg-kf-warm-gray rounded-[12px] transition-colors"
                onClick={() => { closeSearch(); setIsNotificationsOpen(!isNotificationsOpen); }}
                aria-expanded={isNotificationsOpen}
                aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
              >
                <Bell size={20} strokeWidth={1.75} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-3 h-3 bg-kf-meta-blue rounded-full border-2 border-kf-white" />
                )}
              </button>

              <AnimatePresence>
                {isNotificationsOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setIsNotificationsOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.98 }}
                      transition={{ duration: 0.15 }}
                      className="absolute right-0 top-12 w-[min(100vw-2rem,22rem)] kf-card-elevated z-30 flex flex-col max-h-[min(400px,calc(100dvh-5rem))] overflow-hidden rounded-[20px]"
                    >
                      <div className="p-4 border-b border-kf-divider-gray flex items-center justify-between">
                        <span className="text-sm font-medium text-kf-charcoal">Notifications</span>
                        <button
                          type="button"
                          className="text-xs text-kf-link font-medium hover:underline"
                          onClick={() => myNotifications.forEach((n) => !n.read && markNotificationAsRead(n.id))}
                        >
                          Mark all read
                        </button>
                      </div>
                      <div className="flex-1 overflow-y-auto custom-scrollbar">
                        {myNotifications.length === 0 ? (
                          <div className="p-8 text-center text-kf-slate text-sm">No notifications yet.</div>
                        ) : (
                          myNotifications.map((n) => (
                            <div
                              key={n.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => markNotificationAsRead(n.id)}
                              onKeyDown={(e) => e.key === 'Enter' && markNotificationAsRead(n.id)}
                              className={cn(
                                'p-4 border-b border-kf-divider-gray cursor-pointer hover:bg-kf-soft-gray transition-colors text-left',
                                !n.read && 'bg-kf-baby-blue/50',
                              )}
                            >
                              <div className="text-sm font-medium text-kf-charcoal">{n.title}</div>
                              <div className="text-xs text-kf-slate mt-1 leading-relaxed">{n.message}</div>
                              <div className="text-xs text-kf-secondary-text mt-2">
                                {new Date(n.createdAt).toLocaleTimeString()}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <div ref={contentRef} className="workspace-content flex-1 min-h-0 overflow-auto px-4 py-4 md:px-6 lg:px-8 md:pt-7 w-full mx-auto custom-scrollbar">
          {children}
        </div>

        {adminUserModalOpen && <AdminCreateUserModal onClose={() => setAdminUserModalOpen(false)} />}
        {calendarModalOpen && <CalendarIntegrationModal onClose={() => setCalendarModalOpen(false)} />}
        {githubModalOpen && <GithubIntegrationModal
          result={githubResult}
          online={apiOnline}
          status={githubStatus}
          onClose={() => { setGithubModalOpen(false); setGithubResult(null); }}
          onChanged={refreshGithubStatus}
        />}
      </main>
    </div>
  );
}

function SidebarItem({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-3 px-1.5 py-1 rounded-xl transition-colors text-[13px] font-medium min-h-[42px]',
        active
          ? 'bg-kf-warm-gray text-kf-charcoal'
          : 'text-kf-icon-secondary hover:bg-kf-warm-gray',
      )}
    >
      <span className={cn("icon-tile", active && "selected")}>{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function ConnectorItem({ icon, label, status }: { icon: React.ReactNode; label: string; status: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <div className="p-2 rounded-[10px] bg-kf-warm-gray border border-kf-divider-gray text-kf-icon-secondary shrink-0">
          {icon}
        </div>
        <span className="text-xs font-medium text-kf-slate truncate">{label}</span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="w-1.5 h-1.5 bg-kf-success rounded-full" />
        <span className="text-[10px] font-medium text-kf-success uppercase tracking-wide">{status}</span>
      </div>
    </div>
  );
}
