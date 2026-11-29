"use client";

import React, { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  FolderPlus,
  Info,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";

const SOURCE_PRESETS = [
  "Auto-detect",
  "Frontend",
  "Backend",
  "Database",
  "API gateway",
  "Authentication service",
  "Infrastructure",
  "Custom service",
] as const;

export interface PendingLogSource {
  id: string;
  label: string;
  filename: string;
  rawContent: string;
}

interface CustomInvestigationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    projectName: string;
    incidentTitle: string;
    incidentDescription: string;
    affectedService: string;
    severity: string;
    sources: PendingLogSource[];
  }) => Promise<void>;
}

function previewSanitize(raw: string): string {
  return raw
    .replace(/(bearer\s+)[a-zA-Z0-9_\-\.]{15,}/gi, "$1[REDACTED_TOKEN]")
    .replace(/(api[_-]?key["']?\s*[:=]\s*["']?)[a-zA-Z0-9_\-]{16,}(["']?)/gi, "$1[REDACTED_API_KEY]$2")
    .replace(/(password["']?\s*[:=]\s*["']?)[^"'\s]{6,}(["']?)/gi, "$1[REDACTED_PASSWORD]$2")
    .replace(/eyJ[a-zA-Z0-9_\-]{10,}\.eyJ[a-zA-Z0-9_\-]{10,}\.[a-zA-Z0-9_\-]{10,}/g, "[REDACTED_JWT]")
    .replace(/((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+:)[^@\s]+(@)/gi, "$1[REDACTED_DB_PASS]$2");
}

function inferSourceLabel(rawText: string, filename?: string): string {
  const sample = `${filename || ""}\n${rawText.slice(0, 800)}`.toLowerCase();
  if (/hikari|postgres|mysql|mongodb|sql|deadlock/.test(sample)) return "Database";
  if (/gateway|nginx|ingress|502|504/.test(sample)) return "API gateway";
  if (/auth|jwt|oauth|token|401|403/.test(sample)) return "Authentication service";
  if (/react|next|browser|web-/.test(sample)) return "Frontend";
  if (/spring|uvicorn|fastapi|express|controller|tomcat/.test(sample)) return "Backend";
  return "application-logs";
}

export function CustomInvestigationModal({
  isOpen,
  onClose,
  onSubmit,
}: CustomInvestigationModalProps) {
  const [projectName, setProjectName] = useState("");
  const [incidentTitle, setIncidentTitle] = useState("");
  const [incidentDescription, setIncidentDescription] = useState("");
  const [affectedService, setAffectedService] = useState("");
  const [severity, setSeverity] = useState("UNKNOWN");

  const [sourcePreset, setSourcePreset] = useState<string>("Auto-detect");
  const [customSourceName, setCustomSourceName] = useState("");
  const [pastedLogs, setPastedLogs] = useState("");
  const [sources, setSources] = useState<PendingLogSource[]>([]);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showSanitizedPreview, setShowSanitizedPreview] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const resolveLabel = (rawText: string, filename?: string) => {
    if (sourcePreset === "Auto-detect") return inferSourceLabel(rawText, filename);
    if (sourcePreset === "Custom service") return customSourceName.trim() || "custom-service";
    return sourcePreset;
  };

  const handleAddAnotherSource = () => {
    setErrorMsg(null);
    if (!pastedLogs.trim()) {
      setErrorMsg("Paste log lines before adding another source.");
      return;
    }
    const label = resolveLabel(pastedLogs);
    setSources((prev) => [
      ...prev,
      {
        id: `src-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        filename: `${label.toLowerCase().replace(/\s+/g, "-")}.log`,
        rawContent: pastedLogs,
      },
    ]);
    setPastedLogs("");
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["log", "txt", "json", "jsonl"].includes(ext)) {
      setErrorMsg(`Unsupported file format '.${ext}'. Upload .log, .txt, .json, or .jsonl.`);
      e.target.value = "";
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg("File exceeds 10 MB upload limit.");
      e.target.value = "";
      return;
    }
    const text = await file.text();
    if (!text.trim()) {
      setErrorMsg(`File '${file.name}' is empty.`);
      e.target.value = "";
      return;
    }
    const label = resolveLabel(text, file.name);
    setSources((prev) => [
      ...prev,
      {
        id: `src-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        filename: file.name,
        rawContent: text,
      },
    ]);
    e.target.value = "";
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const finalSources = [...sources];
    if (pastedLogs.trim()) {
      const label = resolveLabel(pastedLogs);
      finalSources.push({
        id: `src-${Date.now()}`,
        label,
        filename: `${label.toLowerCase().replace(/\s+/g, "-")}.log`,
        rawContent: pastedLogs,
      });
    }

    if (finalSources.length === 0) {
      setErrorMsg("Paste logs or attach a log file to start investigating.");
      return;
    }

    const inferredTitle =
      incidentTitle.trim() ||
      (finalSources.length === 1 && finalSources[0].filename !== "application-logs.log"
        ? `Investigation: ${finalSources[0].filename}`
        : "Custom Log Investigation");

    setIsSubmitting(true);
    try {
      await onSubmit({
        projectName: projectName.trim(),
        incidentTitle: inferredTitle,
        incidentDescription: incidentDescription.trim(),
        affectedService: affectedService.trim() || "unknown",
        severity,
        sources: finalSources,
      });
      setProjectName("");
      setIncidentTitle("");
      setIncidentDescription("");
      setAffectedService("");
      setSeverity("UNKNOWN");
      setPastedLogs("");
      setSources([]);
      setShowAdvanced(false);
      setShowSanitizedPreview(false);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to create custom investigation.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewSources = [
    ...sources,
    ...(pastedLogs.trim()
      ? [
          {
            id: "preview-current",
            label: resolveLabel(pastedLogs),
            filename: "pasted.log",
            rawContent: pastedLogs,
          },
        ]
      : []),
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New custom investigation"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-[520px] max-h-[90vh] rounded-2xl border border-white/[0.12] bg-[#0B110E] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between bg-[#0F1713]">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-accent" />
            <h2 className="text-sm font-semibold text-foreground">Investigate your own logs</h2>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="p-1 rounded-md text-slate-300 hover:text-foreground hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="p-4 overflow-y-auto space-y-3.5 text-xs">
          {/* Primary Log Input & Source Selection */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-slate-200">
                Paste logs or upload (.log, .txt, .json, .jsonl)
              </span>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Source label"
                  value={sourcePreset}
                  onChange={(e) => setSourcePreset(e.target.value)}
                  className="bg-[#0F1713] border border-white/[0.12] rounded-md px-2 py-1 text-[11px] text-foreground"
                >
                  {SOURCE_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
                {sourcePreset === "Custom service" && (
                  <input
                    type="text"
                    value={customSourceName}
                    onChange={(e) => setCustomSourceName(e.target.value)}
                    placeholder="Service name"
                    className="bg-[#0F1713] border border-white/[0.12] rounded-md px-2 py-1 text-[11px] text-foreground w-28"
                  />
                )}
              </div>
            </div>

            <textarea
              rows={5}
              value={pastedLogs}
              onChange={(e) => setPastedLogs(e.target.value)}
              placeholder="Paste log lines or JSONL entries here..."
              className="w-full bg-[#060908] border border-white/[0.12] rounded-xl p-3 font-mono text-[11px] text-foreground placeholder:text-slate-400 focus:outline-none focus:border-accent"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.1] hover:border-accent/40 text-slate-200 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 text-accent" />
                  <span>Upload file</span>
                  <input
                    type="file"
                    accept=".log,.txt,.json,.jsonl"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleAddAnotherSource}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-slate-200 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-accent" />
                  <span>Add another source</span>
                </button>
              </div>

              {previewSources.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSanitizedPreview(!showSanitizedPreview)}
                  className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showSanitizedPreview ? "Hide preview" : "Preview sanitized logs"}</span>
                </button>
              )}
            </div>

            {sources.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {sources.map((src) => (
                  <div
                    key={src.id}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#060908] border border-white/[0.08]"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent font-mono text-[10px]">
                        {src.label}
                      </span>
                      <span className="font-mono text-slate-300 truncate">{src.filename}</span>
                      <span className="text-slate-400">
                        ({src.rawContent.split(/\r?\n/).filter(Boolean).length} lines)
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${src.label}`}
                      onClick={() => setSources((prev) => prev.filter((s) => s.id !== src.id))}
                      className="text-slate-400 hover:text-critical p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showSanitizedPreview && previewSources.length > 0 && (
              <div className="p-2.5 rounded-lg bg-[#060908] border border-accent/25 space-y-1.5 max-h-36 overflow-y-auto">
                <div className="text-[11px] font-semibold text-accent">
                  Sanitized preview before sending to AI
                </div>
                {previewSources.map((src) => (
                  <div key={src.id} className="space-y-0.5">
                    <div className="font-mono text-[10px] text-slate-400">[{src.label}]</div>
                    <pre className="font-mono text-[10px] text-slate-200 whitespace-pre-wrap break-all">
                      {previewSanitize(src.rawContent).slice(0, 700)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Collapsed Advanced Details */}
          <div className="rounded-xl border border-white/[0.08] bg-[#060908]">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full px-3 py-2 flex items-center justify-between text-slate-300 hover:text-foreground transition-colors"
            >
              <span className="font-medium">Advanced Details (optional)</span>
              {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            {showAdvanced && (
              <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-white/[0.06]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 block" htmlFor="custom-project-input">
                      Application / project name
                    </label>
                    <input
                      id="custom-project-input"
                      type="text"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      placeholder="e.g. CampusOS"
                      className="w-full bg-[#0B110E] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-foreground focus:outline-none focus:border-accent"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 block" htmlFor="custom-title-input">
                      Incident title
                    </label>
                    <input
                      id="custom-title-input"
                      type="text"
                      value={incidentTitle}
                      onChange={(e) => setIncidentTitle(e.target.value)}
                      placeholder="Optional (auto-named)"
                      className="w-full bg-[#0B110E] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-foreground focus:outline-none focus:border-accent"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 block" htmlFor="custom-service-input">
                      Affected service
                    </label>
                    <input
                      id="custom-service-input"
                      type="text"
                      value={affectedService}
                      onChange={(e) => setAffectedService(e.target.value)}
                      placeholder="Optional"
                      className="w-full bg-[#0B110E] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-foreground focus:outline-none focus:border-accent"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 block" htmlFor="custom-severity-select">
                      Initial severity
                    </label>
                    <select
                      id="custom-severity-select"
                      value={severity}
                      onChange={(e) => setSeverity(e.target.value)}
                      className="w-full bg-[#0B110E] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-foreground focus:outline-none focus:border-accent"
                    >
                      <option value="UNKNOWN">UNKNOWN</option>
                      <option value="CRITICAL">CRITICAL</option>
                      <option value="HIGH">HIGH</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="LOW">LOW</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400 block" htmlFor="custom-desc-input">
                    Description
                  </label>
                  <input
                    id="custom-desc-input"
                    type="text"
                    value={incidentDescription}
                    onChange={(e) => setIncidentDescription(e.target.value)}
                    placeholder="Symptoms or recent changes..."
                    className="w-full bg-[#0B110E] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-foreground focus:outline-none focus:border-accent"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Concise Expandable Privacy Disclosure */}
          <div className="text-[11px] text-slate-400">
            <button
              type="button"
              onClick={() => setShowPrivacy(!showPrivacy)}
              className="inline-flex items-center gap-1.5 hover:text-slate-200 transition-colors"
            >
              <Info className="w-3.5 h-3.5 text-accent" />
              <span>Secrets are auto-redacted before AI analysis.</span>
              <span className="text-accent underline">{showPrivacy ? "Hide" : "Details"}</span>
            </button>
            {showPrivacy && (
              <p className="mt-1.5 p-2.5 rounded-lg bg-warning/10 border border-warning/25 text-slate-200 leading-relaxed">
                Common secrets (API keys, JWTs, passwords, database URLs) are redacted before storage,
                and ingested evidence is sent to the active AI provider. Use Preview sanitized logs above to verify.
              </p>
            )}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-critical/10 border border-critical/30 text-critical">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-white/[0.1] text-slate-300 hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent text-[#050807] font-semibold hover:bg-accent/90 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Ingesting...</span>
                </>
              ) : (
                <span>Start Custom Investigation</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
