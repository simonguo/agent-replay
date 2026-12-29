# Agent Replay

**Review a local Codex task from its original conversation.** See what failed, which edits were saved, and whether the same test later passed. Use the standalone recorder when you need restorable snapshots.

[**Try the interactive demo**](https://guoxiaoming.com/agent-replay/) · [简体中文](README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

[![Test](https://github.com/simonguo/agent-replay/actions/workflows/test.yml/badge.svg)](https://github.com/simonguo/agent-replay/actions/workflows/test.yml)

**Already installed?** In the original Codex chat, ask **“Review this task. Which test failed, what changed, and did the same test pass later?”** Codex links to evidence from the saved conversation. You can review past work without starting a recording.

## Use in Codex on macOS

Install the Agent Replay plugin once. It bundles a Skill that handles review requests and local MCP tools that read Codex history and generate links. You'll need Node.js 22+, Git, and a current Codex CLI. If you already have the repository, run the last two commands from its root. [Product design (Chinese)](docs/product-design.zh-CN.md)

```sh
git clone https://github.com/simonguo/agent-replay.git
cd agent-replay
codex plugin marketplace add "$PWD"
codex plugin add agent-replay@agent-replay-local
```

Open your local Git project in Codex desktop. Ask directly or select **agent-replay:replay-codex** from the Skill picker. If the Skill is missing, reopen the desktop app and start a new chat. If Codex needs help identifying a task, select it by title, date and worktree.

| Ask Codex | Check the evidence |
| --- | --- |
| Did the failing test pass later? | Open **View failed test** to inspect the assertion. **Compare the edits** opens patches saved before the same test command passed in the same directory. |
| Which files changed after the failure? | The reply lists confirmed edits even when verification is pending. Each summary list includes up to 12 paths. Open **Changes** for all recorded paths and available patches. |
| Which tasks in this project had a failing test this week? | Search uses the start time of the turn containing the failure. Calendar dates start at local midnight. Codex indicates partial results. |

A confirmed pass requires a successful exit and at least one recognized passing test. A successful command with zero tests or missing results leaves the test outcome unknown. **Process** plays events in order. Times beside events show when each turn began, relative to the start of the task.

The viewer starts on demand on this Mac. Each plugin server keeps the latest 16 distinct reviews. Copied links preserve the overview, selected file or comparison range. When the server stops or an older review expires, ask Codex to review the task again for a fresh link. Use **Sessions** to restore snapshots from existing recordings. Automatic project checkpoints are planned for a later release.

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

Recordings, content-addressed blobs and restored copies live in `~/.agent-replay` by default. To move storage, set `AGENT_REPLAY_HOME` to the same absolute directory for the recorder and viewer. Keep it outside the project. The viewer binds to IPv4 loopback. Keep it private on trusted machines.

- The recorder samples tracked and non-ignored untracked files at startup, at selected agent events, periodically (roughly 0.35–5 seconds depending on project size), and on exit. Rapid edits may be coalesced. Concurrent changes from other tools may be included. A snapshot includes all edits from the selected scan in new recordings. Older recordings retain their event order.
- Snapshots omit Git metadata, symlinks, submodule contents, files over 2 MiB, and [excluded paths](lib/snapshots.mjs) such as `.env` files and private keys. A restored directory may require dependencies and configuration. Only the executable flag is preserved from file permissions.
- Logs retain up to 65,536 characters per command. Test recognition is heuristic. A nonzero exit can be expected, for example when a search finds nothing. Agent formats can change. Only sessions launched through the recorder are captured.
- **Treat the data directory as private source code.** Snapshots store original bytes. Basic credential masking in logs is incomplete. Recordings are unencrypted and remain until removed. Agent Replay does not upload them.

## Development

Run `npm test` for the CLI, stream parser, snapshot, HTTP and analysis tests. The UI uses browser ES modules. The server uses Node built-ins and Git. The project is [MIT licensed](LICENSE). Bundled [Inter](public/Inter-LICENSE) and [Lucide](public/Lucide-LICENSE) assets retain their respective licenses.
