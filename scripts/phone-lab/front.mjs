// Stands in front of the local app on port 8080. The app asks browsers for https, which a test machine doesn't have:
// that one line is taken out here, nothing else changes.
import http from "node:http";

http
  .createServer((req, res) => {
    const up = http.request({ host: "127.0.0.1", port: 3000, path: req.url, method: req.method, headers: req.headers }, (r) => {
      const h = { ...r.headers };
      if (h["content-security-policy"]) h["content-security-policy"] = String(h["content-security-policy"]).replace(/;?\s*upgrade-insecure-requests/, "");
      delete h["strict-transport-security"];
      res.writeHead(r.statusCode ?? 500, h);
      r.pipe(res);
    });
    up.on("error", () => res.writeHead(502).end());
    req.pipe(up);
  })
  .listen(8080, () => console.log("front on 8080"));
