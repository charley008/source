import { FieldHint } from './FieldHint';
import { useState } from 'react';
import {
  Button,
  Group,
  Modal,
  Textarea,
  TextInput,
  Text,
  Badge,
  ActionIcon,
} from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { pretty } from '../../shared/xiangse';
import {
  FilterGroup,
  unpack,
  pack,
  outputShape,
} from '../../shared/filterGroups';
const blank = () => ({ key: 'filter', items: [{ title: '', value: '' }] });
function initial(value: any) {
  try {
    const data = unpack(value);
    return {
      ...data,
      groups: data.groups.length ? data.groups : [blank()],
      error: '',
    };
  } catch (e) {
    return { ...unpack(null), error: String(e) };
  }
}
export function FilterEditor({
  binding,
  close,
  apply,
}: {
  binding: { value: any; nested: boolean; shadowed: boolean };
  close: () => void;
  apply: (v: any) => void;
}) {
  const [data, set] = useState(() => initial(binding.value));
  const [raw, mode] = useState(!!data.error),
    [error, fail] = useState(data.error);
  const [text, input] = useState(() =>
    typeof binding.value === 'string'
      ? binding.value
      : pretty(binding.value ?? {}),
  );
  const [active, focus] = useState(0);
  const { shape, groups } = data;
  const group = groups[active];
  const format = outputShape(shape, groups);
  function update(fn: (g: FilterGroup[]) => void) {
    const next = structuredClone(groups);
    fn(next);
    set({ ...data, groups: next });
    fail('');
  }
  function commit(switchMode: boolean) {
    try {
      if (raw) {
        const value = /^[\[{]/.test(text.trim()) ? JSON.parse(text) : text;
        const next = unpack(value);
        pack(next.shape, next.groups, value);
        if (!switchMode) return apply(value);
        set({ ...next, error: '' });
        focus(0);
      } else {
        if (
          switchMode &&
          groups.length === 1 &&
          group.items.length === 1 &&
          !group.items[0].title &&
          !group.items[0].value
        ) {
          input('');
          mode(true);
          fail('');
          return;
        }
        const value = pack(shape, groups, binding.value);
        if (!switchMode) return apply(value);
        input(typeof value === 'string' ? value : pretty(value));
      }
      fail('');
      mode(!raw);
    } catch (e) {
      fail(String(e));
    }
  }
  return (
    <Modal opened onClose={close} title="筛选条件 · requestFilters" size={680}>
      <Group justify="space-between">
        <Text size="xs" c="dimmed">
          写入位置　
          {binding.nested ? 'moreKeys.requestFilters' : 'requestFilters'}
        </Text>
        <Button size="xs" variant="light" onClick={() => commit(true)}>
          {raw ? '返回表格' : '编辑原文'}
        </Button>
      </Group>
      {binding.shadowed && (
        <Text c="orange" size="sm">
          两处均有配置，优先使用 moreKeys，保留外层值。
        </Text>
      )}
      {raw ? (
        <Textarea
          mt="sm"
          label="原始 JSON 或多行文本"
          value={text}
          onChange={(e) => input(e.currentTarget.value)}
          autosize
          minRows={6}
          maxRows={18}
        />
      ) : (
        <>
          <Group my="md" gap={6}>
            {groups.map((g, i) => (
              <Button
                size="xs"
                key={i}
                variant={i === active ? 'filled' : 'light'}
                onClick={() => focus(i)}
              >
                {g.key || '新分组'} · {g.items.length}
              </Button>
            ))}
            <Button
              size="xs"
              variant="default"
              leftSection={<IconPlus size={14} />}
              onClick={() => {
                update((a) => a.push({ ...blank(), key: '' }));
                focus(groups.length);
              }}
            >
              添加分组
            </Button>
          </Group>
          <Group align="end">
            <TextInput
              style={{ flex: 1 }}
              size="sm"
              label={
                <>
                  分组键
                  <FieldHint field="filterKey" section="filter" />
                </>
              }
              value={group.key}
              onChange={(e) =>
                update((a) => (a[active].key = e.currentTarget.value))
              }
            />
            <Button
              color="red"
              variant="subtle"
              size="xs"
              disabled={groups.length === 1}
              onClick={() => {
                update((a) => a.splice(active, 1));
                focus(Math.max(0, active - 1));
              }}
            >
              删除分组
            </Button>
          </Group>
          <Group my="xs" gap="xs">
            <Badge variant="light">{format}</Badge>
            {active === 0 && <code>%@filter</code>}
            <code>
              {/^[a-zA-Z_$][\w$]*$/.test(group.key)
                ? 'params.filters.' + group.key
                : 'params.filters[' + JSON.stringify(group.key) + ']'}
            </code>
          </Group>
          {shape !== format && (
            <Text size="xs" c="orange">
              当前改动将把{shape}转换为{format}，请核对请求脚本中的分组键。
            </Text>
          )}
          <div style={{ maxHeight: '38vh', overflowY: 'auto' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 30px',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <b>
                选项名称
                <FieldHint field="filterTitle" section="filter" />
              </b>
              <b>
                实际参数值
                <FieldHint field="filterValue" section="filter" />
              </b>
              <span />
              {group.items.flatMap((item, i) => [
                <TextInput
                  size="xs"
                  key={'t' + i}
                  aria-label={'选项名称 ' + (i + 1)}
                  value={item.title}
                  onChange={(e) =>
                    update(
                      (a) => (a[active].items[i].title = e.currentTarget.value),
                    )
                  }
                />,
                <TextInput
                  size="xs"
                  key={'v' + i}
                  readOnly={typeof item.value !== 'string'}
                  title={
                    typeof item.value === 'string'
                      ? '实际参数值'
                      : '非字符串参数请在原文中修改，避免改变类型'
                  }
                  aria-label={'实际参数值 ' + (i + 1)}
                  value={
                    typeof item.value === 'string'
                      ? item.value
                      : JSON.stringify(item.value)
                  }
                  onChange={(e) =>
                    update(
                      (a) => (a[active].items[i].value = e.currentTarget.value),
                    )
                  }
                />,
                <ActionIcon
                  color="red"
                  variant="subtle"
                  aria-label={'删除选项 ' + (i + 1)}
                  key={'d' + i}
                  onClick={() => update((a) => a[active].items.splice(i, 1))}
                >
                  <IconTrash size={15} />
                </ActionIcon>,
              ])}
            </div>
          </div>
          {group.items.some((i) => typeof i.value !== 'string') && (
            <Text size="xs" c="dimmed">
              非字符串参数请在原文中修改，避免改变类型。
            </Text>
          )}
          <Button
            mt="xs"
            size="xs"
            variant="subtle"
            leftSection={<IconPlus size={14} />}
            onClick={() =>
              update((a) => a[active].items.push({ title: '', value: '' }))
            }
          >
            添加选项
          </Button>
        </>
      )}
      {error && (
        <Text role="alert" size="sm" c="red">
          {error}
        </Text>
      )}
      <Group mt="md" justify="space-between">
        <Button
          variant="subtle"
          color="red"
          size="xs"
          onClick={() => {
            if (confirm('清空本组及其他所有筛选条件？')) apply([]);
          }}
        >
          清空筛选
        </Button>
        <Group>
          <Button variant="default" onClick={close}>
            取消
          </Button>
          <Button onClick={() => commit(false)}>应用</Button>
        </Group>
      </Group>
    </Modal>
  );
}
