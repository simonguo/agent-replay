import fs from 'node:fs';

// Plugin hooks and the bundled CLI run outside the MCP server's environment.
const config = JSON.parse(fs.readFileSync(new URL('../mcp.json', import.meta.url), 'utf8'));
const storage = config.mcpServers['agent-replay']?.env;
for (const key of ['AGENT_REPLAY_HOME', 'AGENT_REPLAY_STORAGE_VOLUME', 'AGENT_REPLAY_STORAGE_UUID', 'TMPDIR']) {
  if (storage?.[key]) process.env[key] = storage[key];
}
