import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as api from "./api";
import {
  EMPTY_AUTH_STATUS,
  EMPTY_PLUGINS_LIST,
  EMPTY_SETTINGS,
  EMPTY_SYSTEM_STATS,
  shortTime,
  type AntigravityAuthStatus,
  type HealthResp,
  type PluginsListResponse,
  type PublicSettings,
  type Run,
  type StatusFilter,
  type StreamEvent,
  type SystemStats,
  type TerminalLine,
  type WorkspaceView,
} from "./types";

export interface AppContextValue {
  baseUrl: string;
  setBaseUrl: (url: string) => void;
  view: WorkspaceView;
  setView: (view: WorkspaceView) => void;
  sidebarOpen: boolean;
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  authModalBusy: boolean;
  authModalError: string | null;
  setAuthModalError: (err: string | null) => void;

  health: HealthResp | null;
  healthErr: string | null;
  stats: SystemStats;
  settings: PublicSettings;
  setSettings: React.Dispatch<React.SetStateAction<PublicSettings>>;
  antigravityAuth: AntigravityAuthStatus;
  setAntigravityAuth: React.Dispatch<React.SetStateAction<AntigravityAuthStatus>>;
  pluginsInfo: PluginsListResponse;

  runs: Run[];
  initialRunsPending: boolean;
  runsErr: string | null;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  statusFilter: StatusFilter;
  setStatusFilter: (f: StatusFilter) => void;
  selectedRunId: string | null;
  selectedRun: Run | null;
  isSelectedActive: boolean;

  wsStatus: string;
  wsDurationMs: number;
  streamOutput: string;
  terminalLines: TerminalLine[];
  clearTerminalLines: () => void;

  composerProvider: string;
  setComposerProvider: (p: string) => void;
  composerModel: string;
  setComposerModel: (m: string) => void;
  composerPrompt: string;
  setComposerPrompt: React.Dispatch<React.SetStateAction<string>>;
  terminalCmd: string;
  setTerminalCmd: (c: string) => void;

  toast: string | null;
  notify: (msg: string) => void;

  syncAll: (overrideBase?: string) => void;
  refreshHealth: (overrideBase?: string) => Promise<void>;
  refreshTelemetry: (overrideBase?: string) => Promise<void>;
  refreshSettings: (overrideBase?: string) => Promise<void>;
  refreshRuns: (overrideQuery?: string, overrideBase?: string) => Promise<void>;
  refreshAntigravityAuth: (overrideBase?: string) => Promise<void>;
  refreshPlugins: (overrideBase?: string) => Promise<void>;

  openRunStream: (runId: string) => void;
  clearSelection: () => void;
  launchRun: (
    mode: string,
    provider: string,
    model: string,
    prompt: string,
  ) => Promise<boolean>;
  launchShell: (cmd: string) => Promise<void>;
  launchPlugin: (
    name: string,
    args: Record<string, string | number | boolean>,
  ) => Promise<void>;
  cancelSelected: () => Promise<void>;
  deleteRun: (id: string) => Promise<void>;

  startOneClickGoogleLogin: () => Promise<void>;
  startGoogleCodeLogin: () => Promise<void>;
  finishGoogleSignIn: () => void;
  cancelGoogleLogin: () => Promise<void>;
}

function isOutcome(status: string) {
  return status === "done" || status === "failed" || status === "cancelled";
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [baseUrl, setBaseUrlState] = useState<string>(() => api.loadSavedBaseUrl());
  const baseUrlRef = useRef(baseUrl);
  baseUrlRef.current = baseUrl;

  const [view, setView] = useState<WorkspaceView>("mission_control");
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true,
  );
  const [settingsOpen, setSettingsOpenState] = useState(false);
  const settingsOpenRef = useRef(false);
  const [paletteOpen, setPaletteOpenState] = useState(false);
  const paletteOpenRef = useRef(false);
  const [authModalOpen, setAuthModalOpenState] = useState(false);
  const authModalOpenRef = useRef(false);

  const [authModalBusy, setAuthModalBusy] = useState(false);
  const [authModalError, setAuthModalError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResp | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [stats, setStats] = useState<SystemStats>(EMPTY_SYSTEM_STATS);
  const [settings, setSettings] = useState<PublicSettings>(EMPTY_SETTINGS);
  const [antigravityAuth, setAntigravityAuth] =
    useState<AntigravityAuthStatus>(EMPTY_AUTH_STATUS);
  const authModeRef = useRef(antigravityAuth.mode);
  authModeRef.current = antigravityAuth.mode;

  const [pluginsInfo, setPluginsInfo] = useState<PluginsListResponse>(EMPTY_PLUGINS_LIST);

  const [runs, setRuns] = useState<Run[]>([]);
  const [initialRunsPending, setInitialRunsPending] = useState(true);
  const [runsErr, setRunsErr] = useState<string | null>(null);
  const [searchQuery, setSearchQueryState] = useState("");
  const searchQueryRef = useRef("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<Run | null>(null);
  const selectedRunIdRef = useRef<string | null>(null);
  selectedRunIdRef.current = selectedRunId;
  const userClearedSelectionRef = useRef(false);

  const [wsStatus, setWsStatus] = useState("idle");
  const wsStatusRef = useRef("idle");
  wsStatusRef.current = wsStatus;
  const [wsDurationMs, setWsDurationMs] = useState(0);
  const [streamOutput, setStreamOutput] = useState("");
  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([]);

  const [composerProvider, setComposerProvider] = useState("echo");
  const composerProviderRef = useRef("echo");
  composerProviderRef.current = composerProvider;
  const [composerModel, setComposerModel] = useState("");
  const [composerPrompt, setComposerPrompt] = useState("");
  const [terminalCmd, setTerminalCmd] = useState("");

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const activeWsRef = useRef<WebSocket | null>(null);
  const tokenBufferRef = useRef("");
  const tokenRafRef = useRef<number | null>(null);
  const tokenStreamWsRef = useRef<WebSocket | null>(null);
  const authPollGenRef = useRef(0);
  const authPollTimerRef = useRef<number | null>(null);
  const nextUidRef = useRef(1);

  const nextUid = useCallback(() => nextUidRef.current++, []);

  const cancelPendingTokenFlush = useCallback(() => {
    if (tokenRafRef.current !== null) {
      window.cancelAnimationFrame(tokenRafRef.current);
      tokenRafRef.current = null;
    }
    tokenBufferRef.current = "";
    tokenStreamWsRef.current = null;
  }, []);

  const flushPendingTokens = useCallback((expectedWs?: WebSocket | null) => {
    if (tokenRafRef.current !== null) {
      window.cancelAnimationFrame(tokenRafRef.current);
      tokenRafRef.current = null;
    }
    if (expectedWs && activeWsRef.current !== expectedWs) {
      tokenBufferRef.current = "";
      tokenStreamWsRef.current = null;
      return;
    }
    const chunk = tokenBufferRef.current;
    tokenBufferRef.current = "";
    tokenStreamWsRef.current = null;
    if (chunk) {
      setStreamOutput((prev) => prev + chunk);
    }
  }, []);

  const enqueueStreamToken = useCallback((ws: WebSocket, piece: string) => {
    if (!piece) return;
    const armFrame = () => {
      tokenRafRef.current = window.requestAnimationFrame(() => {
        tokenRafRef.current = null;
        if (activeWsRef.current !== ws || tokenStreamWsRef.current !== ws) {
          tokenBufferRef.current = "";
          tokenStreamWsRef.current = null;
          return;
        }
        const buffered = tokenBufferRef.current;
        tokenBufferRef.current = "";
        if (buffered) {
          setStreamOutput((prev) => prev + buffered);
          armFrame();
        } else {
          tokenStreamWsRef.current = null;
        }
      });
    };
    if (tokenRafRef.current === null) {
      tokenStreamWsRef.current = ws;
      setStreamOutput((prev) => prev + piece);
      armFrame();
    } else {
      tokenBufferRef.current += piece;
    }
  }, []);

  const updateWsStatus = useCallback((next: string) => {
    wsStatusRef.current = next;
    setWsStatus(next);
  }, []);

  const resetSelection = useCallback((id: string | null, record?: Run) => {
    cancelPendingTokenFlush();
    const socket = activeWsRef.current;
    activeWsRef.current = null;
    socket?.close();
    selectedRunIdRef.current = id;
    setSelectedRunId(id);
    setSelectedRun(record ?? null);
    setWsDurationMs(0);
    setStreamOutput("");
    setTerminalLines([]);
    updateWsStatus(id ? "connecting" : "idle");
  }, [cancelPendingTokenFlush, updateWsStatus]);

  const setBaseUrl = useCallback((url: string) => {
    const cleaned = api.cleanBaseUrl(url);
    if (cleaned !== baseUrlRef.current) {
      userClearedSelectionRef.current = false;
      resetSelection(null);
      setRuns([]);
      setRunsErr(null);
      setInitialRunsPending(true);
    }
    baseUrlRef.current = cleaned;
    setBaseUrlState(cleaned);
  }, [resetSelection]);

  const clearSelection = useCallback(() => {
    userClearedSelectionRef.current = true;
    resetSelection(null);
  }, [resetSelection]);

  const setSettingsOpen = useCallback((open: boolean) => {
    settingsOpenRef.current = open;
    setSettingsOpenState(open);
  }, []);

  const setPaletteOpen = useCallback<React.Dispatch<React.SetStateAction<boolean>>>(
    (next) => {
      setPaletteOpenState((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        paletteOpenRef.current = resolved;
        return resolved;
      });
    },
    [],
  );

  const setAuthModalOpen = useCallback((open: boolean) => {
    authModalOpenRef.current = open;
    setAuthModalOpenState(open);
    if (!open && authPollTimerRef.current !== null) {
      window.clearTimeout(authPollTimerRef.current);
      authPollTimerRef.current = null;
    }
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const refreshHealth = useCallback(async (overrideBase?: string) => {
    const base = overrideBase ?? baseUrlRef.current;
    try {
      const h = await api.getHealth(base);
      setHealth(h);
      setHealthErr(null);
    } catch (err) {
      setHealth(null);
      setHealthErr(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const refreshTelemetry = useCallback(async (overrideBase?: string) => {
    const base = overrideBase ?? baseUrlRef.current;
    try {
      const s = await api.getSystem(base);
      setStats(s);
    } catch {
      // keep last known telemetry
    }
  }, []);

  const refreshSettings = useCallback(async (overrideBase?: string) => {
    const base = overrideBase ?? baseUrlRef.current;
    try {
      const cfg = await api.getSettings(base);
      setSettings(cfg);
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshPlugins = useCallback(async (overrideBase?: string) => {
    const base = overrideBase ?? baseUrlRef.current;
    try {
      const info = await api.listPlugins(base);
      setPluginsInfo(info);
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshAntigravityAuth = useCallback(async (overrideBase?: string) => {
    const base = overrideBase ?? baseUrlRef.current;
    try {
      const st = await api.getAntigravityStatus(base);
      if (st.signed_in && composerProviderRef.current === "echo") {
        setComposerProvider("antigravity");
      }
      setAntigravityAuth(st);
    } catch {
      // ignore transient error
    }
  }, []);

  const openRunStreamRef = useRef<(runId: string, run: Run) => void>(() => {});
  const listRequest = useRef(0);

  const refreshRuns = useCallback(
    async (overrideQuery?: string, overrideBase?: string) => {
      const base = overrideBase ?? baseUrlRef.current;
      const q = overrideQuery ?? searchQueryRef.current;
      const request = ++listRequest.current;
      try {
        const list = await api.getRuns(base, q);
        if (request !== listRequest.current || base !== baseUrlRef.current) return;
        setRunsErr(null);
        setInitialRunsPending(false);
        setRuns(list);
        const id = selectedRunIdRef.current;
        if (!id && !userClearedSelectionRef.current && list.length > 0) {
          openRunStreamRef.current(list[0].id, list[0]);
        } else {
          // Search only changes the list. Keep the open exchange and any
          // terminal status/error already delivered by its socket.
          const match = list.find((run) => run.id === id);
          if (match) {
            setSelectedRun((prev) => {
              if (prev?.id !== match.id) return prev;
              if (!isOutcome(prev.status)) return match;
              return {
                ...match,
                status: prev.status,
                duration_ms: prev.duration_ms || match.duration_ms,
                error: prev.error || match.error,
              };
            });
          }
        }
      } catch (err) {
        if (request !== listRequest.current || base !== baseUrlRef.current) return;
        setRunsErr(err instanceof Error ? err.message : String(err));
        setInitialRunsPending(false);
      }
    },
    [],
  );

  const openRunStream = useCallback(
    (runId: string, record?: Run) => {
      userClearedSelectionRef.current = false;
      resetSelection(runId, record);

      const wsUrl = api.wsUrlForRun(baseUrlRef.current, runId);
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        updateWsStatus("error");
        return;
      }
      activeWsRef.current = ws;

      ws.onopen = () => {
        if (activeWsRef.current !== ws) return;
        updateWsStatus("streaming");
      };

      ws.onmessage = (ev) => {
        if (activeWsRef.current !== ws || typeof ev.data !== "string") return;
        try {
          const parsed = JSON.parse(ev.data) as StreamEvent;
          if (parsed.type === "log") {
            if (parsed.stream === "token") {
              enqueueStreamToken(ws, parsed.line ?? "");
            } else {
              const lineUid = nextUid();
              setTerminalLines((prev) => [
                ...prev,
                {
                  uid: lineUid,
                  seq: parsed.seq ?? prev.length,
                  ts: shortTime(parsed.ts),
                  stream: parsed.stream ?? "stdout",
                  text: parsed.line ?? "",
                },
              ]);
            }
          } else if (parsed.type === "status") {
            const nextStatus = parsed.status?.trim();
            if (!nextStatus) return;
            if (isOutcome(nextStatus)) {
              flushPendingTokens(ws);
            }
            updateWsStatus(nextStatus);
            setSelectedRun((prev) =>
              prev?.id === runId
                ? {
                    ...prev,
                    status: nextStatus,
                    error: parsed.error || prev.error,
                    duration_ms: parsed.duration_ms || prev.duration_ms,
                  }
                : prev,
            );
            if (parsed.duration_ms && parsed.duration_ms > 0) {
              setWsDurationMs(parsed.duration_ms);
            }
            if (parsed.error && nextStatus !== "cancelled") {
              const errUid = nextUid();
              setTerminalLines((prev) => [
                ...prev,
                {
                  uid: errUid,
                  seq: prev.length,
                  ts: shortTime(parsed.ts),
                  stream: "stderr",
                  text: `Error: ${parsed.error}`,
                },
              ]);
            }
            void refreshRuns();
            void refreshTelemetry();
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (activeWsRef.current !== ws) return;
        flushPendingTokens(ws);
        if (!isOutcome(wsStatusRef.current)) updateWsStatus("error");
      };

      ws.onclose = () => {
        if (activeWsRef.current !== ws) return;
        flushPendingTokens(ws);
        if (!isOutcome(wsStatusRef.current)) updateWsStatus("closed");
      };
    },
    [
      enqueueStreamToken,
      flushPendingTokens,
      nextUid,
      refreshRuns,
      refreshTelemetry,
      resetSelection,
      updateWsStatus,
    ],
  );
  openRunStreamRef.current = openRunStream;

  const setSearchQuery = useCallback(
    (q: string) => {
      searchQueryRef.current = q;
      setSearchQueryState(q);
      void refreshRuns(q);
    },
    [refreshRuns],
  );

  const syncAll = useCallback(
    (overrideBase?: string) => {
      const cleaned = api.saveBaseUrl(overrideBase ?? baseUrlRef.current);
      setBaseUrl(cleaned);
      void refreshHealth(cleaned);
      void refreshTelemetry(cleaned);
      void refreshRuns(undefined, cleaned);
      void refreshSettings(cleaned);
      void refreshAntigravityAuth(cleaned);
      void refreshPlugins(cleaned);
    },
    [
      setBaseUrl,
      refreshAntigravityAuth,
      refreshHealth,
      refreshPlugins,
      refreshRuns,
      refreshSettings,
      refreshTelemetry,
    ],
  );

  const launchRun = useCallback(
    async (
      mode: string,
      provider: string,
      model: string,
      prompt: string,
    ): Promise<boolean> => {
      const trimmed = prompt.trim();
      if (!trimmed) return false;
      try {
        const selection = selectedRunIdRef.current;
        const base = baseUrlRef.current;
        const run = await api.createRun(base, {
          prompt: trimmed,
          mode,
          provider,
          model,
        });
        if (base !== baseUrlRef.current) return true;
        setRuns((prev) =>
          prev.some((r) => r.id === run.id) ? prev : [run, ...prev],
        );
        if (selectedRunIdRef.current === selection) openRunStream(run.id, run);
        void refreshRuns();
        void refreshTelemetry();
        void refreshHealth();
        return true;
      } catch (err) {
        notify(`Launch failed: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    },
    [notify, openRunStream, refreshHealth, refreshRuns, refreshTelemetry],
  );

  const launchShell = useCallback(
    async (cmd: string) => {
      const trimmed = cmd.trim();
      if (!trimmed) return;
      await launchRun("shell", "shell", "", trimmed);
    },
    [launchRun],
  );

  const launchPlugin = useCallback(
    async (name: string, args: Record<string, string | number | boolean>) => {
      try {
        const base = baseUrlRef.current;
        const run = await api.runPlugin(base, name, args);
        if (base !== baseUrlRef.current) return;
        setRuns((prev) =>
          prev.some((r) => r.id === run.id) ? prev : [run, ...prev],
        );
        openRunStream(run.id, run);
        setView("mission_control");
        void refreshRuns();
        void refreshTelemetry();
        void refreshHealth();
        notify(`Running Python plugin: ${name}`);
      } catch (err) {
        notify(`Plugin failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [notify, openRunStream, refreshHealth, refreshRuns, refreshTelemetry],
  );

  const cancelSelected = useCallback(async () => {
    const id = selectedRunIdRef.current;
    if (!id) return;
    try {
      await api.cancelRun(baseUrlRef.current, id);
      notify("Cancellation signal sent");
      void refreshRuns();
      void refreshTelemetry();
    } catch (err) {
      notify(`Cancel failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [notify, refreshRuns, refreshTelemetry]);

  const deleteRun = useCallback(
    async (id: string) => {
      const wasSelected = selectedRunIdRef.current === id;
      try {
        const base = baseUrlRef.current;
        await api.deleteRun(base, id);
        if (base !== baseUrlRef.current) return;
        if (wasSelected && selectedRunIdRef.current === id) {
          userClearedSelectionRef.current = false;
          resetSelection(null);
        }
        void refreshRuns();
        void refreshTelemetry();
        void refreshHealth();
        notify("Run deleted");
      } catch (err) {
        notify(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [notify, refreshHealth, refreshRuns, refreshTelemetry, resetSelection],
  );

  const finishGoogleSignIn = useCallback(() => {
    authPollGenRef.current += 1;
    if (authPollTimerRef.current !== null) {
      window.clearTimeout(authPollTimerRef.current);
      authPollTimerRef.current = null;
    }
    setAuthModalBusy(false);
    setAuthModalError(null);
    setAuthModalOpen(false);
    setComposerProvider("antigravity");
    notify("Signed in to Google Antigravity!");
  }, [notify, setAuthModalOpen]);

  const scheduleAuthPoll = useCallback(
    (gen: number) => {
      if (authPollTimerRef.current !== null) {
        window.clearTimeout(authPollTimerRef.current);
      }
      authPollTimerRef.current = window.setTimeout(async () => {
        if (authPollGenRef.current !== gen || !authModalOpenRef.current) return;
        try {
          const st = await api.getAntigravityStatus(baseUrlRef.current);
          if (authPollGenRef.current !== gen || !authModalOpenRef.current) return;
          if (!st.mode) st.mode = authModeRef.current;
          setAntigravityAuth(st);
          if (st.signed_in) {
            finishGoogleSignIn();
            return;
          }
        } catch {
          // continue polling
        }
        if (authPollGenRef.current === gen && authModalOpenRef.current) {
          scheduleAuthPoll(gen);
        }
      }, 1500);
    },
    [finishGoogleSignIn],
  );

  const startOneClickGoogleLogin = useCallback(async () => {
    setAuthModalError(null);
    setAuthModalBusy(true);
    setAntigravityAuth((prev) => ({ ...prev, mode: "auto", login_pending: true }));
    setAuthModalOpen(true);
    const gen = ++authPollGenRef.current;

    try {
      const st = await api.startAntigravityLogin(baseUrlRef.current, "auto");
      setAuthModalBusy(false);
      if (authPollGenRef.current !== gen || !authModalOpenRef.current) return;
      if (!st.mode) st.mode = "auto";
      setAntigravityAuth(st);
      if (st.signed_in) {
        finishGoogleSignIn();
      } else {
        scheduleAuthPoll(gen);
      }
    } catch (err) {
      setAuthModalBusy(false);
      if (authPollGenRef.current !== gen || !authModalOpenRef.current) return;
      setAuthModalError(err instanceof Error ? err.message : String(err));
    }
  }, [finishGoogleSignIn, scheduleAuthPoll, setAuthModalOpen]);

  const startGoogleCodeLogin = useCallback(async () => {
    setAuthModalError(null);
    setAuthModalBusy(true);
    const gen = ++authPollGenRef.current;

    try {
      const st = await api.startAntigravityLogin(baseUrlRef.current, "code");
      setAuthModalBusy(false);
      if (authPollGenRef.current !== gen || !authModalOpenRef.current) return;
      if (!st.mode) st.mode = "code";
      setAntigravityAuth(st);
      if (st.signed_in) {
        finishGoogleSignIn();
      } else {
        if (st.auth_url) {
          window.open(st.auth_url, "_blank", "noopener,noreferrer");
        }
        scheduleAuthPoll(gen);
      }
    } catch (err) {
      setAuthModalBusy(false);
      if (authPollGenRef.current !== gen || !authModalOpenRef.current) return;
      setAuthModalError(err instanceof Error ? err.message : String(err));
    }
  }, [finishGoogleSignIn, scheduleAuthPoll]);

  const cancelGoogleLogin = useCallback(async () => {
    authPollGenRef.current += 1;
    if (authPollTimerRef.current !== null) {
      window.clearTimeout(authPollTimerRef.current);
      authPollTimerRef.current = null;
    }
    setAuthModalBusy(false);
    setAuthModalError(null);
    setAuthModalOpen(false);
    try {
      const st = await api.cancelAntigravityLogin(baseUrlRef.current);
      setAntigravityAuth(st);
    } catch {
      setAntigravityAuth((prev) => ({ ...prev, login_pending: false }));
    }
  }, [setAuthModalOpen]);

  // Initial sync + 10s telemetry/health polling
  useEffect(() => {
    syncAll();
    const id = window.setInterval(() => {
      void refreshTelemetry();
      void refreshHealth();
    }, 10_000);
    return () => {
      window.clearInterval(id);
      cancelPendingTokenFlush();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (authPollTimerRef.current !== null) {
        window.clearTimeout(authPollTimerRef.current);
      }
      if (activeWsRef.current) {
        try {
          activeWsRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, [cancelPendingTokenFlush, refreshHealth, refreshTelemetry, syncAll]);

  // Global keyboard shortcuts (Ctrl+K Palette, Ctrl+B Sidebar, Esc closes top-most overlay)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "b") {
        ev.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (ev.key === "Escape") {
        if (paletteOpenRef.current) {
          setPaletteOpen(false);
        } else if (authModalOpenRef.current) {
          setAuthModalOpen(false);
        } else if (settingsOpenRef.current) {
          setSettingsOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setAuthModalOpen, setPaletteOpen, setSettingsOpen]);

  // Derive active state from confirmed job status rather than socket transport alone,
  // so replaying a saved terminal run never exposes Stop or locks the composer.
  const isSelectedActive = useMemo(() => {
    if (!selectedRunId) return false;
    if (isOutcome(wsStatus)) return false;
    if (wsStatus === "running" || wsStatus === "queued") {
      return true;
    }
    return selectedRun?.status === "running" || selectedRun?.status === "queued";
  }, [selectedRun?.status, selectedRunId, wsStatus]);

  const clearTerminalLines = useCallback(() => setTerminalLines([]), []);

  const value: AppContextValue = {
    baseUrl,
    setBaseUrl,
    view,
    setView,
    sidebarOpen,
    setSidebarOpen,
    settingsOpen,
    setSettingsOpen,
    paletteOpen,
    setPaletteOpen,
    authModalOpen,
    setAuthModalOpen,
    authModalBusy,
    authModalError,
    setAuthModalError,

    health,
    healthErr,
    stats,
    settings,
    setSettings,
    antigravityAuth,
    setAntigravityAuth,
    pluginsInfo,

    runs,
    initialRunsPending,
    runsErr,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    selectedRunId,
    selectedRun,
    isSelectedActive,

    wsStatus,
    wsDurationMs,
    streamOutput,
    terminalLines,
    clearTerminalLines,

    composerProvider,
    setComposerProvider,
    composerModel,
    setComposerModel,
    composerPrompt,
    setComposerPrompt,
    terminalCmd,
    setTerminalCmd,

    toast,
    notify,

    syncAll,
    refreshHealth,
    refreshTelemetry,
    refreshSettings,
    refreshRuns,
    refreshAntigravityAuth,
    refreshPlugins,

    openRunStream: (id) => openRunStream(
      id,
      selectedRun?.id === id ? selectedRun : runs.find((run) => run.id === id),
    ),
    clearSelection,
    launchRun,
    launchShell,
    launchPlugin,
    cancelSelected,
    deleteRun,

    startOneClickGoogleLogin,
    startGoogleCodeLogin,
    finishGoogleSignIn,
    cancelGoogleLogin,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
