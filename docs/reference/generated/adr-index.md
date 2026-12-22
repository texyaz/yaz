<!--
  GENERATED FILE - DO NOT EDIT.
  Produced by scripts/generate-docs.mjs from the code it describes.
  Edit the source, not this page. See docs/adr/0016-documentation-strategy.md.
-->

# Architecture decisions

Every decision that is expensive to reverse, and the reasoning behind it. These
are published rather than kept internal: a plugin author asking why the API is
shaped a particular way should be able to read the answer.

Records are append-only. A reversed decision is superseded by a new record
rather than edited, because the history of a decision we later changed is more
useful than a tidy directory.

| Decision | Status |
| --- | --- |
| [0001 — Record architecture decisions](/adr/0001-record-architecture-decisions) | Accepted |
| [0002 — Application shell: Tauri v2 over Electron and pure-Rust GUI](/adr/0002-application-shell-tauri) | Accepted |
| [0003 — Frontend framework: Svelte 5 + TypeScript](/adr/0003-frontend-framework-svelte) | Accepted |
| [0004 — Editor core: CodeMirror 6 with a single-buffer visual mode](/adr/0004-editor-core-codemirror-single-buffer) | Accepted |
| [0005 — Extensibility tiers: core, core plugins, community plugins](/adr/0005-extensibility-tiers) | Accepted |
| [0006 — Plugin runtime and capability-based security](/adr/0006-plugin-runtime-and-capabilities) | Accepted |
| [0007 — LaTeX compilation: Tectonic by default, system TeX as a peer](/adr/0007-latex-compilation-engines) | Accepted |
| [0008 — Zotero integration strategy](/adr/0008-zotero-integration) | Accepted |
| [0009 — Obsidian integration strategy](/adr/0009-obsidian-integration) | Accepted |
| [0010 — Theming via CSS custom properties and user theme files](/adr/0010-theming) | Accepted |
| [0011 — Localisation from the first commit](/adr/0011-localisation) | Accepted |
| [0012 — Semantic versioning and changelog automation](/adr/0012-versioning-and-changelog) | Accepted |
| [0013 — Update distribution for app and plugins, and dev-mode behaviour](/adr/0013-update-distribution) | Accepted |
| [0014 — Target platforms and the native ARM64 policy](/adr/0014-target-platforms-and-arm64) | Accepted |
| [0015 — Performance budgets enforced in CI](/adr/0015-performance-budgets) | Accepted |
| [0016 — Self-documenting project and the docs site](/adr/0016-documentation-strategy) | Accepted |
| [0017 — Repository layout and monorepo tooling](/adr/0017-repository-layout) | Accepted |
| [0018 — Licensing: AGPL-3.0 application, MIT plugin API](/adr/0018-licensing) | Accepted |
| [0019 — TLS trust: bundled roots or the operating system store](/adr/0019-tls-trust-store) | Accepted |
| [0020 — Edit a multi-file document as one, behind a mode](/adr/0020-stitched-multi-file-editing) | Accepted |
| [0021 — Plugins are their own repositories, released and updated on their own](/adr/0021-plugin-distribution) | Accepted |
| [0022 — MCP: calling out is a capability, exposing tools is a declaration](/adr/0022-mcp-and-tool-declaration) | Accepted |
| [0023 — The preview knows LaTeX; packages are plugins](/adr/0023-latex-vocabulary-boundary) | Accepted |
| [0024 — The page is a fixed box; content is pushed through it](/adr/0024-page-view-fixed-sheets) | Accepted |
| [0025 — A generated list is a tab, not pages](/adr/0025-generated-lists-are-tabs) | Accepted |
| [0026 — A task list is a core tab; a credential is a capability](/adr/0026-task-providers-and-credentials) | Accepted |
| [0027 — Completion while typing](/adr/0027-completion-while-typing) | Accepted |
| [0028 — The file list edits the project](/adr/0028-the-file-list-edits-the-project) | Accepted |
| [0029 — A format brings its own preview](/adr/0029-a-format-brings-its-own-preview) | Accepted |
| [0030 — A web server hosts the same commands](/adr/0030-a-web-server-hosts-the-same-commands) | Accepted |
| [0031 — A narrow window shows one pane](/adr/0031-a-narrow-window-shows-one-pane) | Accepted |
| [0032 — The preview reads the document's own definitions](/adr/0032-the-preview-reads-the-documents-own-definitions) | Accepted |
| [0033 — The web server can ask who is there](/adr/0033-the-web-server-can-ask-who-is-there) | Proposed |
| [0034 — A web address can name the project to open](/adr/0034-a-web-address-can-name-the-project) | Proposed |
| [0035 — Whoever owns the folder hosts the session](/adr/0035-whoever-owns-the-folder-hosts-the-session) | Proposed |
| [0036 — One address serves several walled spaces](/adr/0036-one-address-serves-several-walled-spaces) | Proposed |
| [0037 — AI-written sentences carry their evidence, and only a human proofs them](/adr/0037-white-box-ai-writing) | Proposed |
| [0038 — An AI agent connects through MCP, and writes only marked text](/adr/0038-an-agent-writes-only-marked-text) | Proposed |
| [0039 — Proofing AI writing happens in a tab, and what the author changes is remembered](/adr/0039-proofing-ai-writing-and-learning-from-it) | Proposed |
| [0040 — A review lives in the source, as the `changes` package writes it](/adr/0040-a-review-lives-in-the-source) | Proposed |
| [0041 — The web server carries files both ways, and events to one page](/adr/0041-the-web-server-carries-files-and-events) | Proposed |
| [0042 — Notes for the agent live beside the paper, and the agent answers with suggestions](/adr/0042-notes-for-the-agent-beside-the-paper) | Proposed |
