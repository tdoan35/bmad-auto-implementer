/**
 * Orchestrator state YAML manager
 * Manages orchestrator-state.yaml for crash recovery and run tracking.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { stringify as yamlStringify, parse as yamlParse } from 'yaml';
import type {
  OrchestratorState,
  OrchestratorRun,
  StoryAttempt,
  OrchestratorError,
  CircuitBreaker,
  WorkflowStep,
} from '../types.js';

// ─── Defaults ───

function createDefaultState(): OrchestratorState {
  return {
    run: {
      started: new Date().toISOString(),
      currentEpic: '',
      currentStory: '',
      currentStep: 'create-story',
    },
    stories: {},
    errors: [],
    circuitBreaker: {
      blockedStories: 0,
      totalRetries: 0,
    },
  };
}

// ─── Read ───

export async function readOrchestratorState(
  filePath: string
): Promise<OrchestratorState | null> {
  if (!existsSync(filePath)) {
    return null;
  }
  const content = await readFile(filePath, 'utf-8');
  return yamlParse(content) as OrchestratorState;
}

// ─── Create ───

export async function createOrchestratorState(
  filePath: string,
  epicKey: string
): Promise<OrchestratorState> {
  const state = createDefaultState();
  state.run.currentEpic = epicKey;
  await writeOrchestratorState(filePath, state);
  return state;
}

// ─── Write ───

export async function writeOrchestratorState(
  filePath: string,
  state: OrchestratorState
): Promise<void> {
  const content = yamlStringify(state, { lineWidth: 120 });
  await writeFile(filePath, content, 'utf-8');
}

// ─── Merge Update ───

export interface StateUpdate {
  run?: Partial<OrchestratorRun>;
  story?: { key: string; data: Partial<StoryAttempt> };
  error?: Omit<OrchestratorError, 'timestamp'>;
  circuitBreaker?: Partial<CircuitBreaker>;
}

export async function updateOrchestratorState(
  filePath: string,
  update: StateUpdate
): Promise<OrchestratorState> {
  let state = await readOrchestratorState(filePath);
  if (!state) {
    state = createDefaultState();
  }

  // Merge run updates
  if (update.run) {
    state.run = { ...state.run, ...update.run };
  }

  // Merge story updates
  if (update.story) {
    const existing = state.stories[update.story.key] ?? {
      attempts: 0,
      modelUsed: '',
    };
    state.stories[update.story.key] = { ...existing, ...update.story.data };
  }

  // Append error
  if (update.error) {
    state.errors.push({
      ...update.error,
      timestamp: new Date().toISOString(),
    });
  }

  // Merge circuit breaker
  if (update.circuitBreaker) {
    state.circuitBreaker = {
      ...state.circuitBreaker,
      ...update.circuitBreaker,
    };
  }

  await writeOrchestratorState(filePath, state);
  return state;
}

// ─── Query Helpers ───

export function getStoryAttempts(
  state: OrchestratorState,
  storyKey: string
): number {
  return state.stories[storyKey]?.attempts ?? 0;
}

export function shouldEscalate(
  state: OrchestratorState,
  storyKey: string,
  maxRetries: number = 2
): boolean {
  return getStoryAttempts(state, storyKey) >= maxRetries;
}

export function shouldBlock(
  state: OrchestratorState,
  storyKey: string,
  maxEscalation: number = 1
): boolean {
  const attempts = getStoryAttempts(state, storyKey);
  // Block after maxRetries (2) + maxEscalation (1) = 3 total attempts
  return attempts >= 2 + maxEscalation;
}

export function shouldPauseEpic(
  state: OrchestratorState,
  maxBlocked: number = 2
): boolean {
  return state.circuitBreaker.blockedStories >= maxBlocked;
}
