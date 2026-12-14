/**
 * Shortcuts the host takes for itself, for the desktop build: none.
 *
 * A window of its own hands every key to yaz. The web build aliases
 * `@yaz-host/keys` to `src/web/keys.ts`, where the browser keeps some keys
 * for itself and yaz ships others in their place.
 */
import type { CommandId } from "./registry";

/** A default binding the host replaces, by command. */
export const HOST_KEYS: Partial<Record<CommandId, string>> = {};
