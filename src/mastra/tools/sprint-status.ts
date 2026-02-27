/**
 * Mastra tools for reading and updating sprint-status.yaml
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import {
  readSprintStatusFile,
  determineNextAction,
  updateSprintStatusEntry,
  isValidStoryTransition,
  isValidEpicTransition,
} from '../../lib/sprint-status-parser.js';
import type { StoryStatus, EpicStatus } from '../../types.js';

export const readSprintStatus = createTool({
  id: 'read-sprint-status',
  description:
    'Read and parse sprint-status.yaml. Returns structured epic/story hierarchy and recommends the next action.',
  inputSchema: z.object({
    filePath: z.string().describe('Absolute path to sprint-status.yaml'),
  }),
  execute: async ({ filePath }) => {
    const status = await readSprintStatusFile(filePath);
    const nextAction = determineNextAction(status);

    return {
      epics: status.epics,
      headers: status.headers,
      nextAction,
      raw: status.raw,
    };
  },
});

export const updateSprintStatus = createTool({
  id: 'update-sprint-status',
  description:
    'Update a story or epic status in sprint-status.yaml. Validates the transition is legal before applying.',
  inputSchema: z.object({
    filePath: z.string().describe('Absolute path to sprint-status.yaml'),
    key: z.string().describe('The status key to update (e.g. "1-2-password-reset" or "epic-1")'),
    newStatus: z.string().describe('The new status value'),
    currentStatus: z.string().describe('The expected current status (for validation)'),
    isEpic: z.boolean().default(false).describe('Whether this is an epic status update'),
  }),
  execute: async ({ filePath, key, newStatus, currentStatus, isEpic }) => {
    // Validate transition
    if (isEpic) {
      if (!isValidEpicTransition(currentStatus as EpicStatus, newStatus as EpicStatus)) {
        return {
          success: false,
          error: `Invalid epic transition: ${currentStatus} → ${newStatus}`,
        };
      }
    } else {
      if (!isValidStoryTransition(currentStatus as StoryStatus, newStatus as StoryStatus)) {
        return {
          success: false,
          error: `Invalid story transition: ${currentStatus} → ${newStatus}`,
        };
      }
    }

    await updateSprintStatusEntry(filePath, key, newStatus);

    return {
      success: true,
      key,
      previousStatus: currentStatus,
      newStatus,
    };
  },
});
