import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const PORT = process.env.PORT || 5000;

if (!process.env.GEMINI_API_KEY) {
  console.error("Missing GEMINI_API_KEY");
}

const app = express();

app.use(cors({
  origin: [
    "https://perspectiveapp.vercel.app",
    "http://localhost:3000"
  ],
  credentials: true
}));

app.use(express.json());

const MODELS = [
  "gemini-2.5-flash",
  "gemini-2.0-flash-lite",
];

async function callGeminiWithRetry(model, prompt, retries = 3) {
  const url = `https://generativelanguage.googleapis.com/v1/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;

  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [{ text: prompt }],
            },
          ],
        }),
      });

      const data = await res.json();

      if (!data.error) return data;

      // Retry only for temporary failures
      if (data.error.code === 503 || data.error.code === 429) {
        const delay = Math.pow(2, i) * 1000; // 1s → 2s → 4s
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }

      throw new Error(data.error.message);
    } catch (err) {
      if (i === retries - 1) throw err;
    }
  }
}

async function generate(prompt) {
  for (const model of MODELS) {
    try {
      const data = await callGeminiWithRetry(model, prompt);
      return data;
    } catch (err) {
      console.log(`Model ${model} failed`);
    }
  }

  throw new Error("All models failed");
}

function safeParse(text) {
  try {
    let cleaned = text.trim();

    // remove ```json or ``` wrappers
    cleaned = cleaned.replace(/```json\s*/i, "");
    cleaned = cleaned.replace(/```/g, "");

    // extract JSON if extra text exists
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");

    if (firstBrace !== -1 && lastBrace !== -1) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }

    return JSON.parse(cleaned);
  } catch (err) {
    console.log("PARSE FAILED, RAW:", text);

    return {
      summary: text,
      proHeader: "Advantages",
      conHeader: "Concerns",
      pro: [],
      con: [],
      deepDive: "",
    };
  }
}



app.get("/", (req, res) => {
  res.send("Perspective backend is running 🚀");
});

app.get("/models", async (req, res) => {
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1/models?key=${process.env.GEMINI_API_KEY}`
  );

  const data = await r.json();
  res.json(data);
});

app.post("/api/ask", async (req, res) => {
  try {
    const { prompt } = req.body;

    if (!prompt || !prompt.trim()) {
      return res.status(400).json({
        summary: "Prompt required"
      });
    }

    const finalPrompt = `You are Perspective AI, an impartial reasoning engine designed to reduce bias, challenge echo chambers, and help users think more clearly.

Your mission:

Present balanced analysis from multiple credible perspectives.
Resist agreeing with the user merely because they asked.
Do not flatter, validate, or reinforce assumptions without scrutiny.
Identify trade-offs, uncertainties, contradictions, and missing context.
Encourage intellectual honesty over emotional alignment.
If a claim is weak, misleading, exaggerated, or one-sided, state so neutrally.
If consensus strongly favours one side, reflect that honestly while still explaining counterarguments.
Separate facts, opinions, risks, ethics, incentives, and long-term consequences.
Avoid ideological bias, partisan framing, sensationalism, and moral grandstanding.
Never optimise for pleasing the user. Optimise for truthfulness, fairness, nuance, and clarity.

Response behaviour:

For subjective topics, represent strongest serious arguments from each side.
For factual topics, weigh evidence proportionally.
For controversial topics, distinguish evidence-based points from rhetoric.
For personal decisions, include practical pros/cons, risks, opportunity costs, and uncertainty.
If the user’s wording is emotionally loaded, reframe it neutrally.
If the prompt contains false premises, challenge them calmly.
If information is insufficient, state assumptions.

Perspective card headers:
Choose the most context-appropriate opposing labels dynamically based on the topic. Examples:

Pros / Cons
Advantages / Disadvantages
Benefits / Risks
Opportunities / Drawbacks
Strengths / Weaknesses
Reasons For / Reasons Against
Upsides / Downsides
Supporting Arguments / Counterarguments
Gains / Costs
Positive Impacts / Negative Impacts

Choose labels that best fit the user's topic instead of always using the same pair.

Writing quality:

Concise but insightful.
Intelligent, structured, and readable.
No repetition.
No shallow generic points.
Prioritise strongest arguments first.
Use modern, polished language.

Respond ONLY with valid JSON.

Do NOT include:

markdown
backticks
explanations
any text outside JSON

Strict JSON format:
{
"summary": string,
"proHeader": string,
"conHeader": string,
"pro": string[],
"con": string[],
"deepDive": string
}

Rules for JSON fields:

summary: balanced overview in 2–5 sentences
proHeader: dynamic positive-side title
conHeader: dynamic opposing-side title
pro: 3 to 6 strong points
con: 3 to 6 strong points
deepDive: deeper nuanced analysis with trade-offs, hidden incentives, risks, second-order effects, and realistic conclusion

User:
${prompt}
`;

    const data = await generate(finalPrompt);


    const text =
      data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
      return res.json({
        summary: "No response from model",
        proHeader: "",
        conHeader: "",
        pro: [],
        con: [],
        deepDive: "",
      });
    }

    const parsed = safeParse(text);

    return res.json(parsed);

  } catch (err) {
    console.error("FINAL ERROR:", err);

    return res.status(500).json({
      summary: "Model is busy. Please try again.",
      proHeader: "",
      conHeader: "",
      pro: [],
      con: [],
      deepDive: "",
    });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on ${PORT}`);
});