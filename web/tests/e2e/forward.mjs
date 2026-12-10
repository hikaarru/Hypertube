// Inside the Playwright container, make http://localhost:3000 (APP_URL) reach the stack's proxy.
import net from "node:net";
net.createServer((c) => {
  const s = net.connect(80, process.env.PROXY_HOST || "proxy");
  c.pipe(s).pipe(c);
  c.on("error", () => s.destroy());
  s.on("error", () => c.destroy());
}).listen(3000, "127.0.0.1");
