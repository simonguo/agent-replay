# Security

Agent Replay records working files and command output. Both can contain secrets even after log masking. Keep the data directory private and outside the recorded repository. Use the loopback viewer on a trusted machine. A port forwarded to other users can expose the recordings.

The Codex plugin reads saved history for the selected Git project. Evidence excerpts returned through MCP are processed in the Codex conversation. Review links point to session data held in memory by the plugin's local viewer. Treat the links as private while the viewer is running.

Manual checkpoints capture the selected Git worktree. Enabling automatic saves also captures a baseline. Once trusted, the plugin hooks check the worktree at prompt submission, completion and interruption. Checkpoint metadata includes the worktree path, timestamps, optional labels and available thread and turn IDs. The hook discards message text. Pausing stops automatic capture for that worktree. Saved versions persist on disk.

Checkpoints and recordings can include tracked files, non-ignored untracked files and simultaneous edits by other processes. They store original bytes locally without encryption. The [path exclusions](lib/snapshots.mjs) cover common credential files, symlinks and files over 2 MiB. Secrets in ordinary source files are still captured. Review the configured storage location and project contents before enabling automatic capture.

Restoring a snapshot writes files to a new directory. The optional `verify` command executes the check you provide with your normal user permissions, inherited environment and network access. A temporary directory does not isolate untrusted code. Inspect snapshots before running any check or installing dependencies.

## Reporting a vulnerability

Please use [private vulnerability reporting](https://github.com/simonguo/agent-replay/security/advisories/new) for sensitive reports. Include the version, operating system, expected behavior, impact and a minimal reproduction using fictitious data. Do not post private recordings or credentials in public issues.
