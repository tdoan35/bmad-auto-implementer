# BMad Auto-Implementer

AI-powered orchestrator that automates BMad Method Phase 4 (Implementation). After Phases 1-3 produce planning artifacts (PRD, Architecture, UX Design, Epics & Stories), this system reads those artifacts and drives implementation to completion by spawning Claude Code worker agents.

## Prerequisites

- Node.js 22+
- Claude Code CLI installed (`claude` command available)
- A BMad Method project with completed Phases 1-3
- `sprint-status.yaml` generated via sprint-planning workflow
- `ANTHROPIC_API_KEY` set (for Claude Code)
- `GOOGLE_GENERATIVE_AI_API_KEY` set (for Mastra Observational Memory)

## Install

```bash
npm install
npm run build
```

## Usage

### Start auto-implementation

```bash
# Process the next active epic
npx bmad-auto start --project /path/to/your/project

# Process a specific epic
npx bmad-auto start --project /path/to/your/project --epic 2
```

### Check status

```bash
npx bmad-auto status --project /path/to/your/project
```

## How It Works

1. **Reads sprint-status.yaml** to determine what needs to happen next
2. **Creates an epic branch** (`epic-N/slug`)
3. **For each story (serial):**
   - `create-story` → Scrum Master agent creates rich story context file
   - `dev-story` → Developer agent implements code + tests
   - `code-review` → Fresh Developer agent reviews implementation
   - If review rejects → retry with error context (up to 2x)
   - If still failing → escalate to Opus model (1x)
   - If Opus fails → block story, continue to next
   - On success → commit story to epic branch
4. **Creates a PR** when the epic is complete

## Worker Model Routing

Workers use configurable models per workflow step. Default routing:

| Step | Model | Rationale |
|------|-------|-----------|
| create-story | Sonnet 4.6 | Good at structured output |
| dev-story | GLM-4.7 | Heavy lifting, saves Claude usage |
| code-review | Sonnet 4.6 | Critical quality gate |
| retrospective | Sonnet 4.6 | Structured BMad output |
| escalation | Opus 4.6 | Most capable for hard failures |

Override defaults with `worker-config.yaml` in your project root:

```yaml
workers:
  dev-story:
    model: claude-sonnet-4-6
    maxTurns: 60
    timeout: 2400000
  code-review:
    model: claude-opus-4-6
    maxTurns: 40
```

## Error Handling

| Tier | Action | When |
|------|--------|------|
| 1 | Retry with same model + error context | First failure |
| 2 | Retry again with full error history | Second failure |
| 3 | Escalate to Opus | Retries exhausted |
| 4 | Block story, continue to next | Opus fails |
| 5 | Pause epic | 2+ stories blocked |

**Course corrections** (planning artifacts are wrong) always halt immediately.

## State Files

- **sprint-status.yaml** — BMad project state (story statuses)
- **orchestrator-state.yaml** — Run tracking (attempts, errors, circuit breaker)

The orchestrator state enables crash recovery — restart `bmad-auto start` and it resumes from where it left off.

## Development

```bash
npm test          # Run unit tests
npm run dev       # Watch mode compilation
npm run build     # Build to dist/
```

## Architecture

```
CLI (src/index.ts)
  └─ Main Loop
       ├─ Sprint Status Parser (lib/) → reads/updates YAML
       ├─ Orchestrator State Manager (lib/) → crash recovery
       ├─ Worker Process (lib/) → spawns `claude -p` processes
       ├─ Prompt Builder (lib/) → reads BMad agents/workflows
       └─ Worker Config (lib/) → model routing per step

Mastra Layer (mastra/)
  ├─ Orchestrator Agent → AI decision making (future)
  ├─ Tools → sprint-status, state, spawn-worker, git-ops, notify
  └─ Workflow → epic lifecycle (future suspend/resume)
```
