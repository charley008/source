import tls from 'node:tls';

export function useSystemCertificateAuthorities() {
  // These methods ship in our Electron runtime but postdate our Node typings.
  const runtime = tls as typeof tls & {
    getCACertificates?: (type: 'default' | 'system') => string[];
    setDefaultCACertificates?: (certificates: string[]) => void;
  };
  if (!runtime.getCACertificates || !runtime.setDefaultCACertificates) return;

  const system = runtime.getCACertificates('system');
  if (system.length) {
    runtime.setDefaultCACertificates([
      ...runtime.getCACertificates('default'),
      ...system,
    ]);
  }
}
