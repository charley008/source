import type { RecordingKnowledge } from '../../shared/sourceRecorder';

export const recordingKnowledgeName = 'Legado书源知识库.md';

export function buildRecordingKnowledge(markdown: string): RecordingKnowledge {
  const sections = new Map(
    markdown
      .replace(/\r\n/g, '\n')
      .split(/(?=^## )/m)
      .filter((part) => part.startsWith('## '))
      .map((part) => [part.split('\n', 1)[0].slice(3), part.trim()]),
  );
  const section = (title: string) => sections.get(title) || '';

  return {
    name: recordingKnowledgeName,
    excerpt: [section('编写速查'), section('规则语法')].filter(Boolean).join('\n\n'),
    stages: {
      search: section('搜索'),
      explore: section('发现'),
      detail: section('详情'),
      toc: section('目录'),
      content: section('正文'),
      next: section('正文分页'),
    },
  };
}
