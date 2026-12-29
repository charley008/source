import { canLeaveDraft, saveActiveSource } from './saveActiveSource';
import { SourceRecorder } from './SourceRecorder';
import { useEffect, useState } from 'react';
import {
  Group,
  ActionIcon,
  Button,
  Text,
  Tooltip,
  Divider,
  useMantineColorScheme,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconTransform,
  IconSettings,
  IconSparkles,
  IconLayoutSidebar,
  IconTerminal,
  IconCode,
  IconSun,
  IconMoon,
  IconHelp,
} from '@tabler/icons-react';
import { sourceId, useBookSourceStore } from '../stores/bookSourceStore';
import {
  SourceFormat,
  detectSourceFormat,
  getSourceFormatLabel,
} from '../types';
import { useAppTour } from './AppTour';
import { convertSource } from '../utils/sourceConverter';
import { SettingsModal } from './SettingsModal';

interface TopToolbarProps {
  xs?: { name?: string; modified: boolean; leave: () => void };
  isLeftCollapsed: boolean;
  isRightCollapsed: boolean;
  isBottomCollapsed: boolean;
  isAICollapsed: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleBottom: () => void;
  onToggleAI: () => void;
}

export function TopToolbar({
  xs,
  isLeftCollapsed,
  isRightCollapsed,
  isBottomCollapsed,
  isAICollapsed,
  onToggleLeft,
  onToggleRight,
  onToggleBottom,
  onToggleAI,
}: TopToolbarProps) {
  const { sources, activeSourceId, isModified } = useBookSourceStore();

  const { colorScheme, toggleColorScheme } = useMantineColorScheme();
  const { resetTour } = useAppTour();
  const [formatVersion, refreshFormat] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const activeSource = sources.find((s) => sourceId(s) === activeSourceId);

  const inXS = !!xs;
  useEffect(() => {
    if (inXS) return;
    const shortcut = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        if (!e.repeat) void saveActiveSource(e.shiftKey);
      } else if (key === 'o') {
        e.preventDefault();
        document
          .querySelector<HTMLButtonElement>('[data-open-source]')
          ?.click();
      }
    };
    let closing = false;
    const beforeClose = (e: BeforeUnloadEvent) => {
      if (!useBookSourceStore.getState().isModified) return;
      e.preventDefault();
      e.returnValue = false;
      if (closing) return;
      closing = true;
      void canLeaveDraft().then((ok) => {
        closing = false;
        if (ok) {
          window.removeEventListener('beforeunload', beforeClose);
          window.close();
        }
      });
    };
    window.addEventListener('beforeunload', beforeClose);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('beforeunload', beforeClose);
      window.removeEventListener('keydown', shortcut);
    };
  }, [inXS]);

  // 图源转换（仅支持图片类型）
  const handleConvertSource = () => {
    if (!activeSource) {
      notifications.show({
        message: '请先选择一个书源',
        color: 'yellow',
      });
      return;
    }

    const convertResult = convertSource(activeSource);

    // 检查转换是否成功
    if (!convertResult.success) {
      notifications.show({
        title: '无法转换',
        message: convertResult.error || '转换失败',
        color: 'red',
      });
      return;
    }

    // 更新源代码并保存到列表
    const newCode = JSON.stringify(convertResult.result, null, 2);
    const store = useBookSourceStore.getState();
    store.updateSourceCode(newCode);

    const fromLabel =
      convertResult.fromFormat === SourceFormat.Yiciyuan ? '异次元' : 'Legado';
    const toLabel =
      convertResult.toFormat === SourceFormat.Yiciyuan ? '异次元' : 'Legado';

    notifications.show({
      title: '转换成功',
      message: `已将 ${fromLabel} 图源转换为 ${toLabel} 格式`,
      color: 'brand',
    });
  };

  return (
    <Group
      h={48}
      px="sm"
      data-toolbar=""
      wrap="nowrap"
      style={(theme) => ({
        display: 'grid',
        gridTemplateColumns:
          'minmax(max-content, 1fr) minmax(0, 2fr) minmax(max-content, 1fr)',
        flexShrink: 0,
        borderBottom: `1px solid ${
          colorScheme === 'dark' ? theme.colors.dark[4] : theme.colors.gray[3]
        }`,
        backgroundColor:
          colorScheme === 'dark' ? theme.colors.dark[7] : theme.white,
      })}
    >
      {/* 左侧操作按钮 */}
      <Group gap={6} wrap="nowrap">
        <Tooltip label="切换书源列表" position="bottom">
          <ActionIcon
            variant={isLeftCollapsed ? 'subtle' : 'light'}
            size="lg"
            onClick={onToggleLeft}
          >
            <IconLayoutSidebar size={18} />
          </ActionIcon>
        </Tooltip>

        <Divider orientation="vertical" mx={4} />

        <Group gap={4}>
          <Button
            size="xs"
            variant="light"
            color="brand"
            onClick={
              xs ? xs.leave : () => window.dispatchEvent(new Event('open-xs'))
            }
          >
            切换模式
          </Button>
        </Group>

        {!xs && (
          <>
            <SourceRecorder showTester={() => { if (isRightCollapsed) onToggleRight?.(); }} />
            <Divider orientation="vertical" mx={4} />

            <Tooltip label="图源转换 (异次元 ↔ Legado)" position="bottom">
              <ActionIcon
                variant="subtle"
                size="lg"
                onClick={handleConvertSource}
                disabled={!activeSource}
                data-tour="convert-btn"
              >
                <IconTransform size={18} />
              </ActionIcon>
            </Tooltip>
          </>
        )}
      </Group>

      {/* 中间标题 */}
      <Group
        gap={7}
        wrap="nowrap"
        justify="center"
        style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden' }}
      >
        <Text fw={600} size="sm">
          书源调试器
        </Text>
        <Text c="dimmed" size="sm">
          -
        </Text>
        {xs ? (
          <Text size="sm" c="brand" fw={500}>
            [香色闺阁]
          </Text>
        ) : !activeSource ? (
          <Text size="sm" c="brand" fw={500}>
            [阅读 / 异次元]
          </Text>
        ) : (
          <>
            {/* 显示源格式标签 */}
            {(() => {
              let format = detectSourceFormat(activeSource);
              try {
                format = detectSourceFormat(
                  JSON.parse(useBookSourceStore.getState().sourceCode),
                );
              } catch {}
              if (format === SourceFormat.Unknown)
                return (
                  <select
                    key={formatVersion}
                    title="阅读与异次元特征相同或缺失"
                    value={
                      sessionStorage.getItem(
                        'legacy-format:' + activeSourceId,
                      ) || ''
                    }
                    onChange={(e) => {
                      sessionStorage.setItem(
                        'legacy-format:' + activeSourceId,
                        e.target.value,
                      );
                      refreshFormat((v) => v + 1);
                    }}
                  >
                    <option value="">阅读 / 异次元</option>
                    <option value="legado">阅读</option>
                    <option value="yiciyuan">异次元</option>
                  </select>
                );
              const isYiciyuan = format === SourceFormat.Yiciyuan;
              return (
                <Text size="sm" c="brand" fw={500}>
                  [{isYiciyuan ? '异次元' : '阅读'}]
                </Text>
              );
            })()}
          </>
        )}
        <Text c="dimmed" size="sm" truncate="end" style={{ minWidth: 0 }}>
          {xs ? xs.name : activeSource?.bookSourceName}
        </Text>
        {(xs ? xs.modified : isModified) && (
          <Text title="未保存" c="blue" size="sm">
            ●
          </Text>
        )}
      </Group>

      <Group gap={6} wrap="nowrap" justify="flex-end">
        <Tooltip label="切换AI助手面板" position="bottom">
          <Button
            variant={isAICollapsed ? 'subtle' : 'light'}
            size="xs"
            leftSection={<IconSparkles size={16} />}
            onClick={onToggleAI}
            data-tour="ai-toggle"
          >
            AI 助手
          </Button>
        </Tooltip>

        <Divider orientation="vertical" mx={4} />

        <Tooltip
          label={xs ? '切换控制台' : '切换控制台 (Ctrl+`)'}
          position="bottom"
        >
          <ActionIcon
            variant={isBottomCollapsed ? 'subtle' : 'light'}
            size="lg"
            onClick={onToggleBottom}
          >
            <IconTerminal size={18} />
          </ActionIcon>
        </Tooltip>

        <Tooltip
          label={xs ? '切换调试面板' : '切换调试面板 (Ctrl+Shift+D)'}
          position="bottom"
        >
          <ActionIcon
            variant={isRightCollapsed ? 'subtle' : 'light'}
            size="lg"
            onClick={onToggleRight}
          >
            <IconCode size={18} />
          </ActionIcon>
        </Tooltip>

        <Tooltip
          label={colorScheme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
          position="bottom"
        >
          <ActionIcon
            variant="subtle"
            size="lg"
            onClick={() => toggleColorScheme()}
          >
            {colorScheme === 'dark' ? (
              <IconSun size={18} />
            ) : (
              <IconMoon size={18} />
            )}
          </ActionIcon>
        </Tooltip>

        <Tooltip label="使用帮助" position="bottom">
          <ActionIcon variant="subtle" size="lg" onClick={resetTour}>
            <IconHelp size={18} />
          </ActionIcon>
        </Tooltip>

        <Tooltip label="设置" position="bottom">
          <ActionIcon
            variant="subtle"
            size="lg"
            onClick={() => setSettingsOpen(true)}
          >
            <IconSettings size={18} />
          </ActionIcon>
        </Tooltip>
      </Group>

      {/* 设置模态框 */}
      <SettingsModal
        opened={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </Group>
  );
}
