import React from 'react';
import { AppStoreProvider, useAppStore } from './store/AppStore';
import { AppShell } from './components/common/AppShell';
import { P1ChatPage } from './pages/P1ChatPage';
import { P2KnowledgeBasePage } from './pages/P2KnowledgeBasePage';
import { P3GapConflictPage } from './pages/P3GapConflictPage';
import { P4TracePage } from './pages/P4TracePage';
import { P5HandoffPage } from './pages/P5HandoffPage';
import { P6EvalCenterPage } from './pages/P6EvalCenterPage';
import { P7DashboardPage } from './pages/P7DashboardPage';

const PageRouter: React.FC = () => {
  const { activePage, authContext } = useAppStore();

  // 员工角色强制只渲染 P1，任何情况下不暴露 HR 页面
  if (authContext.actor_role === 'employee') {
    return <P1ChatPage />;
  }

  switch (activePage) {
    case 'P1':
      return <P1ChatPage />;
    case 'P2':
      return <P2KnowledgeBasePage />;
    case 'P3':
      return <P3GapConflictPage />;
    case 'P4':
      return <P4TracePage />;
    case 'P5':
      return <P5HandoffPage />;
    case 'P6':
      return <P6EvalCenterPage />;
    case 'P7':
      return <P7DashboardPage />;
    default:
      return <P1ChatPage />;
  }
};

export const App: React.FC = () => {
  return (
    <AppStoreProvider>
      <AppShell>
        <PageRouter />
      </AppShell>
    </AppStoreProvider>
  );
};

export default App;
