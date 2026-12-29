import type { TLSSocket } from 'node:tls';
import type { Socket } from 'node:net';
import type { Flow } from '../../shared/traffic';

export function socketDetails(socket: Socket): Partial<Flow> {
  const info: Partial<Flow> = {
    local: socket.localAddress,
    localPort: socket.localPort,
  };
  const tls = socket as TLSSocket & { servername?: string };
  if (!tls.encrypted) return info;
  try {
    const cert = tls.getPeerCertificate();
    const cipher = tls.getCipher();
    const key = tls.getEphemeralKeyInfo() as { name?: string } | null;
    info.tls = {
      version: tls.getProtocol() || undefined,
      sni: tls.servername || undefined,
      alpn: tls.alpnProtocol || undefined,
      cipher: cipher?.standardName || cipher?.name,
      group: key?.name,
      subject: cert?.subject?.CN,
      issuer: cert?.issuer?.CN || cert?.issuer?.O,
      from: cert?.valid_from,
      until: cert?.valid_to,
      fingerprint: cert?.fingerprint256,
      verified: tls.authorized
        ? '已验证'
        : String(tls.authorizationError || '未验证'),
    };
  } catch {
    /* A closing socket may no longer expose the certificate. */
  }
  return info;
}

export function chromiumDetails(r: any): Partial<Flow> {
  const t = r.timing;
  const info: Partial<Flow> = {
    reused: r.connectionReused,
    connectionId: r.connectionId,
  };
  if (t) {
    const spans: [string, number][] = [];
    for (const [label, start, end] of [
      ['DNS', t.dnsStart, t.dnsEnd],
      ['连接（含 TLS）', t.connectStart, t.connectEnd],
      ['TLS 握手', t.sslStart, t.sslEnd],
      ['发送请求', t.sendStart, t.sendEnd],
      ['等待首字节', t.sendEnd, t.receiveHeadersStart],
    ]) {
      if (start >= 0 && end >= start && Number.isFinite(end - start))
        spans.push([label, end - start]);
    }
    info.spans = spans;
  }
  const s = r.securityDetails;
  if (s) {
    const date = (v: number) =>
      v > 0 ? new Date(v * 1000).toUTCString() : undefined;
    info.tls = {
      version: s.protocol,
      cipher: s.cipher,
      group: s.keyExchangeGroup,
      exchange: s.keyExchange,
      subject: s.subjectName,
      issuer: s.issuer,
      from: date(s.validFrom),
      until: date(s.validTo),
      names: s.sanList?.slice(0, 64),
      state: r.securityState,
    };
  }
  return info;
}
