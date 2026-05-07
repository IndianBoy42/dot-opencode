import type { Plugin } from "@opencode-ai/plugin";
import { tool } from "@opencode-ai/plugin/tool";

async function readApiKey(): Promise<string | undefined> {
  if (typeof process !== "undefined" && process.env?.SYNTHETIC_API_KEY)
    return process.env.SYNTHETIC_API_KEY;

  try {
    const xdgData =
      typeof process !== "undefined" ? process.env?.XDG_DATA_HOME : undefined;
    const home = typeof process !== "undefined" ? process.env?.HOME : undefined;
    const base = xdgData
      ? `${xdgData}/opencode`
      : `${home}/.local/share/opencode`;
    const auth = await Bun.file(`${base}/auth.json`).json();
    // "synthetic" is already a known provider from the models snapshot,
    // so auth is stored under that key in auth.json.
    return auth.synthetic?.key;
  } catch {
    return undefined;
  }
}

const plugin: Plugin = async () => {
  const apiKey = await readApiKey();

  if (!apiKey) return;

  return {
    tool: {
      websearch: tool({
        description: [
          "Search the web using Synthetic — performs real-time web searches and returns results with summaries.",
          "Provides up-to-date information for current events and recent data.",
          "Use this tool for accessing information beyond knowledge cutoff.",
          "",
          `The current year is ${new Date().getFullYear()}. Use this year when searching for recent information or current events.`,
        ].join("\n"),
        args: {
          query: tool.schema.string().describe("Web search query"),
          numResults: tool.schema
            .number()
            .optional()
            .describe("Number of search results to return (default: 8)"),
        },
        async execute(args) {
          if (!apiKey) {
            return "No Synthetic API key found. Set SYNTHETIC_API_KEY env var or add a key via `opencode auth add synthetic`.";
          }

          const res = await fetch("https://api.synthetic.new/v2/search", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              query: args.query,
              numResults: args.numResults ?? 8,
            }),
          });

          if (!res.ok) {
            return `Synthetic search failed (${res.status}): ${await res.text()}`;
          }

          const data = (await res.json()) as {
            results: Array<{
              url: string;
              title: string;
              text: string;
              published?: string;
            }>;
          };

          if (!data.results?.length)
            return "No search results found. Please try a different query.";

          const lines = data.results.map(
            (r, i) =>
              `[${i + 1}] ${r.title}\n    URL: ${r.url}\n    Published: ${r.published ?? "unknown"}\n    ${r.text}`,
          );

          return lines.join("\n\n");
        },
      }),
    },
  };
};

export default plugin;
