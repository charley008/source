import { socketDetails } from './connection-details';
import type { Flow } from '../../shared/traffic';
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';
import type { ClientRequest } from 'node:http';
import { isIP, type Socket } from 'node:net';

type Peer = Partial<Flow> & { ip: string; port: number };
const owners = new AsyncLocalStorage<() => ((p: Peer) => void) | undefined>();
const peers = new WeakMap<Socket, Peer>();

// A literal IP can start connecting before ClientRequest receives the socket.
const attempts = new WeakMap<Socket, Peer>();
subscribe('net.client.socket', (event) => {
  if (!owners.getStore()) return;
  const { socket } = event as { socket: Socket };
  const attempt = (ip: string, port: number) =>
    attempts.set(socket, { ip, port });
  socket.on('connectionAttempt', attempt);
  socket.once('connect', () => socket.off('connectionAttempt', attempt));
});

// Bind the callback to each individual hop before follow-redirects starts the next.
subscribe('http.client.request.start', (event) => {
  const send = owners.getStore()?.();
  if (!send) return;
  const req = (event as { request: ClientRequest }).request;
  const socket = req.socket;
  if (!socket) return;

  const capture = () => {
    const attempted = attempts.get(socket);
    let peer = peers.get(socket);
    if (!peer && socket.remoteAddress && socket.remotePort)
      peer = { ip: socket.remoteAddress, port: socket.remotePort };
    if (!peer && attempted && isIP(attempted.ip)) peer = attempted;
    if (peer) {
      peers.set(socket, peer);
      send(peer);
    }
  };
  req.once('response', () => {
    const peer = peers.get(socket);
    if (peer)
      send({ ...peer, ...socketDetails(socket), reused: req.reusedSocket });
  });
  if (socket.connecting) {
    socket.once('connect', capture);
  } else capture();
});
export function withPeer<T>(
  owner: () => ((p: Peer) => void) | undefined,
  fn: () => T,
) {
  return owners.run(owner, fn);
}

// Undici can send a queued request on a different async context.
const requests = new WeakMap<object, (p: Peer) => void>();
subscribe('undici:request:create', (event) => {
  const send = owners.getStore()?.();
  if (send) requests.set((event as { request: object }).request, send);
});
subscribe('undici:client:sendHeaders', (event) => {
  const { request, socket } = event as { request: object; socket: Socket };
  const send = requests.get(request);
  if (send && socket.remoteAddress && socket.remotePort)
    send({
      ip: socket.remoteAddress,
      port: socket.remotePort,
      ...socketDetails(socket),
    });
});
