import { Layers } from 'lucide-react';
import styles from './AppHeader.module.css';

interface AppHeaderProps {
  projectName: string;
  projectPath: string;
}

export function AppHeader({ projectName, projectPath }: AppHeaderProps) {
  return (
    <header className={styles.header}>
      <Layers size={18} className={styles.logo} aria-hidden />
      <span className={styles.name} title={projectPath}>
        {projectName}
      </span>
    </header>
  );
}
