// Local stand-in for API Gateway: turns HTTP requests into the same events the Lambda receives.
import http from "node:http";

// Settings must be in place before the Lambda code loads, so it is imported afterwards.
process.env.DYNAMODB_ENDPOINT ||= "http://localhost:8000";
process.env.TABLE_NAME ||= "Bundles";
const { handler } = await import("../lambda/index.mjs");

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};

const routes = [
  { method: "GET", re: /^\/bundles$/, key: "GET /bundles" },
  { method: "POST", re: /^\/bundles$/, key: "POST /bundles" },
  { method: "POST", re: /^\/bundles\/([^/]+)\/claim$/, key: "POST /bundles/{id}/claim" },
  { method: "POST", re: /^\/bundles\/([^/]+)\/deliver$/, key: "POST /bundles/{id}/deliver" },
];

http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const path = new URL(req.url, "http://x").pathname;
  let body = "";
  for await (const chunk of req) body += chunk;

  const route = routes.find((r) => r.method === req.method && r.re.test(path));
  if (!route) { res.writeHead(404, { ...cors, "content-type": "application/json" }); return res.end('{"error":"Not found"}'); }

  const id = path.match(route.re)[1];
  try {
    const out = await handler({ routeKey: route.key, pathParameters: id ? { id } : {}, body });
    res.writeHead(out.statusCode, { ...cors, ...out.headers });
    res.end(out.body);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { ...cors, "content-type": "application/json" });
    res.end('{"error":"Server error"}');
  }
}).listen(3000, () => console.log("Local API on http://localhost:3000"));
