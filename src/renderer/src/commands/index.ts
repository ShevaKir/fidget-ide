import { z } from 'zod';
import { languages } from '../../../shared/i18n';
import { useLayout } from '../store/layout';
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
  run: ({ id }) => layout().closeTab(id),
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
