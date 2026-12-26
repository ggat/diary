// Serve only the compiled standalone owner tools on loopback. No request
// logging, file uploads, directory access, source maps or development server.
const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const migration = process.argv[2] === "--migration";
const port = migration ? 3103 : 3102;
const title = migration ? "Production migration" : "Private backup";
const root = join(__dirname, "..", migration ? "build-migration" : "build-backup");
const { entrypoints } = JSON.parse(readFileSync(join(root, "asset-manifest.json"), "utf8"));
const assets = new Map();
let tags = "";
for (const name of entrypoints) {
    if (!/^static\/(js|css)\/[\w.-]+\.(js|css)$/.test(name)) throw new Error("Unexpected asset");
    const css = name.endsWith(".css");
    tags += css ? `<link rel="stylesheet" href="/${name}">` : `<script defer src="/${name}"></script>`;
    assets.set("/" + name, [css ? "text/css" : "text/javascript", readFileSync(join(root, name))]);
}
assets.set("/", ["text/html", `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Diary · ${title}</title>${tags}</head><body><div id="root"></div></body></html>`]);

const policy = [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval' https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline'",
    "connect-src https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com",
    "frame-src https://diary-4c95d.firebaseapp.com",
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
].join("; ");

createServer((request, response) => {
    if (request.headers.host !== `localhost:${port}` || request.method !== "GET" || !assets.has(request.url)) {
        response.writeHead(404).end();
        return;
    }
    const [type, body] = assets.get(request.url);
    response.writeHead(200, {
        "Content-Type": type + "; charset=utf-8",
        "Content-Security-Policy": policy,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
    });
    response.end(body);
}).listen(port, "127.0.0.1", () => console.log(`${title} at http://localhost:${port}/`));
