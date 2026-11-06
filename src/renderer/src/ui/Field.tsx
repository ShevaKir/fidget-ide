import type { ComponentProps } from 'react';
import styles from './Field.module.css';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={[styles.field, className].filter(Boolean).join(' ')} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={[styles.field, className].filter(Boolean).join(' ')} {...props} />;
}
