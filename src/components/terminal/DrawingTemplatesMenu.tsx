'use client';

import { ChevronDown, LayoutTemplate, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DRAWING_META, type DrawingType } from '@/lib/drawings/model';
import { useWorkspace } from '@/store/workspace';
import { IconButton } from '@/components/ui/IconButton';
import { Menu } from '@/components/ui/Menu';

interface Props {
  type: DrawingType;
  /** The selected drawing the choice is applied to. Without one, it sets the look of the next drawing. */
  drawingId?: string;
  /** `icon` for a toolbar of icons; `text` shows the word as well. */
  variant?: 'icon' | 'text';
}

function Body({ type, drawingId, close }: { type: DrawingType; drawingId?: string; close: () => void }) {
  const all = useWorkspace((s) => s.drawingTemplates);
  const templates = all.filter((t) => t.type === type);
  const [name, setName] = useState<string | null>(null);
  const store = useWorkspace.getState();
  const item = 'touch-target flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-hover';

  if (name !== null) {
    return (
      <form className="flex items-center gap-1 px-2 py-1" onSubmit={(e) => {
        e.preventDefault();
        if (drawingId ? store.saveTemplate(drawingId, name) : store.saveToolTemplate(type, name)) close();
      }}>
        <input autoFocus aria-label="Template name" placeholder="Template name" maxLength={40} required className="field min-w-0 flex-1"
          value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary">Save</button>
      </form>
    );
  }
  return (
    <>
      <button type="button" className={item} onClick={() => setName('')}>Save drawing template as…</button>
      <button type="button" className={item}
        onClick={() => { if (drawingId) store.applyDefaultTemplate(drawingId); else store.resetToolDefaults(type); close(); }}>
        Apply default drawing template
      </button>
      {templates.length > 0 && <div role="separator" className="my-1 border-t border-line" />}
      {templates.length > 0 && (
        <ul aria-label={`Saved ${DRAWING_META[type].label} templates`}>
          {templates.map((t) => (
            <li key={t.id} className="flex items-center gap-1 pr-1 hover:bg-hover">
              <button type="button" aria-label={`Apply template ${t.name}`}
                className="touch-target flex min-w-0 flex-1 items-center gap-2 py-2 pl-3 text-left"
                onClick={() => { if (drawingId) store.applyTemplate(drawingId, t.id); else store.applyTemplateToTool(type, t.id); close(); }}>
                <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ background: t.style.color }} />
                <span className="truncate">{t.name}</span>
              </button>
              <IconButton label={`Delete template ${t.name}`} className="text-mute hover:!text-down"
                onClick={() => { store.deleteTemplate(t.id); store.notify(`Template “${t.name}” deleted`); }}>
                <Trash2 size={15} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The templates saved for one kind of drawing: apply one, save the current look, or go back to the default. */
export function DrawingTemplatesMenu({ type, drawingId, variant = 'icon' }: Props) {
  return (
    <Menu width={250}
      trigger={(open, toggle) => variant === 'icon' ? (
        <IconButton label="Templates" active={open} aria-haspopup="menu" onClick={toggle}><LayoutTemplate size={19} strokeWidth={1.6} /></IconButton>
      ) : (
        <button type="button" aria-label="Templates" aria-expanded={open} data-tip="Drawing templates" onClick={toggle}
          className="btn !h-7 cursor-pointer gap-1">Templates<ChevronDown size={14} /></button>
      )}>
      {(close) => <Body type={type} drawingId={drawingId} close={close} />}
    </Menu>
  );
}
