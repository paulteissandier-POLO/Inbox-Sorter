import axios from "axios";
import { OLLAMA_BASE_URL, OLLAMA_MODEL } from "./config";
import { ClassifiedEmail, EmailCategory, ExtractedInfo } from "./types";

/**
 * Calls the local Ollama LLM API.
 * Optimized for memory: processes one request at a time.
 */
async function callLocalLLM(
  system: string,
  user: string,
  jsonMode: boolean = false,
): Promise<string> {
  try {
    const response = await axios.post(
      `${OLLAMA_BASE_URL}/api/chat`,
      {
        model: OLLAMA_MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        stream: false,
        options: {
          temperature: 0.2,
          // Use JSON mode if available (some models support it)
          ...(jsonMode && { format: "json" }),
        },
      },
      {
        timeout: 60000, // 60 second timeout for slower local processing
      },
    );

    return response.data.message.content.trim();
  } catch (error) {
    if (axios.isAxiosError(error)) {
      if (error.code === "ECONNREFUSED") {
        throw new Error(
          `Cannot connect to Ollama at ${OLLAMA_BASE_URL}. Make sure Ollama is running: "ollama serve" or start it from the app.`,
        );
      }
      throw new Error(
        `Local LLM call failed: ${error.message}. Is Ollama running?`,
      );
    }
    throw new Error(
      `Local LLM call failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Calls the LLM and expects a structured JSON response.
 * Handles cases where the model adds extra text around the JSON.
 */
async function callStructuredModel<T>(
  system: string,
  user: string,
): Promise<T> {
  const systemWithJson = `${system}\n\nIMPORTANT: You must respond with ONLY valid JSON, no other text.`;
  const content = await callLocalLLM(systemWithJson, user, true);

  // Try to extract JSON if model adds extra text (common with local LLMs)
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  const jsonStr = jsonMatch ? jsonMatch[0] : content;

  try {
    return JSON.parse(jsonStr) as T;
  } catch (e) {
    console.error("Failed to parse LLM response as JSON:", content);
    throw new Error(
      `Failed to parse LLM response as JSON. Response: ${content.substring(0, 200)}`,
    );
  }
}

/**
 * Classifies an email into a category and suggests labels.
 * Uses local Llama 3.2 model for privacy.
 */
export async function classifyEmailWithAI(
  subject: string,
  from: string,
  body: string,
): Promise<{ category: EmailCategory; labels: string[] }> {
  const system = `
You classify Gmail emails into categories and suggest Gmail labels.
Allowed categories:
- important
- personal
- bills
- work_school
- newsletters
- shipping_orders
- spam_like

Return a JSON object: { "category": "one_of_the_above", "labels": ["Label1", "Label2"] }.
Labels should be short and human-readable.
`;

  // Limit body size to reduce memory usage
  const user = `
From: ${from}
Subject: ${subject}
Body:
${body.slice(0, 3000)}
`;

  return callStructuredModel<{ category: EmailCategory; labels: string[] }>(
    system,
    user,
  );
}

/**
 * Extracts structured information from email text.
 * Uses local Llama 3.2 model for privacy.
 */
export async function extractInfoWithAI(body: string): Promise<ExtractedInfo> {
  const system = `
You extract structured information from email text.
Return JSON with fields:
{
  "dates": string[],
  "deadlines": string[],
  "amounts": string[],
  "trackingNumbers": string[],
  "notes": string[]
}
Return empty arrays if nothing is found.
`;

  // Limit body size to reduce memory usage
  const user = `Email body:\n${body.slice(0, 4000)}`;

  return callStructuredModel<ExtractedInfo>(system, user);
}

/**
 * Drafts a reply to an email.
 * Uses local Llama 3.2 model for privacy.
 */
export async function draftReplyWithAI(
  email: Pick<
    ClassifiedEmail,
    "subject" | "from" | "bodyText" | "category" | "extractedInfo"
  >,
): Promise<string> {
  const system = `
You write short, polite email replies as drafts.
Always respond in the same language as the email if possible.
Keep replies under 8 sentences.
Do NOT include email headers, only the reply body.
`;

  const user = `
From: ${email.from}
Subject: ${email.subject}
Category: ${email.category}
Extracted info: ${JSON.stringify(email.extractedInfo, null, 2)}

Original email:
${email.bodyText.slice(0, 5000)}
`;

  const content = await callLocalLLM(system, user, false);
  return content;
}
