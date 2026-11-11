import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { permissionModes, type PermissionMode } from '../../../shared/agent/events';
import { useSessions } from '../store/session';
import { Button, Menu, MenuItem } from '../ui';
import styles from './SessionControls.module.css';

const MODEL_ALIASES = ['opus', 'sonnet', 'haiku'] as const;

function shortModelName(model: string): string {
  return model.replace(/^claude-/, '');
}

export function SessionControls({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const mode = useSessions((state) => state.sessions[sessionId]?.mode ?? 'manual');
  const model = useSessions((state) => state.sessions[sessionId]?.model ?? null);
  const activeModel = useSessions((state) => state.sessions[sessionId]?.activeModel ?? null);
  const source = useSessions((state) => state.sessions[sessionId]?.modelSource ?? null);
  const setModeFor = useSessions((state) => state.setMode);
  const setModelFor = useSessions((state) => state.setModel);
  const setMode = (next: PermissionMode) => setModeFor(sessionId, next);
  const setModel = (next: string | null) => setModelFor(sessionId, next);

  const defaultLabel = t('session.model.default');
  // The model that answers and where it came from; the Inspector no longer shows it (D-082).
  const shown = activeModel ? shortModelName(activeModel) : (model ?? defaultLabel);
  const sourceLabel = activeModel && source ? t(`session.modelSource.${source}`) : null;

  return (
    <div className={styles.controls}>
      <Menu
        trigger={
          <Button variant="ghost" size="sm" aria-label={t('session.modelLabel')}>
            {shown}
            {sourceLabel && <span className={styles.source}>{` · ${sourceLabel}`}</span>}
            <ChevronDown size={12} aria-hidden />
          </Button>
        }
      >
        <MenuItem
          selected={model === null}
          description={t('session.modelHint.default')}
          onSelect={() => setModel(null)}
        >
          {defaultLabel}
        </MenuItem>
        {MODEL_ALIASES.map((alias) => (
          <MenuItem
            key={alias}
            selected={model === alias}
            description={t(`session.modelHint.${alias}`)}
            onSelect={() => setModel(alias)}
          >
            {alias}
          </MenuItem>
        ))}
      </Menu>

      <Menu
        trigger={
          <Button variant="ghost" size="sm" aria-label={t('session.modeLabel')}>
            {t(`session.mode.${mode}`)}
            <ChevronDown size={12} aria-hidden />
          </Button>
        }
      >
        {permissionModes.map((item) => (
          <MenuItem
            key={item}
            selected={mode === item}
            description={t(`session.modeHint.${item}`)}
            onSelect={() => setMode(item)}
          >
            {t(`session.mode.${item}`)}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}
