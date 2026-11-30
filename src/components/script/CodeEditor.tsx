'use client';

import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from '@codemirror/commands';
import { bracketMatching, HighlightStyle, indentUnit, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import { completionNames } from '@/lib/script/lang/builtins';
import { ScriptError } from '@/lib/script/lang/errors';
import { parse } from '@/lib/script/lang/parser';

const KEYWORDS = new Set(['if', 'else', 'for', 'to', 'by', 'in', 'while', 'break', 'continue', 'var', 'and', 'or', 'not']);
const NAMES = completionNames();
const KNOWN = new Set(NAMES);

const language = StreamLanguage.define({
  name: 'chartscript',
  languageData: { commentTokens: { line: '//' } },
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)*'?/)) return 'string';
    if (stream.match(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?/)) return 'atom';
    if (stream.match(/^\d+(?:\.\d*)?(?:[eE][+-]?\d+)?/) || stream.match(/^\.\d+/)) return 'number';
    const word = stream.match(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/) as RegExpMatchArray | null;
    if (word) {
      const text = word[0];
      if (KEYWORDS.has(text)) return 'keyword';
      if (text === 'true' || text === 'false') return 'atom';
      if (KNOWN.has(text)) return stream.peek() === '(' ? 'variableName.standard' : 'propertyName';
      return 'variableName';
    }
    stream.next();
    return 'operator';
  },
});

const colours = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.comment, color: 'var(--mute)', fontStyle: 'italic' },
    { tag: tags.keyword, color: 'var(--code-keyword)' },
    { tag: tags.string, color: 'var(--code-string)' },
    { tag: [tags.number, tags.atom], color: 'var(--code-number)' },
    { tag: tags.standard(tags.variableName), color: 'var(--code-function)' },
    { tag: tags.propertyName, color: 'var(--code-builtin)' },
  ]),
);

const look = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--panel)', color: 'var(--ink)', fontSize: '12.5px' },
  '.cm-scroller': { fontFamily: 'ui-monospace, "Cascadia Code", Menlo, Consolas, monospace', lineHeight: '1.55' },
  '.cm-content': { caretColor: 'var(--ink)' },
  '.cm-cursor': { borderLeftColor: 'var(--ink)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'var(--accent-soft)' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--mute)', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--hover) 55%, transparent)' },
  '.cm-tooltip': { backgroundColor: 'var(--raised)', color: 'var(--ink)', border: '1px solid var(--line)' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--panel)' },
  '.cm-panels': { backgroundColor: 'var(--raised)', color: 'var(--ink)' },
});

function completions(context: CompletionContext) {
  const word = context.matchBefore(/[A-Za-z_][\w.]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from,
    options: [...NAMES.map((label) => ({ label, type: 'function' })), ...[...KEYWORDS].map((label) => ({ label, type: 'keyword' }))],
    validFor: /^[\w.]*$/,
  };
}

/** Syntax problems are shown as you type; runtime problems appear when the script runs. */
const syntaxCheck = linter((view): Diagnostic[] => {
  try {
    parse(view.state.doc.toString());
    return [];
  } catch (error) {
    if (!(error instanceof ScriptError)) return [];
    const line = view.state.doc.line(Math.max(1, Math.min(error.line, view.state.doc.lines)));
    const from = Math.min(line.to, line.from + Math.max(0, error.column - 1));
    return [{ from, to: Math.max(from, line.to), severity: 'error', message: error.message }];
  }
});

export function CodeEditor({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const initial = useRef(value);

  useEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial.current,
        extensions: [
          lineNumbers(), lintGutter(), history(), drawSelection(), highlightActiveLine(), highlightSelectionMatches(),
          bracketMatching(), closeBrackets(), autocompletion({ override: [completions] }), indentUnit.of('    '),
          EditorState.tabSize.of(4), language, colours, look, syntaxCheck,
          keymap.of([
            ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, ...completionKeymap,
            indentWithTab, { key: 'Mod-/', run: toggleComment },
          ]),
          EditorView.contentAttributes.of({ 'aria-label': 'Script source' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) changed.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
  }, []);

  // Loading another script replaces the document.
  useEffect(() => {
    const editor = view.current;
    if (editor && editor.state.doc.toString() !== value) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
