import path from "path";
import dotenv from "dotenv";

dotenv.config();

export const PROJECT_ROOT = path.resolve(__dirname, "..");
export const CONFIG_DIR = path.join(PROJECT_ROOT, "config");

export const GOOGLE_CREDENTIALS_PATH = path.join(
  CONFIG_DIR,
  "google_credentials.json",
);

export const GMAIL_TOKEN_PATH = path.join(CONFIG_DIR, "gmail_token.json");

// Gmail scopes – read, modify, drafts, labels
export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.labels",
];

// Local LLM configuration (Ollama)
export const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
export const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2:3b";

// Memory optimization: process emails in smaller batches with delays
export const BATCH_SIZE = parseInt(process.env.BATCH_SIZE || "5", 10);
export const PROCESSING_DELAY_MS = parseInt(process.env.PROCESSING_DELAY_MS || "2000", 10); // 2 seconds between emails


