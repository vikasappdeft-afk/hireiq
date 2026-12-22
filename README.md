<div align="center">

# HireIQ

### Technical assessments from a candidate's real code, not their keywords

<img src="https://img.shields.io/badge/LLM%20analysis-6A1B9A?style=for-the-badge" alt="LLM analysis"> <img src="https://img.shields.io/badge/Express-000000?style=for-the-badge&logo=express&logoColor=white" alt="Express"> <img src="https://img.shields.io/badge/BullMQ-DC382D?style=for-the-badge&logo=redis&logoColor=white" alt="BullMQ"> <img src="https://img.shields.io/badge/React-61DAFB?style=for-the-badge&logo=react&logoColor=white" alt="React">

<sub>AI-native product · technical hiring</sub>

</div>

---

## Overview

HireIQ helps hiring teams assess technical candidates from the work they have actually built. It pulls a candidate's public repositories, reads the code alongside their CV, and returns a structured technical assessment with interview questions tailored to what the code shows.

## Pipeline

```mermaid
flowchart LR
  I["CV + GitHub handle"] --> Q[["BullMQ queue"]]
  Q --> F["Fetch repositories"]
  F --> A["Analyse code and CV (LLM)"]
  A --> S["Structured assessment"]
  S --> UI["React dashboard"]
```

## Highlights

- 🔍 **Evidence from code:** strengths and gaps point to real files and patterns.
- 🧾 **Structured output:** the same assessment shape for every candidate, so reviewers can compare.
- ❓ **Targeted interview questions:** generated from what the code shows, not a generic list.
- ⚙️ **Queue-backed:** analyses run as background jobs on BullMQ, so large repositories do not block the app.

## Samples

Selected modules and examples. Click to expand.

<details>
<summary><b>examples/assessment.schema.json</b> · The assessment's output shape</summary>

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Assessment",
  "type": "object",
  "required": ["summary", "skills", "strengths", "gaps", "questions"],
  "properties": {
    "summary":   { "type": "string" },
    "skills":    { "type": "array", "items": { "type": "object", "properties": { "name": { "type": "string" }, "level": { "enum": ["basic", "working", "strong"] }, "evidence": { "type": "array", "items": { "type": "string" } } } } },
    "strengths": { "type": "array", "items": { "type": "string" } },
    "gaps":      { "type": "array", "items": { "type": "string" } },
    "questions": { "type": "array", "items": { "type": "object", "properties": { "question": { "type": "string" }, "why": { "type": "string" } } } }
  }
}
```

</details>

## Run it

Node.js 22.6+, Redis for the queue, `ANTHROPIC_API_KEY`, and optionally `GITHUB_TOKEN` for higher rate limits.

```bash
npm install
npm run worker      # BullMQ worker that runs assessments in the background
npm test            # no network, Redis or API calls
```

| Path | What it is |
|---|---|
| [`src/github.ts`](src/github.ts) | Fetches a candidate's own repositories and picks the files that show how they work |
| [`src/signals.ts`](src/signals.ts) | Facts measured from the code: languages, tests, CI, and CV skills not yet seen in the code |
| [`src/assess.ts`](src/assess.ts) | Prompt, schema check and one retry; rejects evidence the model never saw |
| [`src/worker.ts`](src/worker.ts) | Queue wiring |

---

<div align="center">

<sub>This repository holds the core design, documentation and selected modules. The full system runs in a private repository.</sub><br>
<sub>Built by <a href="https://github.com/vikasappdeft-afk">Vikas Kumawat</a> · AI Innovation and Engineering Lead</sub>

</div>
