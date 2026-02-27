/**
 * Mastra tool for console notifications
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import chalk from 'chalk';

type NotifyLevel = 'info' | 'warning' | 'error' | 'gate' | 'success';

const LEVEL_FORMATS: Record<NotifyLevel, (msg: string) => string> = {
  info: (msg) => chalk.blue(`[INFO] ${msg}`),
  warning: (msg) => chalk.yellow(`[WARN] ${msg}`),
  error: (msg) => chalk.red(`[ERROR] ${msg}`),
  gate: (msg) => chalk.magenta(`[GATE] ${msg}`),
  success: (msg) => chalk.green(`[OK] ${msg}`),
};

export const notify = createTool({
  id: 'notify',
  description: 'Send a formatted notification to the console.',
  inputSchema: z.object({
    level: z.enum(['info', 'warning', 'error', 'gate', 'success']).default('info'),
    message: z.string().describe('The notification message'),
    details: z.string().optional().describe('Additional details'),
  }),
  execute: async ({ level, message, details }) => {
    const formatter = LEVEL_FORMATS[level as NotifyLevel];
    console.log(formatter(message));
    if (details) {
      console.log(chalk.dim(`  ${details}`));
    }
    return { notified: true, level, message };
  },
});
