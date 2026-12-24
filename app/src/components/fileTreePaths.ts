export const IMAGE_EXT_SET = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "svg",
  "ico",
]);

export const CODE_EXT_SET = new Set([
  "c",
  "cpp",
  "cc",
  "cxx",
  "h",
  "hpp",
  "hh",
  "hxx",
  "cs",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "pyw",
  "rs",
  "go",
  "java",
  "kt",
  "kts",
  "swift",
  "rb",
  "php",
  "pl",
  "lua",
  "sh",
  "bash",
  "zsh",
  "bat",
  "cmd",
  "ps1",
  "sql",
  "json",
  "jsonc",
  "yaml",
  "yml",
  "toml",
  "xml",
  "ini",
  "conf",
  "css",
  "scss",
  "sass",
  "less",
  "vue",
  "svelte",
  "astro",
]);

const SCM_TEXT_DIFF_EXT_SET = new Set([
  ...CODE_EXT_SET,
  "md",
  "markdown",
  "txt",
  "log",
  "csv",
  "tsv",
  "env",
  "editorconfig",
  "gitattributes",
  "gitignore",
  "gitmodules",
  "lock",
  "properties",
  "cfg",
  "config",
  "cmake",
  "gradle",
  "mk",
  "make",
  "hlsl",
  "glsl",
  "vert",
  "frag",
  "usf",
  "ush",
  "uproject",
  "uplugin",
  "sln",
  "csproj",
  "vcxproj",
  "props",
  "targets",
  "proto",
  "graphql",
  "gql",
  "tex",
]);

const SCM_TEXT_DIFF_NAMES = new Set([
  "dockerfile",
  "jenkinsfile",
  "makefile",
  "cmakelists.txt",
  "license",
  "readme",
]);

export function shouldDiffGitChangeOnDoubleClick(relativePath: string) {
  const name = baseName(relativePath).toLowerCase();
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1) : "";
  if (ext === "html" || ext === "htm") return false;
  return SCM_TEXT_DIFF_NAMES.has(name) || SCM_TEXT_DIFF_EXT_SET.has(ext);
}

export function fileIconClass(name: string) {
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (ext === "md" || ext === "markdown") return "file-tree-icon-md";
  if (ext === "html" || ext === "htm") return "file-tree-icon-html";
  if (IMAGE_EXT_SET.has(ext)) return "file-tree-icon-image";
  return "file-tree-icon-file";
}

// Sidebar file-type filter categories.

export function parentPath(relativePath: string) {
  const idx = relativePath.lastIndexOf("/");
  return idx >= 0 ? relativePath.slice(0, idx) : "";
}

export function baseName(relativePath: string) {
  const idx = relativePath.lastIndexOf("/");
  return idx >= 0 ? relativePath.slice(idx + 1) : relativePath;
}

export function nativeAbsolutePath(folder: string, relativePath: string) {
  const sep = folder.includes("\\") ? "\\" : "/";
  const rel = sep === "\\" ? relativePath.replace(/\//g, "\\") : relativePath;
  return `${folder.replace(/[\\/]+$/, "")}${sep}${rel}`;
}
