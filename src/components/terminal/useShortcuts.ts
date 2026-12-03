'use client';

import { useEffect } from 'react';
import { TOOL_SHORTCUTS, type DrawingType } from '@/lib/drawings/model';
import { stepReplay, togglePlay } from '@/lib/replay/controls';
import { useReplay } from '@/store/replay';
import { activePane, useRuntime } from '@/store/runtime';
import { useWorkspace } from '@/store/workspace';

/** Places where key presses belong to the control, not the chart. Colour pickers and tick boxes take no text. */
const TYPING = 'input:not([type=color], [type=checkbox], [type=radio], [type=range]), textarea, select, [contenteditable="true"], dialog';

/** Bars to the right and pixels down for each arrow key. */
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Controls that use the arrow keys themselves. */
const ARROW_USERS = '[role=menu], [role=slider], [role=separator], [role=tablist], [role=listbox], input';

// Matched by physical key, as Alt changes the typed character on some systems.
const ALT_TOOLS = Object.fromEntries(
  Object.entries(TOOL_SHORTCUTS).map(([tool, letter]) => [`Key${letter}`, tool as DrawingType]),
);

export function useShortcuts() {
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest(TYPING)) return;
      const w = useWorkspace.getState();
      const runtime = useRuntime.getState();
      if (runtime.dialog || runtime.editingIndicator || runtime.editingDrawing || runtime.editingScript || runtime.alertDraft ||
        runtime.themePrompt || runtime.chartMenu) return;
      const command = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (command && key === 'z') {
        e.preventDefault();
        return e.shiftKey ? w.redo() : w.undo();
      }
      if (command && key === 'y') {
        e.preventDefault();
        return w.redo();
      }
      if (command && key === 'c' && w.selectedDrawing) return w.copySelected();
      if (command && key === 'v' && w.clipboard) return w.paste();
      if (command && key === 'k') {
        e.preventDefault();
        return runtime.open('search');
      }
      if (command) return;
      if (e.shiftKey && useReplay.getState().status === 'on' && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) {
        e.preventDefault();
        return e.key === 'ArrowRight' ? void stepReplay(1) : togglePlay();
      }
      if (e.altKey) {
        const tool = ALT_TOOLS[e.code];
        if (tool) {
          e.preventDefault();
          w.setTool(tool);
        } else if (e.code === 'KeyA') activePane().controller?.showRecent();
        return;
      }
      if (e.key === 'Escape') {
        useRuntime.setState({ zooming: false });
        w.setTool(null);
        return w.select(null);
      }
      // A focused button keeps its own Enter.
      if (e.key === 'Enter' && w.tool && !target.closest('button, a')) return activePane().controller?.drawings.finish();
      if (e.key === '?') {
        e.preventDefault();
        return runtime.open('shortcuts');
      }
      // Typing a number changes the interval.
      if (/^[1-9]$/.test(e.key)) {
        e.preventDefault();
        return runtime.open('interval', e.key);
      }
      // Arrow keys move the selected drawing a bar or a pixel; with Shift, ten.
      const arrow = ARROWS[e.key];
      if (arrow && w.selectedDrawing && !e.defaultPrevented && !target.closest(ARROW_USERS)) {
        e.preventDefault();
        const drawing = w.drawings[w.chart.symbol]?.find((d) => d.id === w.selectedDrawing);
        if (!drawing || drawing.locked || w.lockDrawings) return;
        const steps = e.shiftKey ? 10 : 1;
        const moved = activePane().controller?.drawings.nudged(drawing, arrow[0] * steps, arrow[1] * steps);
        // Presses close together become a single undo step.
        if (moved) w.updateDrawing(drawing.id, { points: moved.points });
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && w.selectedDrawing) {
        e.preventDefault();
        if (w.alsoSelected.length) return w.removeDrawings([w.selectedDrawing, ...w.alsoSelected]);
        const drawing = w.drawings[w.chart.symbol]?.find((d) => d.id === w.selectedDrawing);
        if (drawing && !drawing.locked) w.removeDrawing(drawing.id);
        return;
      }
      // Typing a letter jumps straight to symbol search.
      if (/^[a-z]$/i.test(e.key)) {
        e.preventDefault();
        runtime.open('search', e.key);
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
}
