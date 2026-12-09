import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ENV_NAME_PATTERN,
  envLevels,
  looksSecret,
  type EnvLevel,
  type EnvLevelState,
  type EnvVariablesState,
} from '../../../shared/env-variables';
import { Button, IconButton, Input, Pill, SectionLabel, Segmented } from '../ui';
import styles from './VariablesSection.module.css';

const MASK = '••••••••';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A value the field saves on blur or Enter; secret-looking names start hidden. */
function ValueField({
  name,
  value,
  onSave,
}: {
  name: string;
  value: string;
  onSave(value: string): void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(!looksSecret(name));
  const save = () => {
    if (text !== value) onSave(text);
  };
  return (
    <span className={styles.valueCell}>
      <Input
        className={styles.valueInput}
        aria-label={t('settings.variables.valueOf', { name })}
        type={shown ? 'text' : 'password'}
        spellCheck={false}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save();
        }}
      />
      {looksSecret(name) && (
        <IconButton
          aria-label={t(shown ? 'settings.variables.hide' : 'settings.variables.show', { name })}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
        </IconButton>
      )}
    </span>
  );
}

function AddForm({ onAdd }: { onAdd(name: string, value: string): Promise<boolean> }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const invalid = name !== '' && !ENV_NAME_PATTERN.test(name);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name || invalid) return;
    if (await onAdd(name, value)) {
      setName('');
      setValue('');
    }
  }

  return (
    <form className={styles.add} onSubmit={(event) => void submit(event)}>
      <Input
        className={styles.nameInput}
        aria-label={t('settings.variables.name')}
        placeholder={t('settings.variables.name')}
        spellCheck={false}
        value={name}
        aria-invalid={invalid}
        onChange={(event) => setName(event.target.value.trim())}
      />
      <Input
        className={styles.valueInput}
        aria-label={t('settings.variables.value')}
        placeholder={t('settings.variables.value')}
        type={looksSecret(name) ? 'password' : 'text'}
        spellCheck={false}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <Button type="submit" size="sm" disabled={!name || invalid}>
        {t('settings.variables.add')}
      </Button>
      {invalid && <p className={styles.error}>{t('settings.variables.badName')}</p>}
    </form>
  );
}

function LevelEditor({
  state,
  onChange,
}: {
  state: EnvLevelState;
  onChange(name: string, value: string | null): Promise<boolean>;
}) {
  const { t } = useTranslation();
  const names = Object.keys(state.variables).sort((a, b) => a.localeCompare(b));
  return (
    <div className={styles.level}>
      <p className={styles.hint}>
        {t(`settings.variables.levelHint.${state.level}`)}{' '}
        <code className={styles.path}>{state.file}</code>
      </p>
      {state.ignored === false && (
        <p className={styles.warning}>{t('settings.variables.localNotIgnored')}</p>
      )}
      {state.error ? (
        <p className={styles.error}>{t('settings.variables.unreadable', { error: state.error })}</p>
      ) : (
        <>
          {names.length === 0 && <p className={styles.hint}>{t('settings.variables.none')}</p>}
          {names.length > 0 && (
            <ul className={styles.list} aria-label={t('settings.variables.listLabel')}>
              {names.map((name) => (
                <li key={name} className={styles.row}>
                  <span className={styles.name}>{name}</span>
                  <ValueField
                    key={`${name}=${state.variables[name] ?? ''}`}
                    name={name}
                    value={state.variables[name] ?? ''}
                    onSave={(value) => void onChange(name, value)}
                  />
                  <IconButton
                    aria-label={t('settings.variables.remove', { name })}
                    onClick={() => void onChange(name, null)}
                  >
                    <Trash2 size={14} aria-hidden />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <AddForm onAdd={onChange} />
        </>
      )}
    </div>
  );
}

/** What a new session gets, read only, with the source of each value (D-158). */
function EffectiveList({ state }: { state: EnvVariablesState }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  const [revealed, setRevealed] = useState<string | null>(null);
  const query = filter.trim().toLowerCase();
  const rows = state.effective.filter(
    (item) =>
      !query || item.name.toLowerCase().includes(query) || item.value.toLowerCase().includes(query),
  );
  return (
    <div className={styles.level}>
      <p className={styles.hint}>{t('settings.variables.effectiveHint')}</p>
      <Input
        className={styles.filter}
        aria-label={t('settings.variables.filter')}
        placeholder={t('settings.variables.filter')}
        spellCheck={false}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <ul className={styles.list} aria-label={t('settings.variables.effective')}>
        {rows.map((item) => {
          const secret = looksSecret(item.name);
          const shown = !secret || revealed === item.name;
          return (
            <li key={item.name} className={styles.row}>
              <span className={styles.name}>{item.name}</span>
              <span className={styles.effectiveValue} title={shown ? item.value : undefined}>
                {shown ? item.value : MASK}
              </span>
              {secret && (
                <IconButton
                  aria-label={t(shown ? 'settings.variables.hide' : 'settings.variables.show', {
                    name: item.name,
                  })}
                  onClick={() => setRevealed(shown ? null : item.name)}
                >
                  {shown ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                </IconButton>
              )}
              <span className={styles.source}>
                <Pill tone={item.source === 'process' ? 'neutral' : 'running'}>
                  {t(`settings.variables.source.${item.source}`)}
                </Pill>
                {item.hides.length > 0 && (
                  <span className={styles.hides}>
                    {t('settings.variables.hides', {
                      sources: item.hides
                        .map((source) => t(`settings.variables.source.${source}`))
                        .join(', '),
                    })}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Variables for the agent: the `env` blocks of Claude Code's settings files and what a new
 * session ends up with (0.4.3, D-158). Running sessions take a change without a restart.
 */
export function VariablesSection() {
  const { t } = useTranslation();
  const [state, setState] = useState<EnvVariablesState | null>(null);
  const [level, setLevel] = useState<EnvLevel>('user');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState(await window.fidget.getEnvVariables());
  }, []);

  // Read on open and when the window comes back: the files may change outside Fidget IDE.
  useEffect(() => {
    let current = true;
    const reload = () => {
      void window.fidget.getEnvVariables().then((next) => {
        if (current) setState(next);
      });
    };
    reload();
    window.addEventListener('focus', reload);
    return () => {
      current = false;
      window.removeEventListener('focus', reload);
    };
  }, []);

  async function change(name: string, value: string | null): Promise<boolean> {
    setError(null);
    try {
      await window.fidget.setEnvVariable(level, name, value);
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      await load();
    }
  }

  const current = state?.levels.find((item) => item.level === level);
  return (
    <>
      <div className={styles.section}>
        <SectionLabel>{t('settings.variables.forAgent')}</SectionLabel>
        <p className={styles.hint}>{t('settings.variables.forAgentHint')}</p>
        <Segmented<EnvLevel>
          label={t('settings.variables.level')}
          value={level}
          options={envLevels.map((item) => ({
            value: item,
            label: t(`settings.variables.source.${item}`),
          }))}
          onChange={(next) => {
            setError(null);
            setLevel(next);
          }}
        />
        {current && <LevelEditor key={level} state={current} onChange={change} />}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={styles.section}>
        <SectionLabel>{t('settings.variables.effective')}</SectionLabel>
        {state && <EffectiveList state={state} />}
      </div>
    </>
  );
}
