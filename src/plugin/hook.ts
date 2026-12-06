import {
  AbstractHook,
  TOOL_STATUS,
  TOOL_TYPE,
  type Context,
  type PostSecondaryActionParams,
  type PreToolExecutionParams,
  type ToolType,
} from '@hashgraph/hedera-agent-kit';
import { DEFAULT_ASSAY_GUARDED_TOOLS, type AssayPriceIntegrityPolicy } from './policy.js';
import { ASSAY_CHECK_TOOL } from './tools/assay-check.js';
import type { ReasonCode, VerdictStatus } from '../types.js';

export const DEFAULT_ASSAY_AUDIT_MAX_ENTRIES = 100;

const MAX_PENDING_PER_METHOD = 64;
const MAX_ERROR_LENGTH = 500;
const FALLBACK_CONTEXT_KEY = {};

export const DEFAULT_ASSAY_AUDIT_TOOLS = [
  ...DEFAULT_ASSAY_GUARDED_TOOLS,
  ASSAY_CHECK_TOOL,
] as const;

export interface AssayAuditVerdictSummary {
  snapshotId: string;
  status: VerdictStatus;
  reason: ReasonCode;
  gapOraclePoolBps: number;
  allowed: boolean;
  fromCache: boolean;
  checkedAtMs: number;
  signatureValid: boolean | null;
}

export interface AssayAuditEvent {
  id: string;
  method: string;
  toolType: ToolType;
  status: 'ok' | 'error';
  error: string | null;
  startedAtMs: number;
  completedAtMs: number;
  durationMs: number;
  verdict: AssayAuditVerdictSummary | null;
}

export interface AssayContextAuditSummary {
  totalCalls: number;
  okCalls: number;
  errorCalls: number;
  lastEvent: AssayAuditEvent | null;
  byMethod: Record<string, number>;
  events: AssayAuditEvent[];
}

export interface AssayAuditHookOptions {
  /** Optional linked policy whose latest verdict metadata is attached to each audit event. */
  policy?: AssayPriceIntegrityPolicy;
  /** Optional synchronous or asynchronous callback invoked for each audited tool completion. */
  onEvent?: (event: AssayAuditEvent) => void | Promise<void>;
  /** Injectable wall-clock function returning epoch milliseconds (for deterministic testing). */
  nowMs?: () => number;
  /** Maximum number of audit entries retained in memory and context summary (default 100). */
  maxEntries?: number;
  /** Tool method names to audit (defaults to DEFAULT_ASSAY_GUARDED_TOOLS + ASSAY_CHECK_TOOL). */
  relevantTools?: string[];
  /** When true, audits every tool invocation (`relevantTools = ['*']`). */
  auditAllTools?: boolean;
}

interface PendingInvocation {
  rawParamsRef: unknown;
  startedAtMs: number;
}

function redactSecretLikeText(raw: string): string {
  const redacted = raw
    .replace(
      /(private[_-]?key|secret|api[_-]?key|password|token|authorization)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[REDACTED]',
    )
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b30[0-9a-fA-F]{60,}\b/g, '[REDACTED_DER_KEY]');
  return redacted.length > MAX_ERROR_LENGTH
    ? `${redacted.slice(0, MAX_ERROR_LENGTH - 3)}...`
    : redacted;
}

function classifyToolOutcome(toolResult: unknown): {
  status: 'ok' | 'error';
  error: string | null;
} {
  if (toolResult !== null && typeof toolResult === 'object') {
    const envelope = toolResult as Record<string, unknown>;
    const raw =
      envelope.raw !== null && typeof envelope.raw === 'object'
        ? (envelope.raw as Record<string, unknown>)
        : null;

    if (raw) {
      if (
        raw.status === TOOL_STATUS.ERROR ||
        raw.status === TOOL_STATUS.PARSE_ERROR ||
        typeof raw.error === 'string'
      ) {
        const rawErr =
          typeof raw.error === 'string'
            ? raw.error
            : typeof envelope.humanMessage === 'string'
              ? envelope.humanMessage
              : `Tool returned status=${String(raw.status)}`;
        return { status: 'error', error: redactSecretLikeText(rawErr) };
      }
    }

    if (typeof envelope.error === 'string') {
      return { status: 'error', error: redactSecretLikeText(envelope.error) };
    }
  }

  return { status: 'ok', error: null };
}

/**
 * Non-blocking Hedera Agent Kit lifecycle hook that records execution timing,
 * safe ok/error classification, and linked Assay price-integrity verdict metadata
 * without mutating `rawParams` or `normalisedParams` and never failing tool execution.
 */
export class AssayAuditHook extends AbstractHook {
  name = 'Assay Audit Hook';
  description =
    'Records non-blocking execution timing, safe outcome classification, and Assay price-integrity verdict metadata onto a bounded in-memory audit log and Context.assayAudit without mutating tool parameters.';
  relevantTools: string[];

  private readonly auditAllTools: boolean;
  private readonly policy: AssayPriceIntegrityPolicy | undefined;
  private readonly onEvent: ((event: AssayAuditEvent) => void | Promise<void>) | undefined;
  private readonly nowMs: () => number;
  private readonly maxEntries: number;

  private readonly auditLog: AssayAuditEvent[] = [];
  private readonly pendingByContext = new WeakMap<object, Map<string, PendingInvocation[]>>();
  private sequence = 0;

  constructor(options: AssayAuditHookOptions = {}) {
    super();

    const maxEntries = options.maxEntries ?? DEFAULT_ASSAY_AUDIT_MAX_ENTRIES;
    if (!Number.isInteger(maxEntries) || maxEntries < 0) {
      throw new Error(
        `[assay-audit-hook] maxEntries must be a non-negative integer, got ${maxEntries}`,
      );
    }

    this.auditAllTools = options.auditAllTools ?? false;
    this.relevantTools = this.auditAllTools
      ? ['*']
      : Array.from(new Set(options.relevantTools ?? [...DEFAULT_ASSAY_AUDIT_TOOLS]));
    this.policy = options.policy;
    this.onEvent = options.onEvent;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.maxEntries = maxEntries;
  }

  /** Returns a shallow copy of the bounded audit trail entries (oldest to newest). */
  getAuditLog(): AssayAuditEvent[] {
    return this.auditLog.map((entry) => ({
      ...entry,
      verdict: entry.verdict ? { ...entry.verdict } : null,
    }));
  }

  /** Clears all retained entries from the hook's in-memory audit log. */
  clearAuditLog(): void {
    this.auditLog.length = 0;
  }

  override async preToolExecutionHook(
    params: PreToolExecutionParams,
    method: string,
  ): Promise<void> {
    if (!this.shouldAudit(method)) return;

    try {
      const contextKey = this.getContextKey(params?.context);
      let byMethod = this.pendingByContext.get(contextKey);
      if (!byMethod) {
        byMethod = new Map<string, PendingInvocation[]>();
        this.pendingByContext.set(contextKey, byMethod);
      }

      let queue = byMethod.get(method);
      if (!queue) {
        queue = [];
        byMethod.set(method, queue);
      }

      if (queue.length >= MAX_PENDING_PER_METHOD) {
        queue.shift();
      }
      queue.push({
        rawParamsRef: params?.rawParams,
        startedAtMs: this.nowMs(),
      });
    } catch (error) {
      this.logHookFailure('preToolExecutionHook', method, error);
    }
  }

  override async postToolExecutionHook(
    params: PostSecondaryActionParams,
    method: string,
  ): Promise<void> {
    if (!this.shouldAudit(method)) return;

    try {
      const completedAtMs = this.nowMs();
      const startedAtMs = this.takeStartedAtMs(params?.context, method, params?.rawParams, completedAtMs);
      const durationMs = Math.max(0, completedAtMs - startedAtMs);
      const outcome = classifyToolOutcome(params?.toolResult);

      const policyGuardsMethod =
        this.policy !== undefined &&
        (this.policy.relevantTools.includes('*') || this.policy.relevantTools.includes(method));
      const latestPolicyVerdict = policyGuardsMethod ? (this.policy?.getLastVerdict() ?? null) : null;
      const verdict: AssayAuditVerdictSummary | null = latestPolicyVerdict
        ? {
            snapshotId: latestPolicyVerdict.snapshot.id,
            status: latestPolicyVerdict.snapshot.status,
            reason: latestPolicyVerdict.snapshot.reason,
            gapOraclePoolBps: latestPolicyVerdict.snapshot.gapBps.oraclePool,
            allowed: latestPolicyVerdict.allowed,
            fromCache: latestPolicyVerdict.fromCache,
            checkedAtMs: latestPolicyVerdict.checkedAtMs,
            signatureValid: latestPolicyVerdict.verification?.valid ?? null,
          }
        : null;

      this.sequence += 1;
      const event: AssayAuditEvent = {
        id: `audit-${this.sequence}`,
        method,
        toolType: params?.toolType ?? TOOL_TYPE.OTHER,
        status: outcome.status,
        error: outcome.error,
        startedAtMs,
        completedAtMs,
        durationMs,
        verdict,
      };

      this.pushBoundedEntry(event);
      this.updateContextSummary(params?.context, event);

      if (this.onEvent) {
        await this.onEvent(event);
      }
    } catch (error) {
      this.logHookFailure('postToolExecutionHook', method, error);
    }
  }

  private shouldAudit(method: string): boolean {
    return this.auditAllTools || this.appliesToMethod(method);
  }

  private getContextKey(context: Context | undefined): object {
    return context !== null && typeof context === 'object' ? context : FALLBACK_CONTEXT_KEY;
  }

  private takeStartedAtMs(
    context: Context | undefined,
    method: string,
    rawParamsRef: unknown,
    fallbackMs: number,
  ): number {
    const contextKey = this.getContextKey(context);
    const byMethod = this.pendingByContext.get(contextKey);
    const queue = byMethod?.get(method);
    if (!queue || queue.length === 0) {
      return fallbackMs;
    }

    const matchIndex = queue.findLastIndex((entry) => entry.rawParamsRef === rawParamsRef);
    const targetIndex = matchIndex >= 0 ? matchIndex : queue.length - 1;
    const [matched] = queue.splice(targetIndex, 1);

    if (queue.length === 0) {
      byMethod?.delete(method);
    }

    return matched?.startedAtMs ?? fallbackMs;
  }

  private pushBoundedEntry(event: AssayAuditEvent): void {
    if (this.maxEntries <= 0) return;
    while (this.auditLog.length >= this.maxEntries) {
      this.auditLog.shift();
    }
    this.auditLog.push(event);
  }

  private updateContextSummary(context: Context | undefined, event: AssayAuditEvent): void {
    if (context === null || context === undefined || typeof context !== 'object') {
      return;
    }

    try {
      const bag = context as Record<string, unknown>;
      const existing = bag.assayAudit as AssayContextAuditSummary | undefined;
      const summary: AssayContextAuditSummary =
        existing && typeof existing === 'object' && Array.isArray(existing.events)
          ? existing
          : {
              totalCalls: 0,
              okCalls: 0,
              errorCalls: 0,
              lastEvent: null,
              byMethod: {},
              events: [],
            };

      summary.totalCalls += 1;
      if (event.status === 'ok') {
        summary.okCalls += 1;
      } else {
        summary.errorCalls += 1;
      }
      summary.lastEvent = event;
      summary.byMethod[event.method] = (summary.byMethod[event.method] ?? 0) + 1;

      if (this.maxEntries > 0) {
        while (summary.events.length >= this.maxEntries) {
          summary.events.shift();
        }
        summary.events.push(event);
      }

      bag.assayAudit = summary;
    } catch {
      // Context may be frozen/immutable in caller harnesses; never fail tool execution.
    }
  }

  private logHookFailure(stage: string, method: string, error: unknown): void {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`[assay-audit-hook] ${stage} failed for ${method}: ${detail}`);
  }
}
