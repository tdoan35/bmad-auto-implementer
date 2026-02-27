/**
 * Claude Code process spawning and result parsing
 * Builds `claude -p` commands via execa, parses <auto-implementer-result>.
 */
import { execa } from 'execa';
import type { WorkerResult, WorkflowStep, WorkerConfig } from '../types.js';
import { TOOL_PERMISSIONS } from '../types.js';
import type { PromptParts } from './prompt-builder.js';

export interface SpawnOptions {
  step: WorkflowStep;
  storyKey: string;
  prompt: PromptParts;
  workerConfig: WorkerConfig;
  projectRoot: string;
  modelOverride?: string;
}

export interface SpawnResult {
  workerResult: WorkerResult | null;
  rawOutput: string;
  exitCode: number;
  timedOut: boolean;
}

/**
 * Spawn a Claude Code worker process.
 */
export async function spawnWorker(options: SpawnOptions): Promise<SpawnResult> {
  const { step, storyKey, prompt, workerConfig, projectRoot, modelOverride } = options;

  const model = modelOverride ?? workerConfig.model;
  const maxTurns = workerConfig.maxTurns;
  const timeout = workerConfig.timeout ?? 1200000; // 20 min default
  const allowedTools = TOOL_PERMISSIONS[step].join(',');

  const args = [
    '-p', prompt.taskPrompt,
    '--append-system-prompt', prompt.systemPrompt,
    '--allowedTools', allowedTools,
    '--output-format', 'json',
    '--max-turns', String(maxTurns),
    '--model', model,
  ];

  try {
    const result = await execa('claude', args, {
      cwd: projectRoot,
      timeout,
      reject: false,
      env: {
        ...process.env,
        // Ensure Claude Code doesn't try to open interactive UI
        CLAUDE_CODE_NON_INTERACTIVE: '1',
      },
    });

    const rawOutput = result.stdout ?? '';
    const exitCode = result.exitCode ?? 1;
    const timedOut = result.timedOut ?? false;

    // Parse worker result from output
    const workerResult = parseWorkerResult(rawOutput, step, storyKey);

    return {
      workerResult,
      rawOutput,
      exitCode,
      timedOut,
    };
  } catch (err) {
    return {
      workerResult: null,
      rawOutput: (err as Error).message,
      exitCode: 1,
      timedOut: false,
    };
  }
}

/**
 * Parse <auto-implementer-result> from Claude Code JSON output.
 */
function parseWorkerResult(
  output: string,
  step: WorkflowStep,
  storyKey: string
): WorkerResult | null {
  // Claude Code --output-format json wraps output in a JSON structure
  // The actual agent output is in the result field
  let agentOutput = output;

  // Try to extract from JSON output format
  try {
    const jsonOutput = JSON.parse(output);
    if (jsonOutput.result) {
      agentOutput = jsonOutput.result;
    } else if (typeof jsonOutput === 'string') {
      agentOutput = jsonOutput;
    }
  } catch {
    // Not JSON, use raw output
  }

  // Extract <auto-implementer-result> block
  const resultMatch = agentOutput.match(
    /<auto-implementer-result>\s*([\s\S]*?)\s*<\/auto-implementer-result>/
  );

  if (!resultMatch) {
    // If no structured result, create a failure result
    return {
      success: false,
      storyKey,
      workflowStep: step,
      statusTransition: null,
      filesChanged: [],
      error: 'No <auto-implementer-result> found in worker output',
      courseCorrection: false,
      turnsUsed: 0,
    };
  }

  try {
    const parsed = JSON.parse(resultMatch[1]) as WorkerResult;
    // Ensure required fields
    return {
      success: parsed.success ?? false,
      storyKey: parsed.storyKey ?? storyKey,
      workflowStep: parsed.workflowStep ?? step,
      statusTransition: parsed.statusTransition ?? null,
      filesChanged: parsed.filesChanged ?? [],
      error: parsed.error ?? null,
      courseCorrection: parsed.courseCorrection ?? false,
      turnsUsed: parsed.turnsUsed ?? 0,
    };
  } catch {
    return {
      success: false,
      storyKey,
      workflowStep: step,
      statusTransition: null,
      filesChanged: [],
      error: `Failed to parse worker result JSON: ${resultMatch[1].substring(0, 200)}`,
      courseCorrection: false,
      turnsUsed: 0,
    };
  }
}
