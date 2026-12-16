import { shikiToMonaco, textmateThemeToMonacoTheme } from '@shikijs/monaco';
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/editor/contrib/find/browser/findController';
// The icon font for folded regions and the find widget.
import 'monaco-editor/features/codicon/register';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { getHighlighter, loadLanguage, THEME } from '../session/highlight';
import '@fontsource/jetbrains-mono/400.css';
import '../styles/tokens.css';
import './frame.css';
import type { DiffReply, DiffRequest } from './protocol';

/**
 * The full diff of a file in Monaco's read-only diff editor (0.2.5). Monaco adds `<style>`
 * elements and inline styles, which the app window's CSP blocks, so it lives in this frame.
 * Colors come from the same shiki theme as the code view, the rest from the app's tokens.
 */
self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Hex color with an alpha suffix, for Monaco's translucent line backgrounds. */
const alpha = (color: string, value: string) => `${color}${value}`;

/** Our colors over the shiki theme: shikiToMonaco defines the plain one each time it runs. */
function defineTheme(theme: monaco.editor.IStandaloneThemeData) {
  const added = token('--git-added');
  const deleted = token('--git-deleted');
  monaco.editor.defineTheme(THEME, {
    ...theme,
    colors: {
      ...theme.colors,
      'editor.background': token('--bg-app'),
      'editorGutter.background': token('--bg-app'),
      'editorLineNumber.foreground': token('--text-disabled'),
      'editorLineNumber.activeForeground': token('--text-faint'),
      'diffEditor.insertedLineBackground': alpha(added, '14'),
      'diffEditor.insertedTextBackground': alpha(added, '33'),
      'diffEditor.removedLineBackground': alpha(deleted, '14'),
      'diffEditor.removedTextBackground': alpha(deleted, '33'),
      'diffEditor.border': token('--border'),
      'diffEditor.unchangedRegionBackground': token('--bg-panel'),
      'diffEditor.unchangedRegionForeground': token('--text-faint'),
      'scrollbarSlider.background': alpha(token('--text-faint'), '33'),
    },
  });
  monaco.editor.setTheme(THEME);
}

/** Languages whose shiki grammar Monaco already uses. */
const connected = new Set<string>();

/**
 * Loads the language into shiki and lets Monaco color with it. shikiToMonaco only
 * connects languages that are loaded and known to Monaco when it runs, so it runs again
 * for each new one.
 */
async function prepare(rawLanguage: string | null): Promise<string | null> {
  const shiki = await getHighlighter();
  const language = rawLanguage ? await loadLanguage(rawLanguage) : null;
  const key = language ?? '';
  if (connected.has(key)) return language;
  connected.add(key);
  if (language && !monaco.languages.getLanguages().some((item) => item.id === language)) {
    monaco.languages.register({ id: language });
  }
  shikiToMonaco(shiki, monaco as never);
  // @shikijs/monaco types against monaco-editor-core, which is not installed: same shape.
  defineTheme(
    textmateThemeToMonacoTheme(
      shiki.getTheme(THEME),
    ) as unknown as monaco.editor.IStandaloneThemeData,
  );
  return language;
}

const container = document.getElementById('diff') as HTMLElement;
const editor = monaco.editor.createDiffEditor(container, {
  readOnly: true,
  originalEditable: false,
  automaticLayout: true,
  renderSideBySide: true,
  // Two columns down to a narrow tab; below that one column reads better.
  useInlineViewWhenSpaceIsLimited: true,
  renderSideBySideInlineBreakpoint: 520,
  renderMarginRevertIcon: false,
  renderGutterMenu: false,
  // The fold button of a shown unchanged region sits in this margin; on the right side
  // it is off unless asked for, so the button showed only on the left.
  glyphMargin: true,
  hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 5 },
  renderOverviewRuler: false,
  scrollBeyondLastLine: false,
  minimap: { enabled: false },
  fontFamily: token('--font-mono'),
  fontSize: 12,
  lineHeight: 19,
  renderLineHighlight: 'none',
  contextmenu: false,
  stickyScroll: { enabled: false },
});

function reply(message: DiffReply) {
  window.parent.postMessage(message, '*');
}

async function show(request: Extract<DiffRequest, { type: 'show' }>) {
  const language = await prepare(request.language);
  const previous = editor.getModel();
  editor.setModel({
    original: monaco.editor.createModel(request.original ?? '', language ?? 'plaintext'),
    modified: monaco.editor.createModel(request.modified ?? '', language ?? 'plaintext'),
  });
  previous?.original.dispose();
  previous?.modified.dispose();
  editor.updateOptions({ renderSideBySide: request.sideBySide });
  const done = editor.onDidUpdateDiff(() => {
    done.dispose();
    reply({ type: 'shown', changes: editor.getLineChanges()?.length ?? 0 });
  });
}

window.addEventListener('message', (event: MessageEvent<DiffRequest>) => {
  if (event.source !== window.parent) return;
  const message = event.data;
  if (message?.type === 'show') void show(message);
  else if (message?.type === 'layout') {
    editor.updateOptions({ renderSideBySide: message.sideBySide });
  } else if (message?.type === 'find') {
    const modified = editor.getModifiedEditor();
    modified.focus();
    void modified.getAction('actions.find')?.run();
  }
});

reply({ type: 'ready' });
