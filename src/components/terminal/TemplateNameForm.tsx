'use client';

import type { ReactNode } from 'react';

interface Props {
  /** Saves under the name; true when it was saved. */
  onSave: (name: string) => boolean;
  /** Shown as a second button when given. */
  onCancel?: () => void;
  className?: string;
}

/**
 * A name field with Save (and Cancel). The field is not controlled: a phone keyboard that suggests words
 * rewrites the text as it composes it, and React setting the value back on every key made the cursor jump
 * to the start, so "LW" came out as "WL". The name is read when the form is sent. Suggestions, auto-capitals
 * and auto-correct are off, since a template name is not a sentence.
 */
export function TemplateNameForm({ onSave, onCancel, className = '' }: Props): ReactNode {
  return (
    <form className={`flex min-w-0 flex-wrap items-center gap-1 ${className}`} onSubmit={(e) => {
      e.preventDefault();
      const value = new FormData(e.currentTarget).get('name');
      if (typeof value === 'string') onSave(value);
    }}>
      <input name="name" autoFocus aria-label="Template name" placeholder="Template name" maxLength={40} required
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done"
        className="field min-w-[9rem] flex-1 basis-full sm:basis-0" />
      <button type="submit" className="btn btn-primary">Save</button>
      {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
    </form>
  );
}
