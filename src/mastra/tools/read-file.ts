/**
 * Mastra tool for reading project files
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';

export const readProjectFile = createTool({
  id: 'read-project-file',
  description: 'Read a file from the project. Path can be absolute or relative to projectRoot.',
  inputSchema: z.object({
    filePath: z.string().describe('Path to the file (absolute or relative to projectRoot)'),
    projectRoot: z.string().optional().describe('Project root directory for relative paths'),
  }),
  execute: async ({ filePath, projectRoot }) => {
    const absPath = filePath.startsWith('/')
      ? filePath
      : join(projectRoot ?? process.cwd(), filePath);

    try {
      const content = await readFile(absPath, 'utf-8');
      return {
        success: true,
        path: absPath,
        content,
        lines: content.split('\n').length,
      };
    } catch (err) {
      return {
        success: false,
        path: absPath,
        error: (err as Error).message,
        content: null,
        lines: 0,
      };
    }
  },
});
