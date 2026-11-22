import {
  Files,
  Gauge,
  GitBranch,
  GitCompare,
  Columns2,
  MessageSquare,
  Pencil,
  Plus,
  Square,
  SquareTerminal,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileIcon } from '../files/FileIcon';
import { iconCatalog } from '../files/iconMap';
import {
  Button,
  Dialog,
  IconButton,
  Input,
  Menu,
  MenuItem,
  Pill,
  SectionLabel,
  Segmented,
  StatusDot,
  Tabs,
  Textarea,
  ToolButton,
  ToolCapsule,
  Tooltip,
  type ButtonVariant,
  type Status,
} from '../ui';
import styles from './UiKit.module.css';

const statuses: Status[] = ['running', 'waiting', 'done', 'error'];
const variants: ButtonVariant[] = ['primary', 'success', 'memory', 'danger', 'ghost', 'outline'];
const pluralSamples = [1, 2, 5, 21];

// Dev-only gallery. Sample content is not translated; real keys prove language switching.
export function UiKit() {
  const { t } = useTranslation();
  const [mode, setMode] = useState('3d');
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>UI kit</h1>
      </header>

      <FileIconsSample />

      <Section title="Status">
        {statuses.map((status) => (
          <span key={status} className={styles.item}>
            <StatusDot status={status} />
            {t(`status.${status}`)}
          </span>
        ))}
      </Section>

      <Section title="Plurals">
        {pluralSamples.map((count) => (
          <span key={count}>{t('session.count', { count })}</span>
        ))}
      </Section>

      <Section title="Buttons">
        {variants.map((variant) => (
          <Button key={variant} variant={variant}>
            {variant}
          </Button>
        ))}
        <Button size="sm">small</Button>
        <Button disabled>disabled</Button>
        <Button variant="danger">
          <Square size={12} aria-hidden />
          Stop
        </Button>
      </Section>

      <Section title="Icon buttons">
        <IconButton aria-label="Default">
          <MessageSquare size={17} aria-hidden />
        </IconButton>
        <IconButton aria-label="Pressed" pressed>
          <Files size={17} aria-hidden />
        </IconButton>
        <IconButton aria-label="Waiting" indicator="waiting">
          <MessageSquare size={17} aria-hidden />
        </IconButton>
        <IconButton aria-label="Error" indicator="error">
          <GitBranch size={17} aria-hidden />
        </IconButton>
        <IconButton aria-label="Badge" badge={3}>
          <Files size={17} aria-hidden />
        </IconButton>
        <IconButton aria-label="Disabled" disabled>
          <Plus size={17} aria-hidden />
        </IconButton>
      </Section>

      <Section title="Tool capsule (labels follow the language switch)">
        <CapsuleSample />
      </Section>

      <Section title="Pills">
        <Pill>Next task</Pill>
        <Pill tone="running">
          <StatusDot status="running" />
          Changed by session
        </Pill>
        <Pill tone="waiting">1 waiting</Pill>
        <Pill tone="error">Failed</Pill>
      </Section>

      <Section title="Section label">
        <div className={styles.wide}>
          <SectionLabel trailing="2 / 4">Plan</SectionLabel>
        </div>
      </Section>

      <Section title="Tabs">
        <TabSample />
      </Section>

      <Section title="Fields">
        <div className={styles.wide}>
          <Input aria-label="Input" placeholder="Input" />
          <Textarea aria-label="Textarea" rows={2} placeholder="Textarea" />
        </div>
      </Section>

      <Section title="Segmented">
        <Segmented
          label="Preview mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: '3d', label: '3D' },
            { value: 'source', label: '3D + source' },
            { value: 'diff', label: 'Before / after' },
          ]}
        />
      </Section>

      <Section title="Overlays">
        <Menu trigger={<Button>Menu</Button>}>
          <MenuItem>opus</MenuItem>
          <MenuItem>sonnet</MenuItem>
          <MenuItem disabled>haiku</MenuItem>
        </Menu>
        <Tooltip content="Tooltip text">
          <Button>Tooltip</Button>
        </Tooltip>
        <Button onClick={() => setDialogOpen(true)}>Dialog</Button>
        <Dialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title="Dialog title"
          description="Dialog description."
        >
          <div className={styles.row}>
            <Button variant="primary" onClick={() => setDialogOpen(false)}>
              {t('common.confirm')}
            </Button>
            <Button variant="ghost" onClick={() => setDialogOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </Dialog>
      </Section>
    </main>
  );
}

/** Every format the Files window knows, by category, to judge the icon set (0.2.4). */
function FileIconsSample() {
  return (
    <section className={styles.section}>
      <h2>File icons · material-icon-theme (MIT)</h2>
      {iconCatalog.map((category) => (
        <div key={category.id} className={styles.iconGroup}>
          <h3>{category.id}</h3>
          <div className={styles.iconGrid}>
            {category.items.map((item) =>
              category.kind === 'folder' ? (
                <span key={item} className={styles.iconItem}>
                  <FileIcon name={item} kind="folder" />
                  <FileIcon name={item} kind="folder" open />
                  {item}
                </span>
              ) : (
                <span key={item} className={styles.iconItem}>
                  <FileIcon name={category.kind === 'ext' ? `file.${item}` : item} kind="file" />
                  {category.kind === 'ext' ? `.${item}` : item}
                </span>
              ),
            )}
          </div>
        </div>
      ))}
    </section>
  );
}

function CapsuleSample() {
  const { t } = useTranslation();
  const [open, setOpen] = useState('inspector');
  const items = [
    { id: 'sessions', icon: MessageSquare, indicator: 'waiting' as const },
    { id: 'files', icon: Files },
    { id: 'inspector', icon: Gauge, indicator: 'error' as const },
    { id: 'changes', icon: GitCompare, badge: 3 },
    { id: 'git', icon: GitBranch },
    { id: 'terminal', icon: SquareTerminal },
  ];
  return (
    <ToolCapsule label="Tools">
      {items.map(({ id, ...item }) => (
        <ToolButton
          key={id}
          label={t(`toolWindow.${id}`)}
          pressed={open === id}
          onClick={() => setOpen(id)}
          {...item}
        />
      ))}
    </ToolCapsule>
  );
}

function TabSample() {
  const [tab, setTab] = useState('session');
  const counts = { added: 3, removed: 1 };
  return (
    <div className={styles.wide}>
      <Tabs
        label="Open tabs"
        activeId={tab}
        onSelect={setTab}
        onClose={() => undefined}
        items={[
          { id: 'session', label: 'Refactor loader', status: 'running', closable: true },
          { id: 'waiting', label: 'Box preview', status: 'waiting', closable: true },
          {
            id: 'agent',
            label: 'CLAUDE.md',
            icon: <Pencil size={12} aria-hidden />,
            tone: 'memory',
            closable: true,
          },
          {
            id: 'view',
            label: 'box.stl',
            icon: <FileIcon name="box.stl" kind="file" />,
            tone: 'neutral',
            closable: true,
          },
          {
            id: 'preview',
            label: 'notes.md',
            icon: <FileIcon name="notes.md" kind="file" />,
            tone: 'neutral',
            preview: true,
            closable: true,
          },
          {
            id: 'changes',
            label: 'main.ts',
            ariaLabel: 'Changes: main.ts',
            icon: <GitCompare size={12} aria-hidden />,
            tone: 'neutral',
            counts,
            closable: true,
          },
          {
            id: 'diff',
            label: 'main.ts',
            icon: <Columns2 size={12} aria-hidden />,
            tone: 'neutral',
            counts,
            closable: true,
          },
        ]}
      />
      <p className={styles.caption}>
        Session · waiting session · agent file (memory) · file · temporary file · changes · diff.
        Click a tab to see its underline.
      </p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      <div className={styles.row}>{children}</div>
    </section>
  );
}
