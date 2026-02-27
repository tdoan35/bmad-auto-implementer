/**
 * Prompt builder for worker agents
 * Reads compiled BMad agent .md files and workflow instructions,
 * resolves variables, builds system prompt with auto-mode preamble.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import type { BmadConfig, WorkflowStep } from '../types.js';

// ─── Agent file mapping ───

const AGENT_FILES: Record<string, string> = {
  'create-story': 'sm.md',          // Scrum Master
  'dev-story': 'dev.md',            // Developer
  'code-review': 'dev.md',          // Developer (fresh context)
  'retrospective': 'sm.md',         // Scrum Master
  'escalation': 'dev.md',           // Developer (Opus)
};

// ─── Workflow paths ───

const WORKFLOW_DIRS: Record<string, string> = {
  'create-story': 'workflows/4-implementation/create-story',
  'dev-story': 'workflows/4-implementation/dev-story',
  'code-review': 'workflows/4-implementation/code-review',
  'retrospective': 'workflows/4-implementation/retrospective',
  'escalation': 'workflows/4-implementation/dev-story',
};

// ─── Auto-mode preamble ───

const AUTO_MODE_PREAMBLE = `
<auto-implementer-mode>
You are operating in AUTOMATED mode as part of the BMad Auto-Implementer system.

CRITICAL RULES:
1. Do NOT ask questions. Pick reasonable defaults for any ambiguity.
2. Do NOT wait for user input at any point.
3. Complete the entire workflow without stopping.
4. If you encounter an error, attempt to resolve it. If you cannot, report it in your result.
5. If you detect a COURSE CORRECTION need (the planning artifacts are fundamentally wrong),
   set courseCorrection=true in your result — do NOT attempt to fix planning-level issues.

After completing your work, output your result in the following format:

<auto-implementer-result>
{
  "success": true|false,
  "storyKey": "the-story-key",
  "workflowStep": "the-workflow-step",
  "statusTransition": { "from": "previous-status", "to": "new-status" } | null,
  "filesChanged": ["list", "of", "files"],
  "error": "error message if failed" | null,
  "courseCorrection": false,
  "turnsUsed": number
}
</auto-implementer-result>
</auto-implementer-mode>
`;

export interface PromptParts {
  /** The task-specific prompt (goes into -p) */
  taskPrompt: string;
  /** The system prompt (goes into --append-system-prompt) */
  systemPrompt: string;
}

/**
 * Build prompts for a worker agent.
 */
export async function buildWorkerPrompt(
  step: WorkflowStep,
  storyKey: string,
  config: BmadConfig,
  additionalContext?: string
): Promise<PromptParts> {
  // 1. Load compiled agent file
  const agentFileName = AGENT_FILES[step] ?? 'dev.md';
  const agentPath = join(config.bmadDir, 'bmm/agents', agentFileName);
  let agentContent = '';
  if (existsSync(agentPath)) {
    agentContent = await readFile(agentPath, 'utf-8');
  }

  // 2. Load workflow instructions
  const workflowDir = WORKFLOW_DIRS[step];
  let instructionsContent = '';
  if (workflowDir) {
    const instrDir = join(config.bmadDir, 'bmm', workflowDir);
    // Try .xml first, then .md
    for (const ext of ['instructions.xml', 'instructions.md']) {
      const instrPath = join(instrDir, ext);
      if (existsSync(instrPath)) {
        instructionsContent = await readFile(instrPath, 'utf-8');
        break;
      }
    }
  }

  // 3. Resolve variables in instructions
  instructionsContent = resolveVariables(instructionsContent, config, storyKey);

  // 4. Build system prompt
  const systemPrompt = [
    agentContent,
    AUTO_MODE_PREAMBLE,
    instructionsContent ? `\n<workflow-instructions>\n${instructionsContent}\n</workflow-instructions>` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  // 5. Build task prompt
  const taskPrompt = buildTaskPrompt(step, storyKey, config, additionalContext);

  return { taskPrompt, systemPrompt };
}

/**
 * Build the task-specific prompt for -p flag.
 */
function buildTaskPrompt(
  step: WorkflowStep,
  storyKey: string,
  config: BmadConfig,
  additionalContext?: string
): string {
  const storyFile = join(config.implementationArtifacts, `${storyKey}.md`);
  const sprintStatus = join(config.implementationArtifacts, 'sprint-status.yaml');

  const parts: string[] = [];

  switch (step) {
    case 'create-story':
      parts.push(`Execute the create-story workflow for story "${storyKey}".`);
      parts.push(`Sprint status file: ${sprintStatus}`);
      parts.push(`Output story file to: ${storyFile}`);
      parts.push(`Planning artifacts: ${config.planningArtifacts}`);
      break;

    case 'dev-story':
      parts.push(`Execute the dev-story workflow for story "${storyKey}".`);
      parts.push(`Story file: ${storyFile}`);
      parts.push(`Sprint status: ${sprintStatus}`);
      break;

    case 'code-review':
      parts.push(`Execute code review for story "${storyKey}".`);
      parts.push(`Story file: ${storyFile}`);
      parts.push(`Sprint status: ${sprintStatus}`);
      parts.push(`Architecture: ${config.planningArtifacts}`);
      break;

    case 'retrospective':
      const epicNum = storyKey.match(/^epic-(\d+)/)?.[1] ?? '1';
      parts.push(`Execute retrospective for epic ${epicNum}.`);
      parts.push(`Sprint status: ${sprintStatus}`);
      parts.push(`Implementation artifacts: ${config.implementationArtifacts}`);
      break;

    case 'escalation':
      parts.push(`ESCALATION: Previous attempts to implement story "${storyKey}" have failed.`);
      parts.push(`Story file: ${storyFile}`);
      parts.push(`Sprint status: ${sprintStatus}`);
      parts.push(`You are the escalation model. Carefully analyze the story and previous errors, then implement.`);
      break;
  }

  if (additionalContext) {
    parts.push(`\nAdditional context:\n${additionalContext}`);
  }

  return parts.join('\n');
}

/**
 * Resolve template variables in workflow instructions.
 */
function resolveVariables(
  content: string,
  config: BmadConfig,
  storyKey: string
): string {
  const epicNum = storyKey.match(/^(\d+)-/)?.[1] ?? '1';
  const storyNum = storyKey.match(/^\d+-(\d+)-/)?.[1] ?? '1';

  return content
    .replace(/\{project-root\}/g, config.projectRoot)
    .replace(/\{planning_artifacts\}/g, config.planningArtifacts)
    .replace(/\{implementation_artifacts\}/g, config.implementationArtifacts)
    .replace(/\{user_name\}/g, config.userName)
    .replace(/\{communication_language\}/g, config.communicationLanguage)
    .replace(/\{document_output_language\}/g, config.documentOutputLanguage)
    .replace(/\{\{epic_num\}\}/g, epicNum)
    .replace(/\{\{story_num\}\}/g, storyNum)
    .replace(/\{\{story_key\}\}/g, storyKey);
}
