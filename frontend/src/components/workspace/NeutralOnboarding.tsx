"use client";

import React, { useRef, useState } from "react";
import { ArrowRight, Clock, Database, Loader2, Paperclip, ShieldAlert } from "lucide-react";

interface NeutralOnboardingProps {
  onInvestigateLogs: (rawText: string) => Promise<void>;
  onUploadFile: (file: File) => Promise<void>;
  onSelectScenario: (scenarioKey: string) => void;
  onOpenCustomModal: () => void;
}

const DEMO_CARDS = [
  {
    id: "scenario-1",
    title: "DB Pool Exhaustion",
    service: "order-billing-service",
    badge: "CRITICAL",
    icon: Database,
    accentCls: "text-emerald-400 border-emerald-500/25 hover:border-emerald-400/50 bg-emerald-500/[0.04]",
    badgeCls: "bg-critical/15 text-critical border-critical/30",
  },
  {
    id: "scenario-2",
    title: "Gateway Timeout",
    service: "checkout-gateway",
    badge: "HIGH",
    icon: Clock,
    accentCls: "text-amber-400 border-amber-500/25 hover:border-amber-400/50 bg-amber-500/[0.04]",
    badgeCls: "bg-warning/15 text-warning border-warning/30",
  },
  {
    id: "scenario-3",
    title: "Auth Rate Storm",
    service: "auth-service",
    badge: "HIGH",
    icon: ShieldAlert,
    accentCls: "text-sky-400 border-sky-500/25 hover:border-sky-400/50 bg-sky-500/[0.04]",
    badgeCls: "bg-info/15 text-info border-info/30",
  },
] as const;

export function NeutralOnboarding({
  onInvestigateLogs,
  onUploadFile,
  onSelectScenario,
  onOpenCustomModal,
}: NeutralOnboardingProps) {
  const [inputText, setInputText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hintMsg, setHintMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed) {
      setHintMsg("Paste application logs, attach a file, or pick a demo incident below.");
      return;
    }
    setHintMsg(null);
    setIsSubmitting(true);
    try {
      await onInvestigateLogs(trimmed);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setHintMsg(null);
    setIsSubmitting(true);
    try {
      await onUploadFile(file);
    } finally {
      setIsSubmitting(false);
      e.target.value = "";
    }
  };

  return (
    <main className="flex-1 min-h-0 overflow-y-auto flex items-center justify-center px-4 py-8 sm:px-6 bg-[#060908]">
      <div className="w-full max-w-2xl space-y-7">
        {/* Centered AI-style Header */}
        <div className="text-center space-y-2">
          <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight text-foreground">
            What went wrong?
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
            Paste application logs, attach a telemetry file, or explore a simulated incident.
          </p>
        </div>

        {/* Primary Paste-Log Composer */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-white/[0.12] bg-[#0B110E] focus-within:border-accent/60 focus-within:ring-1 focus-within:ring-accent/30 shadow-2xl transition-colors"
        >
          <textarea
            rows={5}
            value={inputText}
            onChange={(e) => {
              setInputText(e.target.value);
              if (hintMsg) setHintMsg(null);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder="Paste Spring Boot, Node.js, FastAPI, or JSONL logs here..."
            aria-label="Paste application logs"
            disabled={isSubmitting}
            className="w-full bg-transparent px-4 pt-4 pb-2 text-xs sm:text-sm font-mono text-foreground placeholder:text-slate-400 focus:outline-none resize-y min-h-[120px] max-h-[280px]"
          />

          <div className="px-3.5 py-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".log,.txt,.json,.jsonl"
                className="hidden"
                onChange={handleFile}
              />
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.1] text-xs text-slate-200 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Paperclip className="w-3.5 h-3.5 text-accent" />
                <span>Attach log file</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onOpenCustomModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:text-foreground hover:bg-white/[0.05] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span>Multi-source setup</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !inputText.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-[#050807] text-xs font-semibold hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Ingesting...</span>
                </>
              ) : (
                <>
                  <span>Investigate</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </form>

        {hintMsg && (
          <p className="text-center text-xs text-warning font-sans" role="status">
            {hintMsg}
          </p>
        )}

        <p className="text-center text-[11px] text-slate-400 font-sans">
          Secrets are auto-redacted on ingest. Evidence is sent to the active AI provider only when you start analysis.
        </p>

        {/* Compact Synthetic Scenario Cards */}
        <div className="space-y-2.5">
          <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold text-center">
            Or explore a simulated demo incident
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {DEMO_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onSelectScenario(card.id)}
                  className={`text-left p-3.5 rounded-xl border transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${card.accentCls}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <Icon className="w-4 h-4" />
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border font-semibold ${card.badgeCls}`}
                    >
                      {card.badge}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-foreground font-sans">
                    {card.title}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                    {card.service}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </main>
  );
}
