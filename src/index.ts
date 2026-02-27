#!/usr/bin/env node
/**
 * BMad Auto-Implementer CLI
 * Entry point for the auto-implementation orchestrator.
 */
import { Command } from 'commander';
import { resolve, join } from 'node:path';
import { existsSync } from 'node:fs';
import chalk from 'chalk';
import { loadBmadConfig, validateBmadProject } from './lib/bmad-config.js';
import { readSprintStatusFile, determineNextAction } from './lib/sprint-status-parser.js';
import {
  readOrchestratorState,
  createOrchestratorState,
  updateOrchestratorState,
} from './lib/orchestrator-state-manager.js';
import { loadWorkerConfig, getStepConfig } from './lib/worker-config.js';
import { buildWorkerPrompt } from './lib/prompt-builder.js';
import { spawnWorker } from './lib/worker-process.js';
import type {
  WorkflowStep,
  OrchestratorState,
  SprintStatus,
  BmadConfig,
} from './types.js';

const program = new Command();

program
  .name('bmad-auto')
  .description('AI-powered orchestrator for BMad Method Phase 4 implementation')
  .version('0.1.0');

// ─── Start Command ───

program
  .command('start')
  .description('Start auto-implementation for an epic')
  .option('-p, --project <path>', 'Path to the BMad project', '.')
  .option('-e, --epic <number>', 'Epic number to process (auto-detect if omitted)')
  .action(async (opts) => {
    const projectRoot = resolve(opts.project);
    const epicNum = opts.epic ? parseInt(opts.epic, 10) : undefined;

    console.log(chalk.blue('BMad Auto-Implementer v0.1.0'));
    console.log(chalk.dim(`Project: ${projectRoot}`));
    console.log();

    // ─── Validate Prerequisites ───

    // Check claude CLI
    try {
      const { execa } = await import('execa');
      await execa('claude', ['--version'], { reject: true });
    } catch {
      console.error(chalk.red('Error: claude CLI not found. Install Claude Code first.'));
      process.exit(1);
    }

    // Check BMad installation
    if (!existsSync(join(projectRoot, '_bmad/bmm/config.yaml'))) {
      console.error(chalk.red('Error: BMad not installed in this project.'));
      console.error(chalk.dim('Run: npx bmad-method install --modules bmm'));
      process.exit(1);
    }

    // Load config
    let config: BmadConfig;
    try {
      config = await loadBmadConfig(projectRoot);
    } catch (err) {
      console.error(chalk.red(`Error loading BMad config: ${(err as Error).message}`));
      process.exit(1);
    }

    // Validate project
    const errors = await validateBmadProject(config);
    if (errors.length > 0) {
      console.error(chalk.red('Project validation failed:'));
      for (const e of errors) {
        console.error(chalk.red(`  - ${e}`));
      }
      process.exit(1);
    }

    // ─── Read Sprint Status ───

    const sprintStatusPath = join(config.implementationArtifacts, 'sprint-status.yaml');
    let sprintStatus: SprintStatus;
    try {
      sprintStatus = await readSprintStatusFile(sprintStatusPath);
    } catch (err) {
      console.error(chalk.red(`Error reading sprint status: ${(err as Error).message}`));
      process.exit(1);
    }

    // Determine target epic
    let targetEpic = epicNum;
    if (!targetEpic) {
      // Find first non-done epic
      const activeEpic = sprintStatus.epics.find((e) => e.status !== 'done');
      if (!activeEpic) {
        console.log(chalk.green('All epics are complete!'));
        process.exit(0);
      }
      targetEpic = activeEpic.num;
    }

    const epic = sprintStatus.epics.find((e) => e.num === targetEpic);
    if (!epic) {
      console.error(chalk.red(`Epic ${targetEpic} not found in sprint status`));
      process.exit(1);
    }

    console.log(chalk.blue(`Target: Epic ${targetEpic} (${epic.status})`));
    console.log(
      chalk.dim(
        `Stories: ${epic.stories.length} total, ${epic.stories.filter((s) => s.status === 'done').length} done`
      )
    );
    console.log();

    // ─── Initialize Orchestrator State ───

    const orchStatePath = join(projectRoot, 'orchestrator-state.yaml');
    let orchState: OrchestratorState | null = await readOrchestratorState(orchStatePath);

    if (orchState && orchState.run.currentEpic === `epic-${targetEpic}`) {
      console.log(chalk.yellow('Resuming from previous run...'));
      console.log(chalk.dim(`  Step: ${orchState.run.currentStep}`));
      console.log(chalk.dim(`  Story: ${orchState.run.currentStory}`));
    } else {
      orchState = await createOrchestratorState(orchStatePath, `epic-${targetEpic}`);
      console.log(chalk.blue('Initialized new orchestrator state'));
    }

    // ─── Create Epic Branch ───

    try {
      const { execa } = await import('execa');
      const branchName = `epic-${targetEpic}/${epic.stories[0]?.slug ?? `epic-${targetEpic}`}`;

      // Check if branch exists
      try {
        await execa('git', ['rev-parse', '--verify', branchName], { cwd: projectRoot });
        await execa('git', ['checkout', branchName], { cwd: projectRoot });
        console.log(chalk.dim(`Switched to existing branch: ${branchName}`));
      } catch {
        await execa('git', ['checkout', '-b', branchName], { cwd: projectRoot });
        console.log(chalk.blue(`Created branch: ${branchName}`));
      }
    } catch (err) {
      console.error(chalk.red(`Git error: ${(err as Error).message}`));
      process.exit(1);
    }

    // ─── Load Worker Config ───

    const workerConfigMap = await loadWorkerConfig(projectRoot);

    // ─── Main Loop ───

    console.log();
    console.log(chalk.blue('Starting story processing loop...'));
    console.log();

    let storiesProcessed = 0;
    let storiesBlocked = 0;
    const errorLog: string[] = [];

    while (true) {
      // Re-read sprint status
      sprintStatus = await readSprintStatusFile(sprintStatusPath);
      const nextAction = determineNextAction(sprintStatus);

      // Filter to current epic
      if (nextAction.epicNum !== targetEpic && nextAction.type !== 'all-done') {
        // Current epic is done
        break;
      }

      if (nextAction.type === 'all-done' || nextAction.type === 'epic-complete') {
        break;
      }

      const step = nextAction.type as WorkflowStep;
      const storyKey = nextAction.storyKey ?? `epic-${targetEpic}`;

      console.log(chalk.blue(`▶ ${step}: ${storyKey}`));
      console.log(chalk.dim(`  Reason: ${nextAction.reason}`));

      // Update orchestrator state
      await updateOrchestratorState(orchStatePath, {
        run: { currentStory: storyKey, currentStep: step },
      });

      // Get step config
      const stepConfig = getStepConfig(workerConfigMap, step);

      // Check retry/escalation status
      orchState = (await readOrchestratorState(orchStatePath))!;
      const attempts = orchState.stories[storyKey]?.attempts ?? 0;

      let modelOverride: string | undefined;
      let additionalContext: string | undefined;

      if (attempts >= 2) {
        // Escalate to Opus
        modelOverride = 'claude-opus-4-6';
        console.log(chalk.yellow(`  Escalating to Opus (attempt ${attempts + 1})`));
      }

      if (attempts > 0) {
        // Include error context for retries
        const storyErrors = orchState.errors.filter((e) => e.storyKey === storyKey);
        if (storyErrors.length > 0) {
          additionalContext = `Previous attempt(s) failed:\n${storyErrors.map((e) => `- [${e.step}] ${e.error}`).join('\n')}`;
        }
      }

      // Build prompt and spawn worker
      const prompt = await buildWorkerPrompt(step, storyKey, config, additionalContext);
      const startTime = Date.now();

      console.log(chalk.dim(`  Model: ${modelOverride ?? stepConfig.model}`));
      console.log(chalk.dim(`  Max turns: ${stepConfig.maxTurns}`));

      const result = await spawnWorker({
        step,
        storyKey,
        prompt,
        workerConfig: stepConfig,
        projectRoot,
        modelOverride,
      });

      const durationSec = Math.round((Date.now() - startTime) / 1000);

      // Record attempt
      await updateOrchestratorState(orchStatePath, {
        story: {
          key: storyKey,
          data: {
            attempts: attempts + 1,
            modelUsed: modelOverride ?? stepConfig.model,
            durationSeconds: durationSec,
          },
        },
      });

      if (result.workerResult?.courseCorrection) {
        // Course correction — HALT
        console.log(chalk.magenta(`  ⚠ COURSE CORRECTION detected. Halting.`));
        await updateOrchestratorState(orchStatePath, {
          error: {
            storyKey,
            step,
            error: 'Course correction required — planning artifacts need revision',
            model: modelOverride ?? stepConfig.model,
          },
        });
        errorLog.push(`${storyKey}: Course correction required`);
        break;
      }

      if (result.workerResult?.success) {
        console.log(chalk.green(`  ✓ ${step} completed (${durationSec}s, ${result.workerResult.turnsUsed} turns)`));

        // Commit after code review passes (story is done)
        if (step === 'code-review') {
          try {
            const { execa } = await import('execa');
            await execa('git', ['add', '-A'], { cwd: projectRoot });
            try {
              await execa('git', ['diff', '--cached', '--quiet'], { cwd: projectRoot });
            } catch {
              await execa(
                'git',
                ['commit', '-m', `feat: implement story ${storyKey}`],
                { cwd: projectRoot }
              );
              console.log(chalk.green(`  ✓ Committed story ${storyKey}`));
            }
          } catch (err) {
            console.error(chalk.yellow(`  Warning: Git commit failed: ${(err as Error).message}`));
          }
          storiesProcessed++;
        }
      } else {
        // Failure
        const errorMsg = result.workerResult?.error ?? 'Unknown error';
        console.log(chalk.red(`  ✗ ${step} failed: ${errorMsg}`));

        await updateOrchestratorState(orchStatePath, {
          error: {
            storyKey,
            step,
            error: errorMsg,
            model: modelOverride ?? stepConfig.model,
          },
        });

        if (result.timedOut) {
          console.log(chalk.red(`  ✗ Worker timed out`));
        }

        const newAttempts = attempts + 1;

        if (newAttempts >= 3) {
          // Blocked after retries + escalation
          console.log(chalk.red(`  ✗ Story blocked after ${newAttempts} attempts`));
          storiesBlocked++;
          errorLog.push(`${storyKey}: Blocked after ${newAttempts} attempts — ${errorMsg}`);

          await updateOrchestratorState(orchStatePath, {
            circuitBreaker: {
              blockedStories: storiesBlocked,
              totalRetries: orchState.circuitBreaker.totalRetries + 1,
            },
          });

          if (storiesBlocked >= 2) {
            console.log(chalk.magenta(`  ⚠ Circuit breaker: ${storiesBlocked} stories blocked. Pausing epic.`));
            break;
          }

          // Continue to next story
          console.log(chalk.yellow(`  → Skipping to next story`));
          continue;
        }

        // Will retry on next iteration (nextAction will pick up the same story)
        console.log(chalk.yellow(`  → Will retry (attempt ${newAttempts + 1})`));
      }
    }

    // ─── Epic Complete ───

    console.log();
    console.log(chalk.blue('═══════════════════════════════════════'));
    console.log(chalk.blue('Epic Processing Complete'));
    console.log(chalk.blue('═══════════════════════════════════════'));
    console.log(`  Stories processed: ${chalk.green(String(storiesProcessed))}`);
    console.log(`  Stories blocked:   ${chalk.red(String(storiesBlocked))}`);
    if (errorLog.length > 0) {
      console.log(`  Errors:`);
      for (const e of errorLog) {
        console.log(chalk.dim(`    - ${e}`));
      }
    }

    // Create PR if any stories were processed
    if (storiesProcessed > 0 && storiesBlocked === 0) {
      try {
        const { execa } = await import('execa');
        const branch = (
          await execa('git', ['branch', '--show-current'], { cwd: projectRoot })
        ).stdout.trim();

        await execa('git', ['push', '-u', 'origin', branch], {
          cwd: projectRoot,
          reject: false,
        });

        const prResult = await execa(
          'gh',
          [
            'pr',
            'create',
            '--title',
            `Epic ${targetEpic}: Implementation`,
            '--body',
            `## Auto-Implementation Results\n\n- Stories processed: ${storiesProcessed}\n- Stories blocked: ${storiesBlocked}\n\nGenerated by BMad Auto-Implementer`,
            '--base',
            'main',
          ],
          { cwd: projectRoot, reject: false }
        );

        if (prResult.exitCode === 0) {
          console.log();
          console.log(chalk.green(`PR created: ${prResult.stdout.trim()}`));
        }
      } catch (err) {
        console.log(chalk.yellow(`Could not create PR: ${(err as Error).message}`));
      }
    }

    console.log();
  });

// ─── Status Command ───

program
  .command('status')
  .description('Show current orchestrator status')
  .option('-p, --project <path>', 'Path to the BMad project', '.')
  .action(async (opts) => {
    const projectRoot = resolve(opts.project);

    // Read orchestrator state
    const orchStatePath = join(projectRoot, 'orchestrator-state.yaml');
    const orchState = await readOrchestratorState(orchStatePath);

    if (!orchState) {
      console.log(chalk.dim('No orchestrator state found. Run `bmad-auto start` first.'));
      return;
    }

    console.log(chalk.blue('BMad Auto-Implementer Status'));
    console.log();
    console.log(`  Epic:    ${orchState.run.currentEpic}`);
    console.log(`  Story:   ${orchState.run.currentStory}`);
    console.log(`  Step:    ${orchState.run.currentStep}`);
    console.log(`  Started: ${orchState.run.started}`);
    console.log();

    // Story summary
    const storyKeys = Object.keys(orchState.stories);
    if (storyKeys.length > 0) {
      console.log(chalk.blue('Stories:'));
      for (const [key, data] of Object.entries(orchState.stories)) {
        const status = data.attempts > 0 ? `${data.attempts} attempts` : 'pending';
        console.log(`  ${key}: ${status} (${data.modelUsed})`);
      }
    }

    // Circuit breaker
    console.log();
    console.log(chalk.blue('Circuit Breaker:'));
    console.log(`  Blocked stories: ${orchState.circuitBreaker.blockedStories}`);
    console.log(`  Total retries:   ${orchState.circuitBreaker.totalRetries}`);

    // Errors
    if (orchState.errors.length > 0) {
      console.log();
      console.log(chalk.red('Recent Errors:'));
      for (const err of orchState.errors.slice(-5)) {
        console.log(chalk.dim(`  [${err.timestamp}] ${err.storyKey}/${err.step}: ${err.error}`));
      }
    }

    // Sprint status summary
    try {
      const config = await loadBmadConfig(projectRoot);
      const sprintStatusPath = join(config.implementationArtifacts, 'sprint-status.yaml');
      const sprintStatus = await readSprintStatusFile(sprintStatusPath);

      console.log();
      console.log(chalk.blue('Sprint Status:'));
      for (const epic of sprintStatus.epics) {
        console.log(`  Epic ${epic.num}: ${epic.status}`);
        for (const story of epic.stories) {
          const icon = story.status === 'done' ? '✓' : story.status === 'review' ? '◎' : '○';
          console.log(`    ${icon} ${story.key}: ${story.status}`);
        }
      }
    } catch {
      // Sprint status not available
    }
  });

program.parse();
