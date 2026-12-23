# Architecture Decision Records

Every decision that is expensive to reverse lives here. If a future contributor
would reasonably ask "why on earth is it done _this_ way", the answer belongs in
an ADR, not in a commit message and not in someone's head.

## Format

We use a trimmed [MADR](https://adr.github.io/madr/) layout. Copy
[`template.md`](template.md) and give it the next free number.

## Status values

| Status               | Meaning                                             |
| -------------------- | --------------------------------------------------- |
| `Proposed`           | Written down, not yet agreed. Do not build on it.   |
| `Accepted`           | In force. Code is expected to comply.               |
| `Deprecated`         | Still true of the code, but we intend to change it. |
| `Superseded by NNNN` | No longer in force. Kept for the historical record. |

**ADRs are append-only.** We never delete or rewrite the reasoning of an accepted
ADR; we supersede it with a new one that explains what changed. The record of a
decision we later reversed is more valuable than a tidy directory.

## Index

| #                                                               | Title                                                                             | Status   |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------- |
| [0001](0001-record-architecture-decisions.md)                   | Record architecture decisions                                                     | Accepted |
| [0002](0002-application-shell-tauri.md)                         | Application shell: Tauri v2 over Electron and pure-Rust GUI                       | Accepted |
| [0003](0003-frontend-framework-svelte.md)                       | Frontend framework: Svelte 5 + TypeScript                                         | Accepted |
| [0004](0004-editor-core-codemirror-single-buffer.md)            | Editor core: CodeMirror 6 with a single-buffer visual mode                        | Accepted |
| [0005](0005-extensibility-tiers.md)                             | Extensibility tiers: core, core plugins, community plugins                        | Accepted |
| [0006](0006-plugin-runtime-and-capabilities.md)                 | Plugin runtime and capability-based security                                      | Accepted |
| [0007](0007-latex-compilation-engines.md)                       | LaTeX compilation: Tectonic by default, system TeX as a peer                      | Accepted |
| [0008](0008-zotero-integration.md)                              | Zotero integration strategy                                                       | Accepted |
| [0009](0009-obsidian-integration.md)                            | Obsidian integration strategy                                                     | Accepted |
| [0010](0010-theming.md)                                         | Theming via CSS custom properties and user theme files                            | Accepted |
| [0011](0011-localisation.md)                                    | Localisation from the first commit                                                | Accepted |
| [0012](0012-versioning-and-changelog.md)                        | Semantic versioning and changelog automation                                      | Accepted |
| [0013](0013-update-distribution.md)                             | Update distribution for app and plugins, and dev-mode behaviour                   | Accepted |
| [0014](0014-target-platforms-and-arm64.md)                      | Target platforms and the native ARM64 policy                                      | Accepted |
| [0015](0015-performance-budgets.md)                             | Performance budgets enforced in CI                                                | Accepted |
| [0016](0016-documentation-strategy.md)                          | Self-documenting project and the docs site                                        | Accepted |
| [0017](0017-repository-layout.md)                               | Repository layout and monorepo tooling                                            | Accepted |
| [0018](0018-licensing.md)                                       | Licensing: AGPL-3.0 app, MIT plugin API                                           | Accepted |
| [0019](0019-tls-trust-store.md)                                 | TLS trust: the OS store, bundled roots as fallback                                | Accepted |
| [0020](0020-stitched-multi-file-editing.md)                     | Edit a multi-file document as one, behind a mode                                  | Accepted |
| [0021](0021-plugin-distribution.md)                             | Plugins are their own repositories, released and updated on their own             | Accepted |
| [0022](0022-mcp-and-tool-declaration.md)                        | MCP: calling out is a capability, exposing tools is a declaration                 | Accepted |
| [0023](0023-latex-vocabulary-boundary.md)                       | The preview knows LaTeX; packages are plugins                                     | Accepted |
| [0024](0024-page-view-fixed-sheets.md)                          | The page is a fixed box; content is pushed through it                             | Accepted |
| [0025](0025-generated-lists-are-tabs.md)                        | A generated list is a tab, not pages                                              | Accepted |
| [0026](0026-task-providers-and-credentials.md)                  | A task list is a core tab; a credential is a capability                           | Accepted |
| [0027](0027-completion-while-typing.md)                         | Completion reads what yaz already holds, and never on a keystroke                 | Accepted |
| [0028](0028-the-file-list-edits-the-project.md)                 | The file list is a tab, and can rename, delete and create                         | Accepted |
| [0029](0029-a-format-brings-its-own-preview.md)                 | A format plugin may contribute a preview; yaz decides when it is on               | Accepted |
| [0030](0030-a-web-server-hosts-the-same-commands.md)            | A web server hosts the same commands the desktop does                             | Accepted |
| [0031](0031-a-narrow-window-shows-one-pane.md)                  | A narrow window shows one pane at a time                                          | Accepted |
| [0032](0032-the-preview-reads-the-documents-own-definitions.md) | The preview reads the document's own definitions                                  | Accepted |
| [0033](0033-the-web-server-can-ask-who-is-there.md)             | The web server can ask an identity provider who is there                          | Proposed |
| [0034](0034-a-web-address-can-name-the-project.md)              | A web address can name the project to open                                        | Proposed |
| [0035](0035-whoever-owns-the-folder-hosts-the-session.md)       | Whoever owns the folder hosts the session                                         | Proposed |
| [0036](0036-one-address-serves-several-walled-spaces.md)        | One address serves several walled spaces                                          | Proposed |
| [0037](0037-white-box-ai-writing.md)                            | AI-written sentences carry their evidence; only a human proofs them               | Proposed |
| [0038](0038-an-agent-writes-only-marked-text.md)                | An AI agent connects through MCP, and writes only marked text                     | Proposed |
| [0039](0039-proofing-ai-writing-and-learning-from-it.md)        | Proofing AI writing happens in a tab, and what the author changes is remembered   | Proposed |
| [0040](0040-a-review-lives-in-the-source.md)                    | A review lives in the source, as the `changes` package writes it                  | Proposed |
| [0041](0041-the-web-server-carries-files-and-events.md)         | The web server carries files both ways, and events to one page                    | Proposed |
| [0042](0042-notes-for-the-agent-beside-the-paper.md)            | Notes for the agent live beside the paper, and the agent answers with suggestions | Proposed |
| [0043](0043-a-proofed-file-loses-its-marks.md) | A file whose AI sentences are all proofed loses its marks | Proposed |
| [0044](0044-history-beside-the-text.md) | The history is read beside the text, in the text | Proposed |
