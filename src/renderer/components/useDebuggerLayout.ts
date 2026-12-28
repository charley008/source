import { useEffect, useRef, useState } from 'react';
import { LayoutPriority, type AllotmentHandle } from 'allotment';

// Keep the same layout while swapping the two debugger implementations.
export function useDebuggerLayout() {
  const [left, showLeft] = useState(true);
  const [right, showRight] = useState(true);
  const [bottom, showBottom] = useState(true);
  const [ai, showAI] = useState(true);
  useEffect(() => {
    const reveal = () => showAI(true);
    window.addEventListener('traffic-to-assistant', reveal);
    return () => window.removeEventListener('traffic-to-assistant', reveal);
  }, []);
  const width = document.documentElement.clientWidth;
  const side = useRef(210);
  const chat = useRef(Math.max(240, Math.round(width * 0.161)));
  const columns = useRef<AllotmentHandle>(null);
  const manual = useRef(false);
  const halfWidth = (size: number) =>
    Math.max(235, Math.round((size - side.current - chat.current) / 2));
  const editor = useRef(halfWidth(width));

  // Electron can maximize after the first render. Keep the default split
  // equal until the user drags a divider, without resizing the sidebar.
  useEffect(() => {
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (manual.current || !left || !right || !ai) return;
        const size = document.documentElement.clientWidth;
        editor.current = halfWidth(size);
        columns.current?.resize([
          side.current, editor.current,
          Math.max(0, size - side.current - chat.current - editor.current),
          chat.current,
        ]);
      });
    };
    window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
    };
  }, [left, right, ai]);

  const consoleHeight = useRef(Math.round((window.innerHeight - 48) * 0.31));

  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.defaultPrevented) return;
      if (e.key === 'b') showLeft((v) => !v);
      else if (e.shiftKey && e.key === 'D') showRight((v) => !v);
      else if (e.code === 'Backquote') showBottom((v) => !v);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  return {
    toolbar: {
      isLeftCollapsed: !left,
      isRightCollapsed: !right,
      isBottomCollapsed: !bottom,
      isAICollapsed: !ai,
      onToggleLeft: () => showLeft((v) => !v),
      onToggleRight: () => showRight((v) => !v),
      onToggleBottom: () => showBottom((v) => !v),
      onToggleAI: () => showAI((v) => !v),
    },
    rows: {
      vertical: true,
      proportionalLayout: false,
      defaultSizes: [
        Math.max(200, window.innerHeight - 48 - consoleHeight.current),
        consoleHeight.current,
      ],
      onDragEnd: ([, height]: number[]) => {
        if (height) consoleHeight.current = height;
      },
    },
    workspace: { minSize: 200, priority: LayoutPriority.High },
    console: { visible: bottom, minSize: 94, priority: LayoutPriority.Low },
    columns: {
      ref: columns,
      onDragStart: () => { manual.current = true; },
      proportionalLayout: false,
      defaultSizes: [
        side.current,
        editor.current,
        Math.max(0, width - side.current - editor.current - chat.current),
        chat.current,
      ],
      onDragEnd: ([sidebar, edit, tester, assistant]: number[]) => {
        if (sidebar) side.current = sidebar;
        if (tester) editor.current = edit;
        if (assistant) chat.current = assistant;
      },
    },
    sidebar: { visible: left, minSize: 168, priority: LayoutPriority.Low },
    editor: { minSize: 235 },
    tester: { visible: right, minSize: 0, priority: LayoutPriority.High },
    assistant: { visible: ai, minSize: 220, priority: LayoutPriority.Low },
  };
}

export type DebuggerLayout = ReturnType<typeof useDebuggerLayout>;
