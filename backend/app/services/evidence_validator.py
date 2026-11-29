import re
from typing import List, Optional, Tuple
from app.schemas.incident import EvidenceItem

_STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "into", "after", "before",
    "was", "were", "are", "is", "has", "have", "had", "been", "not", "but", "all",
    "evidence", "observed", "service", "incident", "error", "logs", "log",
}

_CONFIG_ASSERTION_RE = re.compile(
    r"\b(?:maximumPoolSize|maxPoolSize|maximum_pool_size|max_pool_size|max_connections|maxConnections|pool\s+size(?:\s+is|\s+of|\s*=|\s*:)?)\s*[=:]?\s*(\d+)\b",
    re.IGNORECASE,
)

_UNKNOWN_CONFIG_RE = re.compile(
    r"\b(?:maximumPoolSize|maxPoolSize|maximum_pool_size|max_pool_size|max_connections|pool\s*size)\b[^.\n]{0,40}\b(?:unknown|undefined|unset|unspecified|not\s+configured|not\s+set)\b"
    r"|\b(?:unknown|undefined|unset|unspecified)\b[^.\n]{0,40}\b(?:maximumPoolSize|maxPoolSize|maximum_pool_size|max_pool_size|pool\s*size)\b",
    re.IGNORECASE,
)

_PERCENT_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*%")
_EV_REF_RE = re.compile(r"\b(ev-\d+)\b", re.IGNORECASE)


def _extract_tokens(text: str) -> set[str]:
    return {
        tok
        for tok in re.findall(r"[a-z0-9_\-]{3,}", text.lower())
        if tok not in _STOPWORDS and not tok.startswith("ev-")
    }


def validate_claim_against_evidence(
    claim: str,
    evidence_items: List[EvidenceItem],
    cited_ids: Optional[List[str]] = None,
) -> Tuple[bool, str]:
    """
    Deterministically validate an agent observation or hypothesis against session evidence:
    1. All referenced [ev-XXX] IDs must exist in the current session.
    2. Runtime snapshots (e.g. total=1, active=1) or unknown/undefined config must not be
       asserted as explicit configuration values (e.g. maximumPoolSize=1).
    3. Explicit percentage claims must appear in ingested evidence.
    4. Cited evidence items must share domain/service/message overlap with the claim.
    """
    by_id = {e.id.lower(): e for e in evidence_items}
    referenced_ids = list(
        dict.fromkeys(
            [*(cited_ids or []), *_EV_REF_RE.findall(claim)]
        )
    )

    if not evidence_items:
        if referenced_ids or _CONFIG_ASSERTION_RE.search(claim) or _PERCENT_RE.search(claim):
            return False, "No ingested evidence exists in this session to support the claim."
        return True, "ok"

    missing_ids = [eid for eid in referenced_ids if eid.lower() not in by_id]
    if missing_ids:
        return (
            False,
            f"Referenced evidence ID(s) {', '.join(missing_ids)} do not exist in this session.",
        )

    all_evidence_text = "\n".join(
        f"{e.service} {e.message} {e.raw_log}" for e in evidence_items
    )

    # Guard against conflating runtime pool/metric snapshots with static configuration settings
    for match in _CONFIG_ASSERTION_RE.finditer(claim):
        asserted_num = match.group(1)
        exact_config_pattern = re.compile(
            rf"\b(?:maximumPoolSize|maxPoolSize|maximum_pool_size|max_pool_size|max_connections|maxConnections)\s*[=:]\s*{re.escape(asserted_num)}\b",
            re.IGNORECASE,
        )
        if _UNKNOWN_CONFIG_RE.search(all_evidence_text) and not exact_config_pattern.search(all_evidence_text):
            return (
                False,
                f"Cannot assert configured size={asserted_num} as an observed fact: evidence indicates configuration is unknown/undefined (do not infer maximumPoolSize from runtime snapshot counters like total={asserted_num}).",
            )
        if not exact_config_pattern.search(all_evidence_text):
            return (
                False,
                f"Unsupported configuration claim: explicit setting '{match.group(0)}' was not observed in ingested logs.",
            )

    # Guard against fabricated error percentages not present in evidence
    for pct_match in _PERCENT_RE.finditer(claim):
        pct = pct_match.group(1)
        if f"{pct}%" not in all_evidence_text and f"0.{pct}" not in all_evidence_text:
            return (
                False,
                f"Unsupported numeric percentage '{pct}%': value is not present in ingested evidence.",
            )

    # Semantic overlap check when explicit evidence IDs are cited
    if referenced_ids:
        claim_tokens = _extract_tokens(claim)
        cited_items = [by_id[eid.lower()] for eid in referenced_ids]
        cited_tokens = set()
        for item in cited_items:
            cited_tokens |= _extract_tokens(f"{item.service} {item.severity} {item.message} {item.raw_log}")
        if claim_tokens and cited_tokens and len(claim_tokens & cited_tokens) == 0:
            return (
                False,
                f"Cited evidence {', '.join(referenced_ids)} does not semantically support the claim.",
            )

    return True, "ok"


def normalize_remediation_risk(
    title: str,
    description: str,
    kind: str,
    risk_level: str,
    prerequisites: Optional[List[str]] = None,
) -> Tuple[str, str, List[str]]:
    """
    Ensure configuration changes are never classified as LOW risk without verified
    capacity prerequisites, and encourage diagnostic-first verification.
    """
    normalized_kind = (kind or "DIAGNOSTIC").strip().upper()
    if normalized_kind not in {"DIAGNOSTIC", "CONFIG_CHANGE", "MITIGATION"}:
        normalized_kind = "DIAGNOSTIC"

    combined = f"{title} {description}".lower()
    looks_like_config_change = any(
        kw in combined
        for kw in [
            "increase", "resize", "pool size", "maximumpoolsize", "max_connections",
            "timeout", "memory", "replicas", "scale", "restart", "rollback", "rate limit",
        ]
    )
    if looks_like_config_change and normalized_kind == "DIAGNOSTIC":
        normalized_kind = "CONFIG_CHANGE"

    normalized_risk = (risk_level or "MEDIUM").strip().upper()
    if normalized_risk not in {"LOW", "MEDIUM", "HIGH"}:
        normalized_risk = "MEDIUM"

    prereqs = [p.strip() for p in (prerequisites or []) if p and p.strip()]
    if normalized_kind == "CONFIG_CHANGE":
        if normalized_risk == "LOW":
            normalized_risk = "MEDIUM"
        if not prereqs:
            prereqs.append(
                "Verify downstream database/service capacity (e.g. max_connections, CPU/memory headroom) and confirm root cause before changing configuration."
            )

    return normalized_kind, normalized_risk, prereqs
