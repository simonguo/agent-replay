# Agent Replay

**Review a local Codex task from its original conversation.** See what failed, what changed and whether the same test later passed. Enable checkpoints to compare versions and recover a source copy.

[**Try the interactive demo**](https://guoxiaoming.com/agent-replay/) · [简体中文](README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

[![Test](https://github.com/simonguo/agent-replay/actions/workflows/test.yml/badge.svg)](https://github.com/simonguo/agent-replay/actions/workflows/test.yml)

**Already installed?** In the original Codex chat, ask **“Review this task. Which test failed, what changed, and did the same test pass later?”** Codex links to evidence from the saved conversation. You can review past work without starting a recording.

## Use in Codex on macOS

With Node.js 22+, Git and a Codex CLI that supports plugins, add the GitHub marketplace and install Agent Replay. The plugin includes a Skill, local MCP tools and optional hooks for automatic saves. [Product design (Chinese)](docs/product-design.zh-CN.md)

```sh
codex plugin marketplace add simonguo/agent-replay
codex plugin add agent-replay@agent-replay-local
```

Open your local Git project in Codex desktop. Ask directly or select **agent-replay:replay-codex** from the Skill picker. If the Skill is missing, reopen the desktop app and start a new chat. If Codex needs help identifying a task, select it by title, date and worktree.

| Ask Codex | Check the evidence |
| --- | --- |
| Did the failing test pass later? | Open **View failed test** to inspect the assertion. **Compare the edits** opens patches saved before the same test command passed in the same directory. |
| Which files changed after the failure? | The reply lists confirmed edits even when verification is pending. Each summary list includes up to 12 paths. Open **Changes** for all recorded paths and available patches. |
| Which tasks in this project had a failing test this week? | Search uses the start time of the turn containing the failure. Calendar dates start at local midnight. Ask for older results or search by file path. |
| Enable automatic checkpoints for this project. | Save a baseline and check the worktree, storage directory and hook status. |
| Save a checkpoint called “Before refactor”. | Find the current version later by its label. |
| Compare the latest two checkpoints and open a copy of the earlier one. | Review the line diff, locate the new directory and open it in VS Code. |

A confirmed pass requires a successful exit and at least one recognized passing test. A successful command with zero tests or missing results leaves the test outcome unknown. **Process** plays events in order. Times beside events show when each turn began, relative to the start of the task.

The viewer starts on demand on this Mac. Each plugin server keeps the latest 16 distinct review views. Copied links preserve the overview, selected file or comparison range. When the server stops or a link expires, ask Codex for a fresh review. Each page of a long conversation covers up to 100 turns. Ask Codex to check earlier turns for evidence beyond the displayed page.

## Save and recover code

1. Ask Codex to enable automatic checkpoints in your Git project or choose **Checkpoints → Enable** in the review. Each worktree starts with automatic saves off. Enabling saves a baseline. **Save checkpoint** works at any time.
2. For automatic saves, review and trust the three Agent Replay hooks in Codex **Settings → Hooks** or CLI `/hooks`. Select **Check again** in the viewer. The plugin saves when you submit a prompt and when the turn ends. It also attempts a save on interruption. **Pause** stops future automatic saves and keeps past versions available. [Codex hook review](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks)
3. Select any two checkpoints and filter the diff by file name. Choose **Open independent copy** under either version, review the file count and destination, then create a new directory. Recovery needs a checkpoint or recording snapshot captured at the time. Older Codex patches are available for review.

To investigate a failure, ask “Check checkpoints 3 through 8 with `node --test test/cart.test.js`.” Supply a trusted, self-contained command. The bundled CLI runs it in a fresh temporary copy of each version, starting with the baseline and stopping at the first nonzero exit. Each check has a 60-second timeout. Inspect the output for baseline failures, missing dependencies and timeouts. [Security guidance](SECURITY.md)

<details>
<summary>Work with checkpoints in a terminal</summary>

Run `npm link` from a checkout of this repository and switch to the target worktree. Substitute IDs from `list` below. Automatic saves require the installed plugin and trusted hooks in Codex.

```sh
agent-replay checkpoint enable
agent-replay checkpoint save --label "Before refactor"
agent-replay checkpoint list
agent-replay checkpoint compare 3 8
agent-replay checkpoint restore 3
agent-replay checkpoint verify 3 8 -- node --test test/cart.test.js
agent-replay checkpoint pause
```

`compare` lists added, modified and deleted files. Open the viewer for line diffs.

</details>

## Try the demo

**Start with the [failing test](https://guoxiaoming.com/agent-replay/#demo/10).** Which edit fixes the total? Open the next successful run to compare the change. The public demo includes a sample ZIP at each step. It uses synthetic data and has no upload form.

The local viewer supports English, 简体中文, 日本語 and Español, light and dark themes, and live updates while a recording runs.

![Agent Replay showing a checkout fix at 09:42 with a timeline, events and the code diff](docs/replay.png)

Requires Node.js 22+ and Git. No build step or runtime packages.

```sh
git clone https://github.com/simonguo/agent-replay.git
cd agent-replay
npm start
```

Open [127.0.0.1:4317](http://127.0.0.1:4317). With no recordings, the viewer opens a synthetic checkout debugging session. Click the failed test at **07:35**, inspect the change at **09:42**, then advance to **10:39** to see the test pass.

## Record your work

Select **New recording** in the viewer to copy a command that uses your local installation. Alternatively, run `npm link` from this repository to make `agent-replay` available on your PATH. Then run one command below in the Git project you want to record. The recorder actually executes the command with your current permissions. Your agent's usual settings and usage charges apply.

```sh
agent-replay record --title "Fix checkout" -- codex exec --json "Fix the checkout tests"
agent-replay record -- claude -p "Fix the checkout tests" --output-format stream-json --verbose
agent-replay record -- npm test
```

Open **Sessions** after the command finishes. If needed, start the viewer with `agent-replay serve --port 4317`. Open a running session to follow new events. Select an earlier event to pause following. Links copied from the local viewer work on the same machine. The viewer reads local recordings and never re-executes recorded commands.

| Source | What you can review |
| --- | --- |
| Codex exec JSONL | Shell commands, output, exit codes, assistant messages, errors and per-turn usage |
| Claude Code stream JSON | Bash calls, tool results, error flags, assistant text and final usage |
| Other commands | The wrapped command, its combined output and exit status |
| Every source | Observed changes to the Git working tree, line diffs, snapshots and elapsed time |

## Review a recording

- **Space** toggles playback. **←** and **→** step between events. Drag the timeline, pick 0.5× to 60×, or press **/** to search files, commands and output. The colored waveform shows event locations. Its height is illustrative.
- Select a metric under the timeline to jump to the relevant events. Tests show the latest recognized run's pass count when available. Open each run for the reported names, output and failures. Use verbose test output for individual case names.
- **Insights** flags exact command repeats and highlights runs with no observed edits in between. Durations are available when the agent reports both ends of a command.
- A failure lists edits since the last successful run of the same test command, or the start of the recording. It also links to the next successful run and the edits in between. Paths mentioned in the output rank first. Reproduce the failure in a restored copy to check a suspected cause.
- Usage is cumulative input plus output, including reported cache reads and writes for Claude. A dash means the agent did not report usage.
- **Restore snapshot** creates a new directory containing the captured files through the selected event. It leaves the original working tree, Git index and history alone.

From the terminal, list session IDs and restore a one-based event number to a path that does not exist yet.

```sh
agent-replay list
agent-replay restore demo 12 --to ./checkout-at-step-12
```

## Reproduce a regression

Run a **trusted check** in a fresh directory at the starting step and after every captured batch of edits. Verification stops at the first failed check. If the baseline fails, the tool reports that it could not isolate a regression.

This example uses the built-in demo. The check fails at step 5, when the new discount test appears, even though a later step fixes it.

```sh
agent-replay verify demo -- node -e "const fs=require('node:fs'); const read=p=>fs.readFileSync(p,'utf8'); if(read('tests/checkout.test.ts').includes('discounts before tax') && read('src/lib/checkout.ts').includes('tax = subtotal * taxRate')) process.exit(1)"
```

For a real project, specify a range and a self-contained test, for example `agent-replay verify SESSION_ID --from 3 --to 17 -- node --test test/cart.test.js`. Each check has a 60-second timeout. A failure can also indicate missing dependencies or configuration. Temporary copies are removed after verification. Your command runs with your permissions and environment. Review the code first. See [security guidance](SECURITY.md).

## Storage and limitations

Checkpoints, recordings, content-addressed blobs and restored copies live in `~/.agent-replay` by default. Set `AGENT_REPLAY_HOME` to an absolute path outside the project to move storage. For a custom plugin installation, set it in `mcpServers.agent-replay.env` in the install source's `mcp.json`. Hooks and the bundled CLI use the same settings. For an external drive, set `AGENT_REPLAY_STORAGE_VOLUME` to the mount point and optionally `AGENT_REPLAY_STORAGE_UUID` to its macOS volume UUID. Saves resume after remounting, with a gap for missed turns. The viewer binds to IPv4 loopback.

- The recorder samples tracked and non-ignored untracked files at startup, at selected agent events, periodically (roughly 0.35–5 seconds depending on project size), and on exit. Rapid edits may be coalesced. Concurrent changes from other tools may be included. A snapshot includes all edits from the selected scan in new recordings. Older recordings retain their event order.
- Snapshots omit Git metadata, symlinks, submodule contents, files over 2 MiB, and [excluded paths](lib/snapshots.mjs) such as `.env` files and private keys. A restored directory may require dependencies and configuration. Only the executable flag is preserved from file permissions.
- Checkpoints use the worktree's real path and the same file selection as recordings. Saves budget about 256 MiB of free space for the volume. Changes from other processes can be included. Intermediate edits within a turn, timed-out saves and interrupted turns may be missing.
- Logs retain up to 65,536 characters per command. Test recognition is heuristic. A nonzero exit can be expected, for example when a search finds nothing. Agent formats can change.
- **Treat the data directory as private source code.** Snapshots store original bytes. Basic credential masking in logs is incomplete. Recordings are unencrypted and remain until removed. Agent Replay does not upload them.

## Development

For a local installation, run `codex plugin marketplace add "$PWD"` from the repository root followed by `codex plugin add agent-replay@agent-replay-local`. Choose one installation source because the local checkout and GitHub use the same marketplace name.

Run `npm test` for the CLI, stream parser, snapshot, HTTP and analysis tests. The UI uses browser ES modules. The server uses Node built-ins and Git. The project is [MIT licensed](LICENSE). Bundled [Inter](public/Inter-LICENSE) and [Lucide](public/Lucide-LICENSE) assets retain their respective licenses.
