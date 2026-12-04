import { z } from 'zod';
import type { AgentDecision } from '../types.js';

/**
 * Zod v4 schema for the single structured decision returned by the model.
 * The model never receives a swap tool; it can only propose one decision object
 * that is subsequently clamped in code and enforced on-chain by AssayGuard.
 */
export const AgentDecisionSchema = z.object({
  action: z.enum(['hold', 'rebalance', 'reduce']),
  sellHbar: z.boolean(),
  amountUsd: z.number().finite().min(0).max(10_000),
  reason: z.string().trim().min(1).max(280),
});

export type ValidatedAgentDecision = z.infer<typeof AgentDecisionSchema>;

/** Parse and validate an arbitrary value into a strict AgentDecision. */
export function parseAgentDecision(input: unknown): AgentDecision {
  return AgentDecisionSchema.parse(input);
}

/** Safe parse helper that never throws. */
export function safeParseAgentDecision(
  input: unknown,
): { success: true; data: AgentDecision } | { success: false; error: string } {
  const result = AgentDecisionSchema.safeParse(input);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const message = result.error.issues
    .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
    .join('; ');
  return { success: false, error: message || 'Invalid agent decision schema' };
}
