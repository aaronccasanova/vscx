# VSCX CLI reference

Use the `vscx` executable bundled with the locally installed VSCX extension. During the prototype rollout, do not substitute `npx`, `pnpm dlx`, or a registry package until the corresponding npm release is confirmed.

## Choose a runner

Inside a new VS Code integrated terminal, prefer:

```sh
vscx help
```

The extension persistently adds a stable CLI directory to `PATH`, so restored terminals retain it across reloads, restarts, and extension upgrades. A terminal created before the first updated activation may need one recreation, or `VSCX: Open connected terminal`, to receive this path. Wait for the bridge to activate before running connected commands.

When developing this repository outside a packaged extension terminal, build first and use:

```sh
pnpm run build
pnpm vscx help
```

Use the same runner for the rest of a task.

## Diagnose and select a window

Start with:

```sh
vscx doctor
vscx info --json
```

The default target order is:

1. The window owning the nearest terminal ancestor process (macOS and Linux).
2. For external shells, the unique registered window containing the current working directory.
3. For external shells, the only registered window.

An integrated terminal with no ownership match never falls back to workspace or sole-window selection. Confirmed PIDs in partial reports remain usable. Unrelated busy or older desktop windows do not block a known owner when process ancestry rules them out. A registered potentially closer unresolved window, unavailable host ancestry, Windows, and remote terminals may require an explicit selector. Before automatic selection in a nested editor instance, wait until it appears in `vscx windows`, as an unregistered inner instance cannot block an outer terminal match. Old injected endpoint, token, and window values are ignored for automatic selection. `doctor` reports the selected window and resolution source, and fails when selection or that connection is unavailable even if another window is healthy.

VSCX refuses to guess when several windows match. Inspect and select one:

```sh
vscx windows
vscx --window <window-id> info
vscx --process <terminal-shell-pid> info
vscx --workspace /absolute/project/path info
```

`--process <pid>` selects the VS Code window that owns the integrated terminal associated with a live local process. The request runs in that window's extension host. On macOS and Linux, VSCX matches the nearest registered local terminal owner in the requested process's ancestry, independent of the caller's stale environment or working directory. The PID must be a positive safe integer in decimal form. No match, unavailable ancestry, or uncertain ownership fails without choosing another window. PIDs can be reused, so treat them as lookup keys, not persistent identifiers. Remote PIDs and unsupported platforms need `--window` or `--workspace`.

Use `--all` only when fan-out to every registered window is explicitly intended. Each response includes its `windowId`, and one failed window makes the command fail without discarding other responses.

`--endpoint <url>` is a low-level diagnostic option. It requires `VSCX_TOKEN` in the environment. Do not expose that value in commands, output, or logs.

## Use the command surface

```text
vscx info
vscx windows
vscx eval [--code <source> | --file <path>] [--input <json>]
vscx rpc
vscx jobs [list|get|cancel|dispose] [job-id]
vscx api [--find <query> | --commands]
vscx doctor
```

Shared options:

- `--json` emits machine-readable output.
- `--timeout <ms>` sets a timeout from 1 to 300000 milliseconds.
- `--window`, `--workspace`, `--process`, `--endpoint`, and `--all` select a target. Use only one.

Without `--json`, a successful single request prints its value directly. With `--json`, it prints the complete response envelope. Inspect `ok` before consuming `value`. Parse or usage failures exit with a nonzero status.

## Discover the API

Search the bundled VS Code declarations before inventing an API shape:

```sh
vscx api --find 'window.activeTextEditor' --json
vscx api --find 'WorkspaceEdit' --json
vscx api --commands --json
```

Declaration search describes the extension's compiled API baseline. Check returned runtime metadata when behavior may depend on the installed VS Code version, workspace trust, host topology, or another extension.

## Stream JSON-lines RPC

Use `rpc` when an agent or program needs multiple structured requests over one process:

```sh
printf '%s\n' \
  '{"id":"status","op":"info","target":"current"}' \
  '{"id":"version","op":"eval","target":"current","code":"return vscode.version"}' \
  | vscx rpc
```

Input is one JSON object per line. Output is one response envelope per line. Supported `target` values are `"current"`, `"all"`, a window ID string, or an object with exactly one of `windowId`, `workspace`, or numeric `processId`, for example `{"op":"info","target":{"processId":12345}}`. Invalid or mixed selectors fail without falling back to the current window. A request can supply `code`, `input`, `jobId`, `query`, and `timeoutMs` as appropriate for its operation.

Requests are delimited by LF and processed sequentially as complete lines arrive, and responses are emitted without waiting for stdin to close. CRLF is supported, and a bare CR inside a JSON request remains whitespace. Blank lines are ignored. A final request without a trailing newline is processed when stdin closes.

Prefer `rpc` for a long-lived machine protocol. Prefer direct commands for interactive work and isolated actions.

## Recover from connection problems

- `vscx: command not found`: A terminal predating the stable CLI contribution needs one recreation after VSCX activates, or `VSCX: Open connected terminal`.
- No registered windows: Inspect the resolved registry directory and existence in `vscx doctor` (JSON: `checks.runtimeDirectory` and `checks.runtimeDirectoryExists`). Compare it with the extension's `registryDirPath` from a connected terminal. Match any explicit `VSCX_RUNTIME_DIR` override before checking extension installation or activation. The macOS default is `~/Library/Application Support/vscx/runtime`, resolved from the operating-system account home independently of `HOME` and temporary-directory variables. When upgrading from the temporary default, update both CLI and extension, reload each window, and recreate terminals retaining the old injected `VSCX_RUNTIME_DIR` (or use `VSCX: Open connected terminal`).
- A stale window: Reload or close the corresponding window. Discovery prunes entries whose recorded PID no longer exists. PID reuse can leave an old record in place.
- Unresolved terminal ownership: Wait for activation or terminal startup and retry. If it persists, inspect `vscx windows` and select `--window` explicitly.
- An ambiguous window: Select an exact `--window` or `--workspace` target.
- An untrusted workspace: Explain that VSCX is disabled for untrusted workspaces. The user must decide whether to trust it.
- A timeout: Prefer a smaller operation. Increase `--timeout` only when the work is expected and cooperative.
- A remote workspace warning: Read [architecture.md](architecture.md) before assuming where the extension host or filesystem operation runs.
