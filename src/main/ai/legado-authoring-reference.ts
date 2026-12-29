/**
 * Legado reference for generation. Summarized from the supplied knowledge base
 * and checked against the rule fields the debugger consumes.
 */
export const legadoAuthoringReference = `# 阅读（Legado）规则速查

- 搜索使用 searchUrl，关键词用 {{key}}，页码用 {{page}}。ruleSearch.bookList 先选中单条结果的容器；name、author、coverUrl、bookUrl 再从该容器提取。比较至少两条样本，避免只匹配第一条结果。
- ruleBookInfo 处理书名、作者、简介、封面与 tocUrl。详情和目录共用页面时，可留空 tocUrl。来自对象或页面的链接要检查相对路径能否基于对应页面 URL 解析。
- ruleToc.chapterList 选中每个章节容器，chapterName 和 chapterUrl 从容器内提取。仅当有目录分页证据时填写 nextTocUrl，排除当前页和首页链接。
- ruleContent.content 定位文章容器，排除导航、推荐和广告区域。nextContentUrl 只指向同一章节的下一页，不可匹配下一章。只有在样本表明需要清理时才填 replaceRegex。
- CSS 使用 @css: 选择元素，再以 @text、@ownText 或 @href 等提取文本或属性；列表规则本身保留匹配元素。XPath 和 JSONPath 分别用于 XML/HTML 路径和实际返回的 JSON。避免在字段里混用两种规则语法。
- 校验顺序是搜索、详情、目录、正文。分别检查选中数量、关键字段、URL 和分页终止条件。区分请求失败、页面返回异常和选择器未命中。样本缺失时说明缺哪一步；未运行的阶段标为待验证。只有目标阅读客户端实测才能确认客户端兼容性。`;
