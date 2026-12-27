import { parentPort } from 'node:worker_threads';
import { Engine } from './engine';
import { Network } from './network';
import { Page, Task } from '../../../shared/xiangse';
import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';
if (
  process.env.https_proxy ||
  process.env.HTTPS_PROXY ||
  process.env.http_proxy ||
  process.env.HTTP_PROXY
)
  setGlobalDispatcher(new EnvHttpProxyAgent());
const port = parentPort!;
const engine = new Engine(
  new Network(
    (id, url, delay) =>
      new Promise((resolve, reject) => {
        port.once('message', (r) =>
          r.error ? reject(Error(r.error)) : resolve(r),
        );
        port.postMessage({ view: { id, url, delay } });
      }),
    (id, url) =>
      new Promise((resolve, reject) => {
        port.once('message', (r) =>
          r.error ? reject(Error(r.error)) : resolve(r.state),
        );
        port.postMessage({ cookies: { id, url } });
      }),
  ),
);
port.on(
  'message',
  async ({ task, previous }: { task: Task; previous: Page[] }) => {
    if (task) port.postMessage({ page: await engine.page(task, previous) });
  },
);
