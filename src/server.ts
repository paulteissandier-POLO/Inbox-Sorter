import express from "express";
import cors from "cors";
import path from "path";
import { runInboxAutomation } from "./pipeline";
import { BATCH_SIZE, PROCESSING_DELAY_MS } from "./config";

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));

// Store for SSE connections
const clients = new Set<express.Response>();

// Helper to send SSE events to all connected clients
function sendEvent(data: any) {
  const message = `data: ${JSON.stringify(data)}\n\n`;
  clients.forEach((client) => {
    try {
      client.write(message);
    } catch (err) {
      // Client disconnected, remove it
      clients.delete(client);
    }
  });
}

// SSE endpoint for real-time updates
app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");

  clients.add(res);

  // Send initial connection message
  res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);

  // Clean up on disconnect
  req.on("close", () => {
    clients.delete(res);
  });
});

// API endpoint to start automation
app.post("/api/run", async (req, res) => {
  const { maxEmails = 10, batchMode = true } = req.body;

  sendEvent({
    type: "start",
    message: `Starting automation for up to ${maxEmails} emails...`,
  });

  // Run automation in background and emit events
  runInboxAutomation({
    maxEmails,
    batchSize: batchMode ? BATCH_SIZE : maxEmails,
    delayBetweenEmails: batchMode ? PROCESSING_DELAY_MS : 1000,
    onEvent: sendEvent, // Pass event emitter to pipeline
  })
    .then((summary) => {
      sendEvent({
        type: "complete",
        summary,
      });
      res.json({ success: true, summary });
    })
    .catch((err) => {
      sendEvent({
        type: "error",
        message: err.message || String(err),
      });
      res.status(500).json({ success: false, error: err.message });
    });
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Serve frontend
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

app.listen(PORT, () => {
  console.log(`🚀 Gmail Automation Web Interface running at http://localhost:${PORT}`);
  console.log(`📧 Open your browser and navigate to the URL above`);
});

