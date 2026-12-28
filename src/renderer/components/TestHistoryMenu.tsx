import { useState } from 'react';
import {
  ActionIcon,
  Button,
  Group,
  Popover,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { IconHistory, IconX } from '@tabler/icons-react';

export function TestHistoryMenu<T>({
  items,
  label,
  select,
  update,
  scope,
}: {
  items: T[];
  label: (item: T) => string;
  select: (item: T) => void;
  update: (items: T[]) => void;
  scope: string;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      withinPortal
      shadow="sm"
      width="min(350px, 90vw)"
    >
      <Popover.Target>
        <ActionIcon
          aria-label="历史记录"
          title="历史记录"
          aria-expanded={opened}
          variant={opened ? 'light' : 'subtle'}
          onClick={() => setOpened(!opened)}
        >
          <IconHistory size={16} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown p="xs">
        <Group justify="space-between" mb={4}>
          <Text size="xs" fw={600}>
            历史记录（{items.length}）
          </Text>
          <Button
            variant="subtle"
            size="compact-xs"
            color="red"
            disabled={!items.length}
            onClick={() => {
              if (window.confirm('清空' + scope + '的全部测试历史记录？'))
                update([]);
            }}
          >
            清空
          </Button>
        </Group>
        <div
          style={{
            maxHeight: 'min(260px, 45vh)',
            overflowY: 'auto',
            overflowX: 'hidden',
          }}
        >
          {!items.length && (
            <Text c="dimmed" size="sm" ta="center" py="md">
              暂无历史记录
            </Text>
          )}
          {items.map((item, i) => (
            <Group key={i} gap={4} wrap="nowrap">
              <UnstyledButton
                title={label(item)}
                className="test-history-item"
                onClick={() => {
                  select(item);
                  setOpened(false);
                }}
              >
                <Text size="sm" truncate="end">
                  {label(item)}
                </Text>
              </UnstyledButton>
              <ActionIcon
                aria-label={'删除第' + (i + 1) + '条记录'}
                title="删除记录"
                variant="subtle"
                color="gray"
                size="sm"
                onClick={() => update(items.filter((_, index) => index !== i))}
              >
                <IconX size={14} />
              </ActionIcon>
            </Group>
          ))}
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
