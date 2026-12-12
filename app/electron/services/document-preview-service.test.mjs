import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DocumentPreviewService, documentPreviewInternals } from "./document-preview-service.mjs";

const services = [];
const roots = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.close()));
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "multiagent-preview-"));
  await fs.mkdir(path.join(root, "docs"), { recursive: true });
  await fs.writeFile(
    path.join(root, "docs", "index.html"),
    "<!doctype html><link rel=stylesheet href=style.css><img src=logo.svg><script src=app.js></script>",
  );
  await fs.writeFile(path.join(root, "docs", "style.css"), "body { color: red; }");
  await fs.writeFile(path.join(root, "docs", "app.js"), "document.title = 'preview';");
  await fs.writeFile(path.join(root, "docs", "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
  await fs.writeFile(path.join(root, "secret.txt"), "do not expose");
  roots.push(root);
  return root;
}

describe("DocumentPreviewService", () => {
  it("serves a project HTML file and its relative assets", async () => {
    const root = await fixture();
    const service = new DocumentPreviewService();
    services.push(service);

    const preview = await service.issue({ folder: root, relativePath: "docs/index.html" });
    expect(preview.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/preview\//);

    const html = await fetch(preview.url);
    expect(html.status).toBe(200);
    expect(html.headers.get("content-security-policy")).toContain("sandbox");
    expect(await html.text()).toContain("style.css");

    const css = await fetch(new URL("style.css", preview.url));
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    expect(await css.text()).toContain("color: red");
  });

  it("rejects paths outside the project and unsupported entry files", async () => {
    const root = await fixture();
    const service = new DocumentPreviewService();
    services.push(service);

    await expect(service.issue({ folder: root, relativePath: "../secret.txt" })).rejects.toThrow();
    await expect(service.issue({ folder: root, relativePath: "secret.txt" })).rejects.toThrow(/HTML/);

    const preview = await service.issue({ folder: root, relativePath: "docs/index.html" });
    const outside = await fetch(preview.url.replace(/docs\/index\.html$/, "%2E%2E/secret.txt"));
    expect(outside.status).toBe(404);
  });

  it("streams large HTML entry pages and linked pages without truncating multibyte content", async () => {
    const root = await fixture();
    const service = new DocumentPreviewService(); services.push(service);
    const html = "<!doctype html><meta charset=utf-8><link rel=stylesheet href=style.css><a href=detail.htm>Detail</a><!--"
      + "문서 데이터 ".repeat(350_000) + "--><h1>Document end</h1>";
    const bytes = Buffer.byteLength(html);
    expect(bytes).toBeGreaterThan(5 * 1024 * 1024);
    await fs.writeFile(path.join(root, "docs", "index.html"), html);
    await fs.writeFile(path.join(root, "docs", "detail.htm"), html);
    const preview = await service.issue({ folder: root, relativePath: "docs/index.html" });
    const head = await fetch(preview.url, { method: "HEAD" });
    expect(head.status).toBe(200); expect(head.headers.get("content-length")).toBe(String(bytes));
    expect(await head.text()).toBe("");
    const response = await fetch(preview.url);
    expect(response.status).toBe(200); expect(await response.text()).toBe(html);
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    const linked = await fetch(new URL("detail.htm", preview.url));
    expect(linked.status).toBe(200); expect(await linked.text()).toBe(html);
    expect((await fetch(new URL("style.css", preview.url))).status).toBe(200);
    const direct = await service.issue({ folder: root, relativePath: "docs/detail.htm" });
    expect((await fetch(direct.url)).status).toBe(200);
  });

  it("expires capability URLs", async () => {
    const root = await fixture();
    const service = new DocumentPreviewService({ ttlMs: 1 });
    services.push(service);

    const preview = await service.issue({ folder: root, relativePath: "docs/index.html" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(service.isPreviewUrl(preview.url, preview.token)).toBe(false);
    expect((await fetch(preview.url)).status).toBe(404);
  });

  it("streams and seeks within project-relative videos", async () => {
    const root = await fixture();
    const service = new DocumentPreviewService(); services.push(service);
    await fs.writeFile(path.join(root, "docs", "clip.webm"), "0123456789");
    const { url } = await service.issue({ folder: root, relativePath: "docs/index.html" });
    const clip = new URL("clip.webm", url);
    const head = await fetch(clip, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("accept-ranges")).toBe("bytes");
    expect(head.headers.get("content-type")).toBe("video/webm");
    expect(head.headers.get("content-length")).toBe("10");
    const response = await fetch(clip, { headers: { Range: "bytes=3-5" } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 3-5/10");
    expect(await response.text()).toBe("345");
    const invalid = await fetch(clip, { headers: { Range: "bytes=10-" } });
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get("content-range")).toBe("bytes */10");
  });

  it("rewrites only registered file URLs in approved HTML documents and keeps media tied to the preview token", async () => {
    const root = await fixture();
    const library = await fixture();
    const captures = path.join(library, "captures");
    await fs.mkdir(captures);
    const clip = path.join(captures, "구간 #1.mp4");
    const otherClip = path.join(library, "unregistered.mp4");
    await fs.writeFile(clip, "abcdefgh");
    await fs.writeFile(otherClip, "unregistered");
    const registration = path.join(library, "document-preview-media.json");
    await fs.writeFile(registration, JSON.stringify([{
      folder: root, documents: ["docs/index.html"], directories: [captures], files: [path.join(library, "secret.txt")],
    }]));
    const service = new DocumentPreviewService({ mediaRegistrationFile: registration }); services.push(service);
    const original = pathToFileURL(clip).href;
    const unregistered = pathToFileURL(otherClip).href;
    // Place the URL across an fs stream chunk boundary and retain multibyte text.
    const prefix = "x".repeat(65531);
    const html = `${prefix}${original}#t=8"한글<video src="${original}"></video><script>v.src="${unregistered}";</script>`;
    await fs.writeFile(path.join(root, "docs", "index.html"), html);
    await fs.writeFile(path.join(root, "docs", "other.html"), html);
    const preview = await service.issue({ folder: root, relativePath: "docs/index.html" });
    const route = `/preview/${preview.token}/.acedia-media/0`;
    const response = await fetch(preview.url);
    expect(response.headers.get("content-security-policy")).toContain("media-src 'self'");
    expect(await response.text()).toBe(html.replaceAll(original, route));
    expect(await (await fetch(new URL("other.html", preview.url))).text()).toBe(html);
    const media = new URL(route, preview.url);
    const chunk = await fetch(media, { headers: { Range: "bytes=-3" } });
    expect(chunk.status).toBe(206);
    expect(chunk.headers.get("content-type")).toBe("video/mp4");
    expect(await chunk.text()).toBe("fgh");
    expect((await fetch(new URL(`${route.slice(0, -1)}1`, preview.url))).status).toBe(404);
    const other = await service.issue({ folder: root, relativePath: "docs/other.html" });
    expect((await fetch(new URL(route.replace(preview.token, other.token), other.url))).status).toBe(404);
    service.release(preview.token);
    expect((await fetch(media)).status).toBe(404);
  });

  it("normalizes only safe relative paths", () => {
    expect(documentPreviewInternals.normalizeRelativePath("docs\\index.html")).toBe("docs/index.html");
    expect(documentPreviewInternals.normalizeRelativePath("../secret.txt")).toBeNull();
    expect(documentPreviewInternals.isSafeRelativePath(".git/config")).toBe(false);
    expect(documentPreviewInternals.isSafeRelativePath("docs/index.html")).toBe(true);
  });
});
