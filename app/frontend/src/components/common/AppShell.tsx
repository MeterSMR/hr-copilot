import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Citrus,
  Compass,
  FlaskConical,
  Inbox,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../../store/AppStore';
import { PageId, ViewStateMode } from '../../types/contracts';
import { SegmentedControl } from './SegmentedControl';
import { AppleMenu } from './AppleMenu';
import { Toast } from './Toast';

interface NavItem {
  id: PageId;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
  readOnlyTag?: boolean;
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    personas,
    currentPersona,
    authContext,
    appMode,
    setAppMode,
    activePage,
    navigateTo,
    viewState,
    setViewState,
    switchPersona,
    toast,
  } = useAppStore();

  const role = authContext.actor_role;
  const isEmployee = role === 'employee';

  const navItems: NavItem[] =
    role === 'hrbp'
      ? [
          { id: 'P1', label: '员工对话', shortLabel: '对话', icon: <MessageSquare size={17} strokeWidth={1.75} /> },
          { id: 'P2', label: '知识库管理', shortLabel: '知识库', icon: <BookOpen size={17} strokeWidth={1.75} /> },
          { id: 'P3', label: '缺口与冲突', shortLabel: '缺口', icon: <Compass size={17} strokeWidth={1.75} /> },
          { id: 'P4', label: '执行链路', shortLabel: '链路', icon: <Activity size={17} strokeWidth={1.75} /> },
          { id: 'P5', label: '转人工处理台', shortLabel: '工单', icon: <Inbox size={17} strokeWidth={1.75} /> },
        ]
      : role === 'hr_director'
        ? [
            { id: 'P1', label: '员工对话', shortLabel: '对话', icon: <MessageSquare size={17} strokeWidth={1.75} /> },
            { id: 'P4', label: '执行链路', shortLabel: '链路', icon: <Activity size={17} strokeWidth={1.75} /> },
            { id: 'P6', label: '评测中心', shortLabel: '评测', icon: <FlaskConical size={17} strokeWidth={1.75} /> },
            { id: 'P7', label: '运营总览', shortLabel: '总览', icon: <BarChart3 size={17} strokeWidth={1.75} /> },
            { id: 'P2', label: '知识库管理', shortLabel: '知识库', icon: <BookOpen size={17} strokeWidth={1.75} />, readOnlyTag: true },
            { id: 'P3', label: '缺口与冲突', shortLabel: '缺口', icon: <Compass size={17} strokeWidth={1.75} />, readOnlyTag: true },
          ]
        : [];

  const showSyntheticBanner = activePage === 'P7' || appMode === 'replay';

  const personaMenuOptions = personas.map((p) => ({
    value: p.id,
    label: p.label,
    sublabel: p.profile
      ? `${p.profile.city} · ${p.profile.employment_type}${p.profile.level ? ` · ${p.profile.level}` : ''}`
      : p.sublabel,
    group: p.group,
    badgeText: p.profile?.confidential_salary_access ? '薪酬机密' : undefined,
  }));

  const avatarChar = currentPersona.profile?.name?.slice(0, 1) ?? currentPersona.label.slice(0, 1);

  return (
    <div className="app-shell">
      <Toast toast={toast} />

      <div className={isEmployee ? 'split-shell--single' : 'split-shell'}>
        {/* macOS 全高毛玻璃侧边栏（员工身份完全不可见） */}
        {!isEmployee && (
          <aside className="sidebar glass" aria-label="主导航">
            <div className="sidebar-brand">
              <span className="brand-dot" aria-hidden="true">
                <Citrus size={18} strokeWidth={2} />
              </span>
              <div>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-headline)', lineHeight: 1.2 }}>
                  HR Copilot
                </div>
                <div style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>
                  芒果科技
                </div>
              </div>
            </div>

            <div className="sidebar-section-label">
              {role === 'hrbp' ? 'HRBP 工作台' : 'HR 负责人工作台'}
            </div>
            {navItems
              .filter((item) => !item.readOnlyTag)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="sidebar-item"
                  aria-current={activePage === item.id ? 'page' : undefined}
                  onClick={() => navigateTo(item.id)}
                >
                  <span className="sidebar-item-inner">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                </button>
              ))}

            {navItems.some((i) => i.readOnlyTag) && (
              <>
                <div className="sidebar-section-label" style={{ marginTop: 12 }}>
                  只读核查
                </div>
                {navItems
                  .filter((item) => item.readOnlyTag)
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="sidebar-item"
                      aria-current={activePage === item.id ? 'page' : undefined}
                      onClick={() => navigateTo(item.id)}
                    >
                      <span className="sidebar-item-inner">
                        {item.icon}
                        <span>{item.label}</span>
                      </span>
                      <span style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>只读</span>
                    </button>
                  ))}
              </>
            )}
          </aside>
        )}

        {/* 右侧内容区 + 属于内容区的轻盈工具栏 */}
        <div className="content-column">
          <header className="toolbar glass">
            <div className="toolbar-group">
              {isEmployee && (
                <div className="brand-mark">
                  <span className="brand-dot" aria-hidden="true">
                    <Citrus size={18} strokeWidth={2} />
                  </span>
                  <span>HR Copilot</span>
                  <span style={{ color: 'var(--label-2)', fontWeight: 400, fontSize: 'var(--text-footnote)' }}>
                    芒果科技
                  </span>
                </div>
              )}

              <SegmentedControl
                ariaLabel="运行模式切换"
                value={appMode}
                onChange={setAppMode}
                options={[
                  { value: 'online', label: '在线模式' },
                  { value: 'replay', label: '回放模式' },
                ]}
              />

              {showSyntheticBanner && (
                <span className="demo-pill">
                  <Sparkles size={13} strokeWidth={1.8} />
                  <span>演示数据（合成）</span>
                </span>
              )}
            </div>

            <div className="toolbar-group">
              <AppleMenu
                ariaLabel="切换页面演示状态"
                value={viewState}
                onChange={(val) => setViewState(val as ViewStateMode)}
                icon={<SlidersHorizontal size={15} strokeWidth={1.75} />}
                iconOnly
                groupLabels={{ _default: '界面状态预览' }}
                options={[
                  { value: 'normal', label: '正常数据视图' },
                  { value: 'loading', label: '加载骨架屏状态' },
                  { value: 'empty', label: '空数据引导状态' },
                  { value: 'error', label: '错误重试状态' },
                ]}
              />

              <AppleMenu
                ariaLabel="切换全局身份"
                value={currentPersona.id}
                onChange={switchPersona}
                avatarText={avatarChar}
                triggerLabel={currentPersona.label}
                groupLabels={{
                  employee: '演示员工（仅见对话页）',
                  hr: 'HR 管理与评测视角',
                }}
                options={personaMenuOptions}
              />
            </div>
          </header>

          <main className="main-content">{children}</main>
        </div>
      </div>

      {/* 窄屏（<900px）悬浮毛玻璃 Tab Bar（员工隐藏） */}
      {!isEmployee && (
        <nav className="tabbar glass" aria-label="移动导航">
          {navItems.slice(0, 5).map((item) => (
            <button
              key={item.id}
              type="button"
              className="tabbar-item"
              aria-current={activePage === item.id ? 'page' : undefined}
              onClick={() => navigateTo(item.id)}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
};
