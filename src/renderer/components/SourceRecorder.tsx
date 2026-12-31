import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import {
  captureStages,
  applyRecordedExplore,
  parseRecordingDraft,
  parseExploreEntries,
  recordingPrompt,
  selectRecordingKnowledge,
  recorderPageAddress,
  recorderSiteOrigin,
  type CapturedPage,
  type CapturedExplore,
  type ExploreEntry,
  type RecordingKnowledge,
  type CaptureStage,
} from '../../shared/sourceRecorder';
import { useBookSourceStore } from '../stores/bookSourceStore';
import { SourceFormat } from '../types';
import { canLeaveDraft } from './saveActiveSource';

async function invoke(
  name: string,
  value?: string | { address: string; keyword: string },
) {
  if (!window.electron) throw new Error('录制功能需要在桌面程序中使用');
  return window.electron.ipcRenderer.invoke('recorder:' + name, value);
}

const stages = Object.keys(captureStages) as CaptureStage[];

export function SourceRecorder({ showTester }: { showTester?: () => void }) {
  const activeSourceId = useBookSourceStore((state) => state.activeSourceId);
  const [opened, setOpened] = useState(false);
  const [siteBase, setSiteBase] = useState('');
  const [address, setAddress] = useState('');
  const [keyword, setKeyword] = useState('');
  const [pages, setPages] = useState<
    Partial<Record<CaptureStage, CapturedPage>>
  >({});
  const [exploreOpen, setExploreOpen] = useState(false);
  const [exploreInput, setExploreInput] = useState('');
  const [exploreAddress, setExploreAddress] = useState('');
  const [exploreTitle, setExploreTitle] = useState('');
  const [explore, setExplore] = useState<CapturedExplore[]>([]);
  const [notice, setNotice] = useState('');
  const [knowledge, setKnowledge] = useState<RecordingKnowledge>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const [draft, setDraft] = useState('');
  const sampleUrl =
    pages.search?.url ||
    Object.values(pages).find(Boolean)?.url ||
    explore[0]?.page.url;
  const hasDraftInput = Boolean(sampleUrl || siteBase.trim());
  const knowledgeExcerpt = selectRecordingKnowledge(
    knowledge,
    pages,
    explore.length > 0 || Boolean(exploreInput.trim()),
  );

  useEffect(
    () => () => {
      void invoke('close').catch(() => {});
    },
    [],
  );

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function resetRecording() {
    setPages({});
    setExplore([]);
    setExploreInput('');
    setExploreAddress('');
    setExploreTitle('');
    setDraft('');
    setPreview(false);
    setError('');
    setNotice('');
  }

  async function startSearch() {
    const searchAddress = recorderPageAddress(address, siteBase);
    if (!keyword.trim()) {
      await invoke('open', searchAddress);
      return;
    }
    setPages({});
    setDraft('');
    const page = (await invoke('start-search', {
      address: searchAddress,
      keyword: keyword.trim(),
    })) as CapturedPage | null;
    if (page) {
      setPages({ search: page });
      return;
    }
    setNotice(
      '未自动采集到搜索结果。请在浏览窗口完成搜索，再标记「搜索结果」。',
    );
  }

  async function captureExplore() {
    const title = exploreTitle.trim();
    if (!title || /::|&&|[\r\n]/.test(title))
      throw new Error('请输入有效的分类或榜单名称');
    const page = (await invoke('capture-explore')) as CapturedPage;
    const origin = pages.search
      ? new URL(pages.search.url).origin
      : siteBase.trim()
        ? recorderSiteOrigin(siteBase)
        : undefined;
    if (origin && new URL(page.url).origin !== origin)
      throw new Error('请采集当前书源网站的发现页');
    if (page.method !== 'GET')
      throw new Error(
        '当前页面无法确认为 GET 入口，请在草稿里手动填写发现规则',
      );
    setExplore((previous) => [
      ...previous.filter((item) => item.page.url !== page.url),
      { title, page },
    ]);
    setExploreTitle('');
    setDraft('');
  }

  function open() {
    setOpened(true);
    if (!knowledge) {
      void perform(async () => {
        setKnowledge(await invoke('knowledge'));
      });
    }
  }

  function close() {
    setOpened(false);
    void invoke('close').catch(() => {});
  }

  async function generate() {
    if (!hasDraftInput) return;
    const origin = siteBase.trim()
      ? recorderSiteOrigin(siteBase)
      : new URL(sampleUrl!).origin;
    if (explore.some((item) => new URL(item.page.url).origin !== origin))
      throw new Error(
        '发现页与当前基本域名或页面样本属于不同网站，请移除其他网站的样本',
      );
    const entries = parseExploreEntries(exploreInput, origin);
    setDraft('');
    let reply: string;
    if (sampleUrl) {
      const ai = window.aiApi;
      if (!ai) throw new Error('AI 服务不可用，请从桌面程序打开录制窗口');
      const result = await ai.chat(message);
      if (!result.success || !result.content)
        throw new Error(result.error || 'AI 未返回书源');
      reply = result.content;
    } else {
      reply = JSON.stringify({
        bookSourceName: new URL(origin).hostname,
        bookSourceUrl: origin,
        bookSourceType: 0,
        enabled: true,
        ruleBookInfo: {},
        ruleToc: {},
        ruleContent: {},
      });
    }
    setDraft(
      parseRecordingDraft(
        reply,
        origin,
        pages.search?.searchUrl,
        explore,
        entries,
        siteBase.trim() || undefined,
        !pages.search,
      ),
    );
  }

  async function sendToTester() {
    if (!hasDraftInput || !(await canLeaveDraft())) return;
    const origin = siteBase.trim() ? recorderSiteOrigin(siteBase) : sampleUrl!;
    const source = parseRecordingDraft(
      draft,
      origin,
      undefined,
      [],
      [],
      undefined,
      true,
    );
    const store = useBookSourceStore.getState();
    if (!store.importSources(source)) throw new Error('无法导入生成的阅读书源');
    store.setTestInput(keyword.trim());
    showTester?.();
    setDraft('');
    close();
  }

  async function applyExploreToCurrent() {
    const store = useBookSourceStore.getState();
    if (
      !store.activeSourceId ||
      store.getCurrentSourceFormat() !== SourceFormat.Legado
    )
      throw new Error('请先选择一份阅读书源');
    store.updateSourceCode(applyRecordedExplore(store.sourceCode, draft));
    close();
  }

  const message = recordingPrompt(
    pages,
    keyword.trim(),
    knowledgeExcerpt,
    explore,
  );
  let exploreEntries: ExploreEntry[] = [];
  if (hasDraftInput && exploreInput.trim()) {
    try {
      exploreEntries = parseExploreEntries(
        exploreInput,
        siteBase.trim() ? recorderSiteOrigin(siteBase) : sampleUrl!,
      );
    } catch {
      // Generation reports the invalid line after the user finishes editing.
    }
  }
  return (
    <>
      <Button variant="light" size="xs" onClick={open}>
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
              label="基本域名"
              placeholder="https://example.org"
              spellCheck={false}
              style={{ flex: 1 }}
              value={siteBase}
              disabled={busy}
              onChange={(event) => {
                setSiteBase(event.currentTarget.value);
                setDraft('');
              }}
            />
            <Button
              variant="default"
              disabled={busy || !siteBase.trim()}
              onClick={() =>
                void perform(async () => {
                  await invoke('open', recorderSiteOrigin(siteBase));
                })
              }
            >
              打开网站
            </Button>
            <Button variant="default" onClick={() => void invoke('focus')}>
              返回网页
            </Button>
            <Button variant="subtle" disabled={busy} onClick={resetRecording}>
              重新录制
            </Button>
          </Group>
          <Group align="end" wrap="nowrap">
            <TextInput
              label="搜索页地址"
              placeholder="搜索框所在页面，可填相对路径"
              spellCheck={false}
              style={{ flex: 1 }}
              value={address}
              disabled={busy}
              onChange={(event) => {
                setAddress(event.currentTarget.value);
                setDraft('');
              }}
            />
            <TextInput
              label="录制时使用的搜索词"
              style={{ flex: 1 }}
              spellCheck={false}
              value={keyword}
              disabled={busy}
              onChange={(event) => {
                setKeyword(event.currentTarget.value);
                setDraft('');
              }}
            />
            <Button
              disabled={busy || !address.trim()}
              onClick={() => void perform(startSearch)}
            >
              打开搜索
            </Button>
          </Group>
          <Text size="sm" c="dimmed">
            采集搜索后，在浏览窗口依次打开详情、目录和正文。每到一步，点窗口菜单的「标记当前页面」，再选择阶段。详情和目录在同一页时，可以分别标记。
          </Text>
          {notice && <Alert color="blue">{notice}</Alert>}
          {stages.map((stage) => (
            <Group key={stage} justify="space-between" wrap="nowrap">
              <Text size="sm" truncate title={pages[stage]?.url}>
                {captureStages[stage]} ·{' '}
                {pages[stage]?.method ? pages[stage]!.method + ' · ' : ''}
                {pages[stage]?.url || '待采集'}
              </Text>
              <Button
                size="compact-sm"
                variant="default"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    const page = (await invoke(
                      'capture',
                      stage === 'search' ? keyword.trim() : undefined,
                    )) as CapturedPage;
                    setPages((previous) => {
                      const next = { ...previous, [stage]: page };
                      for (const later of stages.slice(
                        stages.indexOf(stage) + 1,
                      )) {
                        delete next[later];
                      }
                      return next;
                    });
                    setDraft('');
                  })
                }
              >
                {pages[stage] ? '重新采集' : '采集'}
              </Button>
            </Group>
          ))}
          <Button
            variant="subtle"
            size="xs"
            onClick={() => setExploreOpen(!exploreOpen)}
            aria-expanded={exploreOpen}
            style={{ alignSelf: 'flex-start' }}
          >
            发现页（可选）
            {explore.length ? ' · 已采集 ' + explore.length + ' 页' : ''}
          </Button>
          {exploreOpen && (
            <Stack gap="xs">
              <Textarea
                label="手动录入发现入口"
                description="每行一个名称::URL。录入后可从下方选择代表页采集，布局相同的分类可共用一个样本。"
                placeholder={
                  '玄幻魔法::/fenlei/1_1.html\n总排行榜::/modules/article/toplist.php?sort=allvisit&page={{page}}'
                }
                autosize
                minRows={3}
                maxRows={8}
                spellCheck={false}
                disabled={busy}
                value={exploreInput}
                onChange={(event) => {
                  setExploreInput(event.currentTarget.value);
                  setDraft('');
                }}
              />
              {exploreEntries.length > 0 && (
                <Select
                  label="从录入的入口选择采集样本"
                  placeholder="选择一个分类页或榜单页"
                  data={exploreEntries.map(({ title, url }) => ({
                    label: title,
                    value: url,
                  }))}
                  disabled={busy}
                  onChange={(value) => {
                    const entry = exploreEntries.find(
                      (item) => item.url === value,
                    );
                    if (!entry) return;
                    setExploreTitle(entry.title);
                    setExploreAddress(entry.url.replaceAll('{{page}}', '1'));
                  }}
                />
              )}
              {exploreInput.trim() && !explore.length && (
                <Text size="sm" c="dimmed">
                  入口会写入草稿。采集至少一个页面样本后，AI
                  才会根据样本编写发现列表规则。
                </Text>
              )}
              <Group align="end" wrap="nowrap">
                <TextInput
                  label="发现页地址"
                  spellCheck={false}
                  style={{ flex: 1 }}
                  value={exploreAddress}
                  onChange={(event) =>
                    setExploreAddress(event.currentTarget.value)
                  }
                />
                <Button
                  variant="default"
                  disabled={busy || !exploreAddress.trim()}
                  onClick={() =>
                    void perform(async () => {
                      await invoke(
                        'open',
                        recorderPageAddress(
                          exploreAddress,
                          siteBase || pages.search?.url || '',
                        ),
                      );
                    })
                  }
                >
                  打开发现页
                </Button>
              </Group>
              <Group align="end" wrap="nowrap">
                <TextInput
                  label="分类或榜单名称"
                  style={{ flex: 1 }}
                  maxLength={60}
                  value={exploreTitle}
                  onChange={(event) =>
                    setExploreTitle(event.currentTarget.value)
                  }
                />
                <Button
                  variant="default"
                  disabled={busy || !exploreTitle.trim()}
                  onClick={() => void perform(captureExplore)}
                >
                  采集发现页
                </Button>
              </Group>
              {explore.map((item) => (
                <Group
                  key={item.page.url}
                  justify="space-between"
                  wrap="nowrap"
                >
                  <Text size="sm" truncate title={item.page.url}>
                    {item.title} · {item.page.url}
                  </Text>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    disabled={busy}
                    onClick={() => {
                      setExplore((previous) =>
                        previous.filter(
                          (entry) => entry.page.url !== item.page.url,
                        ),
                      );
                      setDraft('');
                    }}
                  >
                    移除
                  </Button>
                </Group>
              ))}
            </Stack>
          )}
          {knowledge && <Text size="sm">内置知识库 · {knowledge.name}</Text>}
          <Text size="sm" c="dimmed">
            {sampleUrl
              ? '生成时会把已采集的页面结构、搜索词和知识库摘录发给 AI，剩余规则可手动补充。'
              : '只填基本域名即可生成空白草稿。采集任意一页后，也可以让 AI 编写该阶段的规则。'}
          </Text>
          {error && <Alert color="red">{error}</Alert>}
          <Group justify="space-between">
            <Button variant="default" onClick={() => setPreview(!preview)}>
              {preview ? '收起预览' : '预览发送内容'}
            </Button>
            <Button
              loading={busy}
              disabled={!hasDraftInput}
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
              <Text size="sm" c="dimmed">
                录制生成的草稿可能需要手动调整。请送到规则测试器验证和修改，遇到问题可以问 AI 助手或 ChatGPT。
              </Text>
              <Group>
                {(explore.length > 0 || exploreInput.trim()) && (
                  <Button
                    disabled={busy || !activeSourceId}
                    onClick={() => void perform(applyExploreToCurrent)}
                  >
                    应用发现配置到当前书源
                  </Button>
                )}
                <Button
                  disabled={busy}
                  onClick={() => void perform(sendToTester)}
                >
                  送到规则测试器
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Modal>
    </>
  );
}
