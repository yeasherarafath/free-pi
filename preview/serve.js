// Dev-only static server for the webview preview: node preview/serve.js, then open http://127.0.0.1:5178/preview/
const http = require("http");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".map": "application/json" };
http
  .createServer((req, res) => {
    const url = decodeURIComponent((req.url || "/").split("?")[0]);
    const file = path.normalize(path.join(root, url.endsWith("/") ? url + "index.html" : url));
    if (!file.startsWith(path.join(root, "preview")) && !file.startsWith(path.join(root, "dist")) && !file.startsWith(path.join(root, "media"))) {
      res.writeHead(403).end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" }).end(data);
    });
  })
  .listen(5178, "127.0.0.1", () => console.log("preview on http://127.0.0.1:5178/preview/"));
