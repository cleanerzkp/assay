import type { Context, Plugin } from '@hashgraph/hedera-agent-kit';
import {
  AssayAuditHook,
  DEFAULT_ASSAY_AUDIT_MAX_ENTRIES,
  DEFAULT_ASSAY_AUDIT_TOOLS,
  type AssayAuditEvent,
  type AssayAuditHookOptions,
  type AssayAuditVerdictSummary,
  type AssayContextAuditSummary,
} from './hook.js';
import {
  ASSAY_POLICY_ERROR_PREFIX,
  AssayPriceIntegrityPolicy,
  DEFAULT_ASSAY_ENDPOINT_URL,
  DEFAULT_ASSAY_GUARDED_TOOLS,
  type AssayPolicyVerdict,
  type AssayPriceIntegrityPolicyOptions,
} from './policy.js';
import assayCheckTool, {
  ASSAY_CHECK_TOOL,
  AssayCheckTool,
  type AssayCheckParams,
  type AssayCheckSuccessRaw,
  type AssayCheckToolOptions,
} from './tools/assay-check.js';

/**
 * Creates an Assay Hedera Agent Kit plugin instance with optional endpoint/fetch overrides.
 */
export function createAssayPlugin(options: AssayCheckToolOptions = {}): Plugin {
  return {
    name: 'assay-price-integrity-plugin',
    version: '1.0.0',
    description:
      'Assay Price Integrity plugin for Hedera Agent Kit: provides assay_check_tool and pairs with AssayPriceIntegrityPolicy to gate DeFi swaps on EIP-712 signed verdicts.',
    tools: (context: Context) => [assayCheckTool(context, options)],
  };
}

export const assayPlugin: Plugin = createAssayPlugin();

export const assayPluginToolNames = {
  ASSAY_CHECK_TOOL,
} as const;

export {
  ASSAY_CHECK_TOOL,
  ASSAY_POLICY_ERROR_PREFIX,
  AssayAuditHook,
  AssayCheckTool,
  AssayPriceIntegrityPolicy,
  DEFAULT_ASSAY_AUDIT_MAX_ENTRIES,
  DEFAULT_ASSAY_AUDIT_TOOLS,
  DEFAULT_ASSAY_ENDPOINT_URL,
  DEFAULT_ASSAY_GUARDED_TOOLS,
  assayCheckTool,
  type AssayAuditEvent,
  type AssayAuditHookOptions,
  type AssayAuditVerdictSummary,
  type AssayCheckParams,
  type AssayCheckSuccessRaw,
  type AssayCheckToolOptions,
  type AssayContextAuditSummary,
  type AssayPolicyVerdict,
  type AssayPriceIntegrityPolicyOptions,
};

export default {
  assayPlugin,
  assayPluginToolNames,
  createAssayPlugin,
  AssayAuditHook,
  AssayPriceIntegrityPolicy,
};
