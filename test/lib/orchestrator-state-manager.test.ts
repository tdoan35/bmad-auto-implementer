import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  readOrchestratorState,
  createOrchestratorState,
  updateOrchestratorState,
  getStoryAttempts,
  shouldEscalate,
  shouldBlock,
  shouldPauseEpic,
} from '../../src/lib/orchestrator-state-manager.js';

const FIXTURE_PATH = join(import.meta.dirname, '../fixtures/orchestrator-state.yaml');
const TEMP_PATH = join(import.meta.dirname, '../fixtures/orch-state-temp.yaml');

describe('readOrchestratorState', () => {
  it('reads existing state file', async () => {
    const state = await readOrchestratorState(FIXTURE_PATH);
    expect(state).not.toBeNull();
    expect(state!.run.currentEpic).toBe('epic-1');
    expect(state!.run.currentStory).toBe('1-2-password-reset');
    expect(state!.stories['1-1-user-registration'].attempts).toBe(1);
    expect(state!.circuitBreaker.blockedStories).toBe(0);
  });

  it('returns null for missing file', async () => {
    const state = await readOrchestratorState('/nonexistent/path.yaml');
    expect(state).toBeNull();
  });
});

describe('createOrchestratorState', () => {
  afterEach(async () => {
    try {
      await unlink(TEMP_PATH);
    } catch {}
  });

  it('creates new state file with defaults', async () => {
    const state = await createOrchestratorState(TEMP_PATH, 'epic-1');

    expect(state.run.currentEpic).toBe('epic-1');
    expect(state.run.currentStep).toBe('create-story');
    expect(state.stories).toEqual({});
    expect(state.errors).toEqual([]);
    expect(state.circuitBreaker.blockedStories).toBe(0);

    // Verify persisted
    const read = await readOrchestratorState(TEMP_PATH);
    expect(read!.run.currentEpic).toBe('epic-1');
  });
});

describe('updateOrchestratorState', () => {
  afterEach(async () => {
    try {
      await unlink(TEMP_PATH);
    } catch {}
  });

  it('merges run updates', async () => {
    await createOrchestratorState(TEMP_PATH, 'epic-1');
    const updated = await updateOrchestratorState(TEMP_PATH, {
      run: { currentStory: '1-1-foo', currentStep: 'dev-story' },
    });

    expect(updated.run.currentStory).toBe('1-1-foo');
    expect(updated.run.currentStep).toBe('dev-story');
    expect(updated.run.currentEpic).toBe('epic-1'); // preserved
  });

  it('merges story data', async () => {
    await createOrchestratorState(TEMP_PATH, 'epic-1');
    const updated = await updateOrchestratorState(TEMP_PATH, {
      story: {
        key: '1-1-foo',
        data: { attempts: 1, modelUsed: 'claude-sonnet-4-6' },
      },
    });

    expect(updated.stories['1-1-foo'].attempts).toBe(1);
    expect(updated.stories['1-1-foo'].modelUsed).toBe('claude-sonnet-4-6');
  });

  it('appends errors with timestamp', async () => {
    await createOrchestratorState(TEMP_PATH, 'epic-1');
    const updated = await updateOrchestratorState(TEMP_PATH, {
      error: {
        storyKey: '1-1-foo',
        step: 'dev-story',
        error: 'Test failure',
        model: 'claude-sonnet-4-6',
      },
    });

    expect(updated.errors).toHaveLength(1);
    expect(updated.errors[0].error).toBe('Test failure');
    expect(updated.errors[0].timestamp).toBeDefined();
  });

  it('merges circuit breaker updates', async () => {
    await createOrchestratorState(TEMP_PATH, 'epic-1');
    const updated = await updateOrchestratorState(TEMP_PATH, {
      circuitBreaker: { blockedStories: 1, totalRetries: 3 },
    });

    expect(updated.circuitBreaker.blockedStories).toBe(1);
    expect(updated.circuitBreaker.totalRetries).toBe(3);
  });
});

describe('query helpers', () => {
  it('getStoryAttempts returns 0 for unknown story', async () => {
    const state = await readOrchestratorState(FIXTURE_PATH);
    expect(getStoryAttempts(state!, 'nonexistent')).toBe(0);
  });

  it('getStoryAttempts returns correct count', async () => {
    const state = await readOrchestratorState(FIXTURE_PATH);
    expect(getStoryAttempts(state!, '1-2-password-reset')).toBe(2);
  });

  it('shouldEscalate after max retries', async () => {
    const state = await readOrchestratorState(FIXTURE_PATH);
    expect(shouldEscalate(state!, '1-2-password-reset', 2)).toBe(true);
    expect(shouldEscalate(state!, '1-1-user-registration', 2)).toBe(false);
  });

  it('shouldBlock after retries + escalation', async () => {
    const state = await readOrchestratorState(FIXTURE_PATH);
    // 1-2 has 2 attempts, block threshold is 2+1=3
    expect(shouldBlock(state!, '1-2-password-reset')).toBe(false);

    // Simulate 3 attempts
    state!.stories['1-2-password-reset'].attempts = 3;
    expect(shouldBlock(state!, '1-2-password-reset')).toBe(true);
  });

  it('shouldPauseEpic when too many blocked', async () => {
    const state = await readOrchestratorState(FIXTURE_PATH);
    expect(shouldPauseEpic(state!)).toBe(false);

    state!.circuitBreaker.blockedStories = 2;
    expect(shouldPauseEpic(state!)).toBe(true);
  });
});
