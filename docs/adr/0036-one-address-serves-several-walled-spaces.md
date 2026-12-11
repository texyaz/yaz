# 0036 — One address serves several walled spaces

- **Status:** Proposed
- **Date:** 2026-12-11
- **Supersedes:** —
- **Amends:** [0030 — A web server hosts the same commands](0030-a-web-server-hosts-the-same-commands),
  [0033 — The web server can ask who is there](0033-the-web-server-can-ask-who-is-there),
  [0034 — A web address can name the project](0034-a-web-address-can-name-the-project)

## Context

Sign-in ([ADR-0033](0033-the-web-server-can-ask-who-is-there)) decides who
reaches a `yaz-web`, not what they see there. Everybody it lets in can open
every folder the process can read. That is not a missing check that could be
added: a command takes a path, a plugin reads the project, and a LaTeX
`\input{/any/file}` puts a file the engine can read into a PDF. A list of
"whose folder is whose" inside one process would be a promise the process
cannot keep.

So a group that writes an application together and one of them who also
writes a thesis nobody else may read need two servers, which until now meant
two addresses, two registrations at the identity provider and two places to
keep in step.

## Decision

**A `yaz-web` started with `--spaces <FILE>` is the door to several servers
and no yaz itself.** It asks who is there, and passes a request on to the
server of the _space_ its address names if the person is one of those the
space is for.

- **A space is a `yaz-web` of its own**, started by whoever runs the machine,
  without sign-in, reachable from the door only, and inside whatever walls
  they give it: a container, another user, another machine. What a space's
  people can read is what that process can read. The door starts nothing and
  walls nothing in; it only never passes a request to a space its sender is
  not in.
- **The file names the spaces:** for each a name, the address of its server,
  the folders it sees and who may enter (e-mail addresses, user names, groups,
  as `--allow` takes them). Who may sign in at all is everybody some space is
  for.
- **A space is at `/<name>/`.** The door takes `/<name>` off and passes on
  the rest: pages, commands and the collaboration link
  ([ADR-0035](0035-whoever-owns-the-folder-hosts-the-session)) alike. The
  session cookie is not passed on.
- **A space that is not for somebody answers 404**, as an address with no
  space does. It is not said that it exists.
- **`/?project=<path>` leads into the space whose folders hold the path**
  ([ADR-0034](0034-a-web-address-can-name-the-project)), so a link made before
  there were spaces still opens. `/` leads into the one space a person has,
  or lists those they have.
- **A collaboration link is opened a second time**, from the door to the
  space. The door checks the browser's `Origin` and asks every five minutes
  whether the person is still signed in and still in the space; a link whose
  answer is no is closed with the code a page reads as "signed out".
- **A web build names its files relative to its page**, and the page asks for
  `api/...` relative to where it is, so one build is served at `/` and at
  `/<name>/`. `/auth/...` stays at the root: whoever asks who is there answers
  there, a server or the door before it.

## Consequences

- One address, one client at the identity provider and one sign-in for
  everything a person works on, and a folder is seen only by the people of its
  space.
- The walls are the deployment's. A space started where its neighbours'
  folders are readable is not walled, and nothing here can tell. The guide
  says so.
- A space's server has no sign-in. Whoever reaches its port directly is not
  asked who they are, so it listens only where the door alone can reach it.
- A space does not know who is asking. The page still shows the person,
  because it asks `/auth/me` at the root, which the door answers.
- Preferences and the recently opened list are per space, since each is a
  process with a home of its own.
- The door holds a request and an answer whole while it passes them on. A
  command's arguments and result are single JSON values already, so nothing
  that streamed before stops streaming.

## Alternatives considered

- **Check paths in one process.** Refused above: the TeX engine and the
  plugins read what the process can read, whatever a command was allowed to
  open.
- **The door starts a sandboxed process per person.** A shared session has one
  host per folder ([ADR-0035](0035-whoever-owns-the-folder-hosts-the-session));
  two people's processes over one folder would be two hosts. The unit that
  needs walls is the set of folders some people share, not the person. Starting
  and confining processes is also what containers and service managers already
  do, differently on every system.
- **An address per space.** What there was: every space registered at the
  provider and published by itself.
- **A reverse proxy in front** (nginx, Caddy with an auth plug-in). It can
  pass a path prefix on, but who may enter which space would live in its
  configuration in terms of the provider's groups, and the collaboration link
  would not close when a sign-in ends.
