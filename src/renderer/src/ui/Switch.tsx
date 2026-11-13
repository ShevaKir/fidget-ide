import styles from './Switch.module.css';

interface SwitchProps {
  checked: boolean;
  /** Read by screen readers; the visible text sits next to the switch. */
  label: string;
  disabled?: boolean;
  onChange(checked: boolean): void;
}

/** On and off for one thing, such as an MCP server. */
export function Switch({ checked, label, disabled, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={styles.switch}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.thumb} />
    </button>
  );
}
