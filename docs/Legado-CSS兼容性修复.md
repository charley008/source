# Legado CSS 与章节链接兼容性修复

原始书源《爱下电子书8》可以保留 `@css:`。以用户提供的《玄鉴仙族》搜索响应为样本，修复后的桌面解析器能从原规则取到 1 本书，作者为季越人，详情地址为 `https://ixdzs8.com/read/508570/`。

## 问题与变更

| 场景 | 原因 | 修复后的行为 |
| --- | --- | --- |
| 搜索和发现列表显示 0 条 | `parseList` 把前缀按链式规则拆开，选择器中残留 `css:` | 识别大小写不同的前缀，将其后的完整选择器交给 Cheerio |
| 字段为空或返回整块文本 | `parseCss` 未识别前缀，且未命中时会回退到根节点 | 显式 CSS 只拆出末尾的取值方式，未命中时保留空结果，允许 `||` 继续匹配 |
| 章节链接丢失 WebView 配置 | 相对地址提前变成绝对地址，导致以 `^/read/` 开始匹配的正则失效 | 对原始 href、src 做替换，再补全地址。保留逗号后的 JSON 请求配置 |

修改位于 `src/main/debug/rule-parser.ts`。普通链式规则继续使用原有选择器逻辑。URL 顺序调整也适用于无前缀的 href、src。如果旧规则依赖调试器预先补全的域名，请用原始 HTML 属性复查正则。

## 如何复测

在已安装项目依赖的仓库根目录运行以下命令。测试使用 Node.js 内置测试框架，独立于需要 Electron 构建产物的 Jest 配置。

```powershell
node --test -r ts-node/register/transpile-only test/legado-css.test.ts
```

8 项回归测试在修复前通过 2 项，修复后全部通过。双结果样本包含两本书和一个无关列表项，可发现误选和只取第一本的问题。以下两条规则都应返回两本书。

```text
@css:ul.u-list li.burl
@css:ul.u-list > li[data-url]
```

`class.u-list.0@tag.li.0` 只取第一个 li，不能用于验证完整列表。

## App 对照验收

1. 在修复后构建的桌面端和目标版本的 Android 阅读中使用同一份原始 JSON，记录版本号。搜索“玄鉴仙族”，对比响应、书名、作者和详情 URL。若响应不同，先检查请求头、Cookie 和页面版本。
2. 用能返回多本书的关键词，对比数量、顺序和末项。检查不存在的字段是否误取整段文字。
3. 打开详情页，检查目录请求是否为 POST，正文参数是否包含正确的 bid。若目录原始链接为 `/read/508570/p1.html`，预期规则结果如下。

```text
https://ixdzs8.com/read/508570/p1.html,{"webView":true,"webViewDelayTime":3000}
```

4. 在两端打开同一章节，对比首尾段和段落顺序。生成了 WebView 参数仍需验证实际渲染。

本次已用原始搜索 HTML 分别验证搜索和发现规则的 8 个字段，章节使用模拟 HTML。未实测发现页网络响应、Electron 界面、Android 真机或 WebView。Cheerio 和 Jsoup 的选择器支持范围仍可能不同。

## 对照源码

- [AnalyzeByJSoup.kt 的字段取值](https://github.com/LegadoTeam/legado/blob/353038d54e62e372b80526ef3c6693fee95ae6fc/app/src/main/java/io/legado/app/model/analyzeRule/AnalyzeByJSoup.kt#L90-L96) 和 [列表选择](https://github.com/LegadoTeam/legado/blob/353038d54e62e372b80526ef3c6693fee95ae6fc/app/src/main/java/io/legado/app/model/analyzeRule/AnalyzeByJSoup.kt#L138-L144)
- [AnalyzeRule.kt 的替换与地址补全顺序](https://github.com/LegadoTeam/legado/blob/353038d54e62e372b80526ef3c6693fee95ae6fc/app/src/main/java/io/legado/app/model/analyzeRule/AnalyzeRule.kt#L348-L379)
