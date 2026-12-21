export function sidebarModelName(provider: string, model: string) {
  const claude = provider === "claude" && /^(?:claude-)?(fable|opus|sonnet|haiku)(?:-(\d+(?:-\d{1,2})?))?(?:-\d{8})?$/i.exec(model);
  if (claude) return [`Claude ${claude[1][0].toUpperCase()}${claude[1].slice(1).toLowerCase()}`, claude[2]?.replace(/-/g, ".")].filter(Boolean).join(" ");
  return model.replace(/^gpt-/i, "GPT-").replace(/-(sol|astra|terra|luna)$/i, (_, name: string) => `-${name[0].toUpperCase()}${name.slice(1).toLowerCase()}`);
}
