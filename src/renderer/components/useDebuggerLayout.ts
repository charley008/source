import { useEffect, useRef } from 'react';
import type { AllotmentHandle } from 'allotment';

// Screenshot split positions at 12.6%, 37.4% and 83.9%.
export function useDebuggerLayout(ai: boolean, sidebar = true, tester = true) {
  const ref = useRef<AllotmentHandle>(null);
  const manual = useRef(false);
  useEffect(() => {
    let timer: number;
    const fit = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (manual.current) return;
        const width = document.documentElement.clientWidth;
        const side = sidebar ? Math.max(180, Math.round(width * 0.126)) : 0;
        const chat = ai ? Math.max(240, Math.round(width * 0.161)) : 0;
        const space = width - side - chat;
        const editor = tester ? Math.max(235, Math.round(space * 0.348)) : space;
        ref.current?.resize([side, editor, space - editor, chat]);
      }, 100);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', fit);
    };
  }, [ai, sidebar, tester]);
  return { ref, onDragStart: () => { manual.current = true; } };
}
export const rows = [690, 310];
