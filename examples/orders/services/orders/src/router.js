/** A very small router: the first matching GET route wins, and each step can stop the request. */
export function createRouter() {
  const routes = [];
  return {
    get(pattern, ...steps) {
      routes.push({ match: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), steps });
    },
    async handle(req, res) {
      const { pathname } = new URL(req.url, 'http://localhost');
      const route = req.method === 'GET' && routes.find((r) => r.match.test(pathname));
      if (!route) { res.writeHead(404).end(); return; }
      req.params = { ...pathname.match(route.match).groups };
      for (const step of route.steps) { if (res.writableEnded) return; await step(req, res); }
    },
  };
}
