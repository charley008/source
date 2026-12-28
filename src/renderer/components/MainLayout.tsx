import {useBookSourceStore} from '../stores/bookSourceStore';
import {NetworkPanel} from './NetworkPanel';
import { useDebuggerLayout, type DebuggerLayout } from './useDebuggerLayout';
import { useState, useEffect } from 'react';
import { Box } from '@mantine/core';
import { Allotment } from 'allotment';
import 'allotment/dist/style.css';
import { TopToolbar } from './TopToolbar';
import { SourceSidebar } from './SourceSidebar';
import { CodeEditor } from './CodeEditor';
import { DebugPanel } from './DebugPanel';
import { DebugConsole } from './DebugConsole';
import { AIChatPanel } from './AIChatPanel';

import { Xiangse } from './Xiangse';
import type { Dict } from '../../shared/xiangse';
export function MainLayout() {
  const layout = useDebuggerLayout();
  const [xs, setXS] = useState<Dict | null>(null);
  useEffect(() => {
    const show = (e: Event) => setXS((e as CustomEvent).detail || {});
    window.addEventListener('open-xs', show);
    return () => window.removeEventListener('open-xs', show);
  }, []);
  return xs ? (
    <Xiangse layout={layout} initial={xs} close={() => setXS(null)} />
  ) : (
    <LegacyLayout layout={layout} />
  );
}
function LegacyLayout({ layout }: { layout: DebuggerLayout }) {
  const url = useBookSourceStore(state => {
    try { return JSON.parse(state.sourceCode).bookSourceUrl || ''; }
    catch { return ''; }
  });
  return (
    <Box
      h="100vh"
      w="100vw"
      style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      data-tour="welcome"
    >
      {/* 顶部工具栏 */}
      <TopToolbar {...layout.toolbar} />

      {/* 主内容区 */}
      <Box style={{ flex: 1, overflow: 'hidden' }}>
        <Allotment {...layout.rows}>
          {/* 上部分：三栏布局 */}
          <Allotment.Pane {...layout.workspace}>
            <Allotment {...layout.columns}>
              {/* 左侧边栏：书源列表 */}
              <Allotment.Pane {...layout.sidebar}>
                <Box h="100%" data-tour="source-list">
                  <SourceSidebar />
                </Box>
              </Allotment.Pane>

              {/* 中央编辑区：代码编辑器 */}
              <Allotment.Pane {...layout.editor}>
                <Box h="100%" data-tour="editor">
                  <CodeEditor />
                </Box>
              </Allotment.Pane>

              {/* 右侧调试面板：测试器 */}
              <Allotment.Pane {...layout.tester}>
                <Box h="100%" data-tour="debug-panel">
                  <DebugPanel />
                </Box>
              </Allotment.Pane>

              {/* AI 对话面板 */}
              <Allotment.Pane {...layout.assistant}>
                <Box h="100%" data-tour="ai-panel">
                  <AIChatPanel />
                </Box>
              </Allotment.Pane>
            </Allotment>
          </Allotment.Pane>

          {/* 底部控制台：调试日志 */}
          <Allotment.Pane {...layout.console}>
            <NetworkPanel sourceUrl={url}><DebugConsole /></NetworkPanel>
          </Allotment.Pane>
        </Allotment>
      </Box>
    </Box>
  );
}
