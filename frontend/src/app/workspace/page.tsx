"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  EvidenceItem,
  InvestigationState,
  ChatMessage,
  ProviderCatalog,
  WorkspaceConnectionStatus,
} from "@/components/workspace/types";
import { WorkspaceHeader } from "@/components/workspace/WorkspaceHeader";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { InvestigationCanvas } from "@/components/workspace/InvestigationCanvas";
import { EvidenceExplorer } from "@/components/workspace/EvidenceExplorer";
import { IncidentReplay } from "@/components/workspace/IncidentReplay";
import { PostmortemModal } from "@/components/workspace/PostmortemModal";
import { CustomInvestigationModal, PendingLogSource } from "@/components/workspace/CustomInvestigationModal";
import { NeutralOnboarding } from "@/components/workspace/NeutralOnboarding";
import { ProviderSettingsModal } from "@/components/workspace/ProviderSettingsModal";
import {
  SCENARIO_PRESETS,
  createInitialCanvasState,
} from "@/components/workspace/scenarioData";
import { looksLikePastedLogs } from "@/lib/logDetection";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8000" : "");

function WorkspaceContent() {
  const [currentScenario, setCurrentScenario] = useState<string>("none");
  const [sessionId, setSessionId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const existing = window.sessionStorage.getItem("traceanvaya_session_id");
      if (existing) return existing;
    }
    return `sess-local-${Math.random().toString(36).slice(2, 10)}`;
  });
  const sessionTokenRef = useRef<string>(
    typeof window !== "undefined"
      ? window.sessionStorage.getItem("traceanvaya_session_token") || ""
      : ""
  );
  const [backendOnline, setBackendOnline] = useState<boolean>(false);
  const [backendStatus, setBackendStatus] = useState<"checking" | "online" | "offline">(
    BACKEND_URL ? "checking" : "offline"
  );
  const [backendSynced, setBackendSynced] = useState<boolean>(false);
  const [aiMode, setAiMode] = useState<"live" | "demo">("demo");
  const [providerFailed, setProviderFailed] = useState<boolean>(false);
  const initPromiseRef = useRef<Promise<{ sid: string; token: string }> | null>(null);
  const [providerCatalog, setProviderCatalog] = useState<ProviderCatalog | null>(null);
  const [pendingPastedLogs, setPendingPastedLogs] = useState<{
    rawContent: string;
    lineCount: number;
  } | null>(null);
  const [showCustomModal, setShowCustomModal] = useState<boolean>(false);
  const [showProviderModal, setShowProviderModal] = useState<boolean>(false);
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const ensureSession = async (forceRefresh = false): Promise<{ sid: string; token: string }> => {
    if (forceRefresh) {
      sessionTokenRef.current = "";
      initPromiseRef.current = null;
      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem("traceanvaya_session_id");
        window.sessionStorage.removeItem("traceanvaya_session_token");
      }
    } else if (sessionTokenRef.current && sessionId && !sessionId.startsWith("sess-local-")) {
      return { sid: sessionId, token: sessionTokenRef.current };
    }

    if (!BACKEND_URL) {
      return { sid: sessionId, token: "" };
    }

    if (initPromiseRef.current) {
      return initPromiseRef.current;
    }

    initPromiseRef.current = (async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/sessions/init`, {
          method: "POST",
          credentials: "include",
          headers:
            !forceRefresh && sessionTokenRef.current
              ? { "X-TraceAnvaya-Session": sessionTokenRef.current }
              : undefined,
        });
        if (res.ok) {
          const data = await res.json();
          if (data.session_id && data.token) {
            sessionTokenRef.current = data.token;
            setSessionId(data.session_id);
            if (typeof window !== "undefined") {
              window.sessionStorage.setItem("traceanvaya_session_id", data.session_id);
              window.sessionStorage.setItem("traceanvaya_session_token", data.token);
            }
            return { sid: data.session_id, token: data.token };
          }
        }
      } catch {
        // Offline / Demo Mode fallback
      } finally {
        initPromiseRef.current = null;
      }
      return { sid: sessionId, token: sessionTokenRef.current };
    })();

    return initPromiseRef.current;
  };

  const authHeaders = (token: string, extra?: Record<string, string>): Record<string, string> => ({
    ...(extra || {}),
    ...(token ? { "X-TraceAnvaya-Session": token } : {}),
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const sc = params.get("scenario");
      const isNew = params.get("new") === "1";
      if (isNew) {
        setCurrentScenario("custom");
        setShowCustomModal(true);
      } else if (sc) {
        setCurrentScenario(sc);
      }
    }
  }, []);

  // Check backend health & AI provider availability (cold-start tolerant)
  const refreshBackendHealth = async (
    timeoutMs = 25000
  ): Promise<{ online: boolean; mode: "live" | "demo" }> => {
    if (!BACKEND_URL) {
      setBackendOnline(false);
      setBackendStatus("offline");
      setAiMode("demo");
      return { online: false, mode: "demo" };
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), timeoutMs);
        const res = await fetch(`${BACKEND_URL}/api/health`, {
          signal: controller.signal,
        });
        clearTimeout(tid);
        if (res.ok) {
          const data = await res.json();
          const mode: "live" | "demo" = data.ai_configured ? "live" : "demo";
          setBackendOnline(true);
          setBackendStatus("online");
          setAiMode(mode);
          const provRes = await fetch(`${BACKEND_URL}/api/providers`, {
            credentials: "include",
            headers: authHeaders(sessionTokenRef.current),
          }).catch(() => null);
          if (provRes && provRes.ok) {
            setProviderCatalog(await provRes.json());
          }
          return { online: true, mode };
        }
      } catch {
        // Retry once on cold-start abort/transient network failure
      }
    }

    setBackendOnline(false);
    setBackendStatus("offline");
    setAiMode("demo");
    return { online: false, mode: "demo" };
  };

  useEffect(() => {
    if (!BACKEND_URL) return;
    refreshBackendHealth(25000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Investigation State (starts neutral with no active incident until telemetry is loaded)
  const [canvasState, setCanvasState] = useState<InvestigationState>(() =>
    createInitialCanvasState(sessionId, "none")
  );
  const [stateSyncSuccess, setStateSyncSuccess] = useState<boolean>(false);

  // Evidence list & filters
  const [evidenceList, setEvidenceList] = useState<EvidenceItem[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [severityFilter, setSeverityFilter] = useState<string>("ALL");
  const [selectedEvidence, setSelectedEvidence] = useState<EvidenceItem | null>(null);

  // Replay state
  const [replayIndex, setReplayIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Right panel tab & mobile panel switcher
  const [activeRightTab, setActiveRightTab] = useState<"canvas" | "evidence" | "replay">("canvas");
  const [mobilePanel, setMobilePanel] = useState<"chat" | "canvas" | "evidence" | "replay">("chat");

  // Postmortem Modal
  const [showPostmortem, setShowPostmortem] = useState<boolean>(false);
  const [postmortemContent, setPostmortemContent] = useState<string>("");
  const [isCopied, setIsCopied] = useState<boolean>(false);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const skipNextScenarioLoadRef = useRef<boolean>(false);

  // Load telemetry when scenario changes
  useEffect(() => {
    if (skipNextScenarioLoadRef.current) {
      skipNextScenarioLoadRef.current = false;
      return;
    }
    loadScenarioTelemetry(currentScenario);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentScenario]);

  // Auto-advance replay timeline
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (isPlaying && evidenceList.length > 0) {
      interval = setInterval(() => {
        setReplayIndex((prev) => {
          if (prev >= evidenceList.length - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, 1500);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isPlaying, evidenceList.length]);

  const loadScenarioTelemetry = async (scenarioKey: string) => {
    const initial = createInitialCanvasState(sessionId, scenarioKey);
    setCanvasState(initial);
    setReplayIndex(0);
    setIsPlaying(false);
    setSearchQuery("");
    setSeverityFilter("ALL");
    setSourceFilter("ALL");

    if (scenarioKey === "none" || scenarioKey === "custom") {
      if (BACKEND_URL) {
        try {
          const { sid, token } = await ensureSession();
          await fetch(`${BACKEND_URL}/api/sessions/reset?session_id=${sid}`, {
            method: "POST",
            credentials: "include",
            headers: authHeaders(token),
          });
        } catch {
          // Ignore offline reset
        }
      }
      setBackendSynced(false);
      setEvidenceList([]);
      setSelectedEvidence(null);
      setMessages([
        {
          id: `msg-init-${Date.now()}`,
          role: "assistant",
          content:
            scenarioKey === "none"
              ? "Ready to investigate. Choose **Investigate Your Own Logs** or **Explore Demo Incidents** above, or paste application logs directly below."
              : "**Custom Investigation** — Started with **0** evidence records (no synthetic logs). Upload or paste your own logs to begin.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      return;
    }

    const preset = SCENARIO_PRESETS[scenarioKey] || SCENARIO_PRESETS["scenario-1"];
    let loadedEvidence: EvidenceItem[] = [];
    let synced = false;
    let syncErrorDetail = "";
    setBackendSynced(false);

    try {
      let { sid, token } = await ensureSession(false);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      const attemptScenarioLoad = async (targetSid: string, targetToken: string) =>
        fetch(`${BACKEND_URL}/api/scenarios/${scenarioKey}/load?session_id=${targetSid}`, {
          method: "POST",
          credentials: "include",
          headers: authHeaders(targetToken),
          signal: controller.signal,
        }).catch((err) => {
          syncErrorDetail = err?.message || "Network error";
          return null;
        });

      let loadRes = await attemptScenarioLoad(sid, token);

      // Safe single retry on 401/403 (stale token after backend restart or SESSION_SECRET rotation)
      if (loadRes && (loadRes.status === 401 || loadRes.status === 403)) {
        const refreshed = await ensureSession(true);
        sid = refreshed.sid;
        token = refreshed.token;
        if (token) {
          loadRes = await attemptScenarioLoad(sid, token);
        }
      }

      if (loadRes && loadRes.ok) {
        setBackendOnline(true);
        setBackendStatus("online");
        if (aiMode !== "live" || !providerCatalog) {
          void refreshBackendHealth(12000);
        }
        const evRes = await fetch(
          `${BACKEND_URL}/api/evidence?session_id=${sid}&limit=100`,
          {
            credentials: "include",
            headers: authHeaders(token),
            signal: controller.signal,
          }
        ).catch(() => null);
        if (evRes && evRes.ok) {
          const evData = await evRes.json();
          if (Array.isArray(evData) && evData.length > 0) {
            loadedEvidence = evData;
            synced = true;
            setBackendSynced(true);
          }
        }
      } else if (loadRes) {
        const errBody = await loadRes.json().catch(() => ({}));
        syncErrorDetail = errBody?.detail || `HTTP ${loadRes.status}`;
      }
      clearTimeout(timeoutId);
    } catch (err: any) {
      syncErrorDetail = err?.message || "Connection failed";
    }

    if (!synced) {
      // Only use local offline preview when backend is unreachable/demo; never claim backend ingestion succeeded
      setBackendSynced(false);
      loadedEvidence = BACKEND_URL ? [] : preset.evidence;
      setEvidenceList(loadedEvidence);
      setSelectedEvidence(loadedEvidence[0] || null);
      setMessages([
        {
          id: `msg-init-${Date.now()}`,
          role: "system",
          content: BACKEND_URL
            ? `**Backend Telemetry Sync Failed**: Could not load **${preset.title}** into the backend evidence store (${syncErrorDetail || "timeout"}). Click **Reset** to retry or switch to **Custom Investigation** to upload logs.`
            : `**Example Scenario (Offline Demo Mode)**: Loaded local synthetic preview for **${preset.title}** on \`${preset.service}\` (${loadedEvidence.length} log events).`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      return;
    }

    setEvidenceList(loadedEvidence);
    setSelectedEvidence(loadedEvidence[0] || null);
    setMessages([
      {
        id: `msg-init-${Date.now()}`,
        role: "assistant",
        content:
          `**Example Scenario (Synthetic Telemetry)** — Loaded **${preset.title}** on \`${preset.service}\` (**${loadedEvidence.length}** log events synced with backend).\n\n` +
          `Ask me to analyze the error spike, trace the root cause, inspect supporting evidence, or propose a remediation plan.`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  // Manual user edit of InvestigationState synchronized to backend
  const handleUpdateCanvasState = async (updates: Partial<InvestigationState>) => {
    const nextState = { ...canvasState, ...updates };
    setCanvasState(nextState);

    try {
      const { sid, token } = await ensureSession();
      const res = await fetch(
        `${BACKEND_URL}/api/investigation/state?session_id=${sid}`,
        {
          method: "PUT",
          credentials: "include",
          headers: authHeaders(token, { "Content-Type": "application/json" }),
          body: JSON.stringify({ ...nextState, session_id: sid }),
        }
      );
      if (res.ok) {
        setStateSyncSuccess(true);
        showToast("Investigation state saved");
        setTimeout(() => setStateSyncSuccess(false), 2200);
      }
    } catch {
      // Local state still updated cleanly
    }
  };

  // Load explicit example completed investigation for quick review (synthetic scenarios only)
  const handleLoadExampleInvestigation = () => {
    const preset = SCENARIO_PRESETS[currentScenario];
    if (!preset) return;
    handleUpdateCanvasState({
      status: "HYPOTHESIS_FORMED",
      findings: preset.exampleCompleted.findings,
      hypotheses: preset.exampleCompleted.hypotheses,
      selected_evidence_ids: preset.exampleCompleted.selected_evidence_ids,
      proposed_remediations: preset.exampleCompleted.proposed_remediations,
      active_remediation_approval: "PENDING",
      notes: preset.exampleCompleted.notes,
    });
  };

  // Remediation Approval / Rejection (Simulated environment)
  const handleRemediationDecision = async (decision: "APPROVED" | "REJECTED") => {
    try {
      const { sid, token } = await ensureSession();
      await fetch(
        `${BACKEND_URL}/api/investigation/remediation/rem-1/decision?decision=${decision}&session_id=${sid}&operator=Operator`,
        {
          method: "POST",
          credentials: "include",
          headers: authHeaders(token),
        }
      );
    } catch {
      // Record locally when offline
    }

    const newStatus = decision === "APPROVED" ? "MITIGATED" : "INVESTIGATING";
    setCanvasState((prev) => ({
      ...prev,
      active_remediation_approval: decision,
      status: newStatus,
      findings: [
        ...prev.findings,
        `Operator recorded remediation decision: ${decision} (${new Date().toLocaleTimeString()}).`,
      ],
    }));

    setMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}`,
        role: "system",
        content: `**Remediation Decision Recorded**: Plan marked as **${decision}** (simulated environment). Incident status updated to \`${newStatus}\`. No production infrastructure commands were executed.`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  };

  // Upload custom log file (.log, .txt, .json)
  const handleUploadFile = async (file: File) => {
    try {
      const formData = new FormData();
      formData.append("file", file);

      let uploadedItems: EvidenceItem[] | null = null;
      if (backendOnline) {
        const { sid, token } = await ensureSession();
        const res = await fetch(
          `${BACKEND_URL}/api/evidence/upload?session_id=${sid}`,
          {
            method: "POST",
            credentials: "include",
            headers: authHeaders(token),
            body: formData,
          }
        );
        if (res.ok) {
          const evRes = await fetch(
            `${BACKEND_URL}/api/evidence?session_id=${sid}&limit=100`,
            {
              credentials: "include",
              headers: authHeaders(token),
            }
          );
          if (evRes.ok) {
            uploadedItems = await evRes.json();
          }
        }
      }

      // Client-side parse fallback if offline
      if (!uploadedItems) {
        const text = await file.text();
        const lines = text.split("\n").filter((l) => l.trim().length > 0);
        uploadedItems = lines.slice(0, 100).map((line, idx) => ({
          id: `ev-${900 + idx}`,
          timestamp: new Date().toISOString(),
          service: "uploaded-log",
          severity: /error|fatal|critical|500/i.test(line)
            ? "ERROR"
            : /warn/i.test(line)
            ? "WARN"
            : "INFO",
          message: line.slice(0, 220),
          metadata: { filename: file.name },
          raw_log: line,
          is_anomaly: /error|fatal|critical|warn|500/i.test(line),
          correlated_ids: [],
        }));
      }

      setEvidenceList(uploadedItems);
      setSelectedEvidence(uploadedItems[0] || null);
      setCanvasState((prev) => ({
        ...prev,
        incident_title: `Imported Logs: ${file.name}`,
        affected_service: uploadedItems?.[0]?.service || "uploaded-service",
      }));

      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}`,
          role: "assistant",
          content: `Imported **${uploadedItems?.length || 0} log entries** from \`${file.name}\`. You can now inspect them in the Evidence tab or ask me to analyze the anomalies.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      showToast(`Imported ${uploadedItems?.length || 0} log entries`);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}`,
          role: "system",
          content: `Could not parse \`${file.name}\`. Please ensure it is a valid \`.log\`, \`.txt\`, or \`.json\` file.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    }
  };

  // Cancel ongoing generation
  const handleCancelGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsGenerating(false);
  };

  // Ingest pasted multiline logs into a clean custom investigation or existing session
  const handleIngestPastedLogs = async (mode: "new" | "append") => {
    if (!pendingPastedLogs) return;
    const rawContent = pendingPastedLogs.rawContent;
    const lineCount = pendingPastedLogs.lineCount;
    setPendingPastedLogs(null);

    let isOnline = backendOnline;
    if (!isOnline && BACKEND_URL) {
      const health = await refreshBackendHealth(15000);
      isOnline = health.online;
    }

    if (!isOnline) {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-sys-${Date.now()}`,
          role: "system",
          content:
            "**Backend Offline**: Could not parse and register your pasted logs because the backend is currently unreachable. Wait a moment for cold start and try again.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      return;
    }

    if (mode === "new") {
      try {
        await handleCreateCustomInvestigation({
          projectName: "Pasted Logs",
          incidentTitle: "Custom Log Investigation",
          incidentDescription: `Created from ${lineCount} pasted log lines.`,
          affectedService: "custom-service",
          severity: "UNKNOWN",
          sources: [
            {
              id: `src-pasted-${Date.now()}`,
              label: "pasted-logs",
              filename: "pasted-logs.log",
              rawContent,
            },
          ],
        });
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: "system",
            content: `**Log Ingestion Failed**: ${err?.message || "Unable to ingest pasted logs."}`,
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
      }
      return;
    }

    // Append into current investigation after explicit user confirmation
    try {
      const { sid, token } = await ensureSession();
      const ingestRes = await fetch(`${BACKEND_URL}/api/evidence/raw`, {
        method: "POST",
        credentials: "include",
        headers: authHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          session_id: sid,
          raw_content: rawContent,
          filename: "pasted-logs.log",
          source_label: "pasted-logs",
        }),
      });
      if (!ingestRes.ok) {
        const err = await ingestRes.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to ingest pasted logs.");
      }
      const evRes = await fetch(`${BACKEND_URL}/api/evidence?session_id=${sid}&limit=200`, {
        credentials: "include",
        headers: authHeaders(token),
      });
      const updatedItems: EvidenceItem[] = evRes.ok ? await evRes.json() : [];
      setEvidenceList(updatedItems);
      setSelectedEvidence(updatedItems[0] || null);
      setBackendSynced(true);
      setCanvasState((prev) => ({
        ...prev,
        source_labels: Array.from(
          new Set(updatedItems.map((e) => e.source_label || e.service).filter(Boolean))
        ),
      }));
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-ingested-${Date.now()}`,
          role: "assistant",
          content: `Ingested and sanitized **${lineCount}** pasted log line(s) as \`pasted-logs\` (**${updatedItems.length}** total evidence records in session). Ask me to analyze the ingested logs when ready.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      showToast("Pasted logs ingested");
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-err-${Date.now()}`,
          role: "system",
          content: `**Log Ingestion Failed**: ${err?.message || "Unable to ingest pasted logs."}`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    }
  };

  // Send message: Detect pasted logs first, then route to Live AG-UI SSE stream
  // or truthful Demo Mode (synthetic scenarios only).
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isGenerating) return;

    if (looksLikePastedLogs(text)) {
      const lineCount = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean).length;
      if (!textToSend) setInputMessage("");
      setPendingPastedLogs({ rawContent: text, lineCount });
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}`,
          role: "user",
          content: text,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
        {
          id: `msg-detect-${Date.now() + 1}`,
          role: "system",
          content:
            `**Pasted Application Logs Detected (${lineCount} lines)**: Raw chat messages are not automatically parsed as evidence.\n\n` +
            `Use the confirmation bar below to **Ingest into New Custom Investigation** (recommended so synthetic scenario data never mixes with your logs) or explicitly confirm adding them to the current investigation.`,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      return;
    }

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInputMessage("");

    // Prevent incident analysis when no evidence is loaded, while allowing general help
    if (evidenceList.length === 0) {
      const lowerNoEv = text.toLowerCase();
      const isGeneralQuestion =
        lowerNoEv.includes("how does") ||
        lowerNoEv.includes("what is") ||
        lowerNoEv.includes("format") ||
        lowerNoEv.includes("supported") ||
        lowerNoEv === "help" ||
        lowerNoEv === "hi" ||
        lowerNoEv === "hello";

      setMessages((prev) => [
        ...prev,
        {
          id: `msg-noev-${Date.now() + 1}`,
          role: isGeneralQuestion ? "assistant" : "system",
          content: isGeneralQuestion
            ? "TraceAnvaya analyzes `.log`, `.txt`, `.json`, and `.jsonl` telemetry with secret redaction, timeline replay, and evidence-grounded AI tools. Click **Investigate Your Own Logs**, paste multiline logs below, or click **Explore Demo Incidents** to load a synthetic scenario."
            : "**No Evidence Loaded**: Cannot analyze an incident because no logs are currently ingested in this workspace.\n\nUse **Investigate Your Own Logs** (or paste multiline logs directly here) or click **Explore Demo Incidents** to load a synthetic scenario first.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      return;
    }

    setIsGenerating(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const formatLiveProviderError = (rawMessage: string, status?: number): string => {
      const lower = rawMessage.toLowerCase();
      if (status === 401 || status === 403 || lower.includes("api key") || lower.includes("unauthenticated")) {
        return "**Authentication Error**: The configured AI provider key was rejected or is unauthorized. Please verify `GEMINI_API_KEY` on the backend.";
      }
      if (status === 429 || lower.includes("429") || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("rate limit")) {
        return "**Quota / Rate Limit Exceeded**: The AI provider rate limit or free-tier quota was reached. Please wait a moment and try again.";
      }
      return `**Live AI Provider Error**: ${rawMessage || "Unable to complete live agent inference."}`;
    };

    let effectiveOnline = backendOnline;
    let effectiveMode = aiMode;
    if (BACKEND_URL && (!effectiveOnline || backendStatus === "checking")) {
      const health = await refreshBackendHealth(15000);
      effectiveOnline = health.online;
      effectiveMode = health.mode;
    }

    // Never silently fall back to synthetic scenario responses when backend is configured but offline/waking
    if (BACKEND_URL && !effectiveOnline) {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-offline-${Date.now()}`,
          role: "system",
          content:
            "**Backend Offline / Cold-Starting**: Live AI analysis cannot run because the backend is currently unreachable. Wait a moment for the server to wake up and retry.",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      setIsGenerating(false);
      return;
    }

    // Live AI Mode: route through CopilotKit Runtime (/api/copilotkit -> HttpAgent -> FastAPI /agent)
    if (effectiveOnline && effectiveMode === "live") {
      try {
        const { sid, token } = await ensureSession();
        const res = await fetch("/api/copilotkit", {
          method: "POST",
          credentials: "include",
          headers: authHeaders(token, {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          }),
          signal: controller.signal,
          body: JSON.stringify({
            method: "agent/run",
            params: { agentId: "incidentAgent" },
            body: {
              threadId: sid,
              runId: `run-${Date.now()}`,
              state: { ...canvasState, session_id: sid },
              messages: [
                ...messages.map((m) => ({
                  id: m.id,
                  role: m.role === "system" ? "user" : m.role,
                  content: m.content,
                })),
                { id: userMsg.id, role: "user", content: text },
              ],
              tools: [],
              context: [],
              forwardedProps: {},
            },
          }),
        });

        if (!res.ok || !res.body) {
          const errText = await res.text().catch(() => res.statusText);
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-err-${Date.now()}`,
              role: "system",
              content: formatLiveProviderError(errText, res.status),
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            },
          ]);
          setIsGenerating(false);
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let assistantText = "";
        const invokedTools: Array<{ name: string; result: string }> = [];
        const assistantMsgId = `msg-${Date.now() + 1}`;
        let streamError: string | null = null;

        setMessages((prev) => [
          ...prev,
          {
            id: assistantMsgId,
            role: "assistant",
            content: "",
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);

        let buffer = "";
        let rafPending = false;
        const flushAssistantMessage = () => {
          rafPending = false;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, content: assistantText, tools: [...invokedTools] } : m
            )
          );
        };
        const scheduleAssistantFlush = () => {
          if (rafPending) return;
          rafPending = true;
          if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(flushAssistantMessage);
          } else {
            flushAssistantMessage();
          }
        };

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              if (!line.startsWith("data:")) continue;
              const jsonStr = line.slice(5).trim();
              if (!jsonStr || jsonStr === "[DONE]") continue;
              try {
                const evt = JSON.parse(jsonStr);
                if (evt.type === "RUN_ERROR") {
                  streamError = evt.message || "Agent execution failed.";
                } else if (evt.type === "TEXT_MESSAGE_CONTENT" && evt.delta) {
                  assistantText += evt.delta;
                  scheduleAssistantFlush();
                } else if (evt.type === "TOOL_CALL_START" && evt.toolCallName) {
                  invokedTools.push({ name: evt.toolCallName, result: "executed" });
                  scheduleAssistantFlush();
                } else if (evt.type === "STATE_SNAPSHOT" && evt.snapshot) {
                  setCanvasState((prev) => ({ ...prev, ...evt.snapshot }));
                } else if (evt.type === "STATE_DELTA" && Array.isArray(evt.delta)) {
                  setCanvasState((prev) => {
                    const next: Record<string, any> = { ...prev };
                    for (const op of evt.delta) {
                      const key = typeof op.path === "string" ? op.path.replace(/^\//, "").split("/")[0] : "";
                      if (!key || !(key in next)) continue;
                      if (op.op === "replace" || op.op === "add") {
                        if (Array.isArray(next[key]) && op.path.includes("/-")) {
                          next[key] = [...next[key], op.value];
                        } else {
                          next[key] = op.value;
                        }
                      } else if (op.op === "remove" && Array.isArray(next[key])) {
                        next[key] = [];
                      }
                    }
                    return next as InvestigationState;
                  });
                }
              } catch {
                // Ignore partial SSE JSON
              }
            }
          }
        } finally {
          flushAssistantMessage();
          reader.releaseLock();
        }

        if (streamError) {
          setMessages((prev) => [
            ...prev.filter((m) => m.id !== assistantMsgId || m.content.trim().length > 0),
            {
              id: `msg-err-${Date.now()}`,
              role: "system",
              content: formatLiveProviderError(streamError),
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            },
          ]);
        }

        setIsGenerating(false);
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") {
          setIsGenerating(false);
          return;
        }
        // Do NOT silently fall back to deterministic demo mode on live failure
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: "system",
            content: formatLiveProviderError(err?.message || "Network error reaching CopilotKit runtime."),
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        setIsGenerating(false);
        return;
      }
    }

    // Deterministic Demo Mode (restricted strictly to explicitly selected synthetic scenarios)
    setTimeout(() => {
      if (controller.signal.aborted) return;

      const preset = SCENARIO_PRESETS[currentScenario];
      if (!preset) {
        const anomalyCount = evidenceList.filter((e) => e.is_anomaly).length;
        const sources = Array.from(
          new Set(evidenceList.map((e) => e.source_label || e.service).filter(Boolean))
        );
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-${Date.now()}`,
            role: "system",
            content:
              `**Custom Investigation in Demo Mode (Live AI Unavailable)**\n\n` +
              `No live LLM provider is active right now, so automated root-cause inference cannot run on your custom logs. ` +
              (evidenceList.length > 0
                ? `Your session currently holds **${evidenceList.length}** ingested evidence record(s) (**${anomalyCount}** flagged anomalies) across \`${sources.join(", ") || "unknown"}\` — inspect them in the **Evidence** and **Timeline** tabs, or configure a live AI provider (\`GEMINI_API_KEY\` / \`OPENAI_API_KEY\`) to run live analysis.`
                : `Your custom investigation currently has **0** ingested evidence records. Upload or paste logs and configure a live AI provider to run analysis.`),
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ]);
        setIsGenerating(false);
        return;
      }

      const lower = text.toLowerCase();
      let responseContent = "";
      const demoTools: Array<{ name: string; result: string; isSimulated?: boolean }> = [];

      if (lower.includes("remediation") || lower.includes("fix") || lower.includes("plan")) {
        responseContent =
          `### Proposed Remediation Plan (Pending Review)\n\n` +
          `Based on the findings for **${canvasState.incident_title}**, I have added a proposed mitigation plan to the **Remediation review** section:\n\n` +
          `- **Action**: ${preset.exampleCompleted.proposed_remediations[0]}\n` +
          `- **Safety Boundary**: Simulated environment — approving records your decision without executing shell commands.\n\n` +
          `Use **Approve Plan** or **Reject Plan** in the Overview panel to record your decision.`;

        demoTools.push({ name: "propose_remediation", result: "queued for review", isSimulated: true });

        handleUpdateCanvasState({
          active_remediation_approval: "PENDING",
          proposed_remediations: Array.from(
            new Set([
              ...canvasState.proposed_remediations,
              ...preset.exampleCompleted.proposed_remediations,
            ])
          ),
        });
      } else if (
        lower.includes("root cause") ||
        lower.includes("spike") ||
        lower.includes("timeout") ||
        lower.includes("pool") ||
        lower.includes("analyze")
      ) {
        responseContent =
          `### Root Cause Analysis: ${canvasState.incident_title}\n\n` +
          `Correlated telemetry on \`${canvasState.affected_service}\` reveals:\n\n` +
          preset.exampleCompleted.findings.map((f, i) => `${i + 1}. ${f}`).join("\n") +
          `\n\n**Working Hypothesis**: ${preset.exampleCompleted.hypotheses[0]}\n\n` +
          `I have updated the **Overview** panel with these findings and supporting evidence references.`;

        demoTools.push(
          {
            name: "search_logs",
            result: `matched ${preset.exampleCompleted.selected_evidence_ids.length} anomalies`,
            isSimulated: true,
          },
          { name: "update_investigation", result: "updated overview", isSimulated: true }
        );

        handleUpdateCanvasState({
          status: "HYPOTHESIS_FORMED",
          findings: Array.from(new Set([...canvasState.findings, ...preset.exampleCompleted.findings])),
          hypotheses: Array.from(new Set([...canvasState.hypotheses, ...preset.exampleCompleted.hypotheses])),
          selected_evidence_ids: Array.from(
            new Set([
              ...canvasState.selected_evidence_ids,
              ...preset.exampleCompleted.selected_evidence_ids,
            ])
          ),
        });
      } else if (lower.includes("evidence") || lower.includes("unfolded") || lower.includes("timeline")) {
        const keyIds = preset.exampleCompleted.selected_evidence_ids.map((id) => `[${id}]`).join(", ");
        responseContent =
          `### Supporting Evidence & Progression\n\n` +
          `Key anomaly events in chronological order: ${keyIds}.\n\n` +
          preset.evidence
            .filter((e) => e.is_anomaly)
            .map((e) => `- [${e.id}] \`${e.service}\` (${e.severity}): ${e.message}`)
            .join("\n") +
          `\n\nClick any evidence badge above to inspect the raw log payload in the **Evidence** tab.`;

        demoTools.push({
          name: "summarize_log_patterns",
          result: `${preset.evidence.length} events`,
          isSimulated: true,
        });

        handleUpdateCanvasState({
          selected_evidence_ids: Array.from(
            new Set([
              ...canvasState.selected_evidence_ids,
              ...preset.exampleCompleted.selected_evidence_ids,
            ])
          ),
        });
      } else {
        const keyIds = preset.exampleCompleted.selected_evidence_ids.map((id) => `[${id}]`).join(", ");
        responseContent =
          `I reviewed the ${evidenceList.length} telemetry events for **${canvasState.incident_title}** on \`${canvasState.affected_service}\`.\n\n` +
          `Primary anomalies appear at ${keyIds}. Would you like me to analyze the root cause or propose a remediation plan?`;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}`,
          role: "assistant",
          content: responseContent,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          tools: demoTools.length > 0 ? demoTools : undefined,
        },
      ]);
      setIsGenerating(false);
    }, 550);
  };

  // Click on evidence citation [ev-104]
  const handleCitationClick = (evId: string) => {
    setActiveRightTab("evidence");
    setMobilePanel("evidence");
    setSearchQuery(evId);
    const found = evidenceList.find((e) => e.id.toLowerCase() === evId.toLowerCase());
    if (found) setSelectedEvidence(found);
  };

  // Open Postmortem modal
  const handleOpenPostmortem = async () => {
    try {
      if (backendOnline) {
        const { sid, token } = await ensureSession();
        const res = await fetch(
          `${BACKEND_URL}/api/investigation/postmortem?session_id=${sid}`,
          {
            credentials: "include",
            headers: authHeaders(token),
          }
        );
        if (res.ok) {
          const data = await res.json();
          setPostmortemContent(data.markdown_content);
          setShowPostmortem(true);
          return;
        }
      }
    } catch {
      // Fallback to local state synthesis
    }

    const timelineLines =
      evidenceList.length > 0
        ? evidenceList
            .filter((e) => e.is_anomaly)
            .map((e) => `- \`${e.timestamp}\` **[${e.id}]** (${e.service}): ${e.message}`)
            .join("\n")
        : "- No anomaly timeline events recorded.";

    setPostmortemContent(
      `# Incident Postmortem: ${canvasState.incident_title}\n\n` +
        `**Severity**: ${canvasState.severity} | **Status**: ${canvasState.status} | **Service**: \`${canvasState.affected_service}\`\n\n` +
        `## 1. Incident Summary\n` +
        `Investigation for \`${canvasState.affected_service}\` (${canvasState.severity} severity).\n\n` +
        `## 2. Chronological Timeline\n` +
        `${timelineLines}\n\n` +
        `## 3. Findings\n` +
        (canvasState.findings.length > 0
          ? canvasState.findings.map((f) => `- ${f}`).join("\n")
          : "- No findings recorded yet.") +
        `\n\n## 4. Root-Cause Hypothesis\n` +
        (canvasState.hypotheses.length > 0
          ? canvasState.hypotheses.map((h) => `- ${h}`).join("\n")
          : "- No root-cause hypothesis established yet.") +
        `\n\n## 5. Remediation Decisions\n` +
        (canvasState.proposed_remediations.length > 0
          ? canvasState.proposed_remediations.map((r) => `- ${r}`).join("\n")
          : "- No remediation plan proposed.") +
        `\n- Approval Status: **${canvasState.active_remediation_approval}** (Simulated environment)\n\n` +
        `## 6. Follow-up Actions\n` +
        `- ${canvasState.notes || "Schedule engineering review and add regression monitoring."}\n\n` +
        `---\n*Generated by TraceAnvaya Incident Intelligence*`
    );
    setShowPostmortem(true);
  };

  const handleCopyPostmortem = () => {
    navigator.clipboard.writeText(postmortemContent);
    setIsCopied(true);
    showToast("Postmortem copied to clipboard");
    setTimeout(() => setIsCopied(false), 2000);
  };

  // Reset current scenario investigation cleanly
  const handleResetInvestigation = async () => {
    handleCancelGeneration();
    if (BACKEND_URL) {
      try {
        const { sid, token } = await ensureSession();
        await fetch(
          `${BACKEND_URL}/api/sessions/reset?session_id=${sid}`,
          {
            method: "POST",
            credentials: "include",
            headers: authHeaders(token),
          }
        );
      } catch {
        // Ignore offline reset
      }
    }
    await loadScenarioTelemetry(currentScenario);
    showToast("Investigation reset");
  };

  // Create a genuinely empty custom investigation and ingest labeled log sources
  const handleCreateCustomInvestigation = async (payload: {
    projectName: string;
    incidentTitle: string;
    incidentDescription: string;
    affectedService: string;
    severity: string;
    sources: PendingLogSource[];
  }) => {
    handleCancelGeneration();
    const { sid, token } = await ensureSession();

    let nextState: InvestigationState = {
      session_id: sid,
      project_name: payload.projectName,
      incident_title: payload.incidentTitle,
      incident_description: payload.incidentDescription,
      severity: payload.severity,
      status: "INVESTIGATING",
      affected_service: payload.affectedService,
      source_labels: [],
      selected_evidence_ids: [],
      findings: [],
      hypotheses: [],
      proposed_remediations: [],
      active_remediation_approval: "NONE",
      notes: "",
    };

    if (backendOnline) {
      const createRes = await fetch(`${BACKEND_URL}/api/investigations/custom`, {
        method: "POST",
        credentials: "include",
        headers: authHeaders(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({
          project_name: payload.projectName,
          incident_title: payload.incidentTitle,
          incident_description: payload.incidentDescription,
          affected_service: payload.affectedService,
          severity: payload.severity,
        }),
      });
      if (!createRes.ok) {
        const err = await createRes.json().catch(() => ({}));
        throw new Error(err.detail || "Failed to initialize custom investigation.");
      }
      nextState = await createRes.json();

      for (const src of payload.sources) {
        const ingestRes = await fetch(`${BACKEND_URL}/api/evidence/raw`, {
          method: "POST",
          credentials: "include",
          headers: authHeaders(token, { "Content-Type": "application/json" }),
          body: JSON.stringify({
            session_id: sid,
            raw_content: src.rawContent,
            filename: src.filename,
            source_label: src.label,
          }),
        });
        if (!ingestRes.ok) {
          const err = await ingestRes.json().catch(() => ({}));
          throw new Error(err.detail || `Failed to ingest source '${src.label}'.`);
        }
      }

      const evRes = await fetch(`${BACKEND_URL}/api/evidence?session_id=${sid}&limit=200`, {
        credentials: "include",
        headers: authHeaders(token),
      });
      const loadedItems: EvidenceItem[] = evRes.ok ? await evRes.json() : [];
      setEvidenceList(loadedItems);
      setSelectedEvidence(loadedItems[0] || null);
      nextState.source_labels = Array.from(
        new Set(loadedItems.map((e) => e.source_label || e.service).filter(Boolean))
      );
      setBackendSynced(true);
    } else {
      setBackendSynced(false);
      setEvidenceList([]);
      setSelectedEvidence(null);
    }

    if (currentScenario !== "custom") {
      skipNextScenarioLoadRef.current = true;
      setCurrentScenario("custom");
    }
    setCanvasState(nextState);
    setSourceFilter("ALL");
    setSeverityFilter("ALL");
    setSearchQuery("");
    setReplayIndex(0);
    setMessages([
      {
        id: `msg-custom-${Date.now()}`,
        role: "assistant",
        content:
          `Started custom investigation **${nextState.incident_title}**` +
          (payload.projectName ? ` (${payload.projectName})` : "") +
          ` with **${payload.sources.length}** log source(s). Ask me to analyze error patterns, correlate services, or propose a remediation plan.`,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
    showToast("Custom investigation created");
  };

  // Remove a single log source from the active investigation
  const handleRemoveSource = async (sourceLabel: string) => {
    if (backendOnline) {
      const { sid, token } = await ensureSession();
      const res = await fetch(
        `${BACKEND_URL}/api/evidence/source/${encodeURIComponent(sourceLabel)}?session_id=${sid}`,
        {
          method: "DELETE",
          credentials: "include",
          headers: authHeaders(token),
        }
      );
      if (res.ok) {
        const evRes = await fetch(`${BACKEND_URL}/api/evidence?session_id=${sid}&limit=200`, {
          credentials: "include",
          headers: authHeaders(token),
        });
        const remaining: EvidenceItem[] = evRes.ok ? await evRes.json() : [];
        setEvidenceList(remaining);
        setSelectedEvidence(remaining[0] || null);
      }
    } else {
      const remaining = evidenceList.filter(
        (e) => (e.source_label || e.service).toLowerCase() !== sourceLabel.toLowerCase()
      );
      setEvidenceList(remaining);
      setSelectedEvidence(remaining[0] || null);
    }
    setSourceFilter("ALL");
    showToast(`Removed source ${sourceLabel}`);
  };

  // Switch active session provider among server-configured options
  const handleSelectProvider = async (providerId: string) => {
    if (!backendOnline) return;
    const { token } = await ensureSession();
    const res = await fetch(`${BACKEND_URL}/api/investigation/provider`, {
      method: "POST",
      credentials: "include",
      headers: authHeaders(token, { "Content-Type": "application/json" }),
      body: JSON.stringify({ provider: providerId }),
    });
    if (res.ok) {
      const updatedCatalog: ProviderCatalog = await res.json();
      setProviderCatalog(updatedCatalog);
      setAiMode(updatedCatalog.ai_configured ? "live" : "demo");
      showToast(`Switched AI provider to ${updatedCatalog.active_provider}`);
    }
  };

  const connectionStatus: WorkspaceConnectionStatus =
    backendStatus === "checking"
      ? "connecting"
      : backendStatus === "offline" && Boolean(BACKEND_URL)
      ? "offline"
      : providerFailed || (backendOnline && aiMode === "demo" && currentScenario === "custom")
      ? "provider_unavailable"
      : aiMode === "live"
      ? "live"
      : "demo";

  const isNeutralWorkspace = currentScenario === "none" && evidenceList.length === 0;

  const handleNeutralInvestigateLogs = async (rawText: string) => {
    await handleCreateCustomInvestigation({
      projectName: "",
      incidentTitle: "Custom Log Investigation",
      incidentDescription: "",
      affectedService: "unknown",
      severity: "UNKNOWN",
      sources: [
        {
          id: `src-paste-${Date.now()}`,
          label: "pasted-logs",
          filename: "pasted-logs.log",
          rawContent: rawText,
        },
      ],
    });
  };

  const handleNeutralUploadFile = async (file: File) => {
    const rawText = await file.text();
    if (!rawText.trim()) {
      showToast("Selected log file is empty");
      return;
    }
    await handleCreateCustomInvestigation({
      projectName: "",
      incidentTitle: `Investigation: ${file.name}`,
      incidentDescription: "",
      affectedService: "unknown",
      severity: "UNKNOWN",
      sources: [
        {
          id: `src-file-${Date.now()}`,
          label: "uploaded-log",
          filename: file.name,
          rawContent: rawText,
        },
      ],
    });
  };

  return (
    <div className="flex flex-col h-dvh w-full bg-[#060908] text-foreground overflow-hidden font-sans">
      {/* Workspace Header */}
      <WorkspaceHeader
        canvasState={canvasState}
        stateSyncSuccess={stateSyncSuccess}
        currentScenario={currentScenario}
        isNeutral={isNeutralWorkspace}
        connectionStatus={connectionStatus}
        providerCatalog={providerCatalog}
        onScenarioChange={setCurrentScenario}
        onNewCustomInvestigation={() => setShowCustomModal(true)}
        onOpenProviderSettings={() => setShowProviderModal(true)}
        onResetInvestigation={handleResetInvestigation}
        onOpenPostmortem={handleOpenPostmortem}
      />

      {isNeutralWorkspace ? (
        <NeutralOnboarding
          onInvestigateLogs={handleNeutralInvestigateLogs}
          onUploadFile={handleNeutralUploadFile}
          onSelectScenario={setCurrentScenario}
          onOpenCustomModal={() => setShowCustomModal(true)}
        />
      ) : (
        <>
          {/* Mobile View Switcher (< lg) */}
      <div className="lg:hidden flex items-center border-b border-white/[0.08] bg-[#0B110E] px-3 py-1.5 gap-1 flex-shrink-0">
        {(
          [
            { id: "chat", label: "Investigator" },
            { id: "canvas", label: "Overview" },
            { id: "evidence", label: `Evidence (${evidenceList.length})` },
            { id: "replay", label: "Timeline" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setMobilePanel(tab.id);
              if (tab.id !== "chat") setActiveRightTab(tab.id);
            }}
            className={`flex-1 py-1.5 px-2 rounded-md text-xs font-medium transition-colors ${
              mobilePanel === tab.id
                ? "bg-[#141F1A] text-accent border border-white/[0.1]"
                : "text-muted hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 2-Panel Split Layout */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left: Chat Panel */}
        <div
          className={`${
            mobilePanel === "chat" ? "flex" : "hidden"
          } lg:flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden`}
        >
          <ChatPanel
            messages={messages}
            inputMessage={inputMessage}
            isGenerating={isGenerating}
            aiMode={aiMode}
            connectionStatus={connectionStatus}
            backendStatus={backendStatus}
            hasBackendUrl={Boolean(BACKEND_URL)}
            hasEvidence={evidenceList.length > 0}
            currentScenario={currentScenario}
            pendingPastedLogs={pendingPastedLogs}
            onIngestPastedLogs={handleIngestPastedLogs}
            onDismissPastedLogs={() => setPendingPastedLogs(null)}
            onNewCustomInvestigation={() => setShowCustomModal(true)}
            onSelectScenario={setCurrentScenario}
            onInputChange={setInputMessage}
            onSendMessage={handleSendMessage}
            onCancelGeneration={handleCancelGeneration}
            onUploadFile={handleUploadFile}
            onCitationClick={handleCitationClick}
            chatBottomRef={chatBottomRef}
          />
        </div>

        {/* Right: Tabbed Inspection Suite (~40% width on desktop) */}
        <section
          className={`${
            mobilePanel !== "chat" ? "flex" : "hidden"
          } lg:flex w-full lg:w-[42%] xl:w-[40%] max-w-[640px] min-w-0 min-h-0 lg:min-w-[380px] flex-col bg-[#080D0B] border-l border-white/[0.08] overflow-hidden`}
        >
          {/* Desktop Tab Switcher */}
          <div className="hidden lg:flex h-11 border-b border-white/[0.08] bg-[#0B110E] items-center justify-between px-3 flex-shrink-0">
            <div className="flex items-center gap-1 font-sans">
              <button
                type="button"
                onClick={() => setActiveRightTab("canvas")}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  activeRightTab === "canvas"
                    ? "bg-[#141F1A] text-accent border border-white/[0.1]"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Overview
              </button>
              <button
                type="button"
                onClick={() => setActiveRightTab("evidence")}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  activeRightTab === "evidence"
                    ? "bg-[#141F1A] text-accent border border-white/[0.1]"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Evidence ({evidenceList.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveRightTab("replay")}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  activeRightTab === "replay"
                    ? "bg-[#141F1A] text-accent border border-white/[0.1]"
                    : "text-muted hover:text-foreground"
                }`}
              >
                Timeline
              </button>
            </div>
          </div>

          {/* Active Tab Panel */}
          {activeRightTab === "canvas" && (
            <InvestigationCanvas
              canvasState={canvasState}
              backendOnline={backendOnline}
              backendSynced={backendSynced}
              isSyntheticScenario={currentScenario in SCENARIO_PRESETS}
              onUpdateCanvasState={handleUpdateCanvasState}
              onRemediationDecision={handleRemediationDecision}
              onCitationClick={handleCitationClick}
              onLoadExampleInvestigation={handleLoadExampleInvestigation}
            />
          )}

          {activeRightTab === "evidence" && (
            <EvidenceExplorer
              evidenceList={evidenceList}
              searchQuery={searchQuery}
              severityFilter={severityFilter}
              sourceFilter={sourceFilter}
              selectedEvidence={selectedEvidence}
              onSearchChange={setSearchQuery}
              onSeverityChange={setSeverityFilter}
              onSourceChange={setSourceFilter}
              onRemoveSource={handleRemoveSource}
              onSelectEvidence={setSelectedEvidence}
              onCitationClick={handleCitationClick}
            />
          )}

          {activeRightTab === "replay" && (
            <IncidentReplay
              evidenceList={evidenceList}
              replayIndex={replayIndex}
              isPlaying={isPlaying}
              onReplayIndexChange={setReplayIndex}
              onTogglePlay={() => setIsPlaying(!isPlaying)}
            />
          )}
        </section>
      </div>
        </>
      )}

      {/* Postmortem Studio Modal */}
      <PostmortemModal
        isOpen={showPostmortem}
        content={postmortemContent}
        isCopied={isCopied}
        onCopy={handleCopyPostmortem}
        onClose={() => setShowPostmortem(false)}
      />

      {/* Custom Investigation Modal */}
      <CustomInvestigationModal
        isOpen={showCustomModal}
        onClose={() => setShowCustomModal(false)}
        onSubmit={handleCreateCustomInvestigation}
      />

      {/* AI Provider Settings Modal */}
      <ProviderSettingsModal
        isOpen={showProviderModal}
        catalog={providerCatalog}
        onSelectProvider={handleSelectProvider}
        onClose={() => setShowProviderModal(false)}
      />

      {/* Restrained Action Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-3.5 py-2 rounded-lg bg-[#0D1411]/95 border border-accent/30 text-xs font-medium text-foreground shadow-lg backdrop-blur-md"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

export default function WorkspacePage() {
  return <WorkspaceContent />;
}
