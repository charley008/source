# Legado 书源知识库

供阅读书源编写、录制草稿和规则测试使用。整理自 [Legado 书源规则说明](Legado书源规则说明.md)（Celeter、喵公子）和用户提供的 `legado_knowledge_base.md`，并补入桌面调试器实际遇到的页面结构和兼容性案例。例子使用示例域名和示例选择器，须按采集的页面替换。

## 编写速查

| 阶段 | 入口与主要规则 | 先确认什么 |
| --- | --- | --- |
| 基本 | `bookSourceName`、`bookSourceUrl`、`bookSourceType` | 源名称、基本域名、类型，文本源使用 `0` |
| 搜索 | `searchUrl`、`ruleSearch` | 原始请求方法、表单与编码，返回列表或跳到详情 |
| 发现 | `exploreUrl`、`ruleExplore`、`enabledExplore` | 分类和榜单的实际列表页、字段和分页 |
| 详情 | `ruleBookInfo` | 书名、作者及目录是否与详情同页 |
| 目录 | `ruleToc` | 完整目录范围、首章、章节链接及目录分页 |
| 正文 | `ruleContent` | 正文所在节点、原始响应或渲染后的页面、同章分页 |

`bookSourceUrl` 通常用网站基本域名，例如 `https://books.example`。相对请求地址要核对基准 URL，页面里提取的相对链接要核对跳转后的实际页面地址。`bookUrlPattern` 用于识别书籍详情 URL，可按需填写。全源通用请求头写在 `header`，单次请求专用的请求头写在 URL 选项的 `headers`。配置登录时使用站点正常登录流程，书源及调试样本里避免携带个人 Cookie、令牌和密码。

录制草稿完成后，按搜索、详情、目录、正文顺序送到规则测试器验证，发现单独测试。样本缺失的阶段标为待验证，按实际结果手动补充。目标阅读客户端的兼容性以该客户端实测为准。

## 搜索

`searchUrl` 中的 `{{key}}` 是搜索词，`{{page}}` 通常从 1 开始。根据实际请求记录 URL、方法、请求体、`Content-Type` 和编码。用浏览器操作时，记录发起搜索的请求和跳转后的最终 URL。

```json
{
  "searchUrl": "/search?q={{key}}&page={{page}}"
}
```

下面是 GBK 表单 POST 示例。保留实际表单的字段，编码以抓到的请求为准。有固定字段时，按原请求保留其值及编码。

```json
{
  "searchUrl": "/modules/article/search.php,{\"method\":\"POST\",\"charset\":\"GBK\",\"headers\":{\"Content-Type\":\"application/x-www-form-urlencoded\"},\"body\":\"searchkey={{key}}\"}"
}
```

### 单本直跳详情，多本返回列表

同一个搜索接口可能在唯一匹配时返回 `302` 跳到详情，多本匹配时返回搜索列表。请求配置保留发起搜索的原始地址和方法，两种返回页面分别录制。在详情分支中，从单个元数据容器取书名及详情链接；在列表分支中，选中主列表的书目行，再从每行取字段。

```json
{
  "ruleSearch": {
    "bookList": "@css:head:has(meta[property='og:novel:book_name']):has(meta[property='og:url'])||@css:.search-results > li",
    "name": "@css:meta[property='og:novel:book_name']@content||@css:.book-title a@text",
    "bookUrl": "@css:meta[property='og:url']@content||@css:.book-title a@href"
  }
}
```

优先验证 `bookList`、`name`、`bookUrl`，再按样本补充 `author`、`kind`、`lastChapter`、`intro`、`coverUrl`、`wordCount`、`updateTime`。用单结果和多结果的关键词分别测试。只录到一种时，另一种留待验证。返回 HTTP 200 但未匹配到 `bookList` 时，先看响应实际是列表、详情、无结果提示还是错误页。

## 发现

`exploreUrl` 放入口，`ruleExplore` 负责从入口页面提取书目。手动补发现时可以录制一个分类页和一个排行页，再填写其余同结构入口。只有在地址或链接样本确认了分页时才使用 `{{page}}`。

```json
{
  "enabledExplore": true,
  "exploreUrl": "玄幻魔法::/category/1_{{page}}.html\n总点击榜::/rank?sort=allvisit&page={{page}}",
  "ruleExplore": {
    "bookList": "@css:.main-list:not(.recommendations) ul > li.book",
    "name": "@css:.book-title a@text",
    "bookUrl": "@css:.book-title a@href",
    "author": "@css:.author a@text",
    "kind": "@css:.kind a@text",
    "lastChapter": "@css:.latest a@text"
  }
}
```

- 在表单里每行一个 `名称::URL`，在 JSON 字符串里用 `\n` 换行。支持结构化入口时，也可用 `[{ "title": "总点击榜", "url": "/rank" }]`。跨客户端共享时，优先测试换行文本格式。
- 分类和排行结构相同就共用一套规则，先把侧栏推荐和广告排除在 `bookList` 外。比如主列表 30 条、调试却得到 60 条，先检查是否把右侧推荐也选进来了。
- 当两个页面只会命中其中一个列表时，可用 `||` 为 `bookList` 和字段配置备用分支。若同页两个分支都会命中，`||` 只取第一个有结果的分支，应改为精确定位目标列表。
- `kind`、`lastChapter` 等字段仅在页面提供时填。某些条目留空属于字段差异，先确认书名、详情链接和列表数量。

## 详情

`ruleBookInfo` 从书籍详情页面提取 `name`、`author`、`intro`、`coverUrl`、`kind`、`lastChapter`、`wordCount`、`updateTime` 和 `tocUrl`。遇到页面内嵌 JSON，可在确认目标客户端支持后使用 `init` 预处理。

- 同页有目录时，`tocUrl` 可留空，测试目录时使用详情页地址。单独的目录页则从真实目录链接提取 `tocUrl`。
- `#catalog` 一类片段只定位页面位置。如果点击入口前后地址只多了片段，而章节变多，检查点击后 DOM 是否发生变化，再确认目录规则可用的页面来源。
- 核对最终详情 URL、书名和作者。封面链接从实际 `src`、`data-src` 或元数据取值，字段随页面变化。

## 目录

`ruleToc.chapterList` 选中完整目录的章节项，`chapterName`、`chapterUrl` 从该项提取。按需要补 `isVolume`、`isVip`、`isPay`、`updateTime` 等字段。详情页上方的「最近更新」通常是完整目录的子集，先限定完整目录所在容器，再核对首章、章节顺序与重复 URL。只在完整目录本身确实倒序时使用反序规则。

```json
{
  "ruleToc": {
    "chapterList": "@css:#catalog li.chapter",
    "chapterName": "@css:a@text",
    "chapterUrl": "@css:a@href",
    "nextTocUrl": "@css:.catalog-pagination a[rel='next']@href"
  }
}
```

`nextTocUrl` 只指向目录续页。无目录分页就省略该字段，末页应得到空值。测试第一页和末页，核对续页链接是否回到当前页、首页或正文页。

## 正文

`ruleContent.content` 定位当前章正文容器，按样本选择 `@text` 或 `@html`。遇到连续滚动导致页面追加多章时，应限定当前章节容器。先去掉导航、推荐等非正文节点，再按需要用 `replaceRegex` 清理剩余文字。

```json
{
  "ruleContent": {
    "content": "@css:article.chapter-body@html"
  }
}
```

浏览器开发者工具的「元素」是渲染后的 DOM。规则测试器的「原始响应」则是请求返回的内容。若原始响应没有正文，而正常执行网页脚本后渲染页有正文，可在对应页面 URL 上验证 `,{"webView":true}`，并确保测试器实际用渲染页解析。示例地址为 `/chapter/1.html,{"webView":true}`。Mac、Windows 或手机端即使导入同一规则，也应按目标客户端分别核对其 WebView 行为。

若响应是登录提示、访问验证、限流或站点错误页，先记录 HTTP 状态、最终 URL 和返回页面类型；`200` 可以对应正常页面，也可能对应验证页。遇到 `429` 停止重试，待限制解除后再测试。不同网络协议可以作为诊断信息，判断正文失败仍应以相同章节的响应和解析结果为依据。

## 正文分页

`ruleContent.nextContentUrl` 仅用于**当前章节的下一页**。正文只有一页时省略该字段。网页上的「下一章」是章节导航，交给目录的章节链接处理。

```json
{
  "ruleContent": {
    "content": "@css:article.chapter-body@html",
    "nextContentUrl": "@css:.chapter-nav a.next-page@href"
  }
}
```

验证首屏、同章中间页和末页，确认末页只剩「下一章」时 `nextContentUrl` 为空。仅在样本确认地址带同章页码时使用相应地址模式。共享 CSS 类时，按实测区分按钮的属性、文字或链接。避免按编号递增生成章节地址，或选择导航条中最后一个链接。

## 规则语法

| 语法 | 示例 | 用途 |
| --- | --- | --- |
| CSS | `@css:.book-list > li` | 选择列表项，字段基于其中一个列表项执行 |
| Default | `class.item@tag.a.0@href` | 以 `@` 串联步骤，位置从 0 开始，`-1` 表示最后一项 |
| XPath | `@xpath:.//a/@href` | 对当前 HTML 或 XML 节点取链接 |
| JSONPath | `$.data.books[*]` | 从实际 JSON 响应选择数组元素 |
| 正则净化 | `@css:.author@text##^作者[：:]\s*` | 在提取后移除前缀，此处是规则原文 |

CSS 列表规则返回元素，字段再加提取方式。`@text` 取文本，`@ownText` 取节点自身文本，`@textNodes` 用于直接文本节点，`@html` 保留 HTML，`@href`、`@src`、`@content` 取对应属性。不同客户端对 CSS 伪类、模板及旧规则的支持程度可能不同，应分别验证。

- `||` 使用第一个有结果的分支，`&&` 合并各分支结果，`%%` 交错合并。列表和字段分别组合，空分支和多个结果都要实测。
- `规则##表达式##替换值` 用于提取后的文本替换。省略替换值可用于删除匹配内容。规则输入框接受原文，写进 JSON 字符串时反斜杠需转义，例如 `\s` 在 JSON 里写成 `\\s`。
- `{{key}}`、`{{page}}` 属于 URL 模板。字段里的 `{{@@规则}}` 是嵌套取值模板，和 CSS 选择器分开看。遇到 `Unmatched selector: {{` 先检查模板写法及目标客户端支持，再检查实际选择器。
- 复杂数据可以使用 `@put:`、`@get:{变量名}` 保存和读取阶段数据，或用 `<js>…</js>` 写脚本。脚本上下文中的 `result`、`baseUrl`、`book`、`chapter` 与桥接方法随阶段和客户端而异。优先用可验证的静态选择器，脚本应按目标客户端验证。

## 调试顺序

1. 看请求方法、URL、查询参数、请求体和编码。搜索跳转时同时检查原始请求和最终地址。
2. 看状态码和响应页类型。动态页面同时看原始响应与渲染后的页面。
3. 先测容器是否命中，再测必填字段及相对链接。列表结果至少核对首条和另一条。
4. 单独核对目录顺序、发现页的侧栏排除规则，以及正文和目录的分页终止点。
5. 把草稿送到规则测试器调整。需要请 AI 助手或 ChatGPT 协助时，提供失败阶段、已用规则及相关 HTML 结构，发送前移除账户与会话信息。

## 最小书源模板

```json
{
  "bookSourceName": "示例书源",
  "bookSourceUrl": "https://books.example",
  "bookSourceType": 0,
  "enabled": true,
  "searchUrl": "/search?q={{key}}",
  "ruleSearch": {
    "bookList": "@css:.search-results > li",
    "name": "@css:.book-title a@text",
    "bookUrl": "@css:.book-title a@href"
  },
  "ruleBookInfo": {
    "name": "@css:h1@text",
    "author": "@css:.book-author@text"
  },
  "ruleToc": {
    "chapterList": "@css:#catalog li.chapter",
    "chapterName": "@css:a@text",
    "chapterUrl": "@css:a@href"
  },
  "ruleContent": {
    "content": "@css:article.chapter-body@html"
  }
}
```
