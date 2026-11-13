import { z } from 'zod';
import { languages } from '../../../shared/i18n';
import { useLayout } from '../store/layout';
import { useFiles } from '../store/files';
import { useSessions } from '../store/session';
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
  id: 'toolWindow.toggle',
  params: z.object({ side, id: z.string() }),
  run: ({ side, id }) => layout().toggleTool(side, id),
});

commands.register({
  id: 'toolWindow.show',
  params: z.object({ side, id: z.string() }),
  run: ({ side, id }) => {
    if (!layout().openTools[side].includes(id)) layout().toggleTool(side, id);
  },
});

commands.register({
  id: 'tab.activate',
  params: z.object({ id: z.string() }),
  run: ({ id }) => layout().activateTab(id),
});

commands.register({
  id: 'tab.close',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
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
  id: 'language.set',
  params: z.object({ language: z.enum(languages) }),
  run: ({ language }) => void window.fidget.setLanguage(language),
});
