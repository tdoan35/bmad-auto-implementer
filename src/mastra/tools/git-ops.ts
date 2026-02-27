/**
 * Mastra tool for git operations
 * Branch, commit, PR via git/gh CLI
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { execa } from 'execa';

async function git(args: string[], cwd: string): Promise<string> {
  const result = await execa('git', args, { cwd, reject: false });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout;
}

export const gitOps = createTool({
  id: 'git-ops',
  description:
    'Perform git operations: create-epic-branch, commit-story, create-pr, get-status.',
  inputSchema: z.object({
    operation: z
      .enum(['create-epic-branch', 'commit-story', 'create-pr', 'get-status'])
      .describe('The git operation to perform'),
    projectRoot: z.string().describe('Absolute path to the project root'),
    epicNum: z.number().optional().describe('Epic number (for branch naming)'),
    epicSlug: z.string().optional().describe('Epic slug (for branch naming)'),
    storyKey: z.string().optional().describe('Story key (for commit message)'),
    message: z.string().optional().describe('Commit or PR message'),
    prTitle: z.string().optional().describe('PR title'),
    prBody: z.string().optional().describe('PR body'),
    baseBranch: z.string().optional().describe('Base branch for PR (default: main)'),
  }),
  execute: async ({
    operation,
    projectRoot,
    epicNum,
    epicSlug,
    storyKey,
    message,
    prTitle,
    prBody,
    baseBranch,
  }) => {
    switch (operation) {
      case 'create-epic-branch': {
        if (!epicNum) throw new Error('epicNum required for create-epic-branch');
        const slug = epicSlug ?? `epic-${epicNum}`;
        const branchName = `epic-${epicNum}/${slug}`;

        // Check if branch already exists
        try {
          await git(['rev-parse', '--verify', branchName], projectRoot);
          // Branch exists, switch to it
          await git(['checkout', branchName], projectRoot);
          return { success: true, branch: branchName, created: false };
        } catch {
          // Branch doesn't exist, create it
          await git(['checkout', '-b', branchName], projectRoot);
          return { success: true, branch: branchName, created: true };
        }
      }

      case 'commit-story': {
        if (!storyKey) throw new Error('storyKey required for commit-story');
        const commitMsg = message ?? `feat: implement story ${storyKey}`;

        // Stage all changes
        await git(['add', '-A'], projectRoot);

        // Check if there are changes to commit
        try {
          await git(['diff', '--cached', '--quiet'], projectRoot);
          // No changes
          return { success: true, committed: false, reason: 'No changes to commit' };
        } catch {
          // There are changes, commit them
          await git(['commit', '-m', commitMsg], projectRoot);
          const hash = await git(['rev-parse', '--short', 'HEAD'], projectRoot);
          return { success: true, committed: true, hash: hash.trim() };
        }
      }

      case 'create-pr': {
        if (!prTitle) throw new Error('prTitle required for create-pr');
        const base = baseBranch ?? 'main';
        const body = prBody ?? '';

        // Push current branch
        const currentBranch = (await git(['branch', '--show-current'], projectRoot)).trim();
        await execa('git', ['push', '-u', 'origin', currentBranch], {
          cwd: projectRoot,
          reject: false,
        });

        // Create PR via gh CLI
        const prResult = await execa(
          'gh',
          ['pr', 'create', '--title', prTitle, '--body', body, '--base', base],
          { cwd: projectRoot, reject: false }
        );

        if (prResult.exitCode !== 0) {
          return {
            success: false,
            error: prResult.stderr,
          };
        }

        return {
          success: true,
          prUrl: prResult.stdout.trim(),
        };
      }

      case 'get-status': {
        const status = await git(['status', '--porcelain'], projectRoot);
        const branch = (await git(['branch', '--show-current'], projectRoot)).trim();
        const log = await git(['log', '--oneline', '-5'], projectRoot);

        return {
          success: true,
          branch,
          status: status || '(clean)',
          recentCommits: log.split('\n').filter(Boolean),
        };
      }

      default:
        return { success: false, error: `Unknown operation: ${operation}` };
    }
  },
});
