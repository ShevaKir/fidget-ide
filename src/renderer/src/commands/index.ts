import { z } from 'zod';
import { languages } from '../../../shared/i18n';
import { useLayout } from '../store/layout';
import { useSessions } from '../store/session';
import { CommandRegistry } from './registry';

export const commands = new CommandRegistry();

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
  id: 'tab.activate',
  params: z.object({ id: z.string() }),
  run: ({ id }) => layout().activateTab(id),
});

commands.register({
  id: 'tab.close',
  params: z.object({ id: z.string() }),
  run: ({ id }) => {
    layout().closeTab(id);
    useSessions.getState().discardIfEmpty(id);
  },
});

commands.register({
  id: 'session.new',
  params: z.undefined(),
  run: () => layout().openTab({ id: useSessions.getState().create(), kind: 'session' }),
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

commands.register({
  id: 'session.focusNextWaiting',
  params: z.undefined(),
  run: () => {
    const id = useSessions.getState().nextWaiting(layout().activeTabId);
    if (id) layout().openTab({ id, kind: 'session' });
  },
});

const sessions = () => useSessions.getState();
const memoryEntry = z.object({ id: z.string(), entryId: z.string() });

commands.register({
  id: 'memory.keep',
  params: z.object({ id: z.string() }),
  run: ({ id }) => sessions().keepSavedMemory(id),
});

commands.register({
  id: 'memory.delete',
  params: memoryEntry,
  run: ({ id, entryId }) => sessions().deleteMemory(id, entryId),
});

commands.register({
  id: 'memory.update',
  params: memoryEntry.extend({ body: z.string() }),
  run: ({ id, entryId, body }) => sessions().updateMemory(id, entryId, body),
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
