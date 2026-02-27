import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFile, writeFile, copyFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  parseSprintStatus,
  determineNextAction,
  updateSprintStatusEntry,
  isValidStoryTransition,
  isValidEpicTransition,
} from '../../src/lib/sprint-status-parser.js';

const FIXTURE_PATH = join(import.meta.dirname, '../fixtures/sprint-status.yaml');
const TEMP_PATH = join(import.meta.dirname, '../fixtures/sprint-status-temp.yaml');

describe('parseSprintStatus', () => {
  it('parses epics from development_status', async () => {
    const content = await readFile(FIXTURE_PATH, 'utf-8');
    const status = parseSprintStatus(content);

    expect(status.epics).toHaveLength(2);
    expect(status.epics[0].num).toBe(1);
    expect(status.epics[0].status).toBe('in-progress');
    expect(status.epics[1].num).toBe(2);
    expect(status.epics[1].status).toBe('backlog');
  });

  it('parses stories within epics', async () => {
    const content = await readFile(FIXTURE_PATH, 'utf-8');
    const status = parseSprintStatus(content);

    const epic1 = status.epics[0];
    expect(epic1.stories).toHaveLength(4);
    expect(epic1.stories[0].key).toBe('1-1-user-registration');
    expect(epic1.stories[0].status).toBe('done');
    expect(epic1.stories[0].epicNum).toBe(1);
    expect(epic1.stories[0].storyNum).toBe(1);
    expect(epic1.stories[0].slug).toBe('user-registration');
  });

  it('parses stories in order by story number', async () => {
    const content = await readFile(FIXTURE_PATH, 'utf-8');
    const status = parseSprintStatus(content);

    const epic1 = status.epics[0];
    expect(epic1.stories.map((s) => s.storyNum)).toEqual([1, 2, 3, 4]);
  });

  it('parses retrospective status', async () => {
    const content = await readFile(FIXTURE_PATH, 'utf-8');
    const status = parseSprintStatus(content);

    expect(status.epics[0].retrospective).toBe('optional');
    expect(status.epics[1].retrospective).toBe('optional');
  });

  it('parses header metadata', async () => {
    const content = await readFile(FIXTURE_PATH, 'utf-8');
    const status = parseSprintStatus(content);

    expect(status.headers.project).toBe('Test Project');
    expect(status.headers.project_key).toBe('TEST');
  });

  it('preserves raw key-value map', async () => {
    const content = await readFile(FIXTURE_PATH, 'utf-8');
    const status = parseSprintStatus(content);

    expect(status.raw['epic-1']).toBe('in-progress');
    expect(status.raw['1-1-user-registration']).toBe('done');
    expect(status.raw['2-1-personality-system']).toBe('backlog');
  });
});

describe('determineNextAction', () => {
  it('recommends code-review for stories in review status', async () => {
    const content = await readFile(FIXTURE_PATH, 'utf-8');
    const status = parseSprintStatus(content);
    const action = determineNextAction(status);

    expect(action.type).toBe('code-review');
    expect(action.storyKey).toBe('1-2-password-reset');
    expect(action.epicNum).toBe(1);
  });

  it('recommends create-story for next backlog story', () => {
    const status = parseSprintStatus(`
development_status:
  epic-1: in-progress
  1-1-foo: done
  1-2-bar: backlog
  epic-1-retrospective: optional
`);
    const action = determineNextAction(status);

    expect(action.type).toBe('create-story');
    expect(action.storyKey).toBe('1-2-bar');
  });

  it('recommends dev-story for ready-for-dev stories', () => {
    const status = parseSprintStatus(`
development_status:
  epic-1: in-progress
  1-1-foo: done
  1-2-bar: ready-for-dev
  epic-1-retrospective: optional
`);
    const action = determineNextAction(status);

    expect(action.type).toBe('dev-story');
    expect(action.storyKey).toBe('1-2-bar');
  });

  it('recommends retrospective when all stories done', () => {
    const status = parseSprintStatus(`
development_status:
  epic-1: in-progress
  1-1-foo: done
  1-2-bar: done
  epic-1-retrospective: optional
`);
    const action = determineNextAction(status);

    expect(action.type).toBe('retrospective');
    expect(action.epicNum).toBe(1);
  });

  it('recommends all-done when everything is complete', () => {
    const status = parseSprintStatus(`
development_status:
  epic-1: done
  1-1-foo: done
  epic-1-retrospective: done
`);
    const action = determineNextAction(status);

    expect(action.type).toBe('all-done');
  });
});

describe('updateSprintStatusEntry', () => {
  beforeEach(async () => {
    await copyFile(FIXTURE_PATH, TEMP_PATH);
  });

  afterEach(async () => {
    try {
      await unlink(TEMP_PATH);
    } catch {}
  });

  it('updates a story status while preserving comments', async () => {
    await updateSprintStatusEntry(TEMP_PATH, '1-2-password-reset', 'done');

    const content = await readFile(TEMP_PATH, 'utf-8');
    expect(content).toContain('1-2-password-reset: done');
    // Verify comments are preserved
    expect(content).toContain('# STATUS DEFINITIONS:');
    expect(content).toContain('# Sprint Status');
  });

  it('updates an epic status', async () => {
    await updateSprintStatusEntry(TEMP_PATH, 'epic-1', 'done');

    const content = await readFile(TEMP_PATH, 'utf-8');
    expect(content).toContain('epic-1: done');
  });

  it('throws on missing key', async () => {
    await expect(
      updateSprintStatusEntry(TEMP_PATH, 'nonexistent-key', 'done')
    ).rejects.toThrow('Key "nonexistent-key" not found');
  });
});

describe('transition validation', () => {
  it('validates legal story transitions', () => {
    expect(isValidStoryTransition('backlog', 'ready-for-dev')).toBe(true);
    expect(isValidStoryTransition('ready-for-dev', 'in-progress')).toBe(true);
    expect(isValidStoryTransition('in-progress', 'review')).toBe(true);
    expect(isValidStoryTransition('review', 'done')).toBe(true);
    expect(isValidStoryTransition('review', 'in-progress')).toBe(true);
  });

  it('rejects illegal story transitions', () => {
    expect(isValidStoryTransition('backlog', 'done')).toBe(false);
    expect(isValidStoryTransition('done', 'backlog')).toBe(false);
    expect(isValidStoryTransition('ready-for-dev', 'review')).toBe(false);
  });

  it('validates legal epic transitions', () => {
    expect(isValidEpicTransition('backlog', 'in-progress')).toBe(true);
    expect(isValidEpicTransition('in-progress', 'done')).toBe(true);
  });

  it('rejects illegal epic transitions', () => {
    expect(isValidEpicTransition('backlog', 'done')).toBe(false);
    expect(isValidEpicTransition('done', 'backlog')).toBe(false);
  });
});
