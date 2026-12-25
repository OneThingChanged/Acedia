import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AccountSettings } from "./AccountSettings";
import { AccountSessions } from "./ProviderAccounts";

it("shows only the selected account's session names and escapes project and session labels", () => {
  const names = new Map([["art", "Project Pi · <art>"], ["dev", "Private project"]]);
  const html = renderToStaticMarkup(<AccountSessions ids={["art", "starting"]} names={names} />);
  expect(html).toContain("Project Pi · &lt;art&gt;");
  expect(html).toContain("starting");
  expect(html).not.toContain("Private project");
  expect(renderToStaticMarkup(<AccountSessions ids={[]} names={names} />)).toBe("");
});

it("offers Codex API keys alongside routing without mounting Claude settings", () => {
  const html = renderToStaticMarkup(<AccountSettings navigation={null} />);
  expect(html).toContain('data-setting-id="accounts.codex.pool"');
  expect(html).toContain('data-account-provider="codex"');
  expect(html).toMatch(/API 키 추가|Add API key/);
  expect(html).not.toContain('type="password"');
  expect(html).not.toContain('data-setting-id="accounts.claude.web"');
});

it("opens Claude settings directly from a search and separates web access from defaults", () => {
  const html = renderToStaticMarkup(<AccountSettings navigation={{ id: "accounts.claude.web", agentTab: "claude", sequence: 1 }} />);
  expect(html).toContain('data-setting-id="accounts.claude.web"');
  expect(html).toContain('data-setting-id="accounts.claude.default"');
  expect(html).toContain('data-account-provider="claude"');
  expect(html).toContain('value="automatic"');
  expect(html).not.toMatch(/API 키 추가|Add API key/);
  expect(html).not.toContain('data-setting-id="accounts.codex.pool"');
});
