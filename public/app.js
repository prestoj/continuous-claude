const messages = document.getElementById("messages");
const status = document.getElementById("status");
const form = document.getElementById("input-form");
const input = document.getElementById("input");

let ws;
let reconnectAttempts = 0;

function connect() {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

  ws.onopen = () => {
    console.log("Connected to server");
    status.textContent = "Connected";
    status.className = "";
    reconnectAttempts = 0;
  };

  ws.onclose = () => {
    console.log("Disconnected from server");
    status.textContent = "Disconnected. Reconnecting...";
    status.className = "";

    // Exponential backoff for reconnection
    const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
    reconnectAttempts++;
    setTimeout(connect, delay);
  };

  ws.onerror = (error) => {
    console.error("WebSocket error:", error);
  };

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);

    switch (data.type) {
      case "thinking":
        status.textContent = "Claude is thinking...";
        status.className = "thinking";
        break;

      case "tool_use":
        addMessage("tool", `${data.tool}\n${formatInput(data.input)}`);
        status.textContent = `Running: ${data.tool}`;
        break;

      case "tool_result":
        // Update the last tool message with the result
        const lastTool = messages.querySelector(".message.tool:last-of-type");
        if (lastTool) {
          const resultDiv = document.createElement("div");
          resultDiv.className = "tool-content";
          resultDiv.textContent = data.result;
          lastTool.appendChild(resultDiv);
        }
        break;

      case "partial":
        // Handle partial text responses during tool use
        addMessage("assistant", data.content);
        break;

      case "response":
        status.textContent = "";
        status.className = "";
        if (data.content) {
          addMessage("assistant", data.content);
        }
        enableInput();
        break;

      case "error":
        status.textContent = "";
        status.className = "";
        addMessage("error", data.content);
        enableInput();
        break;
    }

    // Auto-scroll to bottom
    messages.scrollTop = messages.scrollHeight;
  };
}

function formatInput(input) {
  if (typeof input === "string") return input;
  return Object.entries(input)
    .map(([k, v]) => `${k}: ${typeof v === "string" && v.length > 100 ? v.slice(0, 100) + "..." : v}`)
    .join("\n");
}

function addMessage(type, content) {
  const div = document.createElement("div");
  div.className = `message ${type}`;

  if (type === "tool") {
    const [name, ...rest] = content.split("\n");
    div.innerHTML = `<div class="tool-name">${escapeHtml(name)}</div><div class="tool-content">${escapeHtml(rest.join("\n"))}</div>`;
  } else {
    div.innerHTML = formatContent(content);
  }

  messages.appendChild(div);
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function formatContent(content) {
  // Basic markdown-like formatting
  let html = escapeHtml(content);

  // Code blocks
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, "<pre><code>$2</code></pre>");

  // Inline code
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  // Bold
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  // Line breaks
  html = html.replace(/\n/g, "<br>");

  return html;
}

function disableInput() {
  input.disabled = true;
  form.querySelector("button").disabled = true;
}

function enableInput() {
  input.disabled = false;
  form.querySelector("button").disabled = false;
  input.focus();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || ws.readyState !== WebSocket.OPEN) return;

  addMessage("user", text);
  ws.send(JSON.stringify({ type: "message", content: text }));
  input.value = "";
  disableInput();
  messages.scrollTop = messages.scrollHeight;
});

// Allow Ctrl+Enter to submit
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    form.dispatchEvent(new Event("submit"));
  }
});

// Start connection
connect();
