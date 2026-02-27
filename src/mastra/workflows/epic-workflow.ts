/**
 * Epic processing workflow
 * Orchestrates the full lifecycle of processing an epic:
 * 1. Initialize — load config, create branch, init state
 * 2. Process stories — invoke orchestrator agent for serial story loop
 * 3. Create PR — git ops for epic PR
 * 4. Notify complete — print summary
 */
import { createWorkflow, createStep } from '@mastra/core/workflows';
import { z } from 'zod';

// ─── Shared Schemas ───

const epicInputSchema = z.object({
  projectRoot: z.string().describe('Absolute path to the project root'),
  epicNum: z.number().optional().describe('Epic number to process (auto-detect if omitted)'),
});

const epicContextSchema = z.object({
  projectRoot: z.string(),
  epicNum: z.number(),
  storiesProcessed: z.number(),
  storiesBlocked: z.number(),
  errors: z.array(z.string()),
});

const epicOutputSchema = z.object({
  success: z.boolean(),
  epicNum: z.number(),
  storiesProcessed: z.number(),
  storiesBlocked: z.number(),
  prUrl: z.string().nullable(),
  errors: z.array(z.string()),
});

// ─── Steps ───

const initializeStep = createStep({
  id: 'initialize',
  description: 'Load BMad config, find target epic, create branch, initialize orchestrator state',
  inputSchema: epicInputSchema,
  outputSchema: epicContextSchema,
  execute: async ({ inputData }) => {
    return {
      projectRoot: inputData.projectRoot,
      epicNum: inputData.epicNum ?? 1,
      storiesProcessed: 0,
      storiesBlocked: 0,
      errors: [],
    };
  },
});

const processStoriesStep = createStep({
  id: 'process-stories',
  description: 'Invoke orchestrator agent for serial story processing loop',
  inputSchema: epicContextSchema,
  outputSchema: epicContextSchema,
  execute: async ({ inputData }) => {
    // The actual story processing is driven by the CLI's main loop,
    // which directly uses the orchestrator agent's tools.
    // This workflow step is a structural placeholder for future Mastra suspend/resume.
    return inputData;
  },
});

const createPrStep = createStep({
  id: 'create-pr',
  description: 'Create epic PR via git operations',
  inputSchema: epicContextSchema,
  outputSchema: epicOutputSchema,
  execute: async ({ inputData }) => {
    return {
      success: inputData.storiesBlocked === 0,
      epicNum: inputData.epicNum,
      storiesProcessed: inputData.storiesProcessed,
      storiesBlocked: inputData.storiesBlocked,
      prUrl: null,
      errors: inputData.errors,
    };
  },
});

// ─── Workflow ───

export const epicWorkflow = createWorkflow({
  id: 'epic-workflow',
  description: 'Process a single epic through the BMad implementation lifecycle',
  inputSchema: epicInputSchema,
  outputSchema: epicOutputSchema,
  steps: [initializeStep, processStoriesStep, createPrStep],
})
  .then(initializeStep)
  .then(processStoriesStep)
  .then(createPrStep)
  .commit();
