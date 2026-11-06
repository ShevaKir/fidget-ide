import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { permissionModes } from '../../../shared/agent/events';
import { useSession } from '../store/session';
import { Button, Menu, MenuItem } from '../ui';
import styles from './SessionControls.module.css';

const MODEL_ALIASES = ['opus', 'sonnet', 'haiku'] as const;

function shortModelName(model: string): string {
  return model.replace(/^claude-/, '');
}

export function SessionControls() {
  const { t } = useTranslation();
  const mode = useSession((state) => state.mode);
  const model = useSession((state) => state.model);
  const activeModel = useSession((state) => state.activeModel);
  const setMode = useSession((state) => state.setMode);
  const setModel = useSession((state) => state.setModel);

  const defaultLabel = activeModel
    ? t('session.model.defaultWith', { model: shortModelName(activeModel) })
    : t('session.model.default');

  return (
    <div className={styles.controls}>
      <Menu
        trigger={
          <Button variant="ghost" size="sm" aria-label={t('session.modelLabel')}>
            {model ?? defaultLabel}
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
