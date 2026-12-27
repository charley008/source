// HJMY XBSKernel/Codec/XBSEncoder.swift • standard length-prefixed XXTEA library format
const xxtea = require('xxtea-node');
const key = Buffer.from('e587bce8a486e6bbbfe98791e6baa1e5', 'hex');
export function encode(text: string) {
  JSON.parse(text);
  return Buffer.from(xxtea.encrypt(Buffer.from(text), key));
}
export function decode(bytes: Buffer) {
  if (bytes.length < 8 || bytes.length % 4)
    throw Error('XBS 文件损坏 · 长度异常');
  const data = xxtea.decrypt(bytes, key);
  if (!data) throw Error('XBS 不支持的版本或数据损坏');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw Error('XBS 损坏 · 不是 UTF-8');
  }
}
