import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Question } from '../../../shared/agent/events';
import type { QuestionItem } from '../../../shared/agent/transcript';
import { useSessions } from '../store/session';
import { Button, Input } from '../ui';
import styles from './RequestCard.module.css';

interface QuestionFieldProps {
  question: Question;
  selected: string[];
  custom: string;
  onSelect(selected: string[]): void;
  onCustom(text: string): void;
}

function QuestionField({ question, selected, custom, onSelect, onCustom }: QuestionFieldProps) {
  const { t } = useTranslation();

  function toggle(label: string) {
    if (!question.multiSelect) {
      onSelect([label]);
      return;
    }
    onSelect(
      selected.includes(label) ? selected.filter((item) => item !== label) : [...selected, label],
    );
  }

  return (
    <fieldset className={styles.question}>
      <legend>{question.question}</legend>
      {question.options.map((option) => (
        <label key={option.label} className={styles.option}>
          <input
            type={question.multiSelect ? 'checkbox' : 'radio'}
            name={question.question}
            checked={selected.includes(option.label)}
            onChange={() => toggle(option.label)}
          />
          <span>
            {option.label}
            {option.description && <small> {option.description}</small>}
          </span>
        </label>
      ))}
      <Input
        aria-label={t('session.question.other')}
        placeholder={t('session.question.other')}
        value={custom}
        onChange={(event) => onCustom(event.target.value)}
      />
    </fieldset>
  );
}

interface QuestionCardProps {
  item: QuestionItem;
  sessionId: string;
}

export const QuestionCard = memo(function QuestionCard({ item, sessionId }: QuestionCardProps) {
  const { t } = useTranslation();
  const respond = useSessions((state) => state.respond);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});

  function answerFor(question: Question): string {
    return custom[question.question]?.trim() || (selected[question.question] ?? []).join(', ');
  }

  if (item.state !== 'pending') {
    const label =
      item.state === 'cancelled'
        ? t('session.permission.cancelled')
        : t('session.question.answered');
    return <div className={styles.resolved}>{label}</div>;
  }

  const answers = Object.fromEntries(item.questions.map((q) => [q.question, answerFor(q)]));
  const complete = Object.values(answers).every(Boolean);

  return (
    <section className={styles.card} aria-label={item.questions[0]?.question}>
      {item.questions.map((question) => (
        <QuestionField
          key={question.question}
          question={question}
          selected={selected[question.question] ?? []}
          custom={custom[question.question] ?? ''}
          onSelect={(next) => setSelected({ ...selected, [question.question]: next })}
          onCustom={(text) => setCustom({ ...custom, [question.question]: text })}
        />
      ))}
      <div className={styles.actions}>
        <Button
          variant="primary"
          disabled={!complete}
          onClick={() => respond(sessionId, item.id, { kind: 'answer', answers })}
        >
          {t('session.question.submit')}
        </Button>
      </div>
    </section>
  );
});
