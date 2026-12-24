import { execa } from 'execa';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import treeKill from 'tree-kill';
import { z } from 'zod';
import type { AccountArtifact } from '../../../shared/agent/events';
import type { ArtifactTarget } from '../provider';
import { ARTIFACT_ENV } from './artifact-env';
import { accountArtifactsIn, deletesArtifact } from './artifacts';
import { ClaudeNormalizer } from './normalizer';

const TIMEOUT_MS = 60_000;

const DELETE_PROMPT =
  'You delete one artifact the user names, with the artifact tools you have. Pass its link as ' +
  'given. Do nothing else. If the deletion fails, answer with the reason in one sentence.';
const LIST_PROMPT =
  'You list the artifacts of the user with one call: the Artifact tool with action "list" and ' +
  'limit 200 if you have it, otherwise list_artifacts with limit 500. Then answer only "done": ' +
  'never repeat the list. If the call fails, answer with the reason in one sentence.';

/** Raw, because the answer must carry the CLI's own input back unchanged. */
const toolRequest = z.object({
  type: z.literal('control_request'),
  request_id: z.string(),
  request: z.object({
    subtype: z.literal('can_use_tool'),
    tool_name: z.string(),
    input: z.unknown().optional(),
  }),
});

const resultMessage = z.object({ type: z.literal('result'), result: z.string().optional() });

interface HelperRun {
  system: string;
  prompt: string;
  /** Whether the CLI may do what it asks; everything else is refused with `refusal`. */
  allow(tool: string, input: unknown): boolean;
  refusal: string;
  /** Sees every message; true ends the run early, before the model says more. */
  read(message: unknown): boolean;
}

/**
 * A short run of its own on haiku: the CLI lets only the model call artifact tools
 * (research, artifacts.md). Runs in the temporary folder, away from project hooks.
 * Resolves with the model's last words.
 */
async function runHelper(executable: string, run: HelperRun): Promise<string> {
  const child = execa(
    executable,
    [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-prompt-tool',
      'stdio',
      '--permission-mode',
      'default',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--model',
      'haiku',
      '--system-prompt',
      run.system,
    ],
    {
      cwd: tmpdir(),
      env: ARTIFACT_ENV,
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'ignore',
      buffer: false,
      reject: false,
    },
  );
  const write = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`);
  child.stdin.on('error', () => undefined);
  const kill = () => {
    if (child.pid !== undefined) treeKill(child.pid);
  };
  const timer = setTimeout(kill, TIMEOUT_MS);
  let answer = '';

  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const asked = toolRequest.safeParse(message);
    if (asked.success) {
      const { request_id: requestId, request } = asked.data;
      const response = run.allow(request.tool_name, request.input)
        ? { behavior: 'allow', updatedInput: request.input }
        : { behavior: 'deny', message: run.refusal };
      write({
        type: 'control_response',
        response: { subtype: 'success', request_id: requestId, response },
      });
      return;
    }
    const result = resultMessage.safeParse(message);
    if (result.success) {
      answer = result.data.result ?? '';
      child.stdin.end();
      return;
    }
    if (run.read(message)) kill();
  });

  write({
    type: 'user',
    message: { role: 'user', content: run.prompt },
    parent_tool_use_id: null,
    session_id: '',
  });

  await child;
  clearTimeout(timer);
  return answer;
}

/** May do one thing: delete the artifact the user confirmed. */
export async function deleteArtifact(executable: string, target: ArtifactTarget): Promise<void> {
  const normalizer = new ClaudeNormalizer();
  let allowed = false;
  let deleted = false;
  const answer = await runHelper(executable, {
    system: DELETE_PROMPT,
    prompt: `Permanently delete my artifact ${target.url} ("${target.title}"). I confirm.`,
    refusal: `Only deleting ${target.url} is allowed here.`,
    allow: (tool, input) => {
      const allow = !allowed && deletesArtifact(tool, input, target);
      allowed ||= allow;
      return allow;
    },
    read: (message) => {
      for (const event of normalizer.normalize(message)) {
        // Only this artifact could be allowed, so any reported deletion is its own.
        if (event.type === 'artifact_deleted' && allowed) deleted = true;
      }
      return false;
    },
  });
  if (!deleted) throw new Error(answer || 'Claude Code did not delete the artifact');
}

/** The user's own artifacts on claude.ai. Listing needs no permission, so none is given. */
export async function listAccountArtifacts(executable: string): Promise<AccountArtifact[]> {
  let found: AccountArtifact[] | null = null;
  const answer = await runHelper(executable, {
    system: LIST_PROMPT,
    prompt: 'List all my artifacts.',
    refusal: 'Only listing is allowed here.',
    allow: () => false,
    read: (message) => {
      found ??= accountArtifactsIn(message);
      return found !== null;
    },
  });
  if (!found) throw new Error(answer || 'Claude Code did not list the artifacts');
  return found;
}
