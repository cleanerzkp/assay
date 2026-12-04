#!/usr/bin/env bash
set -euo pipefail

# Zero-dependency helper to log sanitized AI prompts to docs/prompts/ and docs/ai-log.md.
# Usage:
#   ./scripts/log-prompt.sh --title "Snapshot engine" --model "Claude Code" \
#     --summary "Implemented Chainlink + SaucerSwap TWAP reader" \
#     --prompt "Build src/snapshot/..."
#   pbpaste | ./scripts/log-prompt.sh --title "Audit" --model "Codex" --summary "..." --stdin

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PROMPTS_DIR="${REPO_ROOT}/docs/prompts"
AI_LOG="${REPO_ROOT}/docs/ai-log.md"

TITLE=""
MODEL=""
PHASE="Build"
SUMMARY=""
PROMPT_TEXT=""
PROMPT_FILE=""
READ_STDIN=0
NOTES=""
DRY_RUN=0

usage() {
  cat <<'EOF'
Usage: scripts/log-prompt.sh [options]

Options:
  -t, --title <text>        Short session title (required)
  -m, --model <text>        Tool / model used, e.g. "Claude Code (Opus)" (required)
  -p, --phase <text>        Build phase (default: "Build")
  -s, --summary <text>      One-line outcome summary for docs/ai-log.md (required)
      --prompt <text>       Sanitized prompt text
      --prompt-file <path>  Read sanitized prompt text from file
      --stdin               Read sanitized prompt text from stdin
  -n, --notes <text>        Optional human review notes
      --dry-run             Print planned filename and entry without writing files
  -h, --help                Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -t|--title)
      TITLE="${2:-}"
      shift 2
      ;;
    -m|--model)
      MODEL="${2:-}"
      shift 2
      ;;
    -p|--phase)
      PHASE="${2:-}"
      shift 2
      ;;
    -s|--summary)
      SUMMARY="${2:-}"
      shift 2
      ;;
    --prompt)
      PROMPT_TEXT="${2:-}"
      shift 2
      ;;
    --prompt-file)
      PROMPT_FILE="${2:-}"
      shift 2
      ;;
    --stdin)
      READ_STDIN=1
      shift
      ;;
    -n|--notes)
      NOTES="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: unknown option '$1'" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ -z "$TITLE" || -z "$MODEL" || -z "$SUMMARY" ]]; then
  echo "Error: --title, --model, and --summary are required." >&2
  usage >&2
  exit 1
fi

if [[ -n "$PROMPT_FILE" ]]; then
  if [[ ! -f "$PROMPT_FILE" ]]; then
    echo "Error: prompt file not found: $PROMPT_FILE" >&2
    exit 1
  fi
  PROMPT_TEXT="$(cat "$PROMPT_FILE")"
elif [[ "$READ_STDIN" -eq 1 ]]; then
  PROMPT_TEXT="$(cat)"
elif [[ -z "$PROMPT_TEXT" ]]; then
  PROMPT_TEXT="(Prompt body omitted — summarize key instructions before committing.)"
fi

# Basic secret-leak guardrail: block targeted secret formats without false-positiving
# on public tx hashes, block hashes, or EIP-712 salts.
COMBINED_CONTENT="${TITLE}
${MODEL}
${SUMMARY}
${PROMPT_TEXT}
${NOTES}"

if printf '%s' "$COMBINED_CONTENT" | grep -Eq '(sk-ant-[A-Za-z0-9_-]{10,}|sk-proj-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|launa_live_[A-Za-z0-9_-]{8,}|BEGIN [A-Z ]*PRIVATE KEY|302e020100300506032b657004220420[0-9a-fA-F]{64}|3030020100300706052b8104000a04220420[0-9a-fA-F]{64}|hc-ping\.com/[0-9a-fA-F-]{36}|(PRIVATE_KEY|API_KEY|SECRET_KEY|MNEMONIC|SEED_PHRASE)=[^[:space:]<])'; then
  echo "ERROR: Potential secret or private key pattern detected in prompt log input!" >&2
  echo "Redact all keys/tokens with <REDACTED> before running scripts/log-prompt.sh." >&2
  exit 2
fi

mkdir -p "$PROMPTS_DIR"

# Compute next sequential two-digit prefix.
MAX_NUM=-1
shopt -s nullglob
for file in "${PROMPTS_DIR}"/[0-9][0-9]-*.md; do
  base="$(basename "$file")"
  num_str="${base%%-*}"
  num=$((10#$num_str))
  if (( num > MAX_NUM )); then
    MAX_NUM=$num
  fi
done
shopt -u nullglob

NEXT_NUM=$((MAX_NUM + 1))
PREFIX="$(printf '%02d' "$NEXT_NUM")"

# Create lowercase hyphenated slug.
SLUG="$(printf '%s' "$TITLE" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//' | cut -c1-48)"
if [[ -z "$SLUG" ]]; then
  SLUG="session"
fi

OUT_FILE="${PROMPTS_DIR}/${PREFIX}-${SLUG}.md"
REL_LINK="./prompts/${PREFIX}-${SLUG}.md"
DISPLAY_LINK="docs/prompts/${PREFIX}-${SLUG}.md"
TIMESTAMP="$(TZ="Europe/Warsaw" date '+%Y-%m-%d %H:%M')"

# Escape pipe characters for Markdown table safety.
escape_md() {
  printf '%s' "$1" | tr '\n' ' ' | sed 's/|/\\|/g'
}

SAFE_PHASE="$(escape_md "$PHASE")"
SAFE_MODEL="$(escape_md "$MODEL")"
SAFE_SUMMARY="$(escape_md "$SUMMARY")"
TABLE_ROW="| ${TIMESTAMP} | ${SAFE_PHASE} | ${SAFE_MODEL} | ${SAFE_SUMMARY} | [\`${DISPLAY_LINK}\`](${REL_LINK}) |"

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] Would write: ${OUT_FILE}"
  echo "[dry-run] Would index row in ${AI_LOG}:"
  echo "  ${TABLE_ROW}"
  exit 0
fi

cat > "$OUT_FILE" <<EOF
# ${PREFIX} — ${TITLE}

- **Date (Warsaw CET):** ${TIMESTAMP}
- **Phase:** ${PHASE}
- **Tool / Model:** ${MODEL}
- **Human Owner:** \`@Kacper\` (\`cleanerzkp\`)

## Summary

${SUMMARY}

## Sanitized Prompt

\`\`\`text
${PROMPT_TEXT}
\`\`\`

## Human Review Notes

${NOTES:-"- Reviewed diff and verified behavior locally."}
EOF

if [[ -f "$AI_LOG" ]]; then
  # Insert the new row immediately before the first blank line after Section 4's table.
  TMP_LOG="$(mktemp)"
  awk -v row="$TABLE_ROW" '
    BEGIN { in_table = 0; inserted = 0 }
    /^\| Date \(Warsaw CET\)/ { in_table = 1 }
    in_table && !inserted && /^$/ {
      print row
      inserted = 1
      in_table = 0
    }
    { print }
    END {
      if (!inserted) {
        print row
      }
    }
  ' "$AI_LOG" > "$TMP_LOG"
  mv "$TMP_LOG" "$AI_LOG"
else
  echo "Warning: ${AI_LOG} not found; prompt saved to ${OUT_FILE} only." >&2
fi

echo "Logged prompt: ${DISPLAY_LINK}"
echo "Updated index: docs/ai-log.md"
