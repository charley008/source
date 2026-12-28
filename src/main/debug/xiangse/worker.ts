import {setTrafficSink} from '../traffic';
import { parentPort } from 'node:worker_threads';
import { Engine } from './engine';
import { Network } from './network';
import { Page, Task } from '../../../shared/xiangse';
const port = parentPort!;
setTrafficSink(traffic => port.postMessage({traffic}));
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
    url => new Promise<string>((resolve,reject)=>{
      port.once('message',r=>r.error ? reject(Error(r.error)) : resolve(r.route));
      port.postMessage({route:url});
    }),
  ),
);
port.on(
  'message',
  async ({ task, previous }: { task: Task; previous: Page[] }) => {
    if (task) port.postMessage({ page: await engine.page(task, previous) });
  },
);
