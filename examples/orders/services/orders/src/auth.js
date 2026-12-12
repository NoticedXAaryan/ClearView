// The demo treats order 27 as private. A real service would check the person, not the order.
export function requireReader(req, res) {
  if (req.params.id === '27') res.writeHead(403, { 'content-type': 'application/json' }).end('{"error":"denied"}');
}
