import { execa } from 'execa';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import treeKill from 'tree-kill';
import { z } from 'zod';
import type { ArtifactTarget } from '../provider';
import { ARTIFACT_ENV } from './artifact-env';
import { deletesArtifact } from './artifacts';
import { ClaudeNormalizer } from './normalizer';

const TIMEOUT_MS = 60_000;
const SYSTEM_PROMPT =
  'You delete one artifact the user names, with the artifact tools you have. Pass its link as ' +
  'given. Do nothing else. If the deletion fails, answer with the reason in one sentence.';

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

/**
 * A short run of its own on haiku: the CLI lets only the model call artifact tools
 * (research, artifacts.md). It may do one thing, delete the artifact the user confirmed;
 * every other request is refused. Runs in the temporary folder, away from project hooks.
 */
export async function deleteArtifact(executable: string, target: ArtifactTarget): Promise<void> {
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
      SYSTEM_PROMPT,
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
  const timer = setTimeout(() => {
    if (child.pid !== undefined) treeKill(child.pid);
  }, TIMEOUT_MS);

  const normalizer = new ClaudeNormalizer();
  let allowed = false;
  let deleted = false;
  let answer = '';

  function answerRequest(message: unknown): boolean {
    const asked = toolRequest.safeParse(message);
    if (!asked.success) return false;
    const { request_id: requestId, request } = asked.data;
    const allow = !allowed && deletesArtifact(request.tool_name, request.input, target);
    allowed ||= allow;
    const response = allow
      ? { behavior: 'allow', updatedInput: request.input }
      : { behavior: 'deny', message: `Only deleting ${target.url} is allowed here.` };
    write({
      type: 'control_response',
      response: { subtype: 'success', request_id: requestId, response },
    });
    return true;
  }

  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (answerRequest(message)) return;
    const result = resultMessage.safeParse(message);
    if (result.success) {
      answer = result.data.result ?? '';
      child.stdin.end();
      return;
    }
    for (const event of normalizer.normalize(message)) {
      // Only this artifact could be allowed, so any reported deletion is its own.
      if (event.type === 'artifact_deleted' && allowed) deleted = true;
    }
  });

  const content = `Permanently delete my artifact ${target.url} ("${target.title}"). I confirm.`;
  write({
    type: 'user',
    message: { role: 'user', content },
    parent_tool_use_id: null,
    session_id: '',
  });

  await child;
  clearTimeout(timer);
  if (!deleted) throw new Error(answer || 'Claude Code did not delete the artifact');
}
