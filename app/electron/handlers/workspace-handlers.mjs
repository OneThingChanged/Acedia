import { listMarkdownFiles, readMarkdownFile, resolveDocPath, listDirectory, searchFiles, readTextFile, createFileEntry, createDirectoryEntry, renamePathEntry, duplicatePathEntry, deletePathEntry } from "../services/workspace-files.mjs";
import { discoverGitSubmodules } from "../services/git-submodules.mjs";
import { gitStatusForTree, gitStage, gitUnstage, gitCommit, gitDiscard, gitBranches, gitCheckout, gitDiffTool, gitFileHistory, gitLog, gitCommitFiles, gitCommitDiff } from "../services/workspace-git.mjs";
import { createSessionWorktree } from "../services/session-worktree.mjs";
import { gitChanges } from "../services/git-changes.mjs";
import { killResourceProcess, resourceUsage } from "../services/resource-monitor.mjs";
import { listPorts, killPortProcess } from "../services/port-monitor.mjs";
import { sessionWebServers, openServerChrome } from "../services/session-web-servers.mjs";
import { resolveTerminalPath } from "../services/terminal-path-service.mjs";
import { asString } from "../services/value-coercion.mjs";

export function createWorkspaceHandlers({
  runtimeByWebContents,
  miraControlCatalog,
  ptys,
  monitorService,
}) {
  return {
    list_markdown_files(args) {
      return listMarkdownFiles(args.folder);
    },
    read_markdown_file(args) {
      return readMarkdownFile(args.folder, args.relativePath);
    },
    resolve_markdown_path(args) {
      return resolveDocPath(args.folder, args.path);
    },
    list_directory(args) {
      return listDirectory(args.folder, args.relative);
    },
    list_git_submodules(args) {
      return discoverGitSubmodules(args.folder);
    },
    search_files(args) {
      return searchFiles(args.folder, args.query, args.limit);
    },
    read_text_file(args) {
      return readTextFile(args.folder, args.relativePath);
    },
    git_status(args) {
      return gitStatusForTree(args.folder);
    },
    git_create_session_worktree(args, event) {
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window) throw new Error('A workspace window is required.');
      const project = miraControlCatalog().projects.find(candidate => candidate.id === args.projectId);
      if (!project?.folder || project.sshHostId) throw new Error('Select a local Git project.');
      return createSessionWorktree(project.folder, args.sessionId);
    },
    git_changes(args) {
      return gitChanges(args.folder);
    },
    kill_resource_process(args) {
      return killResourceProcess(args, ptys, id =>
        monitorService.state?.agents?.find(agent => agent.id === id)?.name
      );
    },
    async resource_usage(args) {
      const sample = await resourceUsage(ptys);
      return args?.summaryOnly ? { ...sample, sessions: [] } : sample;
    },
    list_ports(args) {
      return listPorts(args.projects, ptys);
    },
    async session_web_servers(args) {
      const result = await listPorts(args.projects, ptys);
      return sessionWebServers(result.ports, args.id, args.projectId);
    },
    open_server_chrome(args) {
      return openServerChrome(args.url);
    },
    kill_port_process(args) {
      return killPortProcess(args.pid, args.port, ptys);
    },
    git_stage(args) {
      return gitStage(args.folder, args.paths);
    },
    git_unstage(args) {
      return gitUnstage(args.folder, args.paths);
    },
    git_commit(args) {
      return gitCommit(args.folder, args.message, args.paths);
    },
    git_discard(args) {
      return gitDiscard(args.folder, args.paths);
    },
    git_branches(args) {
      return gitBranches(args.folder);
    },
    git_checkout(args) {
      return gitCheckout(args.folder, args.branch);
    },
    git_diff_tool(args) {
      return gitDiffTool(args.folder, args.relativePath, args.staged, args.command, args.ref);
    },
    git_file_history(args) {
      return gitFileHistory(args.folder, args.relativePath);
    },
    git_log(args) {
      return gitLog(args.folder, {
        path: args.path,
        skip: args.skip,
        limit: args.limit,
        search: args.search,
      });
    },
    git_commit_files(args) {
      return gitCommitFiles(args.folder, args.hash);
    },
    git_commit_diff(args) {
      return gitCommitDiff(args.folder, args.hash, args.relativePath);
    },
    create_file(args) {
      return createFileEntry(args.folder, args.relativePath);
    },
    create_directory(args) {
      return createDirectoryEntry(args.folder, args.relativePath);
    },
    rename_path(args) {
      return renamePathEntry(args.folder, args.relativePath, args.newName);
    },
    duplicate_path(args) {
      return duplicatePathEntry(args.folder, args.relativePath);
    },
    delete_path(args) {
      return deletePathEntry(args.folder, args.relativePath);
    },
    resolve_terminal_path(args) {
      return resolveTerminalPath(asString(args.folder), asString(args.path));
    },
  };
}
