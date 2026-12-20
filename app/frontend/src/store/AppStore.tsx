import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  AppMode,
  AuthContext,
  ChatMessage,
  PageId,
  PersonaOption,
  ViewStateMode,
} from '../types/contracts';
import { PERSONA_OPTIONS } from '../services/mockData/personas';
import { apiClient } from '../services/apiClient';
import { ToastItem } from '../components/common/Toast';

interface AppContextValue {
  personas: PersonaOption[];
  currentPersona: PersonaOption;
  authContext: AuthContext;
  appMode: AppMode;
  setAppMode: (mode: AppMode) => void;
  activePage: PageId;
  navigateTo: (page: PageId, opts?: { kbTargetDocId?: string; traceId?: string }) => void;
  viewState: ViewStateMode;
  setViewState: (mode: ViewStateMode) => void;
  switchPersona: (personaId: string) => void;
  // P1 会话（按身份隔离，同时支持 P5 回复同步回显）
  messagesByPersona: Record<string, ChatMessage[]>;
  sessionIdsByPersona: Record<string, string>;
  appendMessage: (personaId: string, msg: ChatMessage) => void;
  updateMessage: (personaId: string, messageId: string, updater: (prev: ChatMessage) => ChatMessage) => void;
  resetPersonaSession: (personaId: string) => void;
  deliverHrbpReplyToEmployee: (empId: string, ticketId: string, questionSummary: string, replyText: string, operator: string) => void;
  // 跨页联动参数
  kbTargetDocId: string | null;
  clearKbTargetDocId: () => void;
  focusedTraceId: string | null;
  setFocusedTraceId: (id: string | null) => void;
  dataRevision: number;
  bumpDataRevision: () => void;
  // Toast
  toast: ToastItem | null;
  showToast: (message: string, tone?: ToastItem['tone']) => void;
}

const AppStoreContext = createContext<AppContextValue | null>(null);

const ALLOWED_PAGES: Record<AuthContext['actor_role'], PageId[]> = {
  employee: ['P1'],
  hrbp: ['P1', 'P2', 'P3', 'P4', 'P5'],
  hr_director: ['P1', 'P2', 'P3', 'P4', 'P6', 'P7'],
};

export const AppStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [personas, setPersonas] = useState<PersonaOption[]>(PERSONA_OPTIONS);
  const [currentPersonaId, setCurrentPersonaId] = useState<string>('EMP-0001');
  const [appMode, setAppMode] = useState<AppMode>('online');
  const [activePage, setActivePage] = useState<PageId>('P1');
  const [viewState, setViewState] = useState<ViewStateMode>('normal');
  const [messagesByPersona, setMessagesByPersona] = useState<Record<string, ChatMessage[]>>({});
  const [sessionIdsByPersona, setSessionIdsByPersona] = useState<Record<string, string>>({
    'EMP-0001': 'sess_emp_0001',
    'EMP-0002': 'sess_emp_0002',
    'EMP-0003': 'sess_emp_0003',
    'EMP-0004': 'sess_emp_0004',
    'EMP-0005': 'sess_emp_0005',
    'EMP-0006': 'sess_emp_0006',
    'EMP-0007': 'sess_emp_0007',
    'ROLE-HRBP': 'sess_hrbp',
    'ROLE-HRD': 'sess_hrd',
  });
  const [kbTargetDocId, setKbTargetDocId] = useState<string | null>(null);
  const [focusedTraceId, setFocusedTraceId] = useState<string | null>(null);
  const [dataRevision, setDataRevision] = useState<number>(0);
  const [toast, setToast] = useState<ToastItem | null>(null);

  useEffect(() => {
    apiClient.getPersonas().then(setPersonas).catch(() => {});
  }, []);

  const showToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 2800);
  }, []);

  const currentPersona =
    personas.find((p) => p.id === currentPersonaId) ?? personas[0];
  const authContext = currentPersona.auth_context;

  const navigateTo = useCallback(
    (page: PageId, opts?: { kbTargetDocId?: string; traceId?: string }) => {
      const allowed = ALLOWED_PAGES[authContext.actor_role];
      if (!allowed.includes(page)) {
        setActivePage('P1');
        return;
      }
      if (opts?.kbTargetDocId) setKbTargetDocId(opts.kbTargetDocId);
      if (opts?.traceId) setFocusedTraceId(opts.traceId);
      setActivePage(page);
    },
    [authContext.actor_role]
  );

  const switchPersona = useCallback(
    (personaId: string) => {
      const target = personas.find((p) => p.id === personaId);
      if (!target) return;
      setCurrentPersonaId(personaId);
      const allowed = ALLOWED_PAGES[target.auth_context.actor_role];
      setActivePage((prev) => (allowed.includes(prev) ? prev : 'P1'));
      // 保留该员工已有的 HRBP 回复气泡，其余新建干净会话；若无待展示回复则直接重置为空对话
      setMessagesByPersona((prev) => {
        const existing = prev[personaId] ?? [];
        const hrbpMessages = existing.filter((m) => m.sender === 'hrbp');
        return {
          ...prev,
          [personaId]: hrbpMessages.length > 0 ? hrbpMessages : [],
        };
      });
      setSessionIdsByPersona((prev) => ({
        ...prev,
        [personaId]: `sess_${personaId.toLowerCase()}_${Date.now().toString().slice(-4)}`,
      }));
      setViewState('normal');
      showToast(`已切换为 ${target.label} 身份`, 'success');
    },
    [personas, showToast]
  );

  const appendMessage = useCallback((personaId: string, msg: ChatMessage) => {
    setMessagesByPersona((prev) => ({
      ...prev,
      [personaId]: [...(prev[personaId] ?? []), msg],
    }));
  }, []);

  const updateMessage = useCallback(
    (personaId: string, messageId: string, updater: (prev: ChatMessage) => ChatMessage) => {
      setMessagesByPersona((prev) => ({
        ...prev,
        [personaId]: (prev[personaId] ?? []).map((m) =>
          m.message_id === messageId ? updater(m) : m
        ),
      }));
    },
    []
  );

  const resetPersonaSession = useCallback((personaId: string) => {
    setMessagesByPersona((prev) => ({ ...prev, [personaId]: [] }));
    setSessionIdsByPersona((prev) => ({
      ...prev,
      [personaId]: `sess_${personaId.toLowerCase()}_${Date.now().toString().slice(-4)}`,
    }));
  }, []);

  const deliverHrbpReplyToEmployee = useCallback(
    (empId: string, ticketId: string, questionSummary: string, replyText: string, operator: string) => {
      const replyMsg: ChatMessage = {
        message_id: `hrbp_reply_${ticketId}_${Date.now()}`,
        session_id: sessionIdsByPersona[empId] ?? `sess_${empId}`,
        sender: 'hrbp',
        content: `关于工单 ${ticketId}（${questionSummary}）：\n${replyText}`,
        hrbp_name: operator,
        created_at: new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }),
      };
      setMessagesByPersona((prev) => ({
        ...prev,
        [empId]: [...(prev[empId] ?? []), replyMsg],
      }));
    },
    [sessionIdsByPersona]
  );

  const bumpDataRevision = useCallback(() => setDataRevision((r) => r + 1), []);
  const clearKbTargetDocId = useCallback(() => setKbTargetDocId(null), []);

  return (
    <AppStoreContext.Provider
      value={{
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
        messagesByPersona,
        sessionIdsByPersona,
        appendMessage,
        updateMessage,
        resetPersonaSession,
        deliverHrbpReplyToEmployee,
        kbTargetDocId,
        clearKbTargetDocId,
        focusedTraceId,
        setFocusedTraceId,
        dataRevision,
        bumpDataRevision,
        toast,
        showToast,
      }}
    >
      {children}
    </AppStoreContext.Provider>
  );
};

export function useAppStore() {
  const ctx = useContext(AppStoreContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppStoreProvider');
  return ctx;
}
