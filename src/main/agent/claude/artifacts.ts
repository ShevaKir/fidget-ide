import { z } from 'zod';
import type {
  AccountArtifact,
  AgentEvent,
  ArtifactRequest,
  SavedArtifact,
} from '../../../shared/agent/events';

/**
 * The CLI has two ways to the same artifacts and swaps them within a session: the built-in
 * `Artifact` tool first, then the `claude-artifacts` MCP server (research, artifacts.md).
 */
export const ARTIFACT_TOOL = 'Artifact';
const MCP_PREFIX = 'mcp__claude-artifacts__';
export const MCP_DELETE_TOOL = `${MCP_PREFIX}delete_artifact`;
const MCP_PUBLISH_TOOL = `${MCP_PREFIX}publish_files`;
const MCP_VERSION_TOOL = `${MCP_PREFIX}publish_version`;
const MCP_EDIT_TOOL = `${MCP_PREFIX}edit_version`;
const MCP_CREATE_TOOL = `${MCP_PREFIX}create_from_type`;

const artifactUrl = z.string().regex(/^https:\/\/claude\.ai\/\S+$/);

/** A field of an unexpected type is dropped alone, so it cannot hide what the call does. */
const text = z.string().optional().catch(undefined);

const toolInput = z.object({
  action: text,
  url: text,
  slug: text,
  title: text,
  artifact_title: text,
  file_path: text,
  asset: z.boolean().optional().catch(undefined),
  path: text,
  files: z.unknown().optional(),
  __artifactPublishTarget: text,
  __artifactDeleteTarget: z.object({ title: text }).optional().catch(undefined),
});
type ToolInput = z.infer<typeof toolInput>;

const mcpFiles = z.array(z.object({ as: z.string().optional(), path: z.string() })).min(1);

const builtinSaved = z.object({
  url: artifactUrl,
  title: z.string(),
  artifact_id: z.string().optional(),
  updated: z.boolean().optional(),
  audience: z.string().optional(),
  seq: z.number().optional(),
  path: z.string().optional(),
});

const mcpSaved = z.object({
  url: artifactUrl,
  title: z.string(),
  slug: z.string().optional(),
  seq: z.number().optional(),
  read: z.string().optional(),
});

const builtinDeleted = z.object({
  artifact_delete: z.object({ url: z.string(), deleted: z.literal(true) }),
});
const mcpDeleted = z.object({ deleted: z.literal(true), slug: z.string() });

const sessionMetadata = z.object({
  type: z.literal('system'),
  subtype: z.literal('session_metadata'),
  metadata: z.object({
    artifacts: z.array(z.object({ url: artifactUrl, title: z.string(), updated_at: z.string() })),
  }),
});

function inputOf(input: unknown): ToolInput {
  const parsed = toolInput.safeParse(input);
  return parsed.success ? parsed.data : toolInput.parse({});
}

function isArtifactTool(name: string): boolean {
  return name === ARTIFACT_TOOL || name.startsWith(MCP_PREFIX);
}

function actionOf(name: string, input: ToolInput): ArtifactRequest['action'] | null {
  if (name === MCP_DELETE_TOOL) return 'delete';
  if (name === MCP_CREATE_TOOL) return 'create';
  if (name === MCP_EDIT_TOOL) return 'update';
  if (name === MCP_PUBLISH_TOOL || name === MCP_VERSION_TOOL)
    return input.slug ? 'update' : 'create';
  if (name !== ARTIFACT_TOOL) return null;
  // With a path `delete` removes one uploaded file, and with `asset` `publish` adds one.
  if (input.action === 'delete') return input.path ? null : 'delete';
  if ((input.action ?? 'publish') !== 'publish' || input.asset) return null;
  return input.url || input.__artifactPublishTarget ? 'update' : 'create';
}

/** The page itself, when several files are sent. */
function mainFile(input: ToolInput): string | undefined {
  const parsed = mcpFiles.safeParse(input.files);
  const files = parsed.success ? parsed.data : [];
  return input.file_path ?? (files.find((file) => file.as === 'index.html') ?? files[0])?.path;
}

/** The MCP server answers with JSON on a line of its own, followed by notes for the model. */
function jsonIn(output: string): unknown[] {
  return output.split('\n').flatMap((line) => {
    if (!line.startsWith('{')) return [];
    try {
      return [JSON.parse(line) as unknown];
    } catch {
      return [];
    }
  });
}

function savedByMcp(input: ToolInput, updated: boolean, output: string): SavedArtifact | null {
  for (const value of jsonIn(output)) {
    const saved = mcpSaved.safeParse(value);
    if (!saved.success) continue;
    const { url, title, slug, seq, read } = saved.data;
    const file = mainFile(input);
    return {
      url,
      title,
      updated,
      private: !updated && read === 'owner',
      ...(slug === undefined ? {} : { artifactId: slug }),
      ...(seq === undefined ? {} : { version: seq }),
      ...(file === undefined ? {} : { file }),
    };
  }
  return null;
}

function savedByTool(data: unknown): SavedArtifact | null {
  const saved = builtinSaved.safeParse(data);
  if (!saved.success) return null;
  const { url, title, artifact_id: id, audience, seq, path } = saved.data;
  const updated = saved.data.updated === true;
  return {
    url,
    title,
    updated,
    private: !updated && audience === 'owner',
    ...(id === undefined ? {} : { artifactId: id }),
    ...(seq === undefined ? {} : { version: seq }),
    ...(path === undefined ? {} : { file: path }),
  };
}

function deletedRef(name: string, output: string, data: unknown): string | null {
  if (name === ARTIFACT_TOOL) {
    const deleted = builtinDeleted.safeParse(data);
    return deleted.success ? deleted.data.artifact_delete.url : null;
  }
  for (const value of jsonIn(output)) {
    const deleted = mcpDeleted.safeParse(value);
    if (deleted.success) return deleted.data.slug;
  }
  return null;
}

const builtinList = z.object({
  artifacts: z.array(
    z.object({
      url: artifactUrl,
      title: z.string(),
      updatedAt: z.string(),
      listedKind: text,
    }),
  ),
});

const mcpList = z.object({
  artifacts: z.array(
    z.object({
      url: artifactUrl,
      title: z.string(),
      updated_at: z.string(),
      slug: text,
      rel: text,
      type_title: text,
      soft_deleted: z.boolean().optional().catch(undefined),
    }),
  ),
});

const listResult = z.object({
  type: z.literal('user'),
  message: z.object({
    content: z.array(
      z.object({
        type: z.literal('tool_result'),
        content: z.union([
          z.string(),
          z.array(z.object({ text })).transform((parts) => parts.map((p) => p.text).join('\n')),
        ]),
      }),
    ),
  }),
  tool_use_result: z.unknown(),
});

function accountArtifact(
  url: string,
  title: string,
  updated: string,
  extra: { artifactId?: string | undefined; kind?: string | undefined },
): AccountArtifact[] {
  const updatedAt = Date.parse(updated);
  if (Number.isNaN(updatedAt)) return [];
  const { artifactId, kind } = extra;
  return [
    {
      url,
      title,
      updatedAt,
      ...(artifactId === undefined ? {} : { artifactId }),
      ...(kind === undefined ? {} : { kind }),
    },
  ];
}

/** The answer to a request to list, from either tool; null for any other message. */
export function accountArtifactsIn(message: unknown): AccountArtifact[] | null {
  const result = listResult.safeParse(message);
  if (!result.success) return null;
  const output = result.data.message.content.map((block) => block.content).join('\n');

  const builtin = builtinList.safeParse(result.data.tool_use_result);
  if (builtin.success) {
    // Only the text says whose each one is: "- (mine, Docs) Title — link — …".
    const others = output.split('\n').filter((line) => /^- \((?!mine\b)/.test(line));
    return builtin.data.artifacts
      .filter(({ url }) => !others.some((line) => line.includes(url)))
      .flatMap(({ url, title, updatedAt, listedKind }) =>
        accountArtifact(url, title, updatedAt, {
          kind: listedKind?.startsWith('web page') ? undefined : listedKind,
        }),
      );
  }
  for (const value of jsonIn(output)) {
    const list = mcpList.safeParse(value);
    if (!list.success) continue;
    return list.data.artifacts
      .filter((item) => (item.rel ?? 'mine') === 'mine' && !item.soft_deleted)
      .flatMap((item) =>
        accountArtifact(item.url, item.title, item.updated_at, {
          artifactId: item.slug,
          kind: item.type_title,
        }),
      );
  }
  return null;
}

interface RawRequest {
  tool_name: string;
  tool_use_id?: string | undefined;
  input?: unknown;
  description?: string | undefined;
  decision_reason?: string | undefined;
}

/** Reads artifact calls, requests and results of one session. */
export class ArtifactReader {
  /** Calls without a result yet, as the model wrote them. */
  private readonly calls = new Map<string, { name: string; input: ToolInput }>();
  /** Titles by link and by id: a request to update or delete may name only those. */
  private readonly titles = new Map<string, string>();

  called(id: string, name: string, input: unknown): void {
    if (isArtifactTool(name)) this.calls.set(id, { name, input: inputOf(input) });
  }

  finished(id: string, output: string, data: unknown): AgentEvent | null {
    const call = this.calls.get(id);
    if (!call) return null;
    this.calls.delete(id);
    const action = actionOf(call.name, call.input);
    if (action === null) return null;
    if (action === 'delete') {
      const ref = deletedRef(call.name, output, data);
      return ref === null ? null : { type: 'artifact_deleted', ref };
    }
    const artifact =
      call.name === ARTIFACT_TOOL
        ? savedByTool(data)
        : savedByMcp(call.input, action === 'update', output);
    if (!artifact) return null;
    this.titles.set(artifact.url, artifact.title);
    if (artifact.artifactId) this.titles.set(artifact.artifactId, artifact.title);
    return { type: 'artifact_saved', toolUseId: id, artifact };
  }

  listed(message: unknown): AgentEvent | null {
    const metadata = sessionMetadata.safeParse(message);
    if (!metadata.success) return null;
    const artifacts = metadata.data.metadata.artifacts.flatMap((item) => {
      const updatedAt = Date.parse(item.updated_at);
      this.titles.set(item.url, item.title);
      return Number.isNaN(updatedAt) ? [] : [{ url: item.url, title: item.title, updatedAt }];
    });
    return { type: 'artifacts_listed', artifacts };
  }

  request(raw: RawRequest): ArtifactRequest | null {
    const input = inputOf(raw.input);
    // The CLI adds an id of its own to a new page and hides the file behind another address.
    const call = this.calls.get(raw.tool_use_id ?? '')?.input ?? input;
    const action =
      raw.tool_name === ARTIFACT_TOOL
        ? actionOf(raw.tool_name, input)
        : actionOf(raw.tool_name, call);
    if (action === null) return null;
    const ref = input.url ?? input.slug ?? input.__artifactPublishTarget ?? '';
    const title =
      input.__artifactDeleteTarget?.title ??
      this.titles.get(ref) ??
      input.title ??
      input.artifact_title;
    const file = mainFile(call);
    const detail = raw.decision_reason ?? raw.description;
    return {
      action,
      ...(title === undefined ? {} : { title }),
      ...(file === undefined ? {} : { file }),
      ...(detail === undefined ? {} : { detail }),
    };
  }

  /** The CLI's bookkeeping fields go back to it untouched but say nothing to the user. */
  visibleInput(name: string, input: unknown): unknown {
    if (name !== ARTIFACT_TOOL || typeof input !== 'object' || input === null) return input;
    return Object.fromEntries(Object.entries(input).filter(([key]) => !key.startsWith('__')));
  }
}

/**
 * Whether a permission request deletes exactly this artifact and nothing else: the only
 * request the deleting helper may allow.
 */
export function deletesArtifact(
  tool: string,
  rawInput: unknown,
  target: { url: string; artifactId?: string | undefined },
): boolean {
  const input = inputOf(rawInput);
  if (actionOf(tool, input) !== 'delete') return false;
  if (tool === ARTIFACT_TOOL) return input.url === target.url;
  return input.slug === target.url || (!!target.artifactId && input.slug === target.artifactId);
}
