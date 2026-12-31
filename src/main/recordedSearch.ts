import * as iconv from 'iconv-lite';

function decodeForm(value: string, charset: string) {
  const bytes = value
    .replace(/\+/g, ' ')
    .replace(/%([0-9a-f]{2})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
  return iconv.decode(Buffer.from(bytes, 'latin1'), charset);
}

export function recordedFormSearch(
  url: string,
  body: string,
  contentType: string,
  keyword: string,
) {
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(contentType))
    throw new Error('搜索使用 POST，但目前只能自动生成 URL 编码表单');
  if (!keyword) throw new Error('请先填写实际搜索词，再采集搜索阶段');
  const endpoint = new URL(url);
  if (endpoint.search || endpoint.username || endpoint.password)
    throw new Error('POST 搜索地址包含未确认的参数，请手动填写搜索请求');
  endpoint.hash = '';
  const fields = body
    .split('&')
    .map((part) => /^(\w+)=([A-Za-z0-9%+._~*-]*)$/.exec(part));
  if (fields.some((field) => !field || /%(?![0-9a-f]{2})/i.test(field[2])))
    throw new Error('无法识别 POST 表单，请手动填写搜索请求');
  const parsed = fields as RegExpExecArray[];
  const searchKeys = /^(q|key|keyword|search|searchkey|wd|query|searchword)$/i;
  const candidates = ['UTF-8', 'GBK'];
  const charset = candidates.find((encoding) =>
    parsed.some(
      ([, key, value]) =>
        searchKeys.test(key) && decodeForm(value, encoding) === keyword,
    ),
  );
  if (!charset) throw new Error('POST 请求体中没有找到录制时填写的搜索词');
  const template = parsed
    .map(([, key, value]) => {
      const decoded = decodeForm(value, charset);
      if (searchKeys.test(key) && decoded === keyword) return key + '={{key}}';
      const safeSubmit =
        /^(submit|action)$/i.test(key) &&
        /^(搜索|搜尋|查找|search|submit)$/i.test(decoded);
      const safeSetting =
        /^(searchtype|type|page|sort|order)$/i.test(key) &&
        /^(\d{1,6}|all|articlename|title|author|name)$/i.test(decoded);
      if (safeSubmit || safeSetting) return key + '=' + value;
      throw new Error('POST 表单中有未确认的附加字段，请手动填写搜索请求');
    })
    .join('&');
  return (
    endpoint.href +
    ',' +
    JSON.stringify({
      method: 'POST',
      charset,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: template,
    })
  );
}
