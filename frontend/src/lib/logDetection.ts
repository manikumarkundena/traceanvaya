/**
 * Detect whether user chat input looks like pasted multiline application logs
 * rather than a normal conversational question.
 */
export function looksLikePastedLogs(text: string): boolean {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return false;
  }

  let logLikeLines = 0;
  for (const line of lines) {
    const hasIsoOrBootTimestamp = /\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}/.test(line);
    const hasSeverityAndStructure =
      /\b(INFO|WARN|WARNING|ERROR|FATAL|CRITICAL|DEBUG|TRACE)\b/.test(line) &&
      (/---\s*\[/.test(line) ||
        /\[[^\]]+\]/.test(line) ||
        hasIsoOrBootTimestamp ||
        /:\s/.test(line));
    const hasExceptionOrStack =
      /\b(Exception|Error:|Caused by:|HikariPool|Traceback)\b/.test(line) ||
      /^\s*at\s+[\w.$]+\(/.test(line);
    const isJsonLog = line.startsWith("{") && line.endsWith("}");
    const hasTraceKey = /\b(trace_id|request_id|correlation_id)=/i.test(line);

    if (
      hasIsoOrBootTimestamp ||
      hasSeverityAndStructure ||
      hasExceptionOrStack ||
      isJsonLog ||
      hasTraceKey
    ) {
      logLikeLines++;
    }
  }

  return logLikeLines >= 2;
}
