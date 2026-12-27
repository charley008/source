import { Tooltip } from '@mantine/core';
import { IconHelpCircle } from '@tabler/icons-react';

const notes: Record<string, string> = {
  sourceName: '手机书源列表显示的站点名称。修改名称不会改变 JSON 外层别名。',
  sourceUrl:
    '站点首页，包含 http:// 或 https://。脚本通过 config.host 取用，动作自己的 host 可以覆盖它。',
  weight:
    '排序权重，值越大越靠前。按教程用字符串保存，例如 "9999"，避免手机端保存异常。',
  sourceType:
    '选择站点内容类型。文字小说用 text，漫画用 comic，音频用 audio，视频用 video。',
  enable: '是否启用书源。数字 1 表示启用，0 表示停用。不要填字符串或布尔值。',
  miniAppVersion: '书源声明的客户端版本，使用字符串，例如 "2.56.1"。',
  lastModifyTime: '书源最后修改时间，以秒级时间戳字符串表示。',
  loginUrl: '站点登录页面的地址。无需登录的站点可留空。',
  httpHeaders:
    '全局请求头可在各模块 JS 中通过 config.httpHeaders 读取。可填 JSON 对象，例如 {"Referer":"https://example.com/"}。动作内的同名请求头优先。',
  host: '仅覆盖当前动作的站点地址，留空继承基本页的 host。',
  parserID:
    '选择响应解析器。网页一般用 DOM 或 XPath，接口数据可用 JSON 或 JSONPath。WebView 用于需渲染的页面。',
  responseFormatType:
    '返回网页用 html，返回 JSON 数据用 json。与实际响应不一致时请先查看响应原文。',
  requestParamsEncode:
    '请求参数的字符编码。默认 UTF-8，老站中文搜索乱码时可试 GBK。',
  responseEncode:
    '将服务器返回的字节转换为文字。中文乱码时检查页面声明的字符集，例如 GBK。',
  requestFilters:
    '第 12 章 · 定义下拉筛选。单组选项如「玄幻 → 1」，用 %@filter 取值。多组用 params.filters.组名，键名须与脚本完全一致。',
  list: '匹配每一条记录的容器，例如 //ul/li。下面的子字段会在每条记录内解析。没有结果时先检查这一项。',
  bookName: '提取书名，例如 //h3/a/text()。书名用于识别搜索结果和详情。',
  author: '提取作者名。列表中应使用相对于单本书节点的规则。',
  cover: '封面图片地址。通常取 //img/@src，懒加载页面可检查 data-src。',
  desc: '提取书籍简介。可用 ||@js: 对结果做后处理。',
  cat: '书籍所属类别，例如玄幻、都市。与发现页的筛选参数分开。',
  category: '书籍分类名称。保留当前源使用的 category 字段名。',
  status: '连载或完结等状态文字。',
  wordCount: '字数或篇幅，例如 120 万字。',
  lastChapterTitle: '书籍最近更新的章节标题，用于查看更新情况。',
  detailUrl: '进入详情页的链接，例如 //a/@href。列表中每本书应对应自己的地址。',
  chapterListUrl: '目录页面地址。如果目录就在详情页，可直接沿用详情地址。',
  title: '章节标题，在每个章节节点内取值，例如 //a/text()。',
  url: '进入该章正文的地址，例如 //a/@href。请确认它随章节变化。',
  content:
    '提取当前章节正文，例如 //article/section/p。可在 moreKeys 中配置 removeHtmlKeys 去除标签。',
  nextPageUrl:
    '同一列表或同一章节的下一页地址。最后一页应返回空值，避免重复请求。正文不要填下一章链接。',
  moreKeys:
    '扩展设置，支持对象或 JSON 字符串。pageSize 是每页条数，maxPage 是页数上限，requestFilters 定义筛选，removeHtmlKeys 指定清理标签的字段。',
  pageSize: '每页预计返回的记录数。少于此数时可用于判断末页。',
  maxPage: '连续请求允许到达的最大页码。',
  removeHtmlKeys: '需要去除 HTML 标签的字段名数组，例如 ["content"]。',
  success: '客户端判断响应是否成功的规则。默认不启用，桌面调试器只保留配置。',
  JSParser:
    '旧版客户端的手动解析回调。桌面端只保留配置，普通字段可使用 ||@js: 后处理。',
  validConfig:
    '配置校验字段。空表示已写入空字符串，缺失时保存和导出会补齐，已有值保留。',
  shudanList: '书单分组规则，用来组织不同类型的书单。',
  shudanDetail: '单个书单内的书籍列表及字段规则。',
  searchShudan: '按关键词查询书单的规则。',
  bookComment: '书籍评论列表及其字段规则。',
  filterKey:
    '第 12 章 · 分组键由你命名，例如 _sort。请求脚本用 params.filters._sort 读取。改名时需同步修改脚本。',
  filterTitle: '下拉列表里显示的文字，例如「玄幻」。同一分组内名称不能重复。',
  filterValue:
    '发送给服务器的值，例如玄幻对应 1。首组可用 %@filter，多组按分组键取值。允许空值表示不限。',
};
const required: Record<string, string[]> = {
  basic: ['sourceName', 'sourceUrl', 'sourceType'],
  searchBook: ['requestInfo', 'list', 'bookName', 'detailUrl'],
  bookWorld: ['requestInfo', 'list', 'bookName', 'detailUrl'],
  bookDetail: ['bookName'],
  chapterList: ['list', 'title', 'url'],
  chapterContent: ['content'],
  filter: ['filterKey', 'filterTitle'],
};
export function FieldHint({
  field,
  section,
}: {
  field: string;
  section: string;
}) {
  const must = required[section]?.includes(field);
  let note = Object.hasOwn(notes, field)
    ? notes[field]
    : '当前源的扩展字段，具体用途由对应规则或脚本决定。编辑时请保留原有数据类型。';
  if (field === 'requestInfo')
    note =
      section === 'searchBook'
        ? '搜索请求可填 URL 模板，例如 /search?q=%@keyWord&page=%@pageIndex。复杂请求可用 @js: 返回请求对象。'
        : section === 'bookWorld'
          ? '分类地址，例如 /category/%@filter?page=%@pageIndex。多组条件用 params.filters.组名。'
          : '指定请求地址或 @js: 脚本。上一步已经提供链接时可留空。';
  if (section === 'basic' && field === 'desc')
    note = '给书源添加简短备注，最多 20 个字符。';
  if (section === 'category')
    note = '打开该分类或排行榜的配置，可继续进入子分类或设置请求与筛选条件。';
  if (field === 'jsParser') note = notes.JSParser;
  if (field === 'responseEncoding') note = notes.responseEncode;
  return (
    <Tooltip
      label={(must ? '必填 · ' : '') + note}
      position="right"
      multiline
      w={246}
      withArrow
      withinPortal
      events={{ hover: true, focus: true, touch: true }}
    >
      <span
        className="xs-help"
        data-required={!!must}
        aria-label={field + ' 说明'}
        tabIndex={0}
        title=""
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <IconHelpCircle size={14} />
      </span>
    </Tooltip>
  );
}
