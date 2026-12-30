import { z } from 'zod';
import { languages } from '../../../shared/i18n';
import { COMMIT_HASH } from '../../../shared/git';
import { CHANGES_TAB_PREFIX, useChanges } from '../store/changes';
import { useArtifacts } from '../store/artifacts';
import { useImageViewer } from '../store/imageViewer';
import { useLayout } from '../store/layout';
import { useFiles } from '../store/files';
import { useSessions } from '../store/session';
import { settingsSections, useAppSettings } from '../store/appSettings';
import { useDictation } from '../store/dictation';
import { useTree, VIEW_TAB_PREFIX } from '../store/tree';
import { commitPrompt } from '../files/commitPrompt';
import { sideOf } from '../shell/placement';
import { useGit } from '../store/git';
import { TERMINAL_TAB_PREFIX, useTerminals } from '../store/terminals';
import { CommandRegistry } from './registry';

export const commands = new CommandRegistry();

/** Instruction and memory files open in a tab; the id carries the path. */
export const FILE_TAB_PREFIX = 'file:';

const side = z.enum(['left', 'right']);
const layout = () => useLayout.getState();

commands.register({
  id: 'toolWindow.select',
  params: z.object({ side, id: z.string() }),
  run: ({ side, id }) => layout().selectTool(side, id),
});

commands.register({
  id: 'toolWindow.move',
  params: z.object({ side, id: z.string(), index: z.number().int().min(0) }),
  run: ({ side, id, index }) => layout().moveTool(id, side, index),
});

commands.register({
  id: 'toolWindow.toggle',
  params: z.object({ side, id: z.string() }),
  run: ({ side, id }) => layout().toggleTool(side, id),
});

/** Opens a tool window on whichever side the user put it (D-116). */
commands.register({
  id: 'toolWindow.show',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    const side = sideOf(layout().toolPlacement, id);
    if (side && !layout().openTools[side].includes(id)) layout().toggleTool(side, id);
  },
});

commands.register({
  id: 'tab.activate',
  params: z.object({ id: z.string() }),
  run: ({ id }) => layout().activateTab(id),
});

/** Keeps a temporary file tab, so the next file opens in its own. */
commands.register({
  id: 'tab.pin',
  params: z.object({ id: z.string() }),
  run: ({ id }) => layout().pinTab(id),
});

commands.register({
  id: 'tab.close',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    // A terminal asks first if a program still runs in it, then its process ends (D-126).
    if (id.startsWith(TERMINAL_TAB_PREFIX)) {
      void useTerminals.getState().askClose(id);
      return;
    }
    layout().closeTab(id);
    if (id.startsWith(FILE_TAB_PREFIX))
      useFiles.getState().forget(id.slice(FILE_TAB_PREFIX.length));
    else useSessions.getState().discardIfEmpty(id);
  },
});

commands.register({
  id: 'session.new',
  params: z.undefined(),
  run: () => layout().openTab({ id: useSessions.getState().create(), kind: 'session' }),
});

/**
 * Sends the draft, or queues it while a turn runs; Enter and the Send button.
 * `/clear` in the CLI moves to a new session id, so the app opens a fresh session instead.
 */
commands.register({
  id: 'prompt.send',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    const sessions = useSessions.getState();
    const session = sessions.sessions[id];
    if (!session) return;
    if (session.draft.trim() === '/clear') {
      if (!session.turnActive) commands.execute('session.clear', { id });
      return;
    }
    // The CLI refuses it in `-p`; the toolbar's switch does it through a control request.
    if (/^\/(remote-control|rc)(\s|$)/.test(session.draft.trim())) {
      sessions.setDraft(id, '');
      if (session.remote.status !== 'connected' && session.remote.status !== 'connecting') {
        commands.execute('session.remoteControl', { id, enabled: true });
      }
      return;
    }
    sessions.submit(id);
  },
});

commands.register({
  id: 'session.clear',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    const next = useSessions.getState().clear(id);
    if (next) layout().replaceTab(id, { id: next, kind: 'session' });
  },
});

commands.register({
  id: 'session.close',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    layout().closeTab(id);
    useSessions.getState().close(id);
  },
});

commands.register({
  id: 'session.compact',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    const sessions = useSessions.getState();
    const session = sessions.sessions[id];
    if (session && session.items.length > 0 && !session.turnActive) sessions.send(id, '/compact');
  },
});

/** The project has no CLAUDE.md: the CLI's own `/init` looks at it and writes one (4.15). */
commands.register({
  id: 'session.createInstructions',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    const sessions = useSessions.getState();
    const session = sessions.sessions[id];
    if (session && !session.turnActive) sessions.send(id, '/init');
  },
});

commands.register({
  id: 'session.focus',
  params: z.object({ id: z.string() }),
  run: ({ id }) => layout().openTab({ id, kind: 'session' }),
});

/** Opens a session from history by id, for the link after starting over. */
commands.register({
  id: 'session.openPast',
  params: z.object({ id: z.string() }),
  run: async ({ id }) => {
    const sessions = useSessions.getState();
    if (!sessions.sessions[id]) {
      let summary = sessions.history.find((item) => item.id === id);
      if (!summary) {
        await sessions.refreshHistory();
        summary = useSessions.getState().history.find((item) => item.id === id);
      }
      if (!summary) return;
      await sessions.open(summary);
    }
    layout().openTab({ id, kind: 'session' });
  },
});

commands.register({
  id: 'session.focusNextWaiting',
  params: z.undefined(),
  run: () => {
    const id = useSessions.getState().nextWaiting(layout().activeTabId);
    if (id) layout().openTab({ id, kind: 'session' });
  },
});

const sessions = () => useSessions.getState();
const filePath = z.object({ path: z.string() });

commands.register({
  id: 'file.open',
  params: filePath,
  run: ({ path }) => layout().openTab({ id: `${FILE_TAB_PREFIX}${path}`, kind: 'file' }),
});

/** `@agent-<name>` makes the CLI start that subagent instead of leaving the choice to the model. */
export function agentMention(name: string): string {
  return `@agent-${name}`;
}

commands.register({
  id: 'prompt.mentionAgent',
  params: z.object({ id: z.string(), name: z.string() }),
  run: ({ id, name }) => {
    const sessions = useSessions.getState();
    const draft = sessions.sessions[id]?.draft ?? '';
    const gap = draft === '' || /\s$/.test(draft) ? '' : ' ';
    sessions.setDraft(id, `${draft}${gap}${agentMention(name)} `);
  },
});

/** Starts the dictation into the session's prompt, or stops it and puts the text there (D-174). */
commands.register({
  id: 'prompt.dictate',
  params: z.object({ id: z.string(), at: z.number().optional() }),
  run: ({ id, at }) => useDictation.getState().toggle(id, at),
});

/** A skill runs as a slash command, which the CLI reads only at the start of a message. */
commands.register({
  id: 'prompt.useSkill',
  params: z.object({ id: z.string(), name: z.string() }),
  run: ({ id, name }) => {
    const sessions = useSessions.getState();
    const draft = sessions.sessions[id]?.draft ?? '';
    sessions.setDraft(id, `/${name} ${draft.replace(/^\/\S+\s*/, '')}`);
  },
});

commands.register({
  id: 'mcp.action',
  params: z.object({
    id: z.string(),
    server: z.string(),
    action: z.enum(['reconnect', 'disable', 'enable']),
  }),
  run: ({ id, server, action }) => window.fidget.mcpAction(id, server, action),
});

commands.register({
  id: 'permissions.changeRule',
  params: z.object({
    id: z.string(),
    change: z.object({
      action: z.enum(['add', 'remove']),
      behavior: z.enum(['allow', 'deny', 'ask']),
      rule: z.string(),
      scope: z.enum(['user', 'project', 'local']),
    }),
  }),
  run: ({ id, change }) => window.fidget.changePermissionRule(id, change),
});

commands.register({
  id: 'file.save',
  params: filePath.extend({ text: z.string() }),
  run: ({ path, text }) => window.fidget.writeAgentFile(path, text),
});

commands.register({
  id: 'file.reveal',
  params: filePath,
  run: ({ path }) => window.fidget.revealAgentFile(path),
});

commands.register({
  id: 'problems.dismiss',
  params: z.object({ id: z.string(), keys: z.array(z.string()) }),
  run: ({ id, keys }) => sessions().dismissProblems(id, keys),
});

commands.register({
  id: 'memory.keep',
  params: z.object({ id: z.string() }),
  run: ({ id }) => sessions().keepSavedMemory(id),
});

commands.register({
  id: 'memory.delete',
  params: filePath,
  run: async ({ path }) => {
    await sessions().deleteMemory(path);
    layout().closeTab(`${FILE_TAB_PREFIX}${path}`);
  },
});

commands.register({
  id: 'memory.remember',
  params: z.object({ id: z.string(), text: z.string() }),
  run: ({ id, text }) => sessions().remember(id, text),
});

commands.register({
  id: 'tab.openKit',
  params: z.undefined(),
  run: () => layout().openTab({ id: 'kit', kind: 'kit' }),
});

commands.register({
  id: 'settings.open',
  /**
   * A section of the menu (D-147), or `claude` from the status bar: the environment with
   * Claude Code in view. Without one the tab shows the section it showed last.
   */
  params: z.object({ section: z.enum([...settingsSections, 'claude']) }).optional(),
  run: (params) => {
    const section = params?.section;
    if (section === 'claude') {
      useAppSettings.setState({ section: 'environment', focusSection: 'claude' });
    } else if (section) {
      useAppSettings.setState({ section, focusSection: null });
    }
    layout().openTab({ id: SETTINGS_TAB_ID, kind: 'settings' });
  },
});

commands.register({
  id: 'permissions.decisions',
  params: z.object({ sessionId: z.string() }),
  run: ({ sessionId }) =>
    layout().openTab({ id: `${DECISIONS_TAB_PREFIX}${sessionId}`, kind: 'decisions' }),
});

commands.register({
  id: 'language.set',
  params: z.object({ language: z.enum(languages) }),
  run: ({ language }) => void window.fidget.setLanguage(language),
});

// Project files (0.2.4, D-105). Paths are relative to the project folder.

const projectPath = z.object({ path: z.string() });
const tree = () => useTree.getState();

/** One settings tab per window. */
export const SETTINGS_TAB_ID = 'settings';
/** One tab per session with every permission decision it made. */
export const DECISIONS_TAB_PREFIX = 'decisions:';

/** A plain `@path`, the same text the prompt's own completion inserts. */
export function fileMention(path: string): string {
  return `@${path}`;
}

/** Adds text to the draft of the session the user last worked in and shows that session. */
function addToPrompt(text: string): void {
  const id = layout().lastSessionTabId;
  if (!id) return;
  useSessions.getState().addToDraft(id, text);
  layout().activateTab(id);
}

commands.register({
  id: 'projectFile.view',
  params: projectPath,
  run: ({ path }) => {
    // The file itself, even when its tab shows the diff now (D-173).
    if (tree().viewModes[path] === 'diff') tree().setViewMode(path, 'preview');
    tree().select(path);
    layout().openPreview({ id: `${VIEW_TAB_PREFIX}${path}`, kind: 'view' });
  },
});

commands.register({
  id: 'projectFile.keepOpen',
  params: projectPath,
  run: ({ path }) => {
    commands.execute('projectFile.view', { path });
    layout().pinTab(`${VIEW_TAB_PREFIX}${path}`);
  },
});

commands.register({
  id: 'projectFile.openWithSystem',
  params: projectPath,
  run: ({ path }) => window.fidget.openWithSystem(path),
});

commands.register({
  id: 'projectFile.reveal',
  params: projectPath,
  run: ({ path }) => window.fidget.revealEntry(path),
});

commands.register({
  id: 'projectFile.copyPath',
  params: projectPath.extend({ absolute: z.boolean() }),
  run: ({ path, absolute }) => window.fidget.copyEntryPath(path, absolute),
});

commands.register({
  id: 'projectFile.mention',
  params: projectPath,
  run: ({ path }) => addToPrompt(fileMention(path)),
});

commands.register({
  id: 'projectFile.create',
  params: z.object({ folder: z.string(), kind: z.enum(['file', 'folder']) }),
  run: ({ folder, kind }) => {
    if (folder !== '' && !tree().expanded[folder]) tree().toggle(folder);
    tree().setEditing({ kind: 'create', folder, entry: kind });
  },
});

commands.register({
  id: 'projectFile.rename',
  params: projectPath,
  run: ({ path }) => tree().setEditing({ kind: 'rename', path }),
});

commands.register({
  id: 'projectFile.delete',
  params: projectPath.extend({ kind: z.enum(['file', 'folder']) }),
  run: ({ path, kind }) =>
    tree().askDelete({ path, kind, name: path.split('/').pop() ?? path, ignored: false }),
});

commands.register({
  id: 'projectFile.copy',
  params: projectPath,
  run: ({ path }) => tree().setCopied(path),
});

commands.register({
  id: 'projectFile.paste',
  params: z.object({ folder: z.string() }),
  run: ({ folder }) => tree().paste(folder),
});

commands.register({
  id: 'projectFile.expandAll',
  params: z.object({ folder: z.string() }),
  run: ({ folder }) => tree().expandAll(folder),
});

commands.register({
  id: 'projectFile.refresh',
  params: z.undefined(),
  run: () => tree().refresh(),
});

commands.register({
  id: 'projectFile.collapseAll',
  params: z.object({ folder: z.string() }),
  run: ({ folder }) => tree().collapseAll(folder),
});

// Changes window (0.2.5, D-113).

const changes = () => useChanges.getState();

/** Opens the file's view on its diff against the last commit. */
commands.register({
  id: 'projectFile.diff',
  params: projectPath,
  run: ({ path }) => {
    commands.execute('projectFile.view', { path });
    tree().setViewMode(path, 'diff');
  },
});

commands.register({
  id: 'projectFile.find',
  params: z.undefined(),
  run: () => useTree.setState((state) => ({ findRequest: state.findRequest + 1 })),
});

commands.register({
  id: 'changes.open',
  params: projectPath,
  run: ({ path }) => layout().openPreview({ id: `${CHANGES_TAB_PREFIX}${path}`, kind: 'changes' }),
});

const hunkParam = z.object({
  header: z.string(),
  oldStart: z.number(),
  oldLines: z.number(),
  newStart: z.number(),
  newLines: z.number(),
  lines: z.array(z.string()),
});

commands.register({
  id: 'changes.revert',
  params: projectPath.extend({ hunk: hunkParam.optional() }),
  run: ({ path, hunk }) => changes().askRevert(hunk ? { path, hunk } : { path }),
});

commands.register({
  id: 'changes.stage',
  params: z.object({ paths: z.array(z.string()), staged: z.boolean() }),
  run: ({ paths, staged }) => changes().setStaged(paths, staged),
});

commands.register({
  id: 'changes.commit',
  params: z.undefined(),
  run: () => changes().commit(),
});

commands.register({
  id: 'changes.writeMessage',
  params: z.undefined(),
  run: () => changes().writeMessage(),
});

/** Asks the current session to commit what is staged, or everything (D-117). */
commands.register({
  id: 'changes.commitWithAgent',
  params: z.undefined(),
  run: () => {
    const session = layout().lastSessionTabId;
    if (!session) return;
    const staged = (changes().files ?? []).filter((file) => file.staged).map((file) => file.path);
    commands.execute('session.ask', { id: session, text: commitPrompt(staged, changes().message) });
  },
});

/** A message to a session from outside its prompt; the session's tab comes forward. */
commands.register({
  id: 'session.ask',
  params: z.object({ id: z.string(), text: z.string().min(1) }),
  run: ({ id, text }) => {
    if (useSessions.getState().ask(id, text)) layout().openTab({ id, kind: 'session' });
  },
});

const git = () => useGit.getState();

commands.register({ id: 'git.push', params: z.undefined(), run: () => git().push() });
commands.register({ id: 'git.pull', params: z.undefined(), run: () => git().pull() });
commands.register({ id: 'git.fetch', params: z.undefined(), run: () => git().fetch() });

/** The agent writes a starter `.gitignore` into the init form, outside any session (D-121). */
commands.register({
  id: 'git.writeGitignore',
  params: z.undefined(),
  run: () => git().writeGitignore(),
});

/** `git init` with the form's branch, `.gitignore` and first commit (D-120). */
commands.register({
  id: 'git.init',
  params: z.object({ firstCommitMessage: z.string().min(1) }),
  run: ({ firstCommitMessage }) => git().init(firstCommitMessage),
});

/** The whole git log as a tab in the center (D-123). */
commands.register({
  id: 'git.openHistory',
  params: z.undefined(),
  run: () => layout().openTab({ id: 'git-history', kind: 'history' }),
});

export const COMMIT_TAB_PREFIX = 'commit:';

/** A commit from the Git window or the history, in a preview tab like a file (0.3.9). */
commands.register({
  id: 'git.openCommit',
  params: z.object({ hash: z.string().regex(COMMIT_HASH) }),
  run: ({ hash }) => layout().openPreview({ id: `${COMMIT_TAB_PREFIX}${hash}`, kind: 'commit' }),
});

/** Remote Control: the session can be driven from claude.ai or the phone app (D-165). */
commands.register({
  id: 'session.remoteControl',
  params: z.object({ id: z.string(), enabled: z.boolean() }),
  run: ({ id, enabled }) => useSessions.getState().setRemoteControl(id, enabled),
});

commands.register({
  id: 'link.open',
  params: z.object({ url: z.string() }),
  run: ({ url }) => window.fidget.openExternal(url),
});

/** A link from the agent in a browser the user picked from the installed ones. */
commands.register({
  id: 'link.openIn',
  params: z.object({ url: z.string(), browser: z.string() }),
  run: ({ url, browser }) => window.fidget.openInBrowser(browser, url),
});

/** The link in the prompt lets the agent read or change the page; the user writes the rest. */
commands.register({
  id: 'artifact.addToSession',
  params: z.object({ url: z.string(), sessionId: z.string().optional() }),
  run: ({ url, sessionId }) => {
    const id = sessionId ?? layout().lastSessionTabId ?? useSessions.getState().create();
    useSessions.getState().addToDraft(id, url);
    layout().openTab({ id, kind: 'session' });
  },
});

/** Shows the confirmation; `artifact.delete` deletes. */
commands.register({
  id: 'artifact.askDelete',
  params: z.object({ url: z.string() }),
  run: ({ url }) => useArtifacts.getState().askDelete(url),
});

commands.register({
  id: 'artifact.delete',
  params: z.object({ url: z.string() }),
  run: ({ url }) => useArtifacts.getState().remove(url),
});

/** Opens or closes the part with artifacts of other projects. */
commands.register({
  id: 'artifact.toggleOthers',
  params: z.undefined(),
  run: () => useArtifacts.getState().toggleOthers(),
});

/** Asks claude.ai for the account's list; costs a short run of the cheapest model. */
commands.register({
  id: 'artifact.refreshAccount',
  params: z.undefined(),
  run: () => useArtifacts.getState().refreshAccount(),
});

commands.register({
  id: 'artifact.addToProject',
  params: z.object({ url: z.string() }),
  run: ({ url }) => window.fidget.addArtifact(url),
});

commands.register({
  id: 'artifact.removeFromProject',
  params: z.object({ url: z.string() }),
  run: ({ url }) => window.fidget.removeArtifact(url),
});

/** Off the lists here only: for one that claude.ai no longer has. */
commands.register({
  id: 'artifact.hide',
  params: z.object({ url: z.string() }),
  run: ({ url }) => useArtifacts.getState().hide(url),
});

commands.register({
  id: 'image.view',
  params: z.object({ url: z.string().startsWith('data:image/'), title: z.string().optional() }),
  run: ({ url, title }) => useImageViewer.getState().show(url, title),
});

commands.register({
  id: 'text.copy',
  params: z.object({ text: z.string() }),
  run: ({ text }) => window.fidget.copyText(text),
});

commands.register({
  id: 'git.copyHash',
  params: z.object({ hash: z.string().regex(COMMIT_HASH) }),
  run: ({ hash }) => window.fidget.copyCommitHash(hash),
});

/** A shell in the project folder, in a new center tab (D-126). Also Ctrl+` from the menu. */
commands.register({
  id: 'terminal.new',
  params: z.undefined(),
  run: () => useTerminals.getState().open(),
});

/**
 * Stops Fidget's own process of the session and resumes it in a terminal tab: two processes
 * on one history spoil it (D-104, D-126).
 */
commands.register({
  id: 'session.continueInTerminal',
  params: z.object({ id: z.string() }),
  run: ({ id }) => useTerminals.getState().open(id),
});
