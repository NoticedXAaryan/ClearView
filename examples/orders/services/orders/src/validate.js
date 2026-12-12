export function checkOrderId(req, res) {
  if (!/^\d{1,6}$/.test(req.params.id)) res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"invalid id"}');
}
