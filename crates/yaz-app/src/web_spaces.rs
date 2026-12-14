//! One address for several walled spaces (ADR-0036).
//!
//! Sign-in decides who reaches a yaz web server; it does not divide the server
//! between them ([ADR-0033]): everybody it lets in can open every folder the
//! process can read, and a LaTeX `\input` reads any file the engine can. So
//! what one group of people must not see cannot be in the same process as what
//! another group works on.
//!
//! Started with `--spaces <FILE>`, this program is therefore not a yaz but the
//! door to several: it asks who is there, and passes each request on to the
//! yaz web server of the *space* the address names, if the person is one of
//! those the space is for. Each space is a server of its own, started by
//! whoever runs the machine, inside whatever walls they give it (a container,
//! another user), seeing only its own folders.
//!
//! ```toml
//! [[space]]
//! name = "paper"                       # https://yaz.example.org/paper/
//! upstream = "http://127.0.0.1:4181"   # the yaz-web that serves it
//! roots = ["/work/paper"]              # the folders it sees, as it sees them
//! allow = ["writers", "ada@example.org"]
//! ```
//!
//! - `/<name>/...` goes to the space's server with `/<name>` taken off, pages,
//!   commands and the collaboration link alike.
//! - `/?project=<path>` leads into the space whose `roots` hold the path, so a
//!   link made before there were spaces still opens.
//! - `/` leads into the one space a person has, or lists those they have.
//! - A space a person is not allowed in answers 404, as one that does not
//!   exist does.
//!
//! The spaces' servers are started without sign-in and must be reachable from
//! here only: whoever reaches one directly is not asked who they are.
//!
//! [ADR-0033]: https://github.com/texyaz/yaz/blob/main/docs/adr/0033-the-web-server-can-ask-who-is-there.md

use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, bail};
use axum::Router;
use axum::body::Body;
use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path, Request, State};
use axum::http::{HeaderMap, HeaderName, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio_tungstenite::tungstenite;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;

use super::collab::{MAX_MESSAGE, RECHECK, SIGNED_OUT, same_origin};
use super::sign_in::{self, SignIn};
use super::{BODY_LIMIT, answer_step, host_without_port, login_address};

/// Names a space cannot have: they are addresses of this server or of the page.
const RESERVED: [&str; 3] = ["auth", "api", "assets"];

/// One walled yaz and the people it is for.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Space {
    /// The first part of its address: `/<name>/`.
    pub name: String,
    /// The yaz web server that serves it, e.g. `http://127.0.0.1:4181`.
    pub upstream: url::Url,
    /// The folders it sees, as it sees them: where `?project=` is looked up.
    #[serde(default)]
    pub roots: Vec<String>,
    /// Who may enter: e-mail addresses, user names or groups.
    pub allow: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default)]
    space: Vec<Space>,
}

/// The spaces a file describes, or what is wrong with it.
pub fn read(path: &std::path::Path) -> anyhow::Result<Vec<Space>> {
    let text = std::fs::read_to_string(path)
        .with_context(|| format!("could not read {}", path.display()))?;
    parse(&text).with_context(|| format!("{} does not describe spaces", path.display()))
}

fn parse(text: &str) -> anyhow::Result<Vec<Space>> {
    let spaces = toml::from_str::<File>(text)?.space;
    if spaces.is_empty() {
        bail!("there is no [[space]]");
    }
    for (at, space) in spaces.iter().enumerate() {
        let name = &space.name;
        let plain = !name.is_empty()
            && name
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
        if !plain || RESERVED.contains(&name.as_str()) {
            bail!(
                "a space's name is lower-case letters, digits and hyphens, and none of {RESERVED:?}: {name:?}"
            );
        }
        if spaces[..at].iter().any(|other| other.name == *name) {
            bail!("two spaces are named {name}");
        }
        let upstream = &space.upstream;
        let whole = matches!(upstream.scheme(), "http" | "https")
            && upstream.host_str().is_some()
            && upstream.path() == "/"
            && upstream.query().is_none();
        if !whole {
            bail!("{name}: upstream is an address without a path, e.g. http://127.0.0.1:4181");
        }
        if space.allow.is_empty() {
            bail!("{name}: allow names nobody, so nobody could enter");
        }
        if let Some(root) = space.roots.iter().find(|root| !root.starts_with('/')) {
            bail!("{name}: a root is an absolute path, and {root:?} is not");
        }
    }
    Ok(spaces)
}

/// Everybody some space is for: the people the sign-in lets through at all.
pub fn everybody(spaces: &[Space]) -> Vec<String> {
    let mut all: Vec<String> = Vec::new();
    for who in spaces.iter().flat_map(|space| &space.allow) {
        if !all.iter().any(|known| known.eq_ignore_ascii_case(who)) {
            all.push(who.clone());
        }
    }
    all
}

/// What the door holds while it runs.
pub struct Door {
    spaces: Vec<Space>,
    sign_in: SignIn,
    hosts: Vec<String>,
    http: reqwest::Client,
    recheck: Duration,
}

impl Door {
    pub fn new(spaces: Vec<Space>, sign_in: SignIn, hosts: Vec<String>) -> anyhow::Result<Self> {
        let http = reqwest::Client::builder()
            // A space's answer is passed on as it is, redirects included, and
            // a space is reached directly, never through a proxy.
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .build()
            .context("could not build the HTTP client")?;
        Ok(Self {
            spaces,
            sign_in,
            hosts,
            http,
            recheck: RECHECK,
        })
    }

    /// The spaces the person of a session may enter.
    fn spaces_of(&self, session: &str) -> Vec<&Space> {
        self.spaces
            .iter()
            .filter(|space| self.sign_in.is_among(session, &space.allow))
            .collect()
    }
}

/// Every route of the door.
pub fn router(door: Arc<Door>) -> Router {
    Router::new()
        .route("/auth/{step}", get(step))
        .fallback(enter)
        .with_state(door)
}

async fn step(
    State(door): State<Arc<Door>>,
    Path(step): Path<String>,
    request: Request,
) -> Response {
    if let Err(refusal) = known_host(&door, request.headers()) {
        return refusal;
    }
    answer_step(&door.sign_in, &step, request).await
}

#[allow(clippy::result_large_err)]
fn known_host(door: &Door, headers: &HeaderMap) -> Result<(), Response> {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .map(host_without_port)
        .unwrap_or_default();
    if door.hosts.contains(&host) {
        return Ok(());
    }
    tracing::warn!(%host, "refused a request for a host this server was not started for");
    Err((
        StatusCode::MISDIRECTED_REQUEST,
        "yaz-web was not started for this host name; see --allow-host",
    )
        .into_response())
}

/// `/<name>/<rest>` as the name and `/<rest>`; `None` for `/` and for a name
/// without the slash after it.
fn split(path: &str) -> Option<(&str, &str)> {
    let inner = path.strip_prefix('/')?;
    let at = inner.find('/')?;
    Some((&inner[..at], &inner[at..]))
}

/// The space whose roots hold a path, among those given.
fn holding<'a>(spaces: &[&'a Space], project: &str) -> Option<&'a Space> {
    spaces.iter().copied().find(|space| {
        space.roots.iter().any(|root| {
            let root = root.trim_end_matches('/');
            project == root
                || project
                    .strip_prefix(root)
                    .is_some_and(|rest| rest.starts_with('/'))
        })
    })
}

fn redirect(to: &str) -> Response {
    (StatusCode::FOUND, [(header::LOCATION, to.to_owned())]).into_response()
}

fn not_found() -> Response {
    (StatusCode::NOT_FOUND, "there is nothing at this address").into_response()
}

/// Everything that is not `/auth/...`.
async fn enter(
    State(door): State<Arc<Door>>,
    upgrade: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
    request: Request,
) -> Response {
    if let Err(refusal) = known_host(&door, request.headers()) {
        return refusal;
    }
    let path = request.uri().path().to_owned();
    let query = request.uri().query().map(str::to_owned);
    let with_query = |path: &str| match &query {
        Some(query) => format!("{path}?{query}"),
        None => path.to_owned(),
    };

    let session = sign_in::session_of(&request).filter(|id| door.sign_in.still_signed_in(id));
    let Some(session) = session else {
        // A command or a link is refused and its page starts the sign-in; a
        // page that is asked for leads to the provider and back.
        let inside = split(&path).is_some_and(|(_, rest)| rest.starts_with("/api/"));
        if inside || upgrade.is_ok() {
            return (StatusCode::UNAUTHORIZED, "not signed in").into_response();
        }
        return redirect(&login_address(&with_query(&path)));
    };
    let mine = door.spaces_of(&session);

    let Some((name, rest)) = split(&path) else {
        if path != "/" {
            // `/paper` is `/paper/`: the page's own addresses are relative.
            let name = path.trim_start_matches('/');
            return if mine.iter().any(|space| space.name == name) {
                redirect(&with_query(&format!("/{name}/")))
            } else {
                not_found()
            };
        }
        let project = query.as_deref().and_then(|query| {
            url::form_urlencoded::parse(query.as_bytes())
                .find(|(key, _)| key == "project")
                .map(|(_, value)| value.into_owned())
        });
        if let Some(project) = project {
            return match holding(&mine, &project) {
                Some(space) => redirect(&with_query(&format!("/{}/", space.name))),
                None => not_found(),
            };
        }
        return match mine.as_slice() {
            [] => (
                StatusCode::FORBIDDEN,
                "You are signed in, but none of the spaces here is for you.",
            )
                .into_response(),
            [only] => redirect(&format!("/{}/", only.name)),
            several => list(several),
        };
    };

    let Some(space) = mine.iter().copied().find(|space| space.name == name) else {
        return not_found();
    };
    let to = with_query(rest);

    if let Ok(upgrade) = upgrade {
        if !same_origin(request.headers()) {
            tracing::warn!("refused a link whose Origin is not this server");
            return (StatusCode::FORBIDDEN, "the Origin is not this server").into_response();
        }
        let space = space.clone();
        let door = Arc::clone(&door);
        return upgrade
            .max_message_size(MAX_MESSAGE)
            .max_frame_size(MAX_MESSAGE)
            .on_upgrade(move |socket| async move {
                let still = || door.sign_in.is_among(&session, &space.allow);
                relay(socket, &space, &to, door.recheck, still).await;
            });
    }
    pass(&door, space, &to, request).await
}

/// The page that lists a person's spaces, when they have more than one.
fn list(spaces: &[&Space]) -> Response {
    // A name is lower-case letters, digits and hyphens: nothing to escape.
    let items: String = spaces
        .iter()
        .map(|space| format!("<li><a href=\"/{0}/\">{0}</a></li>", space.name))
        .collect();
    let page = format!(
        "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\
         <title>yaz</title>\
         <style>body{{font:16px/1.5 system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem;color-scheme:light dark}}\
         li{{margin:.4rem 0}}</style>\
         <h1>yaz</h1><p>Choose a space.</p><ul>{items}</ul>\
         <p><a href=\"/auth/logout\">Sign out</a></p></html>"
    );
    (
        [
            (header::CONTENT_TYPE, "text/html; charset=utf-8"),
            (header::CACHE_CONTROL, "no-store"),
        ],
        page,
    )
        .into_response()
}

/// Headers that belong to one connection and are not passed on (RFC 9110
/// §7.6.1), and those the next connection sets for itself.
fn passes(name: &HeaderName) -> bool {
    ![
        header::CONNECTION,
        header::HOST,
        header::CONTENT_LENGTH,
        header::TRANSFER_ENCODING,
        header::UPGRADE,
        header::TE,
        header::TRAILER,
        header::PROXY_AUTHENTICATE,
        header::PROXY_AUTHORIZATION,
        HeaderName::from_static("keep-alive"),
    ]
    .contains(name)
}

/// Pass one request on to a space and its answer back.
///
/// Bodies are held whole: a command's arguments and its answer are single
/// JSON values to begin with.
async fn pass(door: &Door, space: &Space, to: &str, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let Ok(body) = axum::body::to_bytes(body, BODY_LIMIT).await else {
        return (StatusCode::PAYLOAD_TOO_LARGE, "the request is too large").into_response();
    };
    let address = format!("{}{to}", space.upstream.as_str().trim_end_matches('/'));
    let mut headers = reqwest::header::HeaderMap::new();
    for (name, value) in &parts.headers {
        // The session is this server's: a space is not told whose it is.
        if passes(name) && name != header::COOKIE {
            headers.append(name.clone(), value.clone());
        }
    }
    let answer = door
        .http
        .request(parts.method, &address)
        .headers(headers)
        .body(body)
        .send()
        .await;
    let answer = match answer {
        Ok(answer) => answer,
        Err(error) => {
            tracing::warn!(space = %space.name, %error, "a space did not answer");
            return (StatusCode::BAD_GATEWAY, "this space is not running").into_response();
        }
    };
    let status = answer.status();
    let headers = answer.headers().clone();
    // Passed on as it arrives rather than read to the end first: the stream of
    // events to a page (ADR-0041) never ends, and a PDF need not wait whole.
    let mut response = Response::new(Body::from_stream(answer.bytes_stream()));
    *response.status_mut() = status;
    for (name, value) in &headers {
        if passes(name) {
            response.headers_mut().append(name.clone(), value.clone());
        }
    }
    response
}

type Upstream =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// Open the space's end of a link.
async fn dial(space: &Space, to: &str) -> anyhow::Result<Upstream> {
    let mut address = space.upstream.clone();
    let scheme = if address.scheme() == "https" {
        "wss"
    } else {
        "ws"
    };
    address
        .set_scheme(scheme)
        .ok()
        .context("the upstream has no WebSocket address")?;
    let address = format!("{}{to}", address.as_str().trim_end_matches('/'));
    let mut request = address.into_client_request()?;
    // The space lets a link in by an Origin that names the space itself, as a
    // page it served would send; this server has checked the browser's own.
    let origin = space.upstream.origin().ascii_serialization();
    request
        .headers_mut()
        .insert(header::ORIGIN, origin.parse()?);
    let config = tungstenite::protocol::WebSocketConfig::default()
        .max_message_size(Some(MAX_MESSAGE))
        .max_frame_size(Some(MAX_MESSAGE));
    let (socket, _) =
        tokio_tungstenite::connect_async_with_config(request, Some(config), false).await?;
    Ok(socket)
}

async fn end(mut socket: WebSocket, code: u16, reason: &'static str) {
    let _ = socket
        .send(Message::Close(Some(CloseFrame {
            code,
            reason: reason.into(),
        })))
        .await;
}

/// Pass frames between a page and its space until either ends, or until the
/// person may no longer be in the space.
async fn relay(
    mut page: WebSocket,
    space: &Space,
    to: &str,
    recheck: Duration,
    still: impl Fn() -> bool,
) {
    let mut upstream = match dial(space, to).await {
        Ok(upstream) => upstream,
        Err(error) => {
            tracing::warn!(space = %space.name, %error, "a space did not open a link");
            return end(page, 1011, "the space is not running").await;
        }
    };
    let mut check = tokio::time::interval(recheck);
    check.tick().await;
    loop {
        tokio::select! {
            _ = check.tick() => {
                if !still() {
                    tracing::info!(space = %space.name, "closed a link whose sign-in has ended");
                    let _ = upstream.close(None).await;
                    return end(page, SIGNED_OUT, "signed out").await;
                }
            }
            frame = page.recv() => {
                let frame = match frame {
                    Some(Ok(Message::Binary(bytes))) => tungstenite::Message::Binary(bytes),
                    Some(Ok(Message::Text(text))) => tungstenite::Message::Text(text.as_str().into()),
                    Some(Ok(Message::Ping(bytes))) => tungstenite::Message::Ping(bytes),
                    Some(Ok(Message::Pong(bytes))) => tungstenite::Message::Pong(bytes),
                    Some(Ok(Message::Close(_))) | Some(Err(_)) | None => {
                        let _ = upstream.close(None).await;
                        return;
                    }
                };
                if upstream.send(frame).await.is_err() {
                    return end(page, 1011, "the space ended the link").await;
                }
            }
            frame = upstream.next() => {
                let frame = match frame {
                    Some(Ok(tungstenite::Message::Binary(bytes))) => Message::Binary(bytes),
                    Some(Ok(tungstenite::Message::Text(text))) => Message::Text(text.as_str().into()),
                    Some(Ok(tungstenite::Message::Ping(bytes))) => Message::Ping(bytes),
                    Some(Ok(tungstenite::Message::Pong(bytes))) => Message::Pong(bytes),
                    Some(Ok(tungstenite::Message::Close(close))) => {
                        // The space's reason is the page's to read.
                        let close = close.map(|close| CloseFrame {
                            code: close.code.into(),
                            reason: close.reason.as_str().into(),
                        });
                        let _ = page.send(Message::Close(close)).await;
                        return;
                    }
                    Some(Ok(tungstenite::Message::Frame(_))) => continue,
                    Some(Err(_)) | None => return end(page, 1011, "the space ended the link").await,
                };
                if page.send(frame).await.is_err() {
                    let _ = upstream.close(None).await;
                    return;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::net::SocketAddr;

    use axum::routing::any;

    use super::*;

    const TWO: &str = r#"
        [[space]]
        name = "paper"
        upstream = "http://127.0.0.1:1"
        roots = ["/work/paper"]
        allow = ["writers"]

        [[space]]
        name = "thesis"
        upstream = "http://127.0.0.1:2"
        roots = ["/work/thesis/"]
        allow = ["ada@example.org"]
    "#;

    #[test]
    fn a_file_names_its_spaces_and_everybody_they_are_for() {
        let spaces = parse(TWO).expect("two spaces");
        assert_eq!(spaces.len(), 2);
        assert_eq!(everybody(&spaces), ["writers", "ada@example.org"]);
    }

    #[test]
    fn a_file_that_would_mislead_is_refused() {
        let space = |name: &str, upstream: &str, root: &str, allow: &str| {
            format!(
                "[[space]]\nname = \"{name}\"\nupstream = \"{upstream}\"\nroots = [\"{root}\"]\nallow = [{allow}]\n"
            )
        };
        let good = space("paper", "http://127.0.0.1:1", "/work", "\"ada\"");
        assert!(parse(&good).is_ok());
        for bad in [
            String::new(),
            space("auth", "http://127.0.0.1:1", "/work", "\"ada\""),
            space("Paper", "http://127.0.0.1:1", "/work", "\"ada\""),
            space("a/b", "http://127.0.0.1:1", "/work", "\"ada\""),
            space("paper", "http://127.0.0.1:1/inner", "/work", "\"ada\""),
            space("paper", "ftp://127.0.0.1:1", "/work", "\"ada\""),
            space("paper", "http://127.0.0.1:1", "work", "\"ada\""),
            space("paper", "http://127.0.0.1:1", "/work", ""),
            format!("{good}{good}"),
            format!("{good}walls = true\n"),
        ] {
            assert!(parse(&bad).is_err(), "accepted: {bad}");
        }
    }

    #[test]
    fn an_address_is_a_space_and_what_is_asked_of_it() {
        assert_eq!(split("/paper/"), Some(("paper", "/")));
        assert_eq!(
            split("/paper/api/invoke/x"),
            Some(("paper", "/api/invoke/x"))
        );
        assert_eq!(split("/paper"), None);
        assert_eq!(split("/"), None);
    }

    #[test]
    fn a_project_is_in_the_space_whose_root_holds_it() {
        let spaces = parse(TWO).expect("two spaces");
        let all: Vec<&Space> = spaces.iter().collect();
        let name = |project| holding(&all, project).map(|space| space.name.as_str());
        assert_eq!(name("/work/paper"), Some("paper"));
        assert_eq!(name("/work/paper/draft"), Some("paper"));
        assert_eq!(name("/work/thesis/part"), Some("thesis"));
        // A folder beside a root is not in it, whatever its name begins with.
        assert_eq!(name("/work/paper-two"), None);
        assert_eq!(name("/work"), None);
        // Nor is a root of a space the person is not in.
        assert_eq!(
            holding(&all[..1], "/work/thesis/part").map(|s| &s.name),
            None
        );
    }

    /// A stand-in for a space's server: says what it was asked, and echoes on
    /// a link.
    async fn space_server() -> SocketAddr {
        async fn said(
            upgrade: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
            request: Request,
        ) -> Response {
            if let Ok(upgrade) = upgrade {
                if !same_origin(request.headers()) {
                    return StatusCode::FORBIDDEN.into_response();
                }
                return upgrade.on_upgrade(|mut socket| async move {
                    while let Some(Ok(Message::Binary(bytes))) = socket.recv().await {
                        if socket.send(Message::Binary(bytes)).await.is_err() {
                            break;
                        }
                    }
                });
            }
            let cookie = request.headers().contains_key(header::COOKIE);
            let marker = request.headers().contains_key("x-yaz-web");
            let line = format!(
                "{} {} cookie={cookie} marker={marker}",
                request.method(),
                request.uri()
            );
            ([("x-space", "here")], line).into_response()
        }
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, Router::new().fallback(any(said)))
                .await
                .unwrap();
        });
        address
    }

    /// A door on a free port before two spaces, with Ada (thesis and, as a
    /// writer, paper) and Bob (paper only) signed in.
    async fn door(recheck: Duration) -> (SocketAddr, Arc<Door>) {
        let upstream = space_server().await;
        let spaces = parse(
            &TWO.replace("127.0.0.1:1", &upstream.to_string())
                .replace("127.0.0.1:2", &upstream.to_string()),
        )
        .expect("two spaces");
        let sign_in = SignIn::with_secret(
            sign_in::Settings {
                issuer: "https://sso.example.org".to_owned(),
                client_id: "yaz".to_owned(),
                public_url: "https://yaz.example.org".to_owned(),
                allow: everybody(&spaces),
            },
            "secret".to_owned(),
        )
        .unwrap();
        sign_in.sign_in_for_tests(
            "ada",
            Some("ada@example.org"),
            &["writers"],
            Duration::from_secs(600),
        );
        sign_in.sign_in_for_tests(
            "bob",
            Some("bob@example.org"),
            &["writers"],
            Duration::from_secs(600),
        );
        sign_in.sign_in_for_tests(
            "eve",
            Some("eve@example.org"),
            &[],
            Duration::from_secs(600),
        );
        sign_in.sign_in_for_tests(
            "brief",
            Some("ada@example.org"),
            &[],
            Duration::from_millis(150),
        );
        let mut door = Door::new(spaces, sign_in, vec!["127.0.0.1".to_owned()]).unwrap();
        door.recheck = recheck;
        let door = Arc::new(door);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let routes = router(Arc::clone(&door));
        tokio::spawn(async move {
            axum::serve(listener, routes).await.unwrap();
        });
        (address, door)
    }

    async fn ask(
        address: SocketAddr,
        who: Option<&str>,
        path: &str,
    ) -> (StatusCode, String, String) {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap();
        let mut request = client
            .post(format!("http://{address}{path}"))
            .header("x-yaz-web", "1");
        if let Some(who) = who {
            request = request.header(header::COOKIE, format!("{}={who}", sign_in::SESSION));
        }
        let answer = request.send().await.unwrap();
        let status = answer.status();
        let location = answer
            .headers()
            .get(header::LOCATION)
            .map(|value| value.to_str().unwrap().to_owned())
            .unwrap_or_default();
        (status, location, answer.text().await.unwrap())
    }

    #[tokio::test]
    async fn a_person_reaches_only_the_spaces_they_are_for() {
        let (address, _door) = door(RECHECK).await;

        // Ada is in both; the space is asked without the prefix and without
        // her session.
        let (status, _, said) = ask(address, Some("ada"), "/thesis/api/invoke/open?x=1").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(said, "POST /api/invoke/open?x=1 cookie=false marker=true");

        // Bob is a writer and not Ada: the thesis is not there for him, by
        // its address or by a path in it.
        assert_eq!(ask(address, Some("bob"), "/paper/").await.0, StatusCode::OK);
        assert_eq!(
            ask(address, Some("bob"), "/thesis/").await.0,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            ask(address, Some("bob"), "/thesis/api/invoke/open").await.0,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            ask(address, Some("bob"), "/?project=%2Fwork%2Fthesis%2Fx")
                .await
                .0,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            ask(address, Some("bob"), "/nowhere/").await.0,
            StatusCode::NOT_FOUND
        );

        // Eve signed in and is in no space.
        assert_eq!(
            ask(address, Some("eve"), "/").await.0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            ask(address, Some("eve"), "/paper/").await.0,
            StatusCode::NOT_FOUND
        );
    }

    #[tokio::test]
    async fn the_front_address_leads_into_a_space() {
        let (address, _door) = door(RECHECK).await;

        // A link from before there were spaces opens in the space that holds it.
        let (status, to, _) = ask(address, Some("ada"), "/?project=%2Fwork%2Fthesis%2Fx").await;
        assert_eq!(
            (status, to.as_str()),
            (StatusCode::FOUND, "/thesis/?project=%2Fwork%2Fthesis%2Fx")
        );
        // One space: straight in. Several: a list of them.
        let (status, to, _) = ask(address, Some("bob"), "/").await;
        assert_eq!((status, to.as_str()), (StatusCode::FOUND, "/paper/"));
        let (status, _, page) = ask(address, Some("ada"), "/").await;
        assert_eq!(status, StatusCode::OK);
        assert!(page.contains("href=\"/paper/\"") && page.contains("href=\"/thesis/\""));
        let (status, to, _) = ask(address, Some("ada"), "/thesis?project=%2Fx").await;
        assert_eq!(
            (status, to.as_str()),
            (StatusCode::FOUND, "/thesis/?project=%2Fx")
        );
    }

    #[tokio::test]
    async fn without_a_session_a_page_signs_in_and_a_command_is_refused() {
        let (address, _door) = door(RECHECK).await;
        let (status, to, _) = ask(address, None, "/thesis/?project=%2Fwork%2Fthesis").await;
        assert_eq!(status, StatusCode::FOUND);
        assert_eq!(
            to,
            "/auth/login?next=%2Fthesis%2F%3Fproject%3D%252Fwork%252Fthesis"
        );
        assert_eq!(
            ask(address, None, "/thesis/api/invoke/open").await.0,
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            ask(address, Some("nobody"), "/thesis/api/invoke/open")
                .await
                .0,
            StatusCode::UNAUTHORIZED
        );
    }

    async fn link(
        address: SocketAddr,
        who: &str,
        origin: &str,
    ) -> Result<Upstream, tungstenite::Error> {
        let mut request = format!("ws://{address}/thesis/api/collab/link?root=%2Fwork%2Fthesis")
            .into_client_request()
            .unwrap();
        request
            .headers_mut()
            .insert(header::ORIGIN, origin.parse().unwrap());
        request.headers_mut().insert(
            header::COOKIE,
            format!("{}={who}", sign_in::SESSION).parse().unwrap(),
        );
        tokio_tungstenite::connect_async(request)
            .await
            .map(|(socket, _)| socket)
    }

    #[tokio::test]
    async fn a_link_is_relayed_and_ends_with_the_sign_in() {
        let (address, _door) = door(Duration::from_millis(50)).await;
        let own = format!("http://{address}");

        let mut socket = link(address, "ada", &own).await.expect("a link");
        socket
            .send(tungstenite::Message::Binary(vec![1, 2, 3].into()))
            .await
            .unwrap();
        let back = socket.next().await.unwrap().unwrap();
        assert_eq!(back, tungstenite::Message::Binary(vec![1, 2, 3].into()));

        // Another site's page, and somebody the space is not for.
        assert!(
            link(address, "ada", "http://elsewhere.example")
                .await
                .is_err()
        );
        assert!(link(address, "bob", &own).await.is_err());

        // A session that ends while its link is open takes the link with it.
        let mut socket = link(address, "brief", &own).await.expect("a link");
        let closed = tokio::time::timeout(Duration::from_secs(5), socket.next())
            .await
            .expect("closed in time");
        match closed {
            Some(Ok(tungstenite::Message::Close(Some(close)))) => {
                assert_eq!(u16::from(close.code), SIGNED_OUT);
            }
            other => panic!("expected a close, got {other:?}"),
        }
    }
}
