/**
 * Mastra tool for spawning Claude Code worker processes
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { spawnWorker } from '../../lib/worker-process.js';
import { buildWorkerPrompt } from '../../lib/prompt-builder.js';
import { loadWorkerConfig, getStepConfig } from '../../lib/worker-config.js';
import { loadBmadConfig } from '../../lib/bmad-config.js';
import type { WorkflowStep } from '../../types.js';

export const spawnWorkerTool = createTool({
  id: 'spawn-worker',
  description:
    'Spawn a Claude Code worker process for a BMad workflow step. Builds the prompt from BMad artifacts, spawns the process, and returns the structured result.',
  inputSchema: z.object({
    workflow: z
      .enum(['create-story', 'dev-story', 'code-review', 'retrospective', 'escalation'])
      .describe('The workflow step to execute'),
    storyKey: z.string().describe('Story key (e.g. "1-2-user-authentication")'),
    projectRoot: z.string().describe('Absolute path to the project root'),
    modelOverride: z
      .string()
      .optional()
      .describe('Override the default model for this step'),
    additionalContext: z
      .string()
      .optional()
      .describe('Additional context to include in the task prompt (e.g. error history)'),
  }),
  execute: async ({ workflow, storyKey, projectRoot, modelOverride, additionalContext }) => {
    const step = workflow as WorkflowStep;

    // Load configs
    const bmadConfig = await loadBmadConfig(projectRoot);
    const workerConfigMap = await loadWorkerConfig(projectRoot);
    const stepConfig = getStepConfig(workerConfigMap, step);

    // Build prompt
    const prompt = await buildWorkerPrompt(step, storyKey, bmadConfig, additionalContext);

    // Spawn worker
    const startTime = Date.now();
    const result = await spawnWorker({
      step,
      storyKey,
      prompt,
      workerConfig: stepConfig,
      projectRoot,
      modelOverride,
    });
    const durationSeconds = Math.round((Date.now() - startTime) / 1000);

    return {
      ...result,
      model: modelOverride ?? stepConfig.model,
      durationSeconds,
    };
  },
});
