# Agent Replay

**Replay an AI coding session like a video.** Scrub to a failed test, inspect the edits that came before it, and restore a copy of the code at any recorded step.

[简体中文](README.zh-CN.md) · [License](LICENSE)

![Agent Replay showing a checkout fix at 09:42 with a timeline, events and the code diff](docs/replay.png)

## Try the demo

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

Open **Sessions** after the command finishes. If needed, start the viewer with `agent-replay serve --port 4317`. Reselect a running session to refresh it. The viewer reads local recordings and never re-executes recorded commands.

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
- A failure lists edits since the last successful run of the same test command, or the start of the recording. Paths mentioned in the output rank first. Reproduce the failure in a restored copy to check a suspected cause.
- Usage is cumulative input plus output, including reported cache reads and writes for Claude. A dash means the agent did not report usage.
- **Restore snapshot** creates a new directory containing the captured files through the selected event. It leaves the original working tree, Git index and history alone.

From the terminal, list session IDs and restore a one-based event number to a path that does not exist yet.

```sh
agent-replay list
agent-replay restore demo 12 --to ./checkout-at-step-12
```

## Storage and limitations

Recordings, content-addressed blobs and restored copies live in `~/.agent-replay` by default. To move storage, set `AGENT_REPLAY_HOME` to the same absolute directory for the recorder and viewer. Keep it outside the project. The viewer binds to IPv4 loopback. Keep it private on trusted machines.

- The recorder samples tracked and non-ignored untracked files at startup, at selected agent events, periodically (roughly 0.35–5 seconds depending on project size), and on exit. Rapid edits may be coalesced. Concurrent changes from other tools may be included. Multiple changes from a scan share a timestamp and are applied in event order.
- Snapshots omit Git metadata, symlinks, submodule contents, files over 2 MiB, and [excluded paths](lib/snapshots.mjs) such as `.env` files and private keys. A restored directory may require dependencies and configuration. Only the executable flag is preserved from file permissions.
- Logs retain up to 65,536 characters per command. Test recognition is heuristic. A nonzero exit can be expected, for example when a search finds nothing. Agent formats can change. Only sessions launched through the recorder are captured.
- **Treat the data directory as private source code.** Snapshots store original bytes. Basic credential masking in logs is incomplete. Recordings are unencrypted and remain until removed. Agent Replay does not upload them.

## Development

Run `npm test` for the CLI, stream parser, snapshot, HTTP and analysis tests. The UI uses browser ES modules. The server uses Node built-ins and Git. The project is [MIT licensed](LICENSE). Bundled [Inter](public/Inter-LICENSE) and [Lucide](public/Lucide-LICENSE) assets retain their respective licenses.
