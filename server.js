import express from "express";
import crypto from "crypto";
import cors from "cors";

const app = express();
app.use(express.json());

app.use(cors({
  origin: "http://localhost:4000",
  methods: ["GET", "POST"],
  allowedHeaders: ["Content-Type", "x-app-id", "x-session-id"],
  credentials: true
}));

// In-memory session store
const sessions = [];

/**
 * POST /session/init
 * Creates a sessionId and returns a widget.js URL tied to that session.
 */
app.post("/session/init", (req, res) => {
  const { appId, appSecret, userEmail } = req.body;

  if (!appId || !appSecret || !userEmail) {
    return res.status(400).json({ error: "Missing required fields." });
  }

  const sessionId = crypto.randomBytes(16).toString("hex");

  sessions.push({
    sessionId,
    appId,
    appSecret,
    userEmail,
    createdAt: Date.now()
  });

  const widgetUrl = `http://localhost:3000/widget.js?sessionId=${sessionId}`;

  return res.json({ sessionId, widgetUrl });
});

/**
 * GET /widget.js
 * Returns JavaScript that renders the chat widget.
 */
app.get("/widget.js", (req, res) => {
  const { sessionId } = req.query;

  if (!sessionId) {
    return res.status(400).send("Missing sessionId");
  }

  const session = sessions.find(s => s.sessionId === sessionId);

  if (!session) {
    return res.status(404).send("Invalid sessionId");
  }

  const js = `
    (function () {

      if (!window.__CHAT_WIDGET_LOADED__) {
        window.__CHAT_WIDGET_LOADED__ = true;
      } else {
        console.warn("Widget already initialized");
        return;
      }

      const CONFIG = {
        sessionId: "${session.sessionId}",
        appId: "${session.appId}",
        appSecret: "${session.appSecret}",
        userEmail: "${session.userEmail}",
        apiBase: "http://localhost:3000"
      };

      console.log("Widget Loaded with session:", CONFIG);

      const style = document.createElement("style");
      style.innerHTML = '#chat-widget-bubble {            position: fixed;            bottom: 20px;            right: 20px;            width: 60px;            height: 60px;            background: #0078ff;            color: #fff;            border-radius: 50%;            display: flex;            align-items: center;            justify-content: center;            font-size: 28px;            cursor: pointer;            z-index: 999999;            box-shadow: 0 5px 10px rgba(0,0,0,0.2);            transition: transform .2s ease;            }                        #chat-widget-bubble:hover {            transform: scale(1.05);            }                        #chat-widget-window {            position: fixed;            bottom: 100px;            right: 20px;            width: 320px;            height: 380px;            border-radius: 10px;            background: #fff;            box-shadow: 0 8px 20px rgba(0,0,0,0.2);            display: none;            flex-direction: column;            overflow: hidden;            z-index: 999999;            font-family: sans-serif;            }            #chat-header {            background: #0078ff;            padding: 10px;            color: #fff;            font-size: 16px;            display: flex;            justify-content: space-between;            align-items: center;            }            #chat-messages {            flex: 1;            padding: 10px;            overflow-y: auto;            background: #f9f9f9;            }            .message {            margin-bottom: 10px;            padding: 8px 12px;            border-radius: 8px;            max-width: 80%;            font-size: 14px;            }            .message.user {            background: #0078ff;            color: white;            margin-left: auto;            }            .message.bot {            background: #eee;            margin-right: auto;            }            #chat-input-area {            display: flex;            border-top: 1px solid #ddd;            }            #chat-input {            flex: 1;            border: none;            padding: 10px;            font-size: 14px;            }            #chat-input:focus {            outline: none;            }            #chat-send-btn {            width: 70px;            border: none;            background: #0078ff;            color: white;            cursor: pointer;            }';

      const bubble = document.createElement("div");
      bubble.id = "chat-widget-bubble";
      bubble.innerText = "💬";

      const chatWindow = document.createElement("div");
      chatWindow.id = "chat-widget-window";
      chatWindow.innerHTML = '<div id="chat-header">            AI Assistant            <span id="chat-close" style="cursor:pointer;font-size:18px;">x</span>            </div>            <div id="chat-messages"></div>            <div id="chat-input-area">            <input id="chat-input" placeholder="Type a message..." />            <button id="chat-send-btn">Send</button>            </div>';

      document.head.appendChild(style);
      document.body.appendChild(bubble);
      document.body.appendChild(chatWindow);

      const closeBtn = chatWindow.querySelector("#chat-close");
      const msgContainer = chatWindow.querySelector("#chat-messages");
      const input = chatWindow.querySelector("#chat-input");
      const sendBtn = chatWindow.querySelector("#chat-send-btn");

      // ---------------------------
      // Bubble toggle logic
      // ---------------------------
      let open = false;

      function toggleWidget() {
        open = !open;
        chatWindow.style.display = open ? "flex" : "none";
      }

      bubble.addEventListener("click", toggleWidget);
      closeBtn.addEventListener("click", toggleWidget);

      // ---------------------------
      // Message Utilities
      // ---------------------------
      function appendMessage(text, role = "bot") {
        const div = document.createElement("div");
        div.className = 'message user';
        div.innerText = text;
        msgContainer.appendChild(div);
        msgContainer.scrollTop = msgContainer.scrollHeight;
      }

      // ---------------------------
      // Send Message
      // ---------------------------
      async function sendMessage() {
        const text = input.value.trim();
        if (!text) return;

        appendMessage(text, "user");
        input.value = "";

        try {
            const response = await fetch(CONFIG.apiBase + '/chat/postMessage', {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                sessionId: CONFIG.sessionId,
                appId: CONFIG.appId,
                appSecret: CONFIG.appSecret,
                userEmail: CONFIG.userEmail,
                message: text
                })
            });

            const result = await response.json();

            if (result.error) {
                appendMessage("Error: " + result.error, "bot");
            } else {
                appendMessage(result.reply || "(No response)", "bot");
            }
        } catch (err) {
            appendMessage("Network error.", "bot");
        }
        }

        sendBtn.addEventListener("click", sendMessage);
        input.addEventListener("keypress", (e) => {
            if (e.key === "Enter") sendMessage();
        });
    })();
  `;

  // Must respond with JS content type
  res.setHeader("Content-Type", "application/javascript");
  res.send(js);
});

app.post("/chat/postMessage", (req, res) => {
  const { sessionId, appId, appSecret, userEmail, message } = req.body;

  if (!appId || !appSecret || !userEmail || !sessionId || !message) {
    return res.status(400).json({ error: "Missing required fields." });
  }

  const session = sessions.find(s => s.sessionId === sessionId);

  if (!session || session.appId !== appId || session.appSecret !== appSecret || session.userEmail !== userEmail) {
    return res.status(404).send("Invalid sessionId");
  }

    return res.json({ reply: `Received: ${message}` });
});

// Start server
app.listen(3000, () => {
  console.log("Chat widget server running at http://localhost:3000");
});
