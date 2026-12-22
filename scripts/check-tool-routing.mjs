#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TABLE = "skills/yes2sdk-diagnose/references/tool-routing.md";
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf-8");
const url = process.argv[2] ?? JSON.parse(read(".mcp.json")).mcpServers.yes2sdk.url;
const die = (msg) => {
  console.error(msg);
  process.exit(1);
};

class Outage extends Error {}

async function post(params) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params }),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return { res, text: await res.text() };
    } catch (e) {
      if (attempt === 3) throw new Outage(e.cause?.message || e.cause?.code || e.message);
      await sleep(1_000);
    }
  }
}

async function listTools() {
  const names = [];
  let cursor;
  do {
    const { res, text } = await post(cursor ? { cursor } : {});
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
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

const live = await listTools().catch((e) => {
  if (!(e instanceof Outage)) die(`Could not read the tool list from ${url}, so the routing table was not checked: ${e.message}`);
  const prefix = process.env.GITHUB_ACTIONS ? "::warning::" : "Warning: ";
  console.log(`${prefix}${url} is unavailable (${e.message}), so the routing table was not checked.`);
  process.exit(0);
});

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
