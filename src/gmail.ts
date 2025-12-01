import fs from "fs";
import readline from "readline";
import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import {
  CONFIG_DIR,
  GOOGLE_CREDENTIALS_PATH,
  GMAIL_SCOPES,
  GMAIL_TOKEN_PATH,
} from "./config";

// Ensure config directory exists
if (!fs.existsSync(CONFIG_DIR)) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
}

interface GoogleCredentialsFile {
  installed?: {
    client_id: string;
    client_secret: string;
    redirect_uris: string[];
  };
  web?: {
    client_id: string;
    client_secret: string;
    redirect_uris: string[];
  };
}

export async function getAuthenticatedClient(): Promise<OAuth2Client> {
  const credentialsRaw = fs.readFileSync(GOOGLE_CREDENTIALS_PATH, "utf8");
  const credentials = JSON.parse(
    credentialsRaw,
  ) as GoogleCredentialsFile;

  const data = credentials.installed ?? credentials.web;
  if (!data) {
    throw new Error(
      "Invalid google_credentials.json format. Expected 'installed' or 'web' field.",
    );
  }

  const { client_id, client_secret, redirect_uris } = data;
  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    redirect_uris[0],
  );

  // Try to load existing token
  if (fs.existsSync(GMAIL_TOKEN_PATH)) {
    const token = JSON.parse(fs.readFileSync(GMAIL_TOKEN_PATH, "utf8"));
    oAuth2Client.setCredentials(token);
    return oAuth2Client;
  }

  // Otherwise, start a new auth flow
  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: "offline",
    scope: GMAIL_SCOPES,
  });

  console.log("Authorize this app by visiting this URL in your browser:");
  console.log(authUrl);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const code: string = await new Promise((resolve) => {
    rl.question("Enter the code from that page here: ", (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });

  const { tokens } = await oAuth2Client.getToken(code);
  oAuth2Client.setCredentials(tokens);

  // Save the token for later runs
  fs.writeFileSync(GMAIL_TOKEN_PATH, JSON.stringify(tokens, null, 2), "utf8");
  console.log(`Token stored to ${GMAIL_TOKEN_PATH}`);

  return oAuth2Client;
}

const gmailServiceCache: {
  client?: OAuth2Client;
  gmail?: ReturnType<typeof google.gmail>;
} = {};

export async function getGmailService() {
  if (!gmailServiceCache.gmail) {
    const auth = await getAuthenticatedClient();
    gmailServiceCache.client = auth;
    gmailServiceCache.gmail = google.gmail({ version: "v1", auth });
  }
  return gmailServiceCache.gmail!;
}

export async function fetchUnreadEmails(maxResults = 20) {
  const gmail = await getGmailService();

  // Only fetch from primary inbox, excluding Promotions, Social, Updates, and Forums tabs
  // The query excludes category labels to ensure we only get emails from the main inbox
  const listRes = await gmail.users.messages.list({
    userId: "me",
    labelIds: ["INBOX"],
    q: "is:unread -category:promotions -category:social -category:updates -category:forums",
    maxResults,
  });

  const messages = listRes.data.messages ?? [];
  if (messages.length === 0) {
    return [];
  }

  const detailed = await Promise.all(
    messages.map(async (m) => {
      if (!m.id) return null;
      const msg = await gmail.users.messages.get({
        userId: "me",
        id: m.id,
        format: "full",
      });
      return msg.data;
    }),
  );

  // Filter out any messages that have category labels (safety check)
  // Gmail category labels: CATEGORY_PROMOTIONS, CATEGORY_SOCIAL, CATEGORY_UPDATES, CATEGORY_FORUMS
  const categoryLabels = [
    "CATEGORY_PROMOTIONS",
    "CATEGORY_SOCIAL",
    "CATEGORY_UPDATES",
    "CATEGORY_FORUMS",
  ];

  return detailed.filter((m): m is NonNullable<(typeof detailed)[number]> => {
    if (!m) return false;
    // Check if message has any category labels - if so, exclude it
    const labelIds = m.labelIds ?? [];
    const hasCategoryLabel = categoryLabels.some((cat) =>
      labelIds.includes(cat),
    );
    return !hasCategoryLabel;
  });
}

export function getHeader(
  message: { payload?: { headers?: Array<{ name?: string | null; value?: string | null }> } },
  name: string,
): string {
  const headers = message.payload?.headers ?? [];
  const found = headers.find(
    (h) => (h.name ?? "").toLowerCase() === name.toLowerCase(),
  );
  return found?.value ?? "";
}

export function getPlainTextBody(message: any): string {
  const payload = message.payload;

  const decode = (data: string) =>
    Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString(
      "utf8",
    );

  function walk(part: any): string {
    if (!part) return "";
    if (part.mimeType === "text/plain" && part.body?.data) {
      return decode(part.body.data);
    }
    if (part.parts && Array.isArray(part.parts)) {
      return part.parts.map(walk).join("\n");
    }
    return "";
  }

  return walk(payload);
}

export async function ensureLabelIds(
  labelNames: string[],
): Promise<Record<string, string>> {
  const gmail = await getGmailService();

  const res = await gmail.users.labels.list({ userId: "me" });
  const existing = res.data.labels ?? [];

  const byName: Record<string, string> = {};
  for (const l of existing) {
    if (l.name && l.id) {
      byName[l.name.toLowerCase()] = l.id;
    }
  }

  const needed: string[] = [];
  for (const name of labelNames) {
    if (!byName[name.toLowerCase()]) {
      needed.push(name);
    }
  }

  for (const name of needed) {
    const created = await gmail.users.labels.create({
      userId: "me",
      requestBody: {
        name,
        labelListVisibility: "labelShow",
        messageListVisibility: "show",
      },
    });
    const newLabel = created.data;
    if (newLabel.id && newLabel.name) {
      byName[newLabel.name.toLowerCase()] = newLabel.id;
    }
  }

  const result: Record<string, string> = {};
  for (const name of labelNames) {
    const id = byName[name.toLowerCase()];
    if (id) {
      result[name] = id;
    }
  }
  return result;
}

export async function addLabelsToMessage(
  messageId: string,
  labelNames: string[],
) {
  if (labelNames.length === 0) return;
  const gmail = await getGmailService();
  const ids = await ensureLabelIds(labelNames);

  await gmail.users.messages.modify({
    userId: "me",
    id: messageId,
    requestBody: {
      addLabelIds: Object.values(ids),
    },
  });
}

function makeRawEmail(to: string, subject: string, body: string) {
  const message = [
    `To: ${to}`,
    "Content-Type: text/plain; charset=\"UTF-8\"",
    "MIME-Version: 1.0",
    `Subject: ${subject}`,
    "",
    body,
  ].join("\n");

  return Buffer.from(message)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function createDraftReply(
  originalMessage: any,
  replyBody: string,
): Promise<void> {
  if (!replyBody.trim()) return;

  const gmail = await getGmailService();

  const from = getHeader(originalMessage, "From");
  const subject = getHeader(originalMessage, "Subject") || "Re: your email";

  const raw = makeRawEmail(from, `Re: ${subject}`, replyBody);

  await gmail.users.drafts.create({
    userId: "me",
    requestBody: {
      message: {
        raw,
        threadId: originalMessage.threadId ?? undefined,
      },
    },
  });
}


