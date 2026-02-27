/**
 * Mastra tools for reading and updating orchestrator-state.yaml
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import {
  readOrchestratorState as readState,
  createOrchestratorState,
  updateOrchestratorState as updateState,
  getStoryAttempts,
  shouldEscalate,
  shouldBlock,
  shouldPauseEpic,
} from '../../lib/orchestrator-state-manager.js';

export const readOrchestratorStateTool = createTool({
  id: 'read-orchestrator-state',
  description:
    'Read the orchestrator state file. Returns current run info, story attempts, errors, and circuit breaker status.',
  inputSchema: z.object({
    filePath: z.string().describe('Absolute path to orchestrator-state.yaml'),
  }),
  execute: async ({ filePath }) => {
    const state = await readState(filePath);
    if (!state) {
      return { exists: false, state: null };
    }

    return {
      exists: true,
      state,
      helpers: {
        currentEpic: state.run.currentEpic,
        currentStory: state.run.currentStory,
        currentStep: state.run.currentStep,
        blockedStories: state.circuitBreaker.blockedStories,
        totalRetries: state.circuitBreaker.totalRetries,
      },
    };
  },
});

export const updateOrchestratorStateTool = createTool({
  id: 'update-orchestrator-state',
  description:
    'Update the orchestrator state file. Supports merging run, story, error, and circuit breaker updates.',
  inputSchema: z.object({
    filePath: z.string().describe('Absolute path to orchestrator-state.yaml'),
    epicKey: z
      .string()
      .optional()
      .describe('Epic key for creating new state (only if state does not exist)'),
    run: z
      .object({
        currentEpic: z.string().optional(),
        currentStory: z.string().optional(),
        currentStep: z
          .enum(['create-story', 'dev-story', 'code-review', 'retrospective', 'escalation'])
          .optional(),
      })
      .optional()
      .describe('Partial run state to merge'),
    story: z
      .object({
        key: z.string(),
        data: z.object({
          attempts: z.number().optional(),
          modelUsed: z.string().optional(),
          durationSeconds: z.number().optional(),
          sessionId: z.string().optional(),
          retryReason: z.string().optional(),
        }),
      })
      .optional()
      .describe('Story attempt data to merge'),
    error: z
      .object({
        storyKey: z.string(),
        step: z.enum(['create-story', 'dev-story', 'code-review', 'retrospective', 'escalation']),
        error: z.string(),
        model: z.string(),
      })
      .optional()
      .describe('Error to append'),
    circuitBreaker: z
      .object({
        blockedStories: z.number().optional(),
        totalRetries: z.number().optional(),
      })
      .optional()
      .describe('Circuit breaker update'),
  }),
  execute: async ({ filePath, epicKey, run, story, error, circuitBreaker }) => {
    // Check if state exists; create if epicKey provided
    const existing = await readState(filePath);
    if (!existing && epicKey) {
      await createOrchestratorState(filePath, epicKey);
    }

    const updated = await updateState(filePath, {
      run,
      story,
      error,
      circuitBreaker,
    });

    return {
      success: true,
      state: updated,
    };
  },
});

export const checkCircuitBreaker = createTool({
  id: 'check-circuit-breaker',
  description:
    'Check circuit breaker conditions for a story. Returns whether to escalate, block, or pause.',
  inputSchema: z.object({
    filePath: z.string().describe('Absolute path to orchestrator-state.yaml'),
    storyKey: z.string().describe('Story key to check'),
  }),
  execute: async ({ filePath, storyKey }) => {
    const state = await readState(filePath);
    if (!state) {
      return {
        attempts: 0,
        shouldEscalate: false,
        shouldBlock: false,
        shouldPauseEpic: false,
      };
    }

    return {
      attempts: getStoryAttempts(state, storyKey),
      shouldEscalate: shouldEscalate(state, storyKey),
      shouldBlock: shouldBlock(state, storyKey),
      shouldPauseEpic: shouldPauseEpic(state),
    };
  },
});
