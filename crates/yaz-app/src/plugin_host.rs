//! The brokered command surface plugins reach the system through.
//!
//! Every command here takes a `plugin_id`, looks up that plugin's
//! [`Broker`](yaz_plugin::Broker), and refuses before doing any work. There is
//! no unbrokered path: a command that skipped this would be the private back
//! door [ADR-0005] exists to forbid, and the Zotero bridge is a core plugin
//! precisely so that it has to live with the same API an external author gets.
//!
//! # What `plugin_id` does and does not prove
//!
//! It is supplied by the webview, so it identifies the *caller's claim*, not the
//! caller. Plugins share one JavaScript realm ([ADR-0006]), which means one
//! plugin can already read another's memory, overlay its interface, and — here —
//! name its id. **Capabilities therefore bound what the plugin layer as a whole
//! can do, not what one plugin can do relative to another.**
//!
//! A per-plugin token handed out at load would raise the bar slightly and would
//! not change that conclusion, because any plugin able to name another's id can
//! equally read its token out of the shared realm. Adding one would make the
//! boundary look stronger than it is, which is worse than stating the limit, so
//! this is stated rather than decorated. `SECURITY.md` says the same thing about
//! the DOM.
//!
//! What the broker does buy is real: a plugin cannot reach the filesystem
//! outside the granted roots, cannot reach an undeclared host, and cannot
//! execute an undeclared binary — regardless of what it claims to be.
//!
//! [ADR-0005]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0005-extensibility-tiers.md
//! [ADR-0006]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0006-plugin-runtime-and-capabilities.md

use camino::{Utf8Path, Utf8PathBuf};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

use yaz_plugin::{Broker, Capability, Denied, Request};
use yaz_zotero::{ActiveSource, Library};

use crate::commands::CommandError;

type Result<T> = std::result::Result<T, CommandError>;

/// The bundled core plugins, compiled in from their own manifests.
///
/// The manifest is the declaration of what a plugin wants, so it is the thing
/// read here — **not** a capability list supplied by the webview. Letting the
/// frontend name its own capabilities would make the broker decorative: a
/// plugin would simply ask for what it needed at the moment it needed it.
///
/// Core plugins are compiled in rather than read from disk because that is what
/// "bundled" means; community plugins arrive from a release archive later, and
/// their manifests are read and diffed at install time ([ADR-0013]).
///
/// [ADR-0013]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0013-update-distribution.md
/// The manifests of the plugins that ship enabled.
///
/// `include_str!` on a submodule path, deliberately: a clone without
/// `--recurse-submodules` fails to compile with the path in the error, rather
/// than quietly producing an application missing half its features
/// ([ADR-0021]).
///
/// [ADR-0021]: https://github.com/texyaz/yaz/blob/main/docs/adr/0021-plugin-distribution.md
const CORE_MANIFESTS: &[&str] = &[
    include_str!("../../../plugins/zotero/manifest.json"),
    include_str!("../../../plugins/obsidian/manifest.json"),
    include_str!("../../../plugins/formats/manifest.json"),
    include_str!("../../../plugins/learn/manifest.json"),
    include_str!("../../../plugins/latex-packages/manifest.json"),
    include_str!("../../../plugins/todoist/manifest.json"),
    include_str!("../../../plugins/ai/manifest.json"),
];

/// A core plugin the application ships with.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CorePlugin {
    id: String,
    name: String,
    description: String,
    /// The single character standing for it, where the manifest gave one.
    icon: Option<String>,
    /// What it says it is, so an update can be compared against it.
    version: String,
    /// Capability identifiers, for the interface to explain what it can do.
    capabilities: Vec<String>,
    /// Tool names the manifest declares under `provides.tools`.
    ///
    /// Sent so the runtime can refuse a registration the manifest never
    /// mentioned *at the call site*, where a plugin author will see it. This
    /// is not the enforcing copy — [`PluginHost::declares_tool`] is, because
    /// the manifest is here and the webview is not the boundary (ADR-0006).
    tools: Vec<String>,
    /// Where its updates come from, or `None` if it does not take any.
    updates: Option<yaz_plugin::Updates>,
}

/// Everything the plugin layer needs, held as Tauri state.
pub struct PluginHost {
    /// One broker per loaded plugin.
    brokers: RwLock<HashMap<String, Arc<Broker>>>,
    /// The Zotero library, connected lazily on first use.
    ///
    /// Lazy on purpose: probing a closed Zotero costs a connection timeout, and
    /// paying it during startup would push time-to-interactive up for every user
    /// including those who never open the citation picker ([ADR-0015]).
    ///
    /// [ADR-0015]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0015-performance-budgets.md
    zotero: RwLock<Option<Arc<Library>>>,
    /// Each person's own library, read with the zotero.org key the door in
    /// front of the web server named for them ([`PERSON_ZOTERO_HEADER`]).
    /// Kept in memory only, for as long as this process runs.
    personal_zotero: RwLock<HashMap<yaz_zotero::local_api::WebAccount, Arc<Library>>>,
    /// The open project roots, which scope [`Capability::FsProject`].
    ///
    /// One on the desktop. A web server hosts one window per browser tab and
    /// they share this host, so each tab's project has to be reachable at the
    /// same time: a root that replaced the last would take the project away
    /// from the person who still has it open.
    ///
    /// With how many windows have each open, so that two on the same project
    /// do not lose it when one of them leaves. A window that goes away without
    /// saying so (a closed tab) is never subtracted, and its project stays
    /// reachable until the process ends.
    project_roots: RwLock<Vec<(Utf8PathBuf, usize)>>,
    /// Tool names each plugin's manifest declares, by plugin id.
    ///
    /// Kept because a tool is checked against the manifest when it is
    /// registered, and by then the manifest has been parsed and dropped. The
    /// alternative — trusting the webview's own copy — would make the
    /// declaration decorative, which is the one thing ADR-0022 says it is not.
    declared_tools: RwLock<HashMap<String, Vec<String>>>,
    /// The subset of `declared_tools` whose declaration says it changes the
    /// document (ADR-0038). Read from the manifest, for the same reason.
    writing_tools: RwLock<HashMap<String, Vec<String>>>,
    /// Where each plugin's updates come from, by plugin id.
    updates: RwLock<HashMap<String, yaz_plugin::Updates>>,
    /// An explicit Zotero data directory, overriding discovery.
    ///
    /// Discovery is right for almost everyone, but a machine can hold several
    /// Zotero profiles pointing at different libraries, and the user needs a way
    /// to say which. It is also what makes this testable against a fixture
    /// rather than against whoever's library happens to be on the build machine.
    zotero_data_dir: RwLock<Option<Utf8PathBuf>>,
    /// Where a Zotero on another machine is forwarded to, when it is.
    ///
    /// Set once, by the program's own start-up options, and by nothing a
    /// plugin or the interface can call: see `yaz_zotero::local_api`.
    zotero_remote: std::sync::OnceLock<yaz_zotero::local_api::Endpoint>,
    /// A zotero.org account to read instead, set the same way.
    zotero_web: std::sync::OnceLock<yaz_zotero::local_api::WebAccount>,
    /// Whether links to Zotero and to a reader go back to the page to open,
    /// rather than to this machine's opener.
    ///
    /// Set once by the web server at start-up and by nothing a plugin or the
    /// interface can call. There this machine is the server: opening a link on
    /// it would show Zotero to nobody, while the person's browser opens a
    /// `zotero://` link in their own Zotero and a reader link in a tab.
    links_in_browser: std::sync::atomic::AtomicBool,
}

/// What a reveal did: whether it found the item, and the link for the page to
/// open when this host hands links to the browser (the web server).
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Revealed {
    /// Whether the library had it.
    pub found: bool,
    /// The link for the page to open; `None` when it was opened here, or when
    /// nothing was found. Always a `zotero://` or reader link that `yaz-zotero`
    /// built from validated keys.
    pub open: Option<String>,
}

impl Revealed {
    fn missing() -> Self {
        Self {
            found: false,
            open: None,
        }
    }
}

impl Default for PluginHost {
    fn default() -> Self {
        Self::new()
    }
}

impl PluginHost {
    /// An empty host with no plugins loaded.
    pub fn new() -> Self {
        Self {
            brokers: RwLock::new(HashMap::new()),
            zotero: RwLock::new(None),
            personal_zotero: RwLock::new(HashMap::new()),
            project_roots: RwLock::new(Vec::new()),
            zotero_data_dir: RwLock::new(None),
            zotero_remote: std::sync::OnceLock::new(),
            zotero_web: std::sync::OnceLock::new(),
            links_in_browser: std::sync::atomic::AtomicBool::new(false),
            declared_tools: RwLock::new(HashMap::new()),
            writing_tools: RwLock::new(HashMap::new()),
            updates: RwLock::new(HashMap::new()),
        }
    }

    /// Hand links to Zotero and readers back to the page instead of opening
    /// them here. For the web server; see the field.
    pub fn open_links_in_browser(&self) {
        self.links_in_browser
            .store(true, std::sync::atomic::Ordering::Relaxed);
    }

    fn links_in_browser(&self) -> bool {
        self.links_in_browser
            .load(std::sync::atomic::Ordering::Relaxed)
    }

    /// Read Zotero from another machine, forwarded to `endpoint`.
    ///
    /// For a yaz served to a browser, where the writer's Zotero is not on the
    /// machine yaz runs on. Deliberately not a command: only the program's own
    /// start-up reaches this, and only the first call counts.
    pub fn use_remote_zotero(&self, endpoint: yaz_zotero::local_api::Endpoint) {
        let _ = self.zotero_remote.set(endpoint);
    }

    /// Read the library from zotero.org; see [`Self::use_remote_zotero`].
    pub fn use_web_zotero(&self, account: yaz_zotero::local_api::WebAccount) {
        let _ = self.zotero_web.set(account);
    }

    /// Whether Zotero lives on another machine (or on zotero.org).
    fn zotero_is_remote(&self) -> bool {
        self.zotero_remote.get().is_some() || self.zotero_web.get().is_some()
    }

    /// Point the Zotero bridge at a specific data directory.
    ///
    /// Drops any connected library, so the next call re-probes against the new
    /// location rather than answering from the old one.
    pub async fn set_zotero_data_dir(&self, dir: Option<Utf8PathBuf>) {
        *self.zotero_data_dir.write().await = dir;
        *self.zotero.write().await = None;
    }

    /// Grant a plugin its capabilities, replacing any previous grant.
    pub async fn load(&self, plugin_id: &str, granted: Vec<Capability>) {
        let roots = self.project_roots.read().await.clone();
        let roots: Vec<&Utf8Path> = roots.iter().map(|(root, _)| root.as_path()).collect();
        let broker = Broker::for_projects(plugin_id, granted, &roots);
        self.brokers
            .write()
            .await
            .insert(plugin_id.to_owned(), Arc::new(broker));
    }

    /// Move the filesystem capabilities from one project to another.
    ///
    /// What a window does when it opens a project: `previous` is the one it had
    /// open, if any, and `next` the one it has now, if any. Only `previous` is
    /// given up — a project another window has open stays reachable for that
    /// window — so closing a project is `switch_project(Some(root), None)`.
    ///
    /// Brokers are rebuilt rather than mutated: the roots are canonicalised at
    /// construction, and a broker still scoped to a project that was closed
    /// would authorise writes into it.
    pub async fn switch_project(&self, previous: Option<&Utf8Path>, next: Option<&Utf8Path>) {
        {
            let mut roots = self.project_roots.write().await;
            if let Some(previous) = previous {
                if let Some(held) = roots.iter_mut().find(|(root, _)| root == previous) {
                    held.1 -= 1;
                }
                roots.retain(|(_, windows)| *windows > 0);
            }
            if let Some(next) = next {
                match roots.iter_mut().find(|(root, _)| root == next) {
                    Some(held) => held.1 += 1,
                    None => roots.push((next.to_path_buf(), 1)),
                }
            }
        }

        let roots = self.project_roots.read().await.clone();
        let roots: Vec<&Utf8Path> = roots.iter().map(|(root, _)| root.as_path()).collect();

        let existing: Vec<(String, Vec<Capability>)> = self
            .brokers
            .read()
            .await
            .iter()
            .map(|(id, broker)| (id.clone(), broker.granted.clone()))
            .collect();

        let mut brokers = self.brokers.write().await;
        for (id, granted) in existing {
            brokers.insert(
                id.clone(),
                Arc::new(Broker::for_projects(id, granted, &roots)),
            );
        }
    }

    async fn broker(&self, plugin_id: &str) -> Result<Arc<Broker>> {
        self.brokers
            .read()
            .await
            .get(plugin_id)
            .cloned()
            .ok_or_else(|| CommandError::new("plugin-error-not-loaded", plugin_id))
    }

    /// Authorise a request, converting a refusal into an IPC error.
    pub(crate) async fn authorise(&self, plugin_id: &str, request: &Request<'_>) -> Result<()> {
        let broker = self.broker(plugin_id).await?;
        broker
            .authorise(request)
            .map_err(|denied| denied_error(&denied))
    }

    /// The Zotero library, connecting on first use.
    async fn library(&self) -> Result<Arc<Library>> {
        if let Some(library) = self.zotero.read().await.as_ref() {
            return Ok(library.clone());
        }

        let mut slot = self.zotero.write().await;
        // Re-check: another task may have connected while this one waited.
        if let Some(library) = slot.as_ref() {
            return Ok(library.clone());
        }

        let http = yaz_core::net::http_client()
            .map_err(|error| CommandError::new("zotero-error-http", error))?;
        let config = yaz_zotero::Config {
            data_dir: self.zotero_data_dir.read().await.clone(),
            scratch: Utf8PathBuf::from_path_buf(std::env::temp_dir())
                .unwrap_or_else(|_| Utf8PathBuf::from(".")),
            remote: self.zotero_remote.get().cloned(),
            web: self.zotero_web.get().cloned(),
        };
        let library = Arc::new(Library::connect(&config, http).await);
        *slot = Some(library.clone());
        Ok(library)
    }

    /// Load every bundled core plugin, granting what its manifest declares.
    ///
    /// Core plugins are enabled by default ([ADR-0005]); a user who does not use
    /// Zotero can disable the plugin, which is the granularity that decision
    /// chose. A malformed bundled manifest is a build error in disguise, so it
    /// is logged loudly rather than silently skipped.
    ///
    /// [ADR-0005]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0005-extensibility-tiers.md
    pub async fn load_core_plugins(&self) -> Vec<CorePlugin> {
        let mut loaded = Vec::new();
        for source in CORE_MANIFESTS {
            match serde_json::from_str::<yaz_plugin::Manifest>(source) {
                Ok(manifest) => {
                    let capabilities: Vec<String> = manifest
                        .capabilities
                        .iter()
                        .map(|c| c.id().to_owned())
                        .collect();
                    let tools: Vec<String> = manifest
                        .provides
                        .tools
                        .iter()
                        .map(|tool| tool.name.clone())
                        .collect();
                    self.load(&manifest.id, manifest.capabilities.clone()).await;
                    self.declared_tools
                        .write()
                        .await
                        .insert(manifest.id.clone(), tools.clone());
                    let writing: Vec<String> = manifest
                        .provides
                        .tools
                        .iter()
                        .filter(|tool| tool.writes)
                        .map(|tool| tool.name.clone())
                        .collect();
                    self.writing_tools
                        .write()
                        .await
                        .insert(manifest.id.clone(), writing);
                    if let Some(updates) = manifest.updates.clone() {
                        self.updates
                            .write()
                            .await
                            .insert(manifest.id.clone(), updates);
                    }
                    tracing::info!(
                        plugin = %manifest.id,
                        capabilities = ?capabilities,
                        tools = ?tools,
                        "core plugin loaded"
                    );
                    loaded.push(CorePlugin {
                        id: manifest.id,
                        name: manifest.name,
                        description: manifest.description,
                        icon: manifest.icon,
                        version: manifest.version.to_string(),
                        capabilities,
                        tools,
                        updates: manifest.updates,
                    });
                }
                Err(error) => {
                    tracing::error!(%error, "a bundled core plugin manifest did not parse");
                }
            }
        }
        loaded
    }

    /// Where a plugin's updates come from, as its manifest declares them.
    ///
    /// Held for the same reason the tool declarations are: the manifest is
    /// parsed once at load and the update check happens much later, when
    /// somebody presses the button.
    pub async fn updates_for(&self, plugin_id: &str) -> Option<yaz_plugin::Updates> {
        self.updates.read().await.get(plugin_id).cloned()
    }

    /// Whether a plugin's manifest declares a tool by this name.
    ///
    /// The check that makes `provides.tools` mean something. A plugin
    /// registering a tool it never declared is refused here, on the way to the
    /// MCP server, so the manifest cannot say less than the plugin does — and
    /// a registry reading manifests can answer "what does this add to yaz?"
    /// without running anything ([ADR-0022]).
    ///
    /// [ADR-0022]: https://github.com/texyaz/yaz/blob/main/docs/adr/0022-mcp-and-tool-declaration.md
    pub async fn declares_tool(&self, plugin_id: &str, name: &str) -> bool {
        self.declared_tools
            .read()
            .await
            .get(plugin_id)
            .is_some_and(|tools| tools.iter().any(|tool| tool == name))
    }

    /// Whether a declared tool changes the document, per the manifest.
    pub async fn tool_writes(&self, plugin_id: &str, name: &str) -> bool {
        self.writing_tools
            .read()
            .await
            .get(plugin_id)
            .is_some_and(|tools| tools.iter().any(|tool| tool == name))
    }

    /// Ensure an item exists in the project bibliography, and return its key.
    ///
    /// [ADR-0008] makes the project `.bib` the compile-time source of truth, so
    /// this copies the entry into the project rather than pointing at the
    /// library — a document must build on a co-author's machine that has never
    /// had Zotero installed.
    ///
    /// The read-modify-write happens here rather than in the plugin because it
    /// is one operation: a plugin doing it over three separate brokered calls
    /// could interleave with itself and lose an entry.
    ///
    /// [ADR-0008]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0008-zotero-integration.md
    // The person's key is the eighth: one more argument, not a struct that
    // every caller would have to build for one call.
    #[allow(clippy::too_many_arguments)]
    pub async fn ensure_in_bibliography(
        &self,
        plugin_id: &str,
        root: &Utf8Path,
        item_key: &str,
        bibliography: Option<String>,
        scheme: yaz_zotero::bib::KeyScheme,
        fields: yaz_zotero::bib::Fields,
        person: Option<&yaz_zotero::local_api::WebAccount>,
    ) -> Result<CitationKey> {
        self.authorise(plugin_id, &Request::Zotero).await?;

        let relative = bibliography.unwrap_or_else(|| "references.bib".to_owned());
        let bib_path = root.join(&relative);

        // The write is authorised separately and explicitly. Holding the Zotero
        // capability must not imply permission to write to the disk.
        self.authorise(plugin_id, &Request::FsWrite(&bib_path))
            .await?;

        let library = self.library_for(person).await?;
        // A lookup, not a search. Search matches titles and creator surnames, so
        // passing a key to it finds nothing at all — this originally did exactly
        // that, and every citation insert failed until a test caught it.
        let item = library
            .find(item_key)
            .await
            .map_err(zotero_error)?
            .ok_or_else(|| CommandError::new("zotero-error-item-not-found", item_key))?;

        let existing = std::fs::read_to_string(bib_path.as_std_path()).unwrap_or_default();
        let taken = yaz_zotero::bib::existing_keys(&existing);

        // Already written for this item? Found by the Zotero item recorded in
        // the entry rather than by what the entry is called, so an author who
        // renamed a key by hand does not get a second copy of the same work the
        // next time they cite it.
        if let Some(key) = yaz_zotero::bib::entry_for_item(&existing, item_key) {
            return Ok(CitationKey {
                key,
                added: false,
                bibliography: relative,
                is_authoritative: item.citation_key.is_some(),
            });
        }

        let base = match scheme {
            // Zotero's own identifier: unique by construction, so there is
            // nothing to disambiguate and nothing to collide with.
            yaz_zotero::bib::KeyScheme::ItemKey => item.key.clone(),
            // Better BibTeX's where the library gave us one, and the generated
            // key where it did not — which is what happens without BBT
            // installed, and is better than refusing to cite.
            yaz_zotero::bib::KeyScheme::BetterBibtex => item
                .citation_key
                .clone()
                .unwrap_or_else(|| yaz_zotero::bib::generate_key(&item)),
            yaz_zotero::bib::KeyScheme::Readable => yaz_zotero::bib::generate_key(&item),
        };

        // An entry under this name that is *not* this item — two works by the
        // same author in the same year — still needs a suffix.
        if taken.contains(&base) && scheme == yaz_zotero::bib::KeyScheme::ItemKey {
            return Ok(CitationKey {
                key: base,
                added: false,
                bibliography: relative,
                is_authoritative: item.citation_key.is_some(),
            });
        }

        let key = yaz_zotero::bib::disambiguate(&base, &taken);
        let entry = yaz_zotero::bib::to_bibtex(&item, &key, fields);

        // Separate entries with a blank line, without introducing one at the
        // top of a file that did not exist a moment ago.
        let mut contents = existing;
        if !contents.is_empty() {
            if !contents.ends_with('\n') {
                contents.push('\n');
            }
            contents.push('\n');
        }
        contents.push_str(&entry);

        if let Some(parent) = bib_path.parent() {
            std::fs::create_dir_all(parent.as_std_path())
                .map_err(|error| CommandError::new("zotero-error-io", error))?;
        }
        std::fs::write(bib_path.as_std_path(), contents)
            .map_err(|error| CommandError::new("zotero-error-io", error))?;

        Ok(CitationKey {
            key,
            added: true,
            bibliography: relative,
            is_authoritative: item.citation_key.is_some(),
        })
    }

    /// Rewrite every entry this wrote, from what Zotero says now.
    ///
    /// An entry copied into a `.bib` is a snapshot: correcting a title in
    /// Zotero never reaches a document that already cited it. This is the
    /// explicit pull that fixes that — explicit because it rewrites a file the
    /// author may have edited by hand, and doing that in the background is how
    /// somebody loses a correction they made and never told us about.
    ///
    /// Only entries recording a Zotero item are touched. A reference typed by
    /// hand has none, so it is not in the list and cannot be overwritten.
    pub async fn refresh_bibliography(
        &self,
        plugin_id: &str,
        root: &Utf8Path,
        bibliography: Option<String>,
        fields: yaz_zotero::bib::Fields,
        person: Option<&yaz_zotero::local_api::WebAccount>,
    ) -> Result<BibliographyRefresh> {
        self.authorise(plugin_id, &Request::Zotero).await?;

        let relative = bibliography.unwrap_or_else(|| "references.bib".to_owned());
        let bib_path = root.join(&relative);
        self.authorise(plugin_id, &Request::FsWrite(&bib_path))
            .await?;

        let mut contents = std::fs::read_to_string(bib_path.as_std_path())
            .map_err(|error| CommandError::new("zotero-error-io", error))?;

        let library = self.library_for(person).await?;
        let recorded = yaz_zotero::bib::recorded_items(&contents);
        let mut updated = 0usize;
        let mut missing = Vec::new();

        for (item_key, citation_key) in recorded {
            let Some(item) = library.find(&item_key).await.map_err(zotero_error)? else {
                // Gone from the library, or in a library this source cannot
                // see. Left exactly as it is: deleting somebody's reference
                // because we could not find it would be the worst possible
                // answer.
                missing.push(citation_key);
                continue;
            };
            let entry = yaz_zotero::bib::to_bibtex(&item, &citation_key, fields);
            if let Some(next) = yaz_zotero::bib::replace_entry(&contents, &citation_key, &entry) {
                if next != contents {
                    contents = next;
                    updated += 1;
                }
            }
        }

        if updated > 0 {
            std::fs::write(bib_path.as_std_path(), &contents)
                .map_err(|error| CommandError::new("zotero-error-io", error))?;
        }

        Ok(BibliographyRefresh {
            updated,
            missing,
            bibliography: relative,
        })
    }

    /// Drop the cached library so the next call re-probes.
    ///
    /// A user who starts Zotero mid-session should not have to restart yaz to be
    /// upgraded from the offline copy to the live library.
    pub async fn reconnect_zotero(&self) {
        *self.zotero.write().await = None;
        self.personal_zotero.write().await.clear();
    }

    /// The Zotero item a `.bib` of the open project links this citation key
    /// to (see `yaz_zotero::bib::linked_item`), if one does.
    ///
    /// Reads the project's `.bib` files, not the folders below `build/` or
    /// a data folder: a bibliography is near the top, and a project with
    /// thousands of data files must not be walked for every click.
    pub(crate) async fn linked_in_bibliography(
        &self,
        citation_key: &str,
    ) -> Option<yaz_zotero::reveal::Location> {
        let roots = self.project_roots.read().await.clone();
        for (root, _) in roots {
            let walk = ignore::WalkBuilder::new(root.as_std_path())
                .max_depth(Some(3))
                .filter_entry(|entry| {
                    let name = entry.file_name().to_string_lossy();
                    !(name == "build" || name == "40_data" || name == "node_modules")
                })
                .build();
            for entry in walk.filter_map(std::result::Result::ok) {
                let path = entry.path();
                if path.extension().is_none_or(|extension| extension != "bib") {
                    continue;
                }
                let Ok(text) = std::fs::read_to_string(path) else {
                    continue;
                };
                if let Some((group, item_key)) = yaz_zotero::bib::linked_item(&text, citation_key) {
                    return Some(yaz_zotero::reveal::Location {
                        item_key,
                        library: group.map_or(yaz_zotero::reveal::LibraryRef::User, |group| {
                            yaz_zotero::reveal::LibraryRef::Group(group)
                        }),
                    });
                }
            }
        }
        None
    }

    /// The library for this person: their own on zotero.org when the request
    /// named their key, otherwise the server's.
    ///
    /// # Why per person
    ///
    /// Whoever is signed in sees what the key reads. A server key that reads
    /// the owner's personal library would show it to every co-author, so the
    /// server's own key is meant to read only the shared groups, and each
    /// person brings theirs: one key per person, made once, which the door
    /// (papertool) holds and hands on with every request. yaz only ever reads
    /// with it — every request this sends is a `GET`.
    pub(crate) async fn library_for(
        &self,
        person: Option<&yaz_zotero::local_api::WebAccount>,
    ) -> Result<Arc<Library>> {
        let Some(account) = person else {
            return self.library().await;
        };
        if let Some(library) = self.personal_zotero.read().await.get(account) {
            return Ok(library.clone());
        }
        let http = yaz_core::net::http_client()
            .map_err(|error| CommandError::new("zotero-error-http", error))?;
        let config = yaz_zotero::Config {
            data_dir: None,
            scratch: Utf8PathBuf::from_path_buf(std::env::temp_dir())
                .unwrap_or_else(|_| Utf8PathBuf::from(".")),
            remote: None,
            web: Some(account.clone()),
        };
        let library = Arc::new(Library::connect(&config, http).await);
        let mut cache = self.personal_zotero.write().await;
        // Bounded: one entry per person, and a key that changes leaves its
        // old entry behind; a full cache starts over rather than growing.
        if cache.len() >= 64 {
            cache.clear();
        }
        cache.insert(account.clone(), library.clone());
        Ok(library)
    }
}

/// The header the door in front of a web server names a person's zotero.org
/// key in. The web server passes it on to the command as an invoke header;
/// nothing a page sends as an argument can set it.
pub const PERSON_ZOTERO_HEADER: &str = "x-yaz-zotero-key";

/// The person's own zotero.org key, when the request carried one.
fn person_of(request: &tauri::ipc::Request<'_>) -> Option<yaz_zotero::local_api::WebAccount> {
    request
        .headers()
        .get(PERSON_ZOTERO_HEADER)?
        .to_str()
        .ok()
        .and_then(yaz_zotero::local_api::WebAccount::new)
}

fn denied_error(denied: &Denied) -> CommandError {
    let detail = denied.reason();
    // Each arm constructs its own error rather than selecting a key and
    // constructing once. That is slightly more verbose and it is what makes the
    // keys visible to `scripts/check-i18n.mjs`, which matches literal arguments
    // to `CommandError::new` — a key computed into a variable is a key nothing
    // verifies (ADR-0011).
    //
    // `Denied` is `#[non_exhaustive]`, so a future variant lands in the final
    // arm. It maps to the *most* restrictive explanation rather than a
    // friendlier one: a refusal nobody has written a message for should not be
    // described as something milder than it is.
    match denied {
        Denied::NotDeclared => CommandError::new("capability-error-not-declared", detail),
        Denied::NotGranted => CommandError::new("capability-error-not-granted", detail),
        Denied::OutOfScope => CommandError::new("capability-error-out-of-scope", detail),
        _ => CommandError::new("capability-error-not-declared", detail),
    }
}

fn zotero_error(error: yaz_zotero::Error) -> CommandError {
    CommandError::new(error.message_key(), error)
}

/// How the library is currently being read, for the interface to display.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoteroStatus {
    /// Stable identifier of the active source.
    source: String,
    /// Message key naming the source.
    source_key: String,
    /// Whether the source reflects the library as it is right now.
    is_live: bool,
    /// Whether citation keys come from a source that owns them.
    keys_are_authoritative: bool,
    /// The data directory in use, when reading offline.
    data_dir: Option<String>,
    /// Why no source is available, when none is.
    detail: Option<String>,
    /// What probing the live source found, whatever the outcome.
    ///
    /// Reported separately from `source` because "Zotero is running but its
    /// local API is switched off" is a thing the user can fix, and it is
    /// invisible if all they are told is that the library is being read offline.
    live_status_key: String,
    /// Whether a live source was tried and then demoted after failing.
    was_demoted: bool,
    /// Whether Zotero is running and answering.
    ///
    /// Deliberately separate from `is_live`. Queries read a copy of the
    /// database because that is two hundred times faster and covers every
    /// library, so the *source* is offline while the *data* is current — and
    /// what makes it current is Zotero being the thing that last wrote the file
    /// this copy came from.
    zotero_running: bool,
    /// How many libraries the live API reported, personal plus groups.
    library_count: usize,
}

/// A library item as the picker shows it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoteroItemDto {
    key: String,
    citation_key: Option<String>,
    item_type: String,
    title: String,
    creators: Vec<String>,
    year: Option<i32>,
    container: Option<String>,
}

/// A marked passage as the picker shows it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoteroAnnotationDto {
    key: String,
    item_key: String,
    kind: String,
    /// Message key naming the kind.
    kind_key: String,
    text: String,
    comment: Option<String>,
    color: Option<String>,
    page_label: Option<String>,
    /// Whether this is text that can be quoted, as opposed to an ink or image
    /// mark, or the reader's own note.
    is_quotable: bool,
}

/// What a refresh changed.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BibliographyRefresh {
    /// How many entries were rewritten.
    updated: usize,
    /// Citation keys whose Zotero item could not be found, left untouched.
    missing: Vec<String>,
    /// Which file was walked.
    bibliography: String,
}

/// Rewrite every Zotero entry in the project bibliography from the library.
#[tauri::command]
pub async fn plugin_zotero_refresh_bibliography(
    plugin_id: String,
    root: String,
    bibliography: Option<String>,
    fields: Option<yaz_zotero::bib::Fields>,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<BibliographyRefresh> {
    host.refresh_bibliography(
        &plugin_id,
        &Utf8PathBuf::from(root),
        bibliography,
        fields.unwrap_or_default(),
        person_of(&request).as_ref(),
    )
    .await
}

/// Which source is answering, and whether it is current.
#[tauri::command]
pub async fn plugin_zotero_status(
    plugin_id: String,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<ZoteroStatus> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    let library = host.library_for(person_of(&request).as_ref()).await?;
    let source = library.source();
    Ok(ZoteroStatus {
        source: source_id(source).to_owned(),
        source_key: source.status_key().to_owned(),
        is_live: source.is_live(),
        keys_are_authoritative: library.keys_are_authoritative(),
        data_dir: library.data_dir.as_ref().map(|d| d.path.to_string()),
        detail: library.failure.clone(),
        live_status_key: library.live_status.message_key().to_owned(),
        was_demoted: library.was_demoted(),
        zotero_running: library.zotero_is_running(),
        library_count: library.library_count,
    })
}

fn source_id(source: ActiveSource) -> &'static str {
    match source {
        ActiveSource::BetterBibTeX => "better-bibtex",
        ActiveSource::LocalApi => "local-api",
        ActiveSource::ExportedBib => "exported-bib",
        ActiveSource::Sqlite => "sqlite",
        ActiveSource::WebLibrary => "web",
        ActiveSource::None => "none",
    }
}

/// Search the library, or list recent items for an empty query.
#[tauri::command]
pub async fn plugin_zotero_search(
    plugin_id: String,
    query: String,
    limit: usize,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<Vec<ZoteroItemDto>> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    let library = host.library_for(person_of(&request).as_ref()).await?;
    // Bounded here rather than trusting the caller: an unbounded limit from the
    // webview would let a plugin pull an entire library across the IPC boundary
    // in one call.
    let limit = limit.clamp(1, 200);
    let items = library.search(&query, limit).await.map_err(zotero_error)?;

    Ok(items
        .into_iter()
        .map(|item| ZoteroItemDto {
            key: item.key,
            citation_key: item.citation_key,
            item_type: item.item_type,
            title: item.title,
            creators: item.creators,
            year: item.year,
            container: item.container,
        })
        .collect())
}

/// Every passage a reader marked in an item.
#[tauri::command]
pub async fn plugin_zotero_annotations(
    plugin_id: String,
    item_key: String,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<Vec<ZoteroAnnotationDto>> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    let library = host.library_for(person_of(&request).as_ref()).await?;
    let annotations = library.annotations(&item_key).await.map_err(zotero_error)?;

    Ok(annotations
        .into_iter()
        .map(|a| ZoteroAnnotationDto {
            is_quotable: a.has_quotable_text(),
            // Normalised here so the frontend never has to know that Zotero
            // writes `-` for an unpaginated attachment.
            page_label: a.meaningful_page_label().map(str::to_owned),
            kind: format!("{:?}", a.kind).to_lowercase(),
            kind_key: a.kind.label_key().to_owned(),
            key: a.key,
            item_key: a.item_key,
            text: a.text,
            comment: a.comment,
            color: a.color,
        })
        .collect())
}

/// The result of ensuring an item is citable from this project.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CitationKey {
    /// The key to use in `\cite{...}`.
    key: String,
    /// Whether the entry was appended to the bibliography by this call.
    added: bool,
    /// The bibliography file, relative to the project root.
    bibliography: String,
    /// Whether the key came from a source that owns citation keys.
    is_authoritative: bool,
}

/// Ensure an item exists in the project bibliography, and return its key.
///
/// [ADR-0008] makes the project `.bib` the compile-time source of truth, so this
/// copies the entry into the project rather than pointing at the library — a
/// document must build on a co-author's machine that has never had Zotero
/// installed.
///
/// The read-modify-write happens here rather than in the plugin because it is
/// one operation: a plugin doing it over three separate brokered calls could
/// interleave with itself and lose an entry.
///
/// [ADR-0008]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0008-zotero-integration.md
#[tauri::command]
// A command's arguments are what the page sends, named; the request is the eighth.
#[allow(clippy::too_many_arguments)]
pub async fn plugin_zotero_ensure_in_bibliography(
    plugin_id: String,
    root: String,
    item_key: String,
    bibliography: Option<String>,
    scheme: Option<yaz_zotero::bib::KeyScheme>,
    fields: Option<yaz_zotero::bib::Fields>,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<CitationKey> {
    host.ensure_in_bibliography(
        &plugin_id,
        &Utf8PathBuf::from(root),
        &item_key,
        bibliography,
        scheme.unwrap_or_default(),
        fields.unwrap_or_default(),
        person_of(&request).as_ref(),
    )
    .await
}

/// Re-probe the Zotero sources.
#[tauri::command]
pub async fn plugin_zotero_reconnect(
    plugin_id: String,
    host: tauri::State<'_, PluginHost>,
) -> Result<()> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    host.reconnect_zotero().await;
    Ok(())
}

/// Whether Zotero is installed, wherever its installer puts it.
///
/// Asked before offering to start it: an offer that fails is worse than no
/// offer, and "Zotero is not running" and "Zotero is not on this machine" want
/// different things said about them.
#[tauri::command]
pub async fn plugin_zotero_installed(
    plugin_id: String,
    host: tauri::State<'_, PluginHost>,
) -> Result<bool> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    // A Zotero on another machine cannot be started from here, so offering to
    // would be a button that starts the wrong program, or none.
    Ok(!host.zotero_is_remote() && yaz_zotero::launch::installed().is_some())
}

/// Start Zotero.
///
/// Takes no path, deliberately. A command that ran a program a plugin named
/// would be a general-purpose process launcher wearing a citation manager's
/// name; this one can only ever start the Zotero the discovery in `yaz-zotero`
/// found (ADR-0006).
#[tauri::command]
pub async fn plugin_zotero_launch(
    plugin_id: String,
    host: tauri::State<'_, PluginHost>,
) -> Result<()> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    if host.zotero_is_remote() {
        return Err(zotero_error(yaz_zotero::Error::NotRunning));
    }
    yaz_zotero::launch::launch().map_err(zotero_error)?;
    Ok(())
}

/// Select the item behind a citation key in Zotero.
///
/// Takes a citation key, never a URL. The link is built in `yaz-zotero` from an
/// item key it has validated and the library the database says it is in, so a
/// plugin can make this open Zotero and nothing else (ADR-0006).
///
/// Not found when no item in the library carries the key — a reference typed by
/// hand into the `.bib`, or a library without Zotero's `citationKey` field.
/// On the web server the link comes back for the page to open.
#[tauri::command]
pub async fn plugin_zotero_reveal(
    plugin_id: String,
    citation_key: String,
    target: Option<String>,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<Revealed> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    // The entry's own link first: exact, and no library needs asking.
    let found = match host.linked_in_bibliography(&citation_key).await {
        Some(location) => vec![location],
        None => host
            .library_for(person_of(&request).as_ref())
            .await?
            .locate_citation_key(&citation_key)
            .await
            .map_err(zotero_error)?,
    };
    let Some(first) = found.first() else {
        return Ok(Revealed::missing());
    };
    if host.links_in_browser() {
        // The person chose where a source opens: zotero.org, or the Zotero
        // on their own machine. Only the word is theirs; the link is built
        // here from keys the library gave.
        let web = (target.as_deref() == Some("web"))
            .then(|| yaz_zotero::reveal::web_uri(first.library, &first.item_key))
            .flatten();
        return Ok(Revealed {
            found: true,
            open: web.or_else(|| yaz_zotero::reveal::select_uri(first)),
        });
    }
    yaz_zotero::reveal::reveal(first).map_err(zotero_error)?;
    Ok(Revealed {
        found: true,
        open: None,
    })
}

/// One highlight, as a plugin sees it: where it is and what it says.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoteroHighlightDto {
    /// The annotation key, as written in `\ai[KEY]{…}`.
    pub key: String,
    /// The PDF it is drawn on.
    pub attachment_key: String,
    /// One-based page, when the annotation has one.
    pub page: Option<u32>,
    /// Citation key of the source, when Zotero has one.
    pub citation_key: Option<String>,
    /// The highlighted passage.
    pub text: Option<String>,
    /// The comment on it.
    pub comment: Option<String>,
    /// Its colour, e.g. `#a28ae5`.
    pub color: Option<String>,
}

/// Look up one highlight by its annotation key, without opening anything.
///
/// For checking that a key an agent proposes really is a highlight before it
/// goes into the document (ADR-0038), and for listing what backs a sentence.
/// `null` when the library has no annotation with that key.
#[tauri::command]
pub async fn plugin_zotero_highlight(
    plugin_id: String,
    annotation_key: String,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<Option<ZoteroHighlightDto>> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    let library = host.library_for(person_of(&request).as_ref()).await?;
    let found = library
        .locate_annotation(&annotation_key)
        .await
        .map_err(zotero_error)?;
    Ok(found.into_iter().next().map(|location| ZoteroHighlightDto {
        key: location.annotation_key,
        attachment_key: location.attachment_key,
        page: location.page,
        citation_key: location.citation_key,
        text: location.text,
        comment: location.comment,
        color: location.color,
    }))
}

/// Open Zotero at the highlight that backs a sentence (ADR-0037).
///
/// Takes annotation keys from a `\ai[KEY]{…}` or `\proofed[KEY]{…}` marker,
/// never a URL: the `zotero://open-pdf` link is built in `yaz-zotero` from keys
/// it has validated and the attachment, page and library the database gives.
///
/// With several keys, `citation_key` picks the one whose source the cursor is
/// on; without a match the first key that resolves wins. `false` when none of
/// the keys is an annotation in the library.
#[tauri::command]
pub async fn plugin_zotero_reveal_annotation(
    plugin_id: String,
    annotation_keys: Vec<String>,
    citation_key: Option<String>,
    root: Option<String>,
    target: Option<String>,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<Revealed> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    let library = host.library_for(person_of(&request).as_ref()).await?;
    let mut found = Vec::new();
    for key in annotation_keys.iter().take(32) {
        if let Some(first) = library
            .locate_annotation(key)
            .await
            .map_err(zotero_error)?
            .into_iter()
            .next()
        {
            found.push(first);
        }
    }
    let chosen = citation_key
        .as_deref()
        .and_then(|wanted| {
            found
                .iter()
                .find(|location| location.citation_key.as_deref() == Some(wanted))
        })
        .or_else(|| found.first());
    let Some(chosen) = chosen else {
        return Ok(Revealed::missing());
    };
    let data_dir = library.data_dir.as_ref().map(|dir| dir.path.clone());
    // The window's project, for its reader template. One host serves several
    // windows, so the caller says which; reading its `yaz.toml` is then the
    // same check as every other project read. A root that is not an open
    // project, or a plugin without project access, gets no reader: Zotero
    // opens as it always did.
    let mut reader = None;
    if let Some(root) = root.map(Utf8PathBuf::from) {
        let settings = root.join(yaz_core::project::ProjectSettings::FILE_NAME);
        if host
            .authorise(&plugin_id, &Request::FsRead(&settings))
            .await
            .is_ok()
        {
            reader = reader_template(&root);
        }
    }
    if host.links_in_browser() {
        // Where the person chose to read: zotero.org shows the PDF's item,
        // their own Zotero opens the PDF at the mark, and otherwise the
        // project's reader where it names one.
        let chosen_place = match target.as_deref() {
            Some("web") => {
                yaz_zotero::reveal::web_uri(chosen.library, &chosen.attachment_key)
            }
            Some("app") => yaz_zotero::reveal::open_pdf_uri(chosen),
            _ => None,
        };
        if chosen_place.is_some() {
            return Ok(Revealed {
                found: true,
                open: chosen_place,
            });
        }
        return Ok(Revealed {
            found: true,
            open: yaz_zotero::reveal::annotation_uri(
                chosen,
                data_dir.as_deref(),
                reader.as_deref(),
                true,
            ),
        });
    }
    yaz_zotero::reveal::reveal_annotation_with(chosen, data_dir.as_deref(), reader.as_deref())
        .map_err(zotero_error)?;
    Ok(Revealed {
        found: true,
        open: None,
    })
}

/// The reader for PDFs that are not on this machine, from the open project's
/// `yaz.toml`: `[plugins."com.yaz.zotero"] reader = "https://…{attachment}…"`.
///
/// Read from the window's open project — a path, never a URL, from the
/// caller — and validated in `yaz-zotero` before anything is opened (ADR-0006). A tool that
/// keeps a paper's group PDFs on its own server writes it there.
fn reader_template(root: &Utf8Path) -> Option<String> {
    let settings = yaz_core::project::ProjectSettings::load(root).ok()?;
    settings
        .plugins
        .get("com.yaz.zotero")?
        .get("reader")?
        .as_str()
        .map(str::to_owned)
}

/// What a plugin has stored, or `null` where it has stored nothing.
///
/// Namespaced by plugin id and not by anything the caller says: `plugin_id` is
/// the identity the runtime instantiated this plugin under, so a plugin reads
/// its own settings and has no way to name another's. That is the same boundary
/// every other capability is drawn on (ADR-0006), and it is why this takes no
/// path and no key beyond the plugin's own.
#[tauri::command]
pub fn plugin_get_settings(plugin_id: String) -> Result<Option<serde_json::Value>> {
    let directory = yaz_core::settings::config_dir()
        .ok_or_else(|| CommandError::new("error-fs-not-found", "no configuration directory"))?;
    Ok(yaz_core::settings::Settings::load(&directory)
        .plugins
        .get(&plugin_id)
        .cloned())
}

/// Store what a plugin wants to remember.
///
/// The value is opaque: this side cannot know what a Zotero bridge or a Citavi
/// bridge wants to keep, so it is carried as JSON and never interpreted.
#[tauri::command]
pub fn plugin_set_settings(plugin_id: String, value: serde_json::Value) -> Result<()> {
    let directory = yaz_core::settings::config_dir()
        .ok_or_else(|| CommandError::new("error-fs-not-found", "no configuration directory"))?;
    let mut settings = yaz_core::settings::Settings::load(&directory);
    settings.plugins.insert(plugin_id, value);
    settings.save(&directory)?;
    Ok(())
}

/// What a plugin has stored about the open project.
///
/// The other half of [`plugin_get_settings`]. Which Todoist project a paper is
/// linked to belongs to the paper rather than to the machine, so it lives in
/// `yaz.toml` beside the engine and travels with the project (ADR-0026).
///
/// JSON at this boundary though TOML on disk: a plugin should not have to know
/// which file format its host happens to use.
#[tauri::command]
pub async fn plugin_get_project_settings(
    plugin_id: String,
    root: String,
    host: tauri::State<'_, PluginHost>,
) -> Result<Option<serde_json::Value>> {
    let root = Utf8PathBuf::from(root);
    // Reading the project's own settings file is inside the project, so the
    // check is the one every other project read makes.
    host.authorise(&plugin_id, &Request::FsRead(&root)).await?;

    let settings = yaz_core::project::ProjectSettings::load(&root)?;
    let Some(stored) = settings.plugins.get(&plugin_id) else {
        return Ok(None);
    };
    Ok(Some(serde_json::to_value(stored).map_err(|error| {
        CommandError::new("error-project-settings", error)
    })?))
}

/// Store what a plugin wants to remember about the open project.
#[tauri::command]
pub async fn plugin_set_project_settings(
    plugin_id: String,
    root: String,
    value: serde_json::Value,
    host: tauri::State<'_, PluginHost>,
) -> Result<()> {
    let root = Utf8PathBuf::from(root);
    let file = root.join(yaz_core::project::ProjectSettings::FILE_NAME);
    host.authorise(&plugin_id, &Request::FsWrite(&file)).await?;

    let stored: toml::Value = serde_json::from_value(value)
        .map_err(|error| CommandError::new("error-project-settings", error))?;
    yaz_core::project::ProjectSettings::update(&root, |settings| {
        settings.plugins.insert(plugin_id, stored)
    })?;
    Ok(())
}

/// Where a plugin's credential lives, in the operating system's terms.
///
/// The plugin id is the account, so two plugins cannot reach each other's — and
/// the id is the one the runtime instantiated the plugin under, never something
/// the caller passes (ADR-0026).
fn credential_for(plugin_id: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("yaz", plugin_id)
}

/// Whether this plugin has a credential stored.
///
/// Deliberately not "what is it". A plugin needs to know whether to ask the
/// user to sign in; it never needs the secret itself, because it does not make
/// the request that spends it.
#[tauri::command]
pub async fn plugin_has_credential(
    plugin_id: String,
    host: tauri::State<'_, PluginHost>,
) -> Result<bool> {
    host.authorise(&plugin_id, &Request::Credential).await?;
    let entry =
        credential_for(&plugin_id).map_err(|error| CommandError::new("error-keychain", error))?;
    match entry.get_password() {
        Ok(_) => Ok(true),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(error) => Err(CommandError::new("error-keychain", error)),
    }
}

/// Store this plugin's credential, or forget it when given nothing.
#[tauri::command]
pub async fn plugin_set_credential(
    plugin_id: String,
    secret: Option<String>,
    host: tauri::State<'_, PluginHost>,
) -> Result<()> {
    host.authorise(&plugin_id, &Request::Credential).await?;
    let entry =
        credential_for(&plugin_id).map_err(|error| CommandError::new("error-keychain", error))?;

    match secret {
        Some(secret) if !secret.trim().is_empty() => entry
            .set_password(secret.trim())
            .map_err(|error| CommandError::new("error-keychain", error)),
        _ => match entry.delete_credential() {
            // Forgetting something that was not there is the outcome the caller
            // wanted, not a failure.
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(CommandError::new("error-keychain", error)),
        },
    }
}

/// Make an HTTP request on a plugin's behalf, spending its stored credential.
///
/// The secret never crosses into the webview. A plugin says *which* request to
/// make and this side adds the authorisation — so a plugin holding a Todoist
/// credential can spend it against the hosts its manifest declared and cannot
/// read it, copy it, or send it anywhere else (ADR-0026).
#[tauri::command]
pub async fn plugin_fetch_with_credential(
    plugin_id: String,
    url: String,
    method: Option<String>,
    body: Option<serde_json::Value>,
    host: tauri::State<'_, PluginHost>,
) -> Result<serde_json::Value> {
    host.authorise(&plugin_id, &Request::Credential).await?;

    let parsed =
        url::Url::parse(&url).map_err(|error| CommandError::new("error-invalid-url", error))?;
    let target = parsed
        .host_str()
        .ok_or_else(|| CommandError::new("error-invalid-url", &url))?
        .to_owned();
    // The host is checked separately and explicitly: holding a credential must
    // not imply permission to reach anywhere with it.
    host.authorise(&plugin_id, &Request::Net { host: &target })
        .await?;

    let entry =
        credential_for(&plugin_id).map_err(|error| CommandError::new("error-keychain", error))?;
    let secret = entry
        .get_password()
        .map_err(|error| CommandError::new("error-no-credential", error))?;

    let client = yaz_core::net::http_client()
        .map_err(|error| CommandError::new("error-http-client", error))?;
    let verb = method.unwrap_or_else(|| "GET".to_owned()).to_uppercase();
    let mut request = match verb.as_str() {
        "POST" => client.post(parsed),
        "DELETE" => client.delete(parsed),
        _ => client.get(parsed),
    }
    .bearer_auth(secret);

    if let Some(body) = body {
        request = request.json(&body);
    }

    let response = request
        .send()
        .await
        .map_err(|error| CommandError::new("error-http", error))?;

    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| CommandError::new("error-http", error))?;

    if !status.is_success() {
        // The service's own words, which say far more than "request failed" —
        // an expired token and a project that no longer exists are different
        // problems with different fixes.
        return Err(CommandError::new(
            "error-http-status",
            format!("{status}: {text}"),
        ));
    }

    // An empty body is a successful call that returned nothing, which is what
    // Todoist answers a completion with.
    if text.trim().is_empty() {
        return Ok(serde_json::Value::Null);
    }
    serde_json::from_str(&text).map_err(|error| CommandError::new("error-http", error))
}

/// Every bundled plugin, with the capabilities its manifest declares.
///
/// Note there is no command to *grant* capabilities. The frontend can ask what
/// is loaded; it cannot ask for more.
#[tauri::command]
pub async fn plugin_list(host: tauri::State<'_, PluginHost>) -> Result<Vec<CorePlugin>> {
    Ok(host.load_core_plugins().await)
}

/// Point the Zotero bridge at a specific data directory.
///
/// Discovery is right for almost everyone, but a machine can hold several Zotero
/// profiles pointing at different libraries — and choosing the wrong one does not
/// fail, it succeeds against an empty database and reports a library with no
/// items. This is the escape hatch for that, and passing `null` returns to
/// discovery.
#[tauri::command]
pub async fn plugin_set_zotero_data_dir(
    plugin_id: String,
    path: Option<String>,
    host: tauri::State<'_, PluginHost>,
    request: tauri::ipc::Request<'_>,
) -> Result<ZoteroStatus> {
    host.authorise(&plugin_id, &Request::Zotero).await?;
    host.set_zotero_data_dir(path.map(Utf8PathBuf::from)).await;
    plugin_zotero_status(plugin_id, host, request).await
}

/// Rescope filesystem capabilities to the project the user just opened.
///
/// `previous` is the project this window had open, so that it is given up and
/// nobody else's is: two browser tabs on one web server have different
/// projects open in the one plugin host ([ADR-0030]).
///
/// [ADR-0030]: https://github.com/texyaz/yaz/blob/main/docs/adr/0030-a-web-server-hosts-the-same-commands.md
#[tauri::command]
pub async fn plugin_set_project(
    root: Option<String>,
    previous: Option<String>,
    host: tauri::State<'_, PluginHost>,
) -> Result<()> {
    let root = root.map(Utf8PathBuf::from);
    let previous = previous.map(Utf8PathBuf::from);
    host.switch_project(previous.as_deref(), root.as_deref())
        .await;
    Ok(())
}

/// What a plugin was refused, so the user can inspect it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DenialDto {
    plugin_id: String,
    capability: String,
    target: String,
    reason: String,
}

/// Every capability refusal recorded for a plugin.
///
/// Invariant 4 of the broker is that denials are recorded in a log the user can
/// inspect; this is how they reach the interface.
#[tauri::command]
pub async fn plugin_denials(
    plugin_id: String,
    host: tauri::State<'_, PluginHost>,
) -> Result<Vec<DenialDto>> {
    let broker = host.broker(&plugin_id).await?;
    Ok(broker
        .denials()
        .into_iter()
        .map(|d| DenialDto {
            plugin_id: d.plugin_id,
            capability: d.capability,
            target: d.target,
            reason: d.reason.reason().to_owned(),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Build a Zotero library with one citable item, and point a host at it.
    ///
    /// This covers the whole path the picker drives — broker, library, BibTeX
    /// generation, the project's own `.bib`. Each piece is tested on its own
    /// elsewhere; what this checks is that they are wired to one another.
    async fn host_with_library(data_dir: &Utf8Path) -> PluginHost {
        let db = data_dir.join("zotero.sqlite");
        let connection = rusqlite::Connection::open(db.as_std_path()).unwrap();
        connection
            .execute_batch(
                r#"
        CREATE TABLE version (schema TEXT PRIMARY KEY, version INT NOT NULL);
        CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
        CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INT, key TEXT, dateAdded TEXT);
        CREATE TABLE fields (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
        CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value TEXT);
        CREATE TABLE itemData (itemID INT, fieldID INT, valueID INT);
        CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT, fieldMode INT);
        CREATE TABLE itemCreators (itemID INT, creatorID INT, creatorTypeID INT, orderIndex INT);
        CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INT, path TEXT);
        CREATE TABLE itemAnnotations (itemID INTEGER PRIMARY KEY, parentItemID INT, type INT,
            authorName TEXT, text TEXT, comment TEXT, color TEXT, pageLabel TEXT,
            sortIndex TEXT, position TEXT, isExternal INT);
        CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY, dateDeleted TEXT);
        INSERT INTO version VALUES ('userdata', 125);
        INSERT INTO itemTypes VALUES (1,'journalArticle');
        INSERT INTO items VALUES (10, 1, 'ITEMAAAA', '2024-01-02 10:00:00');
        INSERT INTO fields VALUES (1,'title'),(2,'date');
        INSERT INTO itemDataValues VALUES (100,'Cost & risk in 50% of BIM models'),(101,'2024-00-00 2024');
        INSERT INTO itemData VALUES (10,1,100),(10,2,101);
        INSERT INTO creators VALUES (200,'Anna','Müller',0);
        INSERT INTO itemCreators VALUES (10,200,1,0);
        "#,
            )
            .unwrap();

        let host = PluginHost::new();
        host.set_zotero_data_dir(Some(data_dir.to_path_buf())).await;
        host.load_core_plugins().await;
        host
    }

    /// A temporary library and project, as (library dir, project root).
    fn library_and_project() -> (
        tempfile::TempDir,
        tempfile::TempDir,
        Utf8PathBuf,
        Utf8PathBuf,
    ) {
        let library = tempfile::tempdir().unwrap();
        let project = tempfile::tempdir().unwrap();
        let library_dir = Utf8PathBuf::from_path_buf(library.path().to_path_buf()).unwrap();
        let project_root = Utf8PathBuf::from_path_buf(project.path().to_path_buf()).unwrap();
        (library, project, library_dir, project_root)
    }

    #[tokio::test]
    async fn citing_writes_a_usable_entry_into_the_project_bibliography() {
        let (_lib, _proj, library_dir, project_root) = library_and_project();
        let host = host_with_library(&library_dir).await;
        host.switch_project(None, Some(&project_root)).await;

        let result = host
            .ensure_in_bibliography(
                "com.yaz.zotero",
                &project_root,
                "ITEMAAAA",
                None,
                Default::default(),
                Default::default(),
                None,
            )
            .await
            .expect("citing should succeed");

        assert!(result.added);
        assert_eq!(result.bibliography, "references.bib");
        // Umlauts transliterate rather than drop: `muller` is a different name.
        assert_eq!(result.key, "mueller2024cost");
        assert!(
            !result.is_authoritative,
            "no Better BibTeX, so the key is ours and must say so"
        );

        let bib = std::fs::read_to_string(project_root.join("references.bib").as_std_path())
            .expect("the .bib should exist");
        assert!(bib.starts_with("@article{mueller2024cost,"), "{bib}");
        // A raw `%` would comment out the rest of the line, breaking the build
        // while the entry still looked perfectly fine in the file.
        assert!(bib.contains(r"Cost \& risk in 50\% of BIM models"), "{bib}");
        assert!(bib.contains("author = {Müller, Anna}"), "{bib}");
    }

    #[tokio::test]
    async fn citing_the_same_source_twice_does_not_duplicate_the_entry() {
        let (_lib, _proj, library_dir, project_root) = library_and_project();
        let host = host_with_library(&library_dir).await;
        host.switch_project(None, Some(&project_root)).await;

        let first = host
            .ensure_in_bibliography(
                "com.yaz.zotero",
                &project_root,
                "ITEMAAAA",
                None,
                Default::default(),
                Default::default(),
                None,
            )
            .await
            .unwrap();
        let second = host
            .ensure_in_bibliography(
                "com.yaz.zotero",
                &project_root,
                "ITEMAAAA",
                None,
                Default::default(),
                Default::default(),
                None,
            )
            .await
            .unwrap();

        assert!(first.added);
        assert!(!second.added, "the second call must not append");
        assert_eq!(first.key, second.key, "and must cite the same key");

        let bib =
            std::fs::read_to_string(project_root.join("references.bib").as_std_path()).unwrap();
        assert_eq!(bib.matches("@article{").count(), 1, "{bib}");
    }

    #[tokio::test]
    async fn a_citation_cannot_be_written_outside_the_open_project() {
        // fs:project is scoped to the project root, so a bibliography path that
        // escapes it must be refused by the broker rather than written.
        let (_lib, _proj, library_dir, project_root) = library_and_project();
        let host = host_with_library(&library_dir).await;
        host.switch_project(None, Some(&project_root)).await;

        let error = host
            .ensure_in_bibliography(
                "com.yaz.zotero",
                &project_root,
                "ITEMAAAA",
                Some("../../escaped.bib".to_owned()),
                Default::default(),
                Default::default(),
                None,
            )
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "capability-error-out-of-scope");
    }

    #[tokio::test]
    async fn an_item_that_is_no_longer_in_the_library_is_reported() {
        let (_lib, _proj, library_dir, project_root) = library_and_project();
        let host = host_with_library(&library_dir).await;
        host.switch_project(None, Some(&project_root)).await;

        let error = host
            .ensure_in_bibliography(
                "com.yaz.zotero",
                &project_root,
                "GONEGONE",
                None,
                Default::default(),
                Default::default(),
                None,
            )
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "zotero-error-item-not-found");
    }

    #[tokio::test]
    async fn the_bundled_manifests_parse_and_grant_what_they_declare() {
        // A bundled manifest that does not parse is a build error in disguise:
        // the plugin would simply never be granted anything, and the feature
        // would fail at runtime with a capability refusal.
        let host = PluginHost::new();
        let loaded = host.load_core_plugins().await;

        assert!(!loaded.is_empty(), "no core plugin manifest parsed");
        let zotero = loaded
            .iter()
            .find(|p| p.id == "com.yaz.zotero")
            .expect("the Zotero core plugin should be bundled");
        assert!(zotero.capabilities.contains(&"zotero".to_owned()));
        assert!(zotero.capabilities.contains(&"fs:project".to_owned()));

        // And the grant must actually reach the broker.
        assert!(
            host.authorise("com.yaz.zotero", &Request::Zotero)
                .await
                .is_ok()
        );
    }

    #[tokio::test]
    async fn a_core_plugin_gets_no_capability_it_did_not_declare() {
        let host = PluginHost::new();
        host.load_core_plugins().await;

        // The Zotero manifest declares zotero and fs:project. Nothing else.
        for request in [Request::Obsidian, Request::Clipboard, Request::ShellOpen] {
            let error = host
                .authorise("com.yaz.zotero", &request)
                .await
                .unwrap_err();
            assert_eq!(error.message_key(), "capability-error-not-declared");
        }
        let error = host
            .authorise(
                "com.yaz.zotero",
                &Request::Net {
                    host: "evil.example",
                },
            )
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "capability-error-not-declared");
    }

    #[tokio::test]
    async fn an_unloaded_plugin_is_refused() {
        let host = PluginHost::new();
        let error = host
            .authorise("com.example.ghost", &Request::Zotero)
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "plugin-error-not-loaded");
    }

    #[tokio::test]
    async fn a_loaded_plugin_only_gets_what_it_was_granted() {
        let host = PluginHost::new();
        host.load("com.yaz.zotero", vec![Capability::Zotero]).await;

        assert!(
            host.authorise("com.yaz.zotero", &Request::Zotero)
                .await
                .is_ok()
        );

        let error = host
            .authorise("com.yaz.zotero", &Request::Obsidian)
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "capability-error-not-declared");
    }

    #[tokio::test]
    async fn holding_zotero_does_not_imply_writing_to_disk() {
        // The reason the bibliography command authorises the write separately.
        let dir = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();

        let host = PluginHost::new();
        host.switch_project(None, Some(&root)).await;
        host.load("com.yaz.zotero", vec![Capability::Zotero]).await;

        // An absolute path inside the open project, so the refusal is about the
        // capability rather than about the path being unresolvable.
        let error = host
            .authorise(
                "com.yaz.zotero",
                &Request::FsWrite(&root.join("references.bib")),
            )
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "capability-error-not-declared");
    }

    #[tokio::test]
    async fn a_relative_path_is_refused_because_it_cannot_be_resolved() {
        // Invariant 3: a path the broker cannot reason about is denied. A bare
        // relative path has no base, so there is no containment question to
        // answer — and answering it optimistically would be the bug.
        let host = PluginHost::new();
        host.load("p", vec![Capability::FsProject]).await;

        let relative = Utf8PathBuf::from("references.bib");
        let error = host
            .authorise("p", &Request::FsWrite(&relative))
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "capability-error-out-of-scope");
    }

    #[tokio::test]
    async fn changing_project_rescopes_the_filesystem_capability() {
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let first_root = Utf8PathBuf::from_path_buf(first.path().to_path_buf()).unwrap();
        let second_root = Utf8PathBuf::from_path_buf(second.path().to_path_buf()).unwrap();

        let host = PluginHost::new();
        host.switch_project(None, Some(&first_root)).await;
        host.load("p", vec![Capability::FsProject]).await;

        let target = first_root.join("a.bib");
        assert!(
            host.authorise("p", &Request::FsWrite(&target))
                .await
                .is_ok()
        );

        // Opening another project must revoke access to the previous one, or a
        // plugin keeps writing into a project the user has closed.
        host.switch_project(Some(&first_root), Some(&second_root))
            .await;
        let error = host
            .authorise("p", &Request::FsWrite(&target))
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "capability-error-out-of-scope");

        assert!(
            host.authorise("p", &Request::FsWrite(&second_root.join("a.bib")))
                .await
                .is_ok()
        );
    }
    #[tokio::test]
    async fn two_windows_keep_their_own_project() {
        // Two browser tabs on one web server share this host. The second
        // opening a project must not take the first's away, and the first
        // closing its project must not take the second's.
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        let first_root = Utf8PathBuf::from_path_buf(first.path().to_path_buf()).unwrap();
        let second_root = Utf8PathBuf::from_path_buf(second.path().to_path_buf()).unwrap();

        let host = PluginHost::new();
        host.load("p", vec![Capability::FsProject]).await;
        host.switch_project(None, Some(&first_root)).await;
        host.switch_project(None, Some(&second_root)).await;

        let in_first = first_root.join("a.bib");
        let in_second = second_root.join("b.bib");
        assert!(
            host.authorise("p", &Request::FsWrite(&in_first))
                .await
                .is_ok()
        );
        assert!(
            host.authorise("p", &Request::FsWrite(&in_second))
                .await
                .is_ok()
        );

        host.switch_project(Some(&first_root), None).await;
        let error = host
            .authorise("p", &Request::FsWrite(&in_first))
            .await
            .unwrap_err();
        assert_eq!(error.message_key(), "capability-error-out-of-scope");
        assert!(
            host.authorise("p", &Request::FsWrite(&in_second))
                .await
                .is_ok()
        );
    }

    #[tokio::test]
    async fn a_project_open_in_two_windows_stays_until_both_are_done_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();

        let host = PluginHost::new();
        host.load("p", vec![Capability::FsProject]).await;
        host.switch_project(None, Some(&root)).await;
        host.switch_project(None, Some(&root)).await;

        let target = root.join("a.bib");
        host.switch_project(Some(&root), None).await;
        assert!(
            host.authorise("p", &Request::FsWrite(&target))
                .await
                .is_ok()
        );

        host.switch_project(Some(&root), None).await;
        assert!(
            host.authorise("p", &Request::FsWrite(&target))
                .await
                .is_err()
        );
    }
}
