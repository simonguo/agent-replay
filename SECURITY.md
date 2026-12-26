# Security

Agent Replay records working files and command output. Both can contain secrets even after log masking. Keep the data directory private and outside the recorded repository. Use the loopback viewer on a trusted machine. A port forwarded to other users can expose the recordings.

Restoring a snapshot writes files to a new directory. The optional `verify` command executes the check you provide with your normal user permissions, inherited environment and network access. A temporary directory does not isolate untrusted code. Inspect snapshots before running any check or installing dependencies.

## Reporting a vulnerability

Please use [private vulnerability reporting](https://github.com/simonguo/agent-replay/security/advisories/new) for sensitive reports. Include the version, operating system, expected behavior, impact and a minimal reproduction using fictitious data. Do not post private recordings or credentials in public issues.
