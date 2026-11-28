import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LAZYWEB_MCP = 'https://www.lazyweb.com/mcp';
export const CONNECTORS = [
  { id: 'codex', name: 'Codex', location: 'Add to your Codex TOML configuration.' },
  { id: 'claude', name: 'Claude Code', location: 'Add to your project’s .mcp.json.' },
  { id: 'antigravity', name: 'Antigravity', location: 'Add to your Antigravity MCP configuration.' },
  { id: 'cursor', name: 'Cursor', location: 'Add to .cursor/mcp.json in your project.' },
  { id: 'mcp', name: 'Any MCP client', location: 'Add this local stdio server to your client’s MCP configuration.' },
];

export function connectionSnippet(client, file) {
  const command = file ? process.execPath : 'clearview';
  const args = file
    ? [fileURLToPath(new URL('../../bin/clearview.mjs', import.meta.url)), 'mcp', '--config', file]
    : ['mcp', '--config', '<absolute path to clearview.config.mjs>'];
  if (client === 'codex') return `[mcp_servers.clearview]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(args)}`;
  return JSON.stringify({ mcpServers: { clearview: { command, args } } }, null, 2);
}

export const REFERENCE_SOURCES = [
  { name: 'Pinterest', url: 'https://www.pinterest.com/search/pins/?q={query}' },
  { name: 'Dribbble', url: 'https://dribbble.com/search/{query}' },
  { name: 'Behance', url: 'https://www.behance.net/search/projects?search={query}' },
  { name: 'Lazyweb', url: 'https://www.lazyweb.com/', note: 'Search real product screens using the Lazyweb MCP tools.' },
];

export const RESEARCH_GUIDANCE = 'Find 3–5 useful examples using Lazyweb if connected, and sources such as Pinterest, Dribbble or Behance. Include original source links, explain the pattern each example demonstrates and propose one concrete change that fits this screen. Check keyboard access, contrast and small-screen behaviour.';


export function setupConnection(client, configFile) {
  const local = { codex: '.codex/config.toml', claude: '.mcp.json', cursor: '.cursor/mcp.json' }[client];
  if (!local || typeof local !== 'string') throw new Error('Choose codex, claude or cursor.');
  const destination = path.join(path.dirname(configFile), local);
  const snippet = connectionSnippet(client, configFile);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  try { fs.writeFileSync(destination, snippet + '\n', { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return `Add this entry to the existing ${local}:\n${snippet}`;
  }
  return `Wrote ${local}. Open the project in ${client} and enable the local MCP server to use Clear View.`;
}
