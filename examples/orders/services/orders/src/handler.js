import { orderForReader } from './service.js';

export async function getOrder(req, res) {
  const started = performance.now();
  const { id } = req.params;
  if (id === '26') { res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":"unavailable"}'); return; }
  const order = await orderForReader(id);
  const read = (performance.now() - started).toFixed(1);
  if (!order) { res.writeHead(204).end(); return; }
  // The trace value links this response to the sample trace in traces/. It is synthetic.
  res.writeHead(200, { 'content-type': 'application/json', 'server-timing': `read;dur=${read}`, 'x-trace-id': `synthetic-order-${id}` });
  res.end(JSON.stringify(order));
}
