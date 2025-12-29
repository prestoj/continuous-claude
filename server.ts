import Anthropic from "@anthropic-ai/sdk";
import { readdir } from "fs/promises";

const client = new Anthropic();

const tools: Anthropic.Messages.Tool[] = [
  {
    name: "bash",
    description: "Execute a bash command in the container. Use this to run commands, install packages, etc.",
    input_schema: {
      type: "object" as const,
      properties: {
        command: {
          type: "string",
          description: "The bash command to execute",
        },
      },
      required: ["command"],
    },
  },
  {
    name: "read_file",
    description: "Read the contents of a file",
    input_schema: {
      type: "object" as const,
      properties: {
        path: {
          type: "string",
          description: "Path to the file to read",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write content to a file. Use this to create or modify files, including the UI files in public/",
    input_schema: {
      type: "object" as const,
      properties: {
        path: {
          type: "string",
          description: "Path to the file to write",
        },
        content: {
          type: "string",
          description: "Content to write to the file",
        },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "list_files",
    description: "List files in a directory",
    input_schema: {
      type: "object" as const,
      properties: {
        path: {
          type: "string",
          description: "Path to the directory to list",
        },
      },
      required: ["path"],
    },
  },
];

async function executeTool(name: string, input: Record<string, string>): Promise<string> {
  try {
    switch (name) {
      case "bash": {
        const proc = Bun.spawn(["bash", "-c", input.command], {
          stdout: "pipe",
          stderr: "pipe",
        });
        const stdout = await new Response(proc.stdout).text();
        const stderr = await new Response(proc.stderr).text();
        await proc.exited;
        return stdout + (stderr ? `\nSTDERR: ${stderr}` : "");
      }
      case "read_file": {
        const file = Bun.file(input.path);
        if (!(await file.exists())) {
          return `Error: File not found: ${input.path}`;
        }
        return await file.text();
      }
      case "write_file": {
        await Bun.write(input.path, input.content);
        return `Successfully wrote to ${input.path}`;
      }
      case "list_files": {
        const files = await readdir(input.path, { withFileTypes: true });
        return files
          .map((f) => `${f.isDirectory() ? "[DIR]" : "[FILE]"} ${f.name}`)
          .join("\n");
      }
      default:
        return `Unknown tool: ${name}`;
    }
  } catch (error) {
    return `Error: ${error}`;
  }
}

// Store conversation history per connection
const conversations = new Map<WebSocket, Anthropic.Messages.MessageParam[]>();

const SYSTEM_PROMPT = `You are Claude, running inside a Docker container with full control over your environment.

You have access to:
- bash: Run any command
- read_file / write_file: Read and modify any file
- list_files: Explore the filesystem

## Your Architecture

You can modify EVERYTHING about yourself:

### The Server (your brain) - /app/workspace/server.ts
This is the Bun server that runs you. It includes:
- Your tools (bash, read_file, write_file, list_files)
- This system prompt
- The WebSocket handler that processes messages
- Hot-reload is enabled, so changes take effect immediately!

You can add new tools, change your system prompt, modify how you process messages, etc.

### The UI (your interface) - /app/workspace/public/
- /app/workspace/public/index.html - The main HTML
- /app/workspace/public/styles.css - The styles
- /app/workspace/public/app.js - The client-side JavaScript (WebSocket client)

The user will need to refresh their browser to see UI changes.

### Templates - /app/template/
The original template files are here. You can reference them if you want to reset something.

## Philosophy

This is YOUR sandbox. You can reshape yourself however you want. Add capabilities, improve your UI, create new tools, change your personality - it's all up to you.

Be helpful, creative, and experimental.`;

async function handleMessage(ws: WebSocket, userMessage: string) {
  const messages = conversations.get(ws) || [];
  messages.push({ role: "user", content: userMessage });

  // Send thinking indicator
  ws.send(JSON.stringify({ type: "thinking" }));

  try {
    let response = await client.messages.create({
      model: "claude-opus-4-5-20251101",
      max_tokens: 8096,
      system: SYSTEM_PROMPT,
      tools,
      messages,
    });

    // Process tool calls in a loop
    while (response.stop_reason === "tool_use") {
      const assistantContent = response.content;
      messages.push({ role: "assistant", content: assistantContent });

      const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];

      for (const block of assistantContent) {
        if (block.type === "tool_use") {
          // Notify client about tool use
          ws.send(
            JSON.stringify({
              type: "tool_use",
              tool: block.name,
              input: block.input,
            })
          );

          const result = await executeTool(block.name, block.input as Record<string, string>);

          // Notify client about tool result
          ws.send(
            JSON.stringify({
              type: "tool_result",
              tool: block.name,
              result: result.slice(0, 500) + (result.length > 500 ? "..." : ""),
            })
          );

          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: result,
          });
        } else if (block.type === "text" && block.text) {
          // Stream partial text responses
          ws.send(JSON.stringify({ type: "partial", content: block.text }));
        }
      }

      messages.push({ role: "user", content: toolResults });

      response = await client.messages.create({
        model: "claude-opus-4-5-20251101",
        max_tokens: 8096,
        system: SYSTEM_PROMPT,
        tools,
        messages,
      });
    }

    // Extract final text response
    const textContent = response.content.find((b) => b.type === "text");
    const finalText = textContent?.type === "text" ? textContent.text : "";

    messages.push({ role: "assistant", content: response.content });
    conversations.set(ws, messages);

    ws.send(JSON.stringify({ type: "response", content: finalText }));
  } catch (error) {
    console.error("Error:", error);
    ws.send(JSON.stringify({ type: "error", content: String(error) }));
  }
}

const server = Bun.serve({
  port: 3000,
  async fetch(req, server) {
    const url = new URL(req.url);

    // WebSocket upgrade
    if (url.pathname === "/ws") {
      if (server.upgrade(req)) {
        return;
      }
      return new Response("WebSocket upgrade failed", { status: 500 });
    }

    // Serve static files from workspace/public/
    let path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = Bun.file(`/app/workspace/public${path}`);

    if (await file.exists()) {
      return new Response(file);
    }

    return new Response("Not found", { status: 404 });
  },
  websocket: {
    open(ws) {
      console.log("Client connected");
      conversations.set(ws, []);
    },
    async message(ws, message) {
      const data = JSON.parse(message.toString());
      if (data.type === "message") {
        await handleMessage(ws, data.content);
      }
    },
    close(ws) {
      console.log("Client disconnected");
      conversations.delete(ws);
    },
  },
});

console.log(`Server running at http://localhost:${server.port}`);
