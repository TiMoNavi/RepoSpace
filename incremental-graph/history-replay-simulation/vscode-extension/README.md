# Archify Live Graphs for VS Code

The extension starts one local file watcher when you open its view or run **Archify: Open Live Graphs**. Other VS Code windows and MCP clients can reuse it when the project root, port, flow file, and output directory match.

## Install from a VSIX

Run `npm run vscode:prepare` in the project root, then package the `vscode-extension` directory with `@vscode/vsce`. The generated VSIX contains the watcher, the original Archify distribution, and both Codex skills.

After installing the extension, open a project and run **Archify: Install Codex Skills and MCP** from the Command Palette. It installs the two skills under `.agents/skills`, copies a stable MCP runtime to `.archify-live/backend`, and adds the MCP entry to `.codex/config.toml` if that entry is absent. Existing skill folders and MCP entries are preserved.

## Commands

- **Archify: Open Live Graphs** opens the interactive dashboard beside the editor.
- **Archify: Stop Shared Watcher** stops the shared local service.
- **Archify: Install Codex Skills and MCP** configures this workspace for Codex.

The default project root is the opened workspace. The example repository in this project overrides it to `vendor/archify` in `.vscode/settings.json`. Use the `archify.*` settings to change the source, flow, output, Node.js executable, or views.

The server listens on `127.0.0.1` only. The watcher and index do not call an AI model. Diagram authoring still uses the host AI and the original Archify skill.
