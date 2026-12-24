/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AuthProvider, calendarOwner, useAuth } from './components/AuthProvider';
import { AppProvider } from './AppContext';
import Layout from './components/Layout';
import { useApp } from './AppContext';
import DashboardView from './components/DashboardView';
import CalendarView from './components/CalendarView';
import KanbanView from './components/KanbanView';
import ReportingView from './components/ReportingView';
import PersonalTodoView from './components/PersonalTodoView';
import TimeKeepingView from './components/TimeKeepingView';
import CollaborationView from './components/CollaborationView';
import ReviewsView from './components/ReviewsView';

export type AppView =
  | 'dashboard'
  | 'kanban'
  | 'calendar'
  | 'collaboration'
  | 'reviews'
  | 'reporting'
  | 'todos'
  | 'time';

function AppContent() {
  const [currentView, setCurrentView] = React.useState<AppView>('kanban');
  const owner = calendarOwner();
  const { boardNavSeq } = useApp();
  const lastNavSeq = React.useRef(0);

  React.useEffect(() => {
    if (boardNavSeq > lastNavSeq.current) {
      lastNavSeq.current = boardNavSeq;
      setCurrentView('kanban');
    }
  }, [boardNavSeq]);

  return (
    <Layout currentView={currentView} onViewChange={setCurrentView}>
      {currentView === 'dashboard' && <DashboardView />}
      {currentView === 'kanban' && <KanbanView onCalendar={() => setCurrentView('calendar')} />}
      {currentView === 'calendar' && <CalendarView key={owner} owner={owner} />}
      {currentView === 'collaboration' && <CollaborationView />}
      {currentView === 'reviews' && <ReviewsView />}
      {currentView === 'reporting' && <ReportingView />}
      {currentView === 'todos' && <PersonalTodoView />}
      {currentView === 'time' && <TimeKeepingView />}
    </Layout>
  );
}

function AuthenticatedApp() {
  const { kcUser } = useAuth();
  return (
    <AppProvider kcUser={kcUser}>
      <AppContent />
    </AppProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AuthenticatedApp />
    </AuthProvider>
  );
}
