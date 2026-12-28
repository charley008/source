export type Fields = Record<string, string>;
export interface Flow {
  id: string;
  start: number;
  source: string;
  kind: string;
  method: string;
  url: string;
  request: Fields;
  response: Fields;
  payload?: string;
  body?: string;
  rendered?: string;
  status?: number;
  proxy?: string;
  protocol?: string;
  ip?: string;
  port?: number;
  size?: number;
  ms?: number;
  timing?: string;
  error?: string;
  note?: string;
}
export type Update = Partial<Flow> & { id: string };
