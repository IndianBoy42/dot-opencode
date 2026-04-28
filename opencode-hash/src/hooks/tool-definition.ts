/**
 * Hook: augment tool definitions for read/edit/write.
 *
 * Changes the model-facing descriptions and parameters for the built-in
 * read and edit tools to reflect the hash-anchored protocol.
 */

import { getDelimiter } from "../line-hashing"

/**
 * Augments tool definitions sent to the LLM to describe anchored editing.
 * Called from `tool.definition` hook.
 */
export function augmentToolDefinitions(
  input: { toolID: string },
  output: { description: string; parameters: any },
): void {
  const d = getDelimiter()

  if (input.toolID === "read") {
    output.description =
      "Reads a file and returns hash-anchored lines for edit. " +
      "Each line follows the format: ANCHOR" + d + "CONTENT. " +
      "Use these anchored lines with the edit tool to make targeted changes."
  }

  if (input.toolID === "edit") {
    output.description =
      "Edit one or more files by replacing, inserting after, or inserting before specific lines. " +
      "Read files first to get current anchors. Each file contains an array of edits.\n\n" +
      "EDIT TYPES:\n" +
      "1. replace: Replaces an inclusive range of lines from anchor to end_anchor.\n" +
      "2. insert_after: Inserts the provided text immediately after the line specified by anchor. end_anchor is not used.\n" +
      "3. insert_before: Inserts the provided text immediately before the line specified by anchor. end_anchor is not used.\n\n" +
      "ANCHOR RULES:\n" +
      "1. Anchors are a single opaque word (e.g., \"AppleBanana\") followed by " + d + " and the actual line content.\n" +
      "2. For 'replace', anchors are inclusive — anchor and end_anchor and everything between will be overwritten.\n" +
      "3. Anchors are file-scoped.\n\n" +
      "BATCHING RULES:\n" +
      "You MUST batch all non-overlapping edits into a single tool call."

    // Augment parameters to accept the anchored schema alongside native schema
    // We add the `files` parameter while keeping `filePath`/`oldString`/`newString`
    // The execute.before hook will convert anchored calls to native format.
    if (output.parameters?.properties) {
      output.parameters.properties.files = {
        type: "array",
        description: "An array of file objects to edit (anchored mode).",
        items: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "The path of the file to edit (relative to the current working directory, or absolute path).",
            },
            edits: {
              type: "array",
              description: "An array of edit objects to apply to the file.",
              items: {
                type: "object",
                properties: {
                  edit_type: {
                    type: "string",
                    enum: ["replace", "insert_after", "insert_before"],
                    description: "The type of edit to perform.",
                  },
                  anchor: {
                    type: "string",
                    description: "Anchor for the start of the edit. Must contain a single line only, no newline char.",
                    pattern: `^[A-Za-z]+${d}[^\\r\\n]*$`,
                  },
                  end_anchor: {
                    type: "string",
                    description: "Anchor for the end of the edit (required for 'replace').",
                    pattern: `^[A-Za-z]+${d}[^\\r\\n]*$`,
                  },
                  text: {
                    type: "string",
                    description: "The new text content for the edit. Use \\n for new lines.",
                  },
                },
                required: ["edit_type", "anchor", "text"],
              },
            },
          },
          required: ["path", "edits"],
        },
      }
    }
  }

  if (input.toolID === "write") {
    output.description =
      "Write a complete file. Use only for new files or complete overwrites. " +
      "For targeted edits to existing files, use the edit tool with anchored ranges."
  }
}
