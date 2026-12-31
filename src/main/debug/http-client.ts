import { rememberCookies } from './source-cookies';
import type { CookieJar } from 'tough-cookie';
import { accessIssue } from '../../shared/accessIssue';
import { resolveRoute } from './source-proxy';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { lookup } from 'node:dns';
import {withPeer} from './http-peer';
import {begin, fields} from './traffic';
/**
 * HTTP 请求客户端
 * 用于书源调试的网络请求
 */
import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import * as iconv from 'iconv-lite';

export interface RequestOptions {
  jar?: CookieJar;
  onCookie?: (url:string,line:string)=>void;
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: string | Record<string, any>;
  charset?: string;
  timeout?: number;
  followRedirects?: boolean;
  // 代理设置: http://host:port, socks5://host:port, socks5://host:port@user@pass
  proxy?: string;
}

export interface RequestResult {
  networkBody?: string;
  success: boolean;
  statusCode?: number;
  headers?: Record<string, string>;
  body?: string;
  error?: string;
  responseTime: number;
  finalUrl?: string;
  redirectCodes?: number[];
  finalMethod?: string;
}

// 默认请求头
const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  'Accept-Encoding': 'gzip, deflate',
  Connection: 'keep-alive',
};

// 创建 axios 实例
const createClient = (timeout: number = 30000): AxiosInstance => {
  return axios.create({
    timeout,
    maxRedirects: 5,
    validateStatus: () => true, // 不抛出 HTTP 错误
    responseType: 'arraybuffer', // 获取原始数据以便处理编码
    decompress: true, // 自动解压 gzip/deflate
    headers: DEFAULT_HEADERS,
  });
};

/**
 * 检测响应编码
 */
function detectCharset(headers: Record<string, any>, body: Buffer): string {
  // 从 Content-Type 头获取
  const contentType = headers['content-type'] || '';
  const charsetMatch = contentType.match(/charset=([^;]+)/i);
  if (charsetMatch) {
    return charsetMatch[1].trim().toLowerCase();
  }

  // 从 HTML meta 标签获取
  const bodyStr = body.toString('utf8').substring(0, 2000);
  const metaMatch = bodyStr.match(/<meta[^>]+charset=["']?([^"'\s>]+)/i);
  if (metaMatch) {
    return metaMatch[1].toLowerCase();
  }

  // 默认 UTF-8
  return 'utf-8';
}

/**
 * 解码响应体
 */
function decodeBody(body: Buffer, charset: string): string {
  try {
    // 标准化编码名称
    const normalizedCharset = charset.replace(/^gb2312$/i, 'gbk');

    if (iconv.encodingExists(normalizedCharset)) {
      return iconv.decode(body, normalizedCharset);
    }
    return body.toString('utf8');
  } catch {
    return body.toString('utf8');
  }
}

/**
 * 需要过滤的无效请求头（HTTP/2 伪头部等）
 */
const INVALID_HEADERS = [
  ':authority',
  ':method',
  ':path',
  ':scheme',
  ':status',
  'host', // 由 axios 自动处理
];

/**
 * 清理请求头键名（移除多余的引号等）
 */
function cleanHeaderKey(key: string): string {
  // 移除首尾的引号
  return key.replace(/^["']+|["']+$/g, '').trim();
}

/**
 * 验证 HTTP 头部名称是否有效
 * HTTP token 只能包含: ! # $ % & ' * + - . ^ _ ` | ~ 和字母数字
 */
function isValidHeaderName(name: string): boolean {
  // HTTP token 正则
  return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
}

/**
 * 过滤无效的请求头
 */
function filterHeaders(headers: Record<string, string>): Record<string, string> {
  const filtered: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    // 清理键名
    const cleanKey = cleanHeaderKey(key);
    if (!cleanKey) continue;
    
    // 过滤掉无效的头部名称
    const lowerKey = cleanKey.toLowerCase();
    // 跳过: HTTP/2 伪头部、@js 等规则标记、空值
    if (
      !INVALID_HEADERS.includes(lowerKey) && 
      !cleanKey.startsWith(':') &&
      !cleanKey.startsWith('@') &&  // 过滤 @js 等规则
      !cleanKey.startsWith('<') &&  // 过滤 <js> 等规则
      isValidHeaderName(cleanKey)   // 验证是否为有效的 HTTP token
    ) {
      // 清理值中的引号和换行
      let cleanValue = typeof value === 'string' 
        ? value.replace(/^["']+|["']+$/g, '').trim()
        : String(value);
      // 移除值中的换行符（HTTP 头部值不能包含换行）
      cleanValue = cleanValue.replace(/[\r\n]+/g, ' ');
      if (cleanValue) {
        filtered[cleanKey] = cleanValue;
      }
    }
  }
  return filtered;
}

/**
 * 解析请求头字符串
 */
export function parseHeaders(headerStr: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!headerStr) return headers;

  try {
    // 尝试解析 JSON 格式
    const parsed = JSON.parse(headerStr);
    if (typeof parsed === 'object') {
      // 过滤无效头部
      return filterHeaders(parsed);
    }
  } catch {
    // 尝试解析 key: value 格式
    const lines = headerStr.split('\n');
    for (const line of lines) {
      const [key, ...valueParts] = line.split(':');
      if (key && valueParts.length > 0) {
        const trimmedKey = key.trim();
        // 跳过无效头部
        if (!trimmedKey.startsWith(':') && !INVALID_HEADERS.includes(trimmedKey.toLowerCase())) {
          headers[trimmedKey] = valueParts.join(':').trim();
        }
      }
    }
  }

  return headers;
}

/**
 * 执行 HTTP 请求
 */
export async function httpRequest(
  options: RequestOptions
): Promise<RequestResult> {
  const startTime = Date.now();
  let flow: ReturnType<typeof begin> | undefined;

  try {
    const client = createClient(options.timeout || 30000);

    // 过滤无效的请求头
    const filteredHeaders = options.headers ? filterHeaders(options.headers) : {};

    let currentUrl = options.url;
    const { jar } = options;
    let explicitCookie = Object.keys(filteredHeaders).find(k => k.toLowerCase() === 'cookie');
    if (jar && !explicitCookie) {
      const cookie = jar.getCookieStringSync(currentUrl);
      if (cookie) filteredHeaders.Cookie = cookie;
    }

    // 构建请求配置
    const redirectCodes: number[] = [];
    const config: AxiosRequestConfig = {
      beforeRedirect: (next, response) => {
        redirectCodes.push(response.statusCode);
        rememberCookies(jar, currentUrl, response.headers['set-cookie']);
        for (const line of response.headers['set-cookie'] || []) options.onCookie?.(currentUrl, line);
        const sameOrigin = new URL(currentUrl).origin === new URL(next.href).origin;
        currentUrl = next.href;
        if (!sameOrigin) explicitCookie = undefined;
        if (!sameOrigin || (jar && !explicitCookie)) {
          for (const name of Object.keys(next.headers)) {
            if (name.toLowerCase() === 'cookie') delete next.headers[name];
          }
          const cookie = jar?.getCookieStringSync(currentUrl);
          if (cookie) next.headers.Cookie = cookie;
        }
        flow?.finish({status: response.statusCode, response: fields(response.headers), note: '重定向'});
        flow = begin('阅读', 'HTTP', next.method, next.href, next.headers, next.method === config.method ? config.data : undefined);
        flow.update({ proxy: proxy || '直连' });
      },
      url: options.url,
      method: options.method || 'GET',
      headers: {
        ...DEFAULT_HEADERS,
        ...filteredHeaders,
      },
    };

    const proxy = await resolveRoute(options.url);
    config.proxy = false;
    if (proxy.startsWith('socks4:') || proxy.startsWith('socks5:')) {
      config.httpAgent = config.httpsAgent = new SocksProxyAgent(proxy.replace(/^socks5:/, 'socks5h:'));
      if (proxy.startsWith('socks4:')) {
        config.lookup = (hostname, _options, callback) =>
          lookup(hostname, { family: 4 }, callback);
      }
    } else if (proxy) {
      config.httpAgent = new HttpProxyAgent(proxy);
      config.httpsAgent = new HttpsProxyAgent(proxy);
    }

    // 处理请求体
    if (options.body) {
      if (typeof options.body === 'string') {
        config.data = options.body;
      } else {
        config.data = new URLSearchParams(
          options.body as Record<string, string>
        ).toString();
        config.headers!['Content-Type'] = 'application/x-www-form-urlencoded';
      }
    }

    // 发送请求
    flow = begin('阅读', 'HTTP', config.method!, options.url, config.headers, config.data);
    flow.update({ proxy: proxy || '直连' });
    const response: AxiosResponse<Buffer> = await withPeer(() => flow?.update, () => client.request<Buffer>(config));

    rememberCookies(jar, currentUrl, response.headers['set-cookie']);
    for(const line of response.headers['set-cookie'] || []) options.onCookie?.(currentUrl,line);
    const responseTime = Date.now() - startTime;

    // 检测编码并解码
    const charset =
      options.charset || detectCharset(response.headers, response.data);
    const body = decodeBody(response.data, charset);

    // 转换响应头
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(response.headers)) {
      if (typeof value === 'string') {
        headers[key] = value;
      } else if (Array.isArray(value)) {
        headers[key] = value.join(', ');
      }
    }

    const req = response.request;
    flow.finish({status: response.status, response: fields(response.headers), body, size: response.data.length,
      request: fields(req?.getHeaders?.() || config.headers), protocol: req?.res?.httpVersion && 'HTTP/' + req.res.httpVersion});
    const issue = accessIssue(response.status, headers, body);
    const success = !issue && response.status >= 200 && response.status < 400;
    return {
      success,
      error: success ? undefined : issue || `HTTP ${response.status} ${response.statusText || ""}`.trim(),
      statusCode: response.status,
      headers,
      body,
      responseTime,
      redirectCodes,
      finalMethod: response.request?.method,
      finalUrl: response.request?.res?.responseUrl || options.url,
    };
  } catch (error: any) {
    flow?.finish({error: error.message || String(error)});
    return {
      success: false,
      error: error.message || String(error),
      responseTime: Date.now() - startTime,
    };
  }
}

export default {
  httpRequest,
  parseHeaders,
};
