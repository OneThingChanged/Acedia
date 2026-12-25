import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { AccountSettings } from "./AccountSettings";

it("opens routing accounts without mounting unrelated local login flows", () => {
  const html = renderToStaticMarkup(<AccountSettings navigation={null} />);
  expect(html).toContain('data-setting-id="accounts.codex.pool"');
  expect(html).not.toContain('data-account-provider=');
  expect(html).not.toContain('data-setting-id="accounts.claude.web"');
});

it("opens Claude settings directly from a search and separates web access from defaults", () => {
  const html = renderToStaticMarkup(<AccountSettings navigation={{ id: "accounts.claude.web", agentTab: "claude", sequence: 1 }} />);
  expect(html).toContain('data-setting-id="accounts.claude.web"');
  expect(html).toContain('data-setting-id="accounts.claude.default"');
  expect(html).toContain('data-account-provider="claude"');
  expect(html).toContain('value="automatic"');
  expect(html).not.toContain('data-setting-id="accounts.codex.pool"');
});
