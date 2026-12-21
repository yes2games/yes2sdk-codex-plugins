#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TABLE = "skills/yes2sdk-diagnose/references/tool-routing.md";
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf-8");
const url = process.argv[2] ?? JSON.parse(read(".mcp.json")).mcpServers.yes2sdk.url;
const die = (msg) => {
  console.error(msg);
  process.exit(1);
};

async function listTools() {
  const signal = AbortSignal.timeout(10_000);
  const names = [];
  let cursor;
  do {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: cursor ? { cursor } : {} }),
      signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const data = res.headers.get("content-type")?.includes("text/event-stream")
      ? text.split("\n").find((line) => line.startsWith("data:"))?.slice(5)
      : text;
    const { result } = JSON.parse(data);
    if (!result?.tools?.length) throw new Error("the response lists no tools");
    names.push(...result.tools.map((tool) => tool.name));
    cursor = result.nextCursor;
  } while (cursor);
  return names;
}

const section = read(TABLE).split(/^## Pick a tool by question$/m)[1]?.split(/^## /m)[0] ?? "";
const listed = [...section.matchAll(/^\|.*\| `yes2sdk:(\w+)` \|\s*$/gm)].map((m) => m[1]);
if (!listed.length) die(`${TABLE}: no tool rows found under "## Pick a tool by question"`);

const live = await listTools().catch((e) =>
  die(`Could not read the tool list from ${url}, so the routing table was not checked: ${e.cause?.message ?? e.message}`),
);

const missing = live.filter((name) => !listed.includes(name));
const gone = listed.filter((name) => !live.includes(name));
if (missing.length || gone.length) {
  die(
    [
      `${TABLE} does not match the tools on ${url}`,
      ...missing.map((name) => `  - missing from the table: ${name}`),
      ...gone.map((name) => `  - no longer on the server: ${name}`),
    ].join("\n"),
  );
}
console.log(`Tool routing check passed: the table matches all ${live.length} server tools.`);
