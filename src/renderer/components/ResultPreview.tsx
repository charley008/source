import { Group, Paper, Text } from '@mantine/core';
import { IconFileText } from '@tabler/icons-react';

export function ChapterPreview({ children }: { children: string }) {
  return (
    <Paper withBorder>
      <Group
        px="sm"
        py="xs"
        style={{
          borderBottom: '1px solid var(--mantine-color-default-border)',
        }}
      >
        <IconFileText size={16} />
        <Text size="sm" fw={500}>
          正文内容
        </Text>
      </Group>
      <Text
        p="sm"
        size="sm"
        style={{
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          lineHeight: 1.8,
        }}
      >
        {children}
      </Text>
    </Paper>
  );
}

export function ParsedField({
  label,
  value,
  onTrace,
}: {
  label: string;
  value: string;
  onTrace?: () => void;
}) {
  return (
    <Paper withBorder p="xs" mb={4} style={{ overflowWrap: 'anywhere' }}>
      <Group gap="xs" justify="space-between">
        <Text size="xs" fw={600} c="dimmed">
          {label}
        </Text>
        {onTrace && (
          <Text
            component="button"
            type="button"
            size="xs"
            c="brand"
            style={{ cursor: 'pointer', border: 0, background: 'transparent' }}
            onClick={onTrace}
          >
            查看字段追踪
          </Text>
        )}
      </Group>
      <Text
        size="sm"
        mt={4}
        style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}
      >
        {value || '空'}
      </Text>
    </Paper>
  );
}
