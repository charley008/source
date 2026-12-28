import { JsonEditor } from './JsonEditor';
import { useCallback } from 'react';
import {
  Box,
  Group,
  Text,
  Button,
  SegmentedControl,
  useMantineColorScheme,
} from '@mantine/core';
import {
  IconCode,
  IconTable,
  IconGitBranch,
  IconSparkles,
} from '@tabler/icons-react';
import { useBookSourceStore } from '../stores/bookSourceStore';
import { SourceFormEditor } from './SourceFormEditor';
import { SourceVisualizer } from './SourceVisualizer';
import {
  basicFields,
  searchRuleFields,
  bookInfoRuleFields,
  tocRuleFields,
  contentRuleFields,
  searchUrlDoc,
  exploreUrlDoc,
  type FieldDoc,
} from '../lib/bookSourceSchema';

// 获取字段文档
function getFieldDocByKey(key: string, parentKey?: string): FieldDoc | null {
  if (!parentKey) {
    if (key === 'searchUrl') return searchUrlDoc;
    if (key === 'exploreUrl') return exploreUrlDoc;
    if (basicFields[key]) return basicFields[key];
  }

  switch (parentKey) {
    case 'ruleSearch':
    case 'ruleExplore':
      return searchRuleFields[key] || null;
    case 'ruleBookInfo':
      return bookInfoRuleFields[key] || null;
    case 'ruleToc':
      return tocRuleFields[key] || null;
    case 'ruleContent':
      return contentRuleFields[key] || null;
  }

  return null;
}

export function CodeEditor() {
  const {
    sourceCode,
    activeSourceId,
    updateSourceCode,
    createSource,
    editorViewMode,
    setEditorViewMode,
  } = useBookSourceStore();

  const { colorScheme } = useMantineColorScheme();
  const formatCode = useCallback(() => {
    try {
      const formatted = JSON.stringify(JSON.parse(sourceCode), null, 2);
      updateSourceCode(formatted);
    } catch {
      // JSON 解析失败，不格式化
    }
  }, [sourceCode, updateSourceCode]);

  if (!activeSourceId) {
    return (
      <Box
        h="100%"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text c="dimmed" mb="md">
          请选择或创建一个书源
        </Text>
        <Button color="green.9" onClick={() => createSource()}>
          创建书源
        </Button>
      </Box>
    );
  }

  return (
    <Box h="100%" style={{ display: 'flex', flexDirection: 'column' }}>
      {/* 标签页头部 */}
      <Group
        px="md"
        py="sm"
        gap="md"
        wrap="nowrap"
        style={(theme) => ({
          borderBottom: `1px solid ${colorScheme === 'dark' ? theme.colors.dark[4] : theme.colors.gray[3]}`,
          backgroundColor:
            colorScheme === 'dark' ? theme.colors.dark[7] : theme.white,
          width: '100%',
        })}
      >
        <SegmentedControl
          value={editorViewMode}
          onChange={(v) => setEditorViewMode(v as 'text' | 'visual' | 'table')}
          size="sm"
          style={{ flex: '0 0 80%' }}
          data={[
            {
              label: (
                <Group gap={6}>
                  <IconCode size={16} />
                  <span>文本</span>
                </Group>
              ),
              value: 'text',
            },
            {
              label: (
                <Group gap={6}>
                  <IconTable size={16} />
                  <span>表格</span>
                </Group>
              ),
              value: 'table',
            },
            {
              label: (
                <Group gap={6}>
                  <IconGitBranch size={16} />
                  <span>可视化</span>
                </Group>
              ),
              value: 'visual',
            },
          ]}
        />

        <Button
          variant="subtle"
          size="sm"
          leftSection={<IconSparkles size={16} />}
          onClick={formatCode}
          style={{ flex: '0 0 10%', minWidth: 'fit-content' }}
        >
          格式化
        </Button>
      </Group>

      {/* 编辑器内容区 */}
      <Box
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          display: 'flex',
        }}
        onKeyDown={(e) => {
          if (editorViewMode === 'text' && e.ctrlKey && e.key === 'b') {
            e.preventDefault();
            formatCode();
          }
        }}
      >
        {editorViewMode === 'text' && (
          <JsonEditor
            key={activeSourceId}
            label="书源 JSON"
            value={sourceCode}
            onChange={updateSourceCode}
            fieldDoc={getFieldDocByKey}
          />
        )}

        {editorViewMode === 'table' && (
          <Box style={{ position: 'absolute', inset: 0, overflow: 'auto' }}>
            <SourceFormEditor />
          </Box>
        )}

        {editorViewMode === 'visual' && (
          <Box style={{ position: 'absolute', inset: 0, overflow: 'auto' }}>
            <SourceVisualizer />
          </Box>
        )}
      </Box>
    </Box>
  );
}
