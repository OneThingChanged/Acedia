import fs from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmbeddedDocumentBrowser } from "./EmbeddedDocumentBrowser";

describe("EmbeddedDocumentBrowser toolbar", () => {
  it("shows the local HTML path and the Explorer action in a document tab", () => {
    const html = renderToStaticMarkup(createElement(EmbeddedDocumentBrowser, {
      browserId: "document",
      documentPath: "Reports/index.html",
      localFilePath: "G:/Project/Reports/index.html",
    }));

    expect(html).toContain("폴더에서 보기");
    expect(html).toContain('title="G:/Project/Reports/index.html"');
    expect(html).toContain(">Reports/index.html</span>");
    expect(html).not.toMatch(/브라우저 주소|다운로드|방문 기록|영역 선택|선택 후 전송/);
  });

  it("keeps web tools in browser tabs even when the URL ends in HTML", () => {
    const html = renderToStaticMarkup(createElement(EmbeddedDocumentBrowser, {
      browserId: "browser",
      documentPath: "https://example.com/index.html",
    }));

    for (const label of ["브라우저 주소", "다운로드", "방문 기록", "영역 선택", "선택 후 전송"]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain("폴더에서 보기");
  });
});

describe("EmbeddedDocumentBrowser visibility lifecycle", () => {
  it("hides the persistent native view when its pane unmounts", () => {
    const source = fs.readFileSync(
      new URL("./EmbeddedDocumentBrowser.tsx", import.meta.url),
      "utf8"
    );

    expect(source).toContain("Screen changes unmount the current PaneSlot");
    expect(source).toMatch(
      /return \(\) => \{[\s\S]*?document_browser_visibility[\s\S]*?browserId,[\s\S]*?visible: false,[\s\S]*?\};/
    );
  });

  it("occludes native browser views while Settings is open", () => {
    const source = fs.readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

    expect(source).toContain("useNativeViewOcclusion(settingsOpen)");
  });

  it("keeps the address field wide by omitting a duplicate toolbar title", () => {
    const embeddedSource = fs.readFileSync(
      new URL("./EmbeddedDocumentBrowser.tsx", import.meta.url),
      "utf8"
    );
    const pageSource = fs.readFileSync(
      new URL("./DocumentBrowserPage.tsx", import.meta.url),
      "utf8"
    );

    expect(embeddedSource).not.toContain("document-browser-title");
    expect(pageSource).not.toContain("document-browser-title");
  });

  it("does not hide sibling browser views when one split pane activates", () => {
    const main = fs.readFileSync(
      new URL("../../electron/main.mjs", import.meta.url),
      "utf8"
    );
    const start = main.indexOf("function activateDocumentBrowser(");
    const end = main.indexOf("\nasync function executeBrowserSnapshot", start);
    const activation = main.slice(start, end);
    expect(activation).toContain("two active panes in the same split");
    expect(activation).not.toContain("for (const candidate of documentBrowserWindows.values())");
  });
});
