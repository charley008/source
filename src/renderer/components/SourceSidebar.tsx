import folderIcon from '../../../assets/icons/folder-open-1.svg';
import saveIcon from '../../../assets/icons/save.svg';
import { canLeaveDraft, saveActiveSource } from './saveActiveSource';
import { sourcePath, sourceLocation } from '../stores/bookSourceStore';
import { withValidConfig } from '../../shared/xiangse';
import { useState, useMemo } from 'react';
import {
  Box,
  Group,
  Text,
  TextInput,
  Button,
  ActionIcon,
  Badge,
  Menu,
  Tooltip,
  useMantineColorScheme,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconSearch,
  IconPlus,
  IconDotsVertical,
  IconX,
  IconCopy,
  IconDownload,
  IconCircleCheck,
} from '@tabler/icons-react';
import { sourceId, useBookSourceStore } from '../stores/bookSourceStore';
import { detectSourceFormat, SourceFormat } from '../types';

import { Doc, Dict, pretty } from '../../shared/xiangse';
import { download, load, storage } from './sourceFiles';
type XSControls = {
  docs: Doc[];
  selected: string;
  name: string;
  data?: Dict;
  create: () => void;
  open: () => void;
  valid: boolean;
  modified: boolean;
  save: (asCopy?: boolean) => void;
  output: (ext: string, scope: string) => void;
  remove: (doc: Doc, k: string) => void;
  msg: (text: string) => void;
  leave: () => boolean;
  close: () => void;
  select: (id: string, verify: boolean) => void;
};
export function SourceSidebar({ xs }: { xs?: XSControls }) {
  const [library, setLibrary] = useState(() =>
    xs ? { docs: [] as Doc[], selected: '' } : load(),
  );
  const docs = xs?.docs ?? library.docs;
  const msg = (text: string) => {
    if (!text) return;
    if (xs) xs.msg(text);
    else notifications.show({ message: text });
  };
  function drop(doc: Doc, k: string) {
    if (xs) return xs.remove(doc, k);
    if (!confirm('确定关闭「' + k + '」？关闭后会移除本机副本，原文件不受影响。')) return;
    const copy = { ...doc, ids: { ...doc.ids }, data: { ...doc.data } };
    copy.files = { ...doc.files };
    delete copy.files[doc.ids[k]];
    delete copy.ids[k];
    delete copy.data[k];
    const list = docs
      .map((d) => (d === doc ? copy : d))
      .filter((d) => Object.keys(d.ids).length);
    const next = {
      docs: list,
      selected:
        library.selected === doc.ids[k]
          ? Object.values(list[0]?.ids || {})[0] || ''
          : library.selected,
    };
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      setLibrary(next);
    } catch (e) {
      msg(String(e));
    }
  }
  const {
    sources,
    activeSourceId,
    isModified,
    selectSource,
    createSource,
    importSources,
    clearAllSources,
    deleteSource,
    runTestWithParams,
  } = useBookSourceStore();

  const { colorScheme } = useMantineColorScheme();
  const [searchQuery, setSearchQuery] = useState('');

  // 过滤后的书源列表
  const filteredSources = useMemo(() => {
    if (!searchQuery.trim()) {
      return sources;
    }
    const query = searchQuery.trim().toLowerCase();
    return sources.filter(
      (s) =>
        (s.bookSourceName || '').toLowerCase().includes(query) ||
        (s.bookSourceUrl || '').toLowerCase().includes(query) ||
        sourceLocation(s)?.path.toLowerCase().includes(query),
    );
  }, [sources, searchQuery]);

  // 新建书源
  const handleCreate = async () => {
    if (xs) return xs.create();
    if (await canLeaveDraft()) createSource();
  };

  // 导入书源
  const handleImport = async () => {
    if (xs) return xs.open();
    if (!(await canLeaveDraft())) return;
    if (window.fileApi) {
      const r = await window.fileApi.openFile();
      if (!r.canceled && (!r.content || !importSources(r.content, r.filePath)))
        notifications.show({
          message: r.error || '未识别书源格式',
          color: 'red',
        });
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        const text = await file.text();
        const count = importSources(text);
        if (count > 0) {
          notifications.show({
            title: '导入成功',
            message: `成功导入 ${count} 个书源`,
            color: 'brand',
          });
        } else {
          notifications.show({
            title: '导入失败',
            message: '请检查文件格式',
            color: 'red',
          });
        }
      }
    };
    input.click();
  };

  const query = searchQuery.trim().toLowerCase();
  const rows = docs
    .flatMap((d) =>
      Object.entries(d.ids).map(([k, id]) => {
        const active = xs?.selected === id;
        const label = active && xs ? xs.name : k;
        const data = active ? xs?.data : d.data[k];
        return {
          key: id,
          label,
          url: String(data?.sourceUrl || ''),
          active,
          color: 'red',
          location: d.files?.[id],
          dirty: active && xs?.modified,
          status: d.files?.[id] === null ? '未保存' : '仅本机',
          format: '香色',
          enabled: !['false', '0'].includes(String(data?.enable)),
          payload: data ? { [label]: withValidConfig(data) } : null,
          select: (verify = false) => {
            if (xs) xs.select(id, verify);
            else
              window.dispatchEvent(
                new CustomEvent('open-xs', {
                  detail: { sidebarId: id, sidebarVerify: verify },
                }),
              );
          },
          remove: () => drop(d, k),
        };
      }),
    )
    .filter((r) =>
      (r.label + ' ' + r.url + ' ' + (r.location?.path || ''))
        .toLowerCase()
        .includes(query),
    );
  const entries = [
    ...rows,
    ...filteredSources.map((source) => {
      const url = source.bookSourceUrl;
      const id = sourceId(source);
      const location = sourceLocation(source);
      const f = detectSourceFormat(source),
        other = f === SourceFormat.Yiciyuan;
      return {
        key: 'legacy:' + id,
        location,
        dirty: activeSourceId === id && isModified,
        status: '未保存',
        url,
        label: source.bookSourceName || '未命名书源',
        active: !xs && activeSourceId === id,
        color: other ? 'grape' : f === SourceFormat.Legado ? 'blue' : 'brand',
        format: other ? '异次元' : f === SourceFormat.Legado ? '阅读' : '其他',
        enabled: other
          ? (source as any).enable
          : 'enabled' in source && source.enabled,
        payload: source,
        select: async (verify = false) => {
          if (xs && !xs.leave()) return;
          if (activeSourceId !== id) {
            if (!(await canLeaveDraft())) return;
            selectSource(id);
          }
          xs?.close();
          if (verify)
            void runTestWithParams(
              'search',
              useBookSourceStore.getState().searchKeyword.trim(),
            );
        },
        remove: async () => {
          if (!confirm('确定关闭「' + (source.bookSourceName || '未命名书源') + '」？原文件不受影响。')) return;
          if (activeSourceId === id && !(await canLeaveDraft())) return;
          deleteSource(id);
        },
      };
    }),
  ];
  return (
    <Box
      h="100%"
      style={(theme) => ({
        display: 'flex',
        flexDirection: 'column',
        borderRight: `1px solid ${colorScheme === 'dark' ? theme.colors.dark[4] : theme.colors.gray[3]}`,
        backgroundColor: 'var(--sidebar-surface)',
      })}
    >
      {/* 标题 */}
      <Group
        px="sm"
        py="xs"
        justify="space-between"
        style={(theme) => ({
          borderBottom: `1px solid ${colorScheme === 'dark' ? theme.colors.dark[4] : theme.colors.gray[3]}`,
        })}
      >
        <Text size="sm" fw={600}>
          书源管理
        </Text>
        <Badge size="sm" variant="light">
          {sources.length +
            docs.reduce((n, d) => n + Object.keys(d.ids).length, 0)}
        </Badge>
      </Group>

      {/* 搜索框 */}
      <Box
        p="sm"
        style={(theme) => ({
          borderBottom: `1px solid ${colorScheme === 'dark' ? theme.colors.dark[4] : theme.colors.gray[3]}`,
        })}
      >
        <TextInput
          placeholder="过滤书源名称或URL..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.currentTarget.value)}
          leftSection={<IconSearch size={16} />}
          size="xs"
        />
      </Box>

      {/* 书源列表 */}
      <Box style={{ flex: 1, minHeight: 0, overflowY: 'auto' }} p="xs">
        {entries.map((r) => (
          <div key={r.key} className="xs-source" aria-current={r.active}>
            <button
              title={[r.label + ' · ' + r.url, r.location?.path]
                .filter(Boolean)
                .join('\n')}
              onClick={() => r.select()}
            >
              <Badge size="xs" color={r.color} variant="light">
                {r.format}
              </Badge>
              <span className="xs-dot" data-off={!r.enabled} />
              <span className="xs-name">
                {r.dirty && <span title="未保存的修改">● </span>}
                {r.label}
                <small>
                  {r.location
                    ? r.location.path.split(/[\\/]/).slice(-2).join('/')
                    : r.status}
                  {r.location && 'index' in r.location && r.location.index > 0
                    ? ' · ' + (r.location.index + 1)
                    : ''}
                </small>
              </span>
            </button>
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <ActionIcon
                  variant="subtle"
                  size="sm"
                  aria-label={r.label + ' 书源操作'}
                >
                  <IconDotsVertical size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  disabled={!r.payload}
                  leftSection={<IconCopy size={14} />}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(pretty(r.payload))
                      .then(() => msg('已复制到剪贴板'))
                      .catch((e) => msg(String(e)))
                  }
                >
                  复制书源
                </Menu.Item>
                <Menu.Item
                  disabled={!r.payload}
                  leftSection={<IconDownload size={14} />}
                  onClick={() =>
                    download(
                      r.payload,
                      r.label.replace(/[\\/:*?"<>|]/g, '_') + '.json',
                    )
                      .then(msg)
                      .catch((e) => msg(String(e)))
                  }
                >
                  导出书源
                </Menu.Item>
                <Menu.Item
                  disabled={!r.payload}
                  leftSection={<IconCircleCheck size={14} />}
                  onClick={() => r.select(true)}
                >
                  在线验证
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item
                  leftSection={<IconX size={14} />}
                  onClick={r.remove}
                >
                  关闭
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </div>
        ))}
        {!entries.length && (
          <Box py="xl" ta="center">
            <Text size="sm" c="dimmed" mb="md">
              {query ? '没有匹配的书源' : '暂无书源'}
            </Text>
            <Button color="green.9" size="xs" onClick={handleCreate}>
              创建书源
            </Button>
          </Box>
        )}
      </Box>

      <Group
        gap={4}
        wrap="nowrap"
        p="xs"
        justify="space-between"
        style={(theme) => ({
          borderTop: `1px solid ${colorScheme === 'dark' ? theme.colors.dark[4] : theme.colors.gray[3]}`,
        })}
      >
        <Group gap={10} wrap="nowrap">
          <Tooltip label="新建书源">
            <ActionIcon
              aria-label="新建书源"
              variant="subtle"
              onClick={handleCreate}
            >
              <IconPlus size={18} />
            </ActionIcon>
          </Tooltip>
          <Tooltip
            label={xs ? '打开 JSON / XBS (Ctrl+O)' : '打开书源 (Ctrl+O)'}
          >
            <ActionIcon
              data-open-source=""
              aria-label={xs ? '打开 JSON / XBS (Ctrl+O)' : '打开书源 (Ctrl+O)'}
              variant="subtle"
              onClick={handleImport}
            >
              <img src={folderIcon} alt="" width={24} height={24} draggable={false} />
            </ActionIcon>
          </Tooltip>
          <Tooltip
            label={
              xs
                ? '保存文件 (Ctrl+S)'
                : '保存 (Ctrl+S) · ' +
                  (sourcePath(activeSourceId) || '选择保存位置')
            }
          >
            <ActionIcon
              variant="subtle"
              aria-label="保存"
              data-tour="save-btn"
              disabled={xs ? !xs.valid : !activeSourceId}
              onClick={() => (xs ? xs.save() : void saveActiveSource())}
            >
              <img
                src={saveIcon}
                alt=""
                width={24}
                height={24}
                draggable={false}
                style={{ opacity: (xs ? !xs.valid : !activeSourceId) ? 0.4 : 1 }}
              />
            </ActionIcon>
          </Tooltip>
        </Group>
        <Menu position="top-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" aria-label="更多文件操作">
              <IconDotsVertical size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {xs ? (
              ['当前源', '整包'].map((scope) => (
                <div key={scope}>
                  <Menu.Label>{scope}</Menu.Label>
                  {['json', 'xbs'].map((ext) => (
                    <Menu.Item
                      key={ext}
                      disabled={!xs.valid}
                      onClick={() =>
                        scope === '当前源' && ext === 'json'
                          ? xs.save(true)
                          : xs.output(ext, scope)
                      }
                    >
                      导出 {ext.toUpperCase()}
                      {scope === '当前源' && ext === 'json'
                        ? '　Ctrl+Shift+S'
                        : ''}
                    </Menu.Item>
                  ))}
                </div>
              ))
            ) : (
              <>
                <Menu.Item
                  disabled={!activeSourceId}
                  onClick={() => void saveActiveSource(true)}
                >
                  另存为…　Ctrl+Shift+S
                </Menu.Item>
                <Menu.Item
                  onClick={async () => {
                    if (await canLeaveDraft())
                      createSource(SourceFormat.Yiciyuan);
                  }}
                >
                  新建异次元图源
                </Menu.Item>
                <Menu.Item
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent('open-xs', { detail: { create: true } }),
                    )
                  }
                >
                  新建香色书源
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item
                  color="red"
                  onClick={async () => {
                    if (
                      (await canLeaveDraft()) &&
                      confirm('清空阅读书源列表？磁盘文件将保留。')
                    )
                      clearAllSources();
                  }}
                >
                  清空列表
                </Menu.Item>
              </>
            )}
          </Menu.Dropdown>
        </Menu>
      </Group>
    </Box>
  );
}
