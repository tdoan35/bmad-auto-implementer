/**
 * Worker routing configuration
 * Loads model + settings per workflow step from worker-config.yaml or defaults.
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { WorkerConfig, WorkerConfigMap, WorkflowStep } from '../types.js';

// ─── Defaults ───

const DEFAULT_CONFIG: WorkerConfigMap = {
  workers: {
    'create-story': {
      model: 'claude-sonnet-4-6',
      maxTurns: 20,
    },
    'dev-story': {
      model: 'glm-4.7',
      maxTurns: 50,
      timeout: 1800000, // 30 min
    },
    'code-review': {
      model: 'claude-sonnet-4-6',
      maxTurns: 30,
    },
    'retrospective': {
      model: 'claude-sonnet-4-6',
      maxTurns: 20,
    },
    'escalation': {
      model: 'claude-opus-4-6',
      maxTurns: 75,
    },
  },
};

/**
 * Load worker configuration from project root or use defaults.
 */
export async function loadWorkerConfig(
  projectRoot: string
): Promise<WorkerConfigMap> {
  const configPath = join(projectRoot, 'worker-config.yaml');

  if (!existsSync(configPath)) {
    return DEFAULT_CONFIG;
  }

  try {
    const content = await readFile(configPath, 'utf-8');
    const parsed = parseYaml(content) as Partial<WorkerConfigMap>;

    // Merge with defaults — user config overrides per-step
    const merged: WorkerConfigMap = { workers: { ...DEFAULT_CONFIG.workers } };
    if (parsed.workers) {
      for (const [step, config] of Object.entries(parsed.workers)) {
        merged.workers[step as WorkflowStep] = {
          ...DEFAULT_CONFIG.workers[step as WorkflowStep],
          ...config,
        };
      }
    }

    return merged;
  } catch {
    return DEFAULT_CONFIG;
  }
}

/**
 * Get config for a specific workflow step.
 */
export function getStepConfig(
  config: WorkerConfigMap,
  step: WorkflowStep
): WorkerConfig {
  return config.workers[step] ?? DEFAULT_CONFIG.workers[step];
}
