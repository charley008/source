import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import {
  captureStages,
  parseRecordingDraft,
  recordingPrompt,
  type CapturedPage,
  type CaptureStage,
} from '../../shared/sourceRecorder';
import { useBookSourceStore } from '../stores/bookSourceStore';
import { canLeaveDraft } from './saveActiveSource';

async function invoke(name: string, value?: string) {
  if (!window.electron) throw new Error('录制功能需要在桌面程序中使用');
  return window.electron.ipcRenderer.invoke('recorder:' + name, value);
}

const stages = Object.keys(captureStages) as CaptureStage[];

export function SourceRecorder({ showTester }: { showTester?: () => void }) {
  const [opened, setOpened] = useState(false);
  const [address, setAddress] = useState('');
  const [keyword, setKeyword] = useState('');
  const [pages, setPages] = useState<
    Partial<Record<CaptureStage, CapturedPage>>
  >({});
  const [knowledge, setKnowledge] = useState<{
    name: string;
    excerpt: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(
    () => () => {
      void invoke('close').catch(() => {});
    },
    [],
  );

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setOpened(false);
    void invoke('close').catch(() => {});
  }

  async function generate() {
    if (!pages.search || !knowledge) return;
    const ai = window.aiApi;
    if (!ai) throw new Error('AI 服务不可用，请从桌面程序打开录制窗口');
    setDraft('');
    const result = await ai.chat(
      recordingPrompt(pages, keyword.trim(), knowledge.excerpt),
    );
    if (!result.success || !result.content)
      throw new Error(result.error || 'AI 未返回书源');
    setDraft(parseRecordingDraft(result.content, pages.search.url));
  }

  async function sendToTester() {
    if (!pages.search || !(await canLeaveDraft())) return;
    const source = parseRecordingDraft(draft, pages.search.url);
    const store = useBookSourceStore.getState();
    if (!store.importSources(source)) throw new Error('无法导入生成的阅读书源');
    store.setTestInput(keyword.trim());
    showTester?.();
    setDraft('');
    close();
  }

  const message = recordingPrompt(
    pages,
    keyword.trim(),
    knowledge?.excerpt || '',
  );
  return (
    <>
      <Button variant="light" size="xs" onClick={() => setOpened(true)}>
        录制书源
      </Button>
      <Modal
        opened={opened}
        onClose={busy ? () => {} : close}
        title="录制书源 · 阅读"
        size="xl"
      >
        <Stack gap="sm">
          <Group align="end" wrap="nowrap">
            <TextInput
              label="网站地址"
              placeholder="https://example.org"
              style={{ flex: 1 }}
              value={address}
              onChange={(event) => setAddress(event.currentTarget.value)}
            />
            <Button
              disabled={busy || !address.trim()}
              onClick={() =>
                void perform(async () => {
                  await invoke('open', address.trim());
                })
              }
            >
              打开网页
            </Button>
            <Button variant="default" onClick={() => void invoke('focus')}>
              返回网页
            </Button>
          </Group>
          <Text size="sm" c="dimmed">
            在浏览窗口手动操作。到达一个步骤后，点窗口菜单里的「标记当前页面」回到这里，再选择对应阶段。详情和目录在同一页时，可以分别标记。
          </Text>
          <TextInput
            label="录制时使用的搜索词"
            value={keyword}
            onChange={(event) => setKeyword(event.currentTarget.value)}
          />
          {stages.map((stage) => (
            <Group key={stage} justify="space-between" wrap="nowrap">
              <Text size="sm" truncate title={pages[stage]?.url}>
                {captureStages[stage]} · {pages[stage]?.url || '待采集'}
              </Text>
              <Button
                size="compact-sm"
                variant="default"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    const page = (await invoke('capture')) as CapturedPage;
                    setPages((previous) => ({ ...previous, [stage]: page }));
                    setDraft('');
                  })
                }
              >
                {pages[stage] ? '重新采集' : '采集'}
              </Button>
            </Group>
          ))}
          <Group>
            <Button
              size="xs"
              variant="default"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  const selected = await invoke('knowledge');
                  if (selected) {
                    setKnowledge(selected);
                    setDraft('');
                  }
                })
              }
            >
              选择 Markdown 知识库
            </Button>
            <Text size="sm">{knowledge?.name || '尚未选择'}</Text>
          </Group>
          <Text size="sm" c="dimmed">
            生成时，搜索词、页面结构与知识库摘录会发送给当前配置的
            AI。请先预览采集内容。
          </Text>
          {error && <Alert color="red">{error}</Alert>}
          <Group justify="space-between">
            <Button variant="default" onClick={() => setPreview(!preview)}>
              {preview ? '收起预览' : '预览发送内容'}
            </Button>
            <Button
              loading={busy}
              disabled={!pages.search || !keyword.trim() || !knowledge}
              onClick={() => void perform(generate)}
            >
              生成书源草稿
            </Button>
          </Group>
          {preview && (
            <Textarea
              label="发送给 AI 的资料"
              readOnly
              autosize
              minRows={5}
              maxRows={12}
              value={JSON.stringify(JSON.parse(message[1].content), null, 2)}
            />
          )}
          {draft && (
            <>
              <Textarea
                label="阅读书源 JSON 草稿"
                value={draft}
                autosize
                minRows={6}
                maxRows={14}
                onChange={(event) => setDraft(event.currentTarget.value)}
              />
              <Button
                disabled={busy}
                onClick={() => void perform(sendToTester)}
              >
                送到规则测试器
              </Button>
            </>
          )}
        </Stack>
      </Modal>
    </>
  );
}
