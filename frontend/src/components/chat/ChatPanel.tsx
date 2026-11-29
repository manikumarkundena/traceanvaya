"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowDown, FolderPlus, Paperclip, PlayCircle, Send, Sparkles, Square } from "lucide-react";
import { ChatMessage, WorkspaceConnectionStatus } from "../workspace/types";
import { formatConnectionLabel } from "../workspace/WorkspaceHeader";
import { MessageItem } from "./MessageItem";

interface ChatPanelProps {
  messages: ChatMessage[];
  inputMessage: string;
  isGenerating: boolean;
  aiMode: "live" | "demo";
  connectionStatus?: WorkspaceConnectionStatus;
  backendStatus?: "checking" | "online" | "offline";
  hasBackendUrl?: boolean;
  hasEvidence: boolean;
  currentScenario?: string;
  pendingPastedLogs?: { rawContent: string; lineCount: number } | null;
  onIngestPastedLogs?: (mode: "new" | "append") => void;
  onDismissPastedLogs?: () => void;
  onNewCustomInvestigation?: () => void;
  onSelectScenario?: (scenarioKey: string) => void;
  onInputChange: (value: string) => void;
  onSendMessage: (text?: string) => void;
  onCancelGeneration?: () => void;
  onUploadFile?: (file: File) => void;
  onCitationClick: (evidenceId: string) => void;
  chatBottomRef: React.RefObject<HTMLDivElement | null>;
}

const SUGGESTED_PROMPTS = [
  { label: "Analyze the error spike", prompt: "Analyze the error spike and identify affected services." },
  { label: "Identify the likely root cause", prompt: "Identify the likely root cause of this incident." },
  { label: "Show supporting evidence", prompt: "Show supporting evidence and key anomaly IDs." },
  { label: "Explain how the incident unfolded", prompt: "Explain how the incident unfolded chronologically." },
  { label: "Propose a remediation plan", prompt: "Propose a remediation plan for operator review." },
] as const;

const GENERAL_HELP_PROMPTS = [
  { label: "How does TraceAnvaya work?", prompt: "How does TraceAnvaya work?" },
  { label: "Supported log formats", prompt: "What log formats are supported?" },
] as const;

export function ChatPanel({
  messages,
  inputMessage,
  isGenerating,
  aiMode,
  connectionStatus = "demo",
  hasEvidence,
  currentScenario = "none",
  pendingPastedLogs = null,
  onIngestPastedLogs,
  onDismissPastedLogs,
  onNewCustomInvestigation,
  onSelectScenario,
  onInputChange,
  onSendMessage,
  onCancelGeneration,
  onUploadFile,
  onCitationClick,
  chatBottomRef,
}: ChatPanelProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const prevMsgCountRef = useRef<number>(messages.length);
  const [showJumpToLatest, setShowJumpToLatest] = useState<boolean>(false);

  const handleChatScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 100;
    isNearBottomRef.current = nearBottom;
    const shouldShowJump = !nearBottom && messages.length > 1;
    setShowJumpToLatest((prev) => (prev === shouldShowJump ? prev : shouldShowJump));
  };

  const scrollToLatest = (behavior: ScrollBehavior = "smooth") => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setShowJumpToLatest(false);
  };

  // Intelligent auto-scroll: follow streaming only when near bottom or when user just sent a message
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const lastMsg = messages[messages.length - 1];
    const userJustSent =
      messages.length > prevMsgCountRef.current && lastMsg?.role === "user";
    prevMsgCountRef.current = messages.length;

    if (userJustSent) {
      el.scrollTop = el.scrollHeight;
      isNearBottomRef.current = true;
      setShowJumpToLatest(false);
    } else if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    } else if (messages.length > 1) {
      setShowJumpToLatest(true);
    }
  }, [messages, isGenerating]);

  // Auto-resize textarea to fit multiline input cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [inputMessage]);

  const msgCountLabel =
    messages.length === 1 ? "1 message" : `${messages.length} messages`;

  return (
    <section className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden border-r border-white/[0.08] bg-[#070B09] relative">
      {/* Clean Product Chat Header */}
      <div className="h-11 border-b border-white/[0.08] bg-[#0B110E] flex items-center justify-between px-4 sm:px-5 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-3.5 h-3.5 text-accent" />
          <span className="text-xs sm:text-sm text-foreground font-semibold font-sans">
            Incident Investigator
          </span>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full border font-sans font-medium ${
              connectionStatus === "live"
                ? "bg-success/10 text-success border-success/25"
                : connectionStatus === "connecting"
                ? "bg-accent/10 text-accent border-accent/25"
                : connectionStatus === "offline" || connectionStatus === "provider_unavailable"
                ? "bg-warning/10 text-warning border-warning/25"
                : "bg-white/[0.04] text-slate-200 border-white/[0.12]"
            }`}
            title={
              connectionStatus === "live"
                ? "Connected to live LLM provider"
                : connectionStatus === "connecting"
                ? "Checking backend health and AI provider status"
                : connectionStatus === "offline"
                ? "Backend unreachable or waking up"
                : connectionStatus === "provider_unavailable"
                ? "Backend online, but no live AI provider is available"
                : "Running in deterministic demo mode (synthetic scenarios only)"
            }
          >
            {formatConnectionLabel(connectionStatus)}
          </span>
        </div>
        <span className="text-xs text-muted font-sans">{msgCountLabel}</span>
      </div>

      {/* Chat Messages Scroll Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleChatScroll}
        tabIndex={0}
        aria-label="Investigation conversation"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5 focus:outline-none"
      >
        {/* Concise Interactive Onboarding (when workspace has no evidence or is freshly initialized) */}
        {!hasEvidence && messages.length <= 1 && (
          <div className="p-4 sm:p-5 rounded-xl border border-white/[0.1] bg-[#0D1411] space-y-3.5 max-w-2xl">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground font-sans">
                Start an Incident Investigation
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed font-sans">
                No telemetry is loaded yet. Upload or paste your own logs, or explore a pre-built synthetic incident.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {onNewCustomInvestigation && (
                <button
                  type="button"
                  onClick={onNewCustomInvestigation}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-accent text-[#050807] text-xs font-semibold hover:bg-accent/90 transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent font-sans"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>Investigate Your Own Logs</span>
                </button>
              )}
              {onSelectScenario && (
                <button
                  type="button"
                  onClick={() => onSelectScenario("scenario-1")}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#121D18] hover:bg-[#172620] border border-white/[0.14] hover:border-accent/40 text-xs font-medium text-slate-100 transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent font-sans"
                >
                  <PlayCircle className="w-3.5 h-3.5 text-accent" />
                  <span>Explore Demo Incidents</span>
                </button>
              )}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <MessageItem key={msg.id} message={msg} onCitationClick={onCitationClick} />
        ))}

        {isGenerating && (
          <div className="flex items-center gap-2.5 text-xs text-accent py-2 px-3.5 rounded-lg bg-accent/[0.08] border border-accent/20 w-max font-sans">
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
            <span>
              {aiMode === "live"
                ? "Investigator is analyzing telemetry..."
                : "Analyzing scenario telemetry (Demo Mode)..."}
            </span>
          </div>
        )}
        <div ref={chatBottomRef} />
      </div>

      {/* Subtle Jump-to-Latest Button when user scrolls up */}
      {showJumpToLatest && (
        <div className="flex justify-center pointer-events-none relative z-10 -mt-10 mb-2">
          <button
            type="button"
            onClick={() => scrollToLatest("smooth")}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0D1411]/95 border border-accent/35 text-xs font-medium text-accent shadow-lg backdrop-blur-md hover:bg-[#13201B] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            <span>Jump to latest</span>
          </button>
        </div>
      )}

      {/* Pasted Multiline Log Ingestion Confirmation Banner */}
      {pendingPastedLogs && onIngestPastedLogs && (
        <div className="px-4 py-3 border-t border-accent/30 bg-[#0D1814] flex flex-col gap-2">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs text-slate-200 font-sans leading-relaxed">
              <span className="font-semibold text-accent">
                Detected {pendingPastedLogs.lineCount} pasted log lines.
              </span>{" "}
              {currentScenario !== "custom" && hasEvidence
                ? "The current workspace contains synthetic scenario telemetry. Ingest your logs into a clean custom investigation so datasets never mix, or explicitly confirm mixing."
                : "Ingest these logs as parsed, sanitized evidence before running analysis."}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onIngestPastedLogs("new")}
              className="px-3 py-1.5 rounded-lg bg-accent text-[#060908] text-xs font-semibold hover:bg-accent/90 transition-colors font-sans"
            >
              Ingest into New Custom Investigation
            </button>
            {hasEvidence && (
              <button
                type="button"
                onClick={() => onIngestPastedLogs("append")}
                className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.14] text-xs font-medium text-slate-200 transition-colors font-sans"
              >
                {currentScenario === "custom"
                  ? "Add to Current Custom Investigation"
                  : "Mix into Current Synthetic Scenario"}
              </button>
            )}
            {onDismissPastedLogs && (
              <button
                type="button"
                onClick={onDismissPastedLogs}
                className="px-2.5 py-1.5 rounded-lg text-xs text-muted hover:text-foreground transition-colors font-sans"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Contextual Suggested Prompts */}
      <div className="px-4 py-2.5 border-t border-white/[0.06] bg-[#090F0C] flex items-center gap-2 overflow-x-auto">
        <span className="text-xs text-slate-300 flex-shrink-0 font-sans">Suggested:</span>
        {(hasEvidence ? SUGGESTED_PROMPTS : GENERAL_HELP_PROMPTS).map((item) => (
          <button
            key={item.label}
            type="button"
            disabled={isGenerating}
            onClick={() => onSendMessage(item.prompt)}
            className="px-2.5 py-1 rounded-md bg-[#111915] hover:bg-[#16221C] border border-white/[0.08] hover:border-accent/35 text-xs text-slate-200 hover:text-accent whitespace-nowrap transition-all duration-150 active:scale-[0.98] disabled:opacity-50 font-sans focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Dark-Mode Multiline Message Composer */}
      <div className="p-3 sm:p-4 border-t border-white/[0.08] bg-[#0A100D]">
        <div className="flex items-end gap-2 rounded-xl bg-[#060908] border border-white/[0.1] focus-within:border-accent/60 focus-within:ring-1 focus-within:ring-accent/30 px-3 py-2 transition-colors">
          {/* Functional Log Upload Control */}
          {onUploadFile && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".log,.txt,.json,.jsonl"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onUploadFile(file);
                    e.target.value = "";
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isGenerating}
                title="Upload log file (.log, .txt, .json)"
                aria-label="Upload log file"
                className="p-2 rounded-lg text-muted hover:text-foreground hover:bg-white/[0.06] transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent flex-shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>
            </>
          )}

          <textarea
            ref={textareaRef}
            value={inputMessage}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSendMessage();
              }
            }}
            placeholder={
              hasEvidence
                ? "Ask the investigator to analyze logs, trace errors, or propose remediation..."
                : "Paste application logs here, or ask how TraceAnvaya works..."
            }
            aria-label="Message input"
            aria-busy={isGenerating}
            rows={1}
            className="flex-1 bg-transparent py-1.5 text-xs sm:text-sm text-foreground placeholder:text-slate-400 focus:outline-none resize-none min-h-[36px] max-h-[140px] font-sans leading-relaxed"
          />

          {isGenerating && onCancelGeneration ? (
            <button
              type="button"
              onClick={onCancelGeneration}
              aria-label="Stop generation"
              title="Stop generation"
              className="p-2 rounded-lg bg-white/[0.08] text-foreground hover:bg-white/[0.14] transition-all active:scale-95 flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Square className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSendMessage()}
              disabled={!inputMessage.trim() || isGenerating}
              aria-label="Send message"
              title="Send message (Enter)"
              className="p-2 rounded-lg bg-accent text-[#050807] hover:bg-accent/90 disabled:opacity-35 disabled:cursor-not-allowed transition-all active:scale-95 font-semibold flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="mt-1.5 px-1 flex items-center justify-between text-[11px] text-slate-400 font-sans">
          <span>Enter to send &bull; Shift+Enter for new line</span>
          <span>
            {!hasEvidence
              ? "No telemetry loaded"
              : currentScenario.startsWith("scenario-")
              ? "Synthetic demo telemetry"
              : "Custom investigation telemetry"}
          </span>
        </div>
      </div>
    </section>
  );
}
