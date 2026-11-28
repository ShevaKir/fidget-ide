import type { PermissionDecision, PermissionRule } from '../../../shared/agent/events';
import { summarizeTool } from '../session/toolSummary';

export type Translate = (key: string, values?: Record<string, unknown>) => string;

/** What a tool call acted on: a command, a path, a pattern. */
export function decisionTarget(tool: string, input: unknown): string {
  return summarizeTool(tool, input).target;
}

export function reasonText(
  t: Translate,
  decision: PermissionDecision,
  rule: PermissionRule | null,
): string {
  if (decision.reason === 'user') {
    return t(decision.allowed ? 'inspector.reason.userAllowed' : 'inspector.reason.userDenied');
  }
  if (rule) return t('inspector.reason.ruleNamed', { rule: rule.rule });
  if (decision.reason === 'rule' && decision.allowed) return t('inspector.reason.ruleOrSafe');
  return t(`inspector.reason.${decision.reason}`);
}
