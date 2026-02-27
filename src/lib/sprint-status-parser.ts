/**
 * Sprint status YAML parser
 * Parses flat development_status map into structured Epic[] hierarchy.
 * Uses string-based line replacement for updates to preserve YAML comments.
 */
import { readFile, writeFile } from 'node:fs/promises';
import type {
  SprintStatus,
  EpicEntry,
  StoryEntry,
  EpicStatus,
  StoryStatus,
  RetroStatus,
  NextAction,
  VALID_STORY_TRANSITIONS,
  VALID_EPIC_TRANSITIONS,
} from '../types.js';

// ─── Patterns ───

const EPIC_PATTERN = /^epic-(\d+)$/;
const STORY_PATTERN = /^(\d+)-(\d+)-(.+)$/;
const RETRO_PATTERN = /^epic-(\d+)-retrospective$/;

// ─── Parse ───

export function parseSprintStatus(content: string): SprintStatus {
  const lines = content.split('\n');
  const headers: Record<string, string> = {};
  const raw: Record<string, string> = {};

  let inDevStatus = false;

  for (const line of lines) {
    const trimmed = line.trim();

    // Parse header comments like "# project: foo"
    const headerMatch = trimmed.match(/^#\s*(\w+):\s*(.+)$/);
    if (headerMatch && !inDevStatus) {
      headers[headerMatch[1]] = headerMatch[2];
      continue;
    }

    // Detect development_status section
    if (trimmed === 'development_status:') {
      inDevStatus = true;
      continue;
    }

    // Parse top-level non-comment keys before development_status
    if (!inDevStatus && !trimmed.startsWith('#') && trimmed.includes(':')) {
      const match = trimmed.match(/^(\S+):\s*(.+)$/);
      if (match) {
        headers[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
      continue;
    }

    // Parse development_status entries
    if (inDevStatus && !trimmed.startsWith('#') && trimmed.includes(':')) {
      const match = trimmed.match(/^\s*(\S+):\s*(\S+)/);
      if (match) {
        raw[match[1]] = match[2];
      }
    }
  }

  // Build structured hierarchy
  const epicMap = new Map<number, EpicEntry>();

  // First pass: create epics
  for (const [key, value] of Object.entries(raw)) {
    const epicMatch = key.match(EPIC_PATTERN);
    if (epicMatch) {
      const num = parseInt(epicMatch[1], 10);
      epicMap.set(num, {
        key,
        num,
        status: value as EpicStatus,
        stories: [],
        retrospective: 'optional',
      });
    }
  }

  // Second pass: attach stories and retrospectives
  for (const [key, value] of Object.entries(raw)) {
    const storyMatch = key.match(STORY_PATTERN);
    if (storyMatch) {
      const epicNum = parseInt(storyMatch[1], 10);
      const storyNum = parseInt(storyMatch[2], 10);
      const slug = storyMatch[3];

      let epic = epicMap.get(epicNum);
      if (!epic) {
        // Create implicit epic
        epic = {
          key: `epic-${epicNum}`,
          num: epicNum,
          status: 'backlog',
          stories: [],
          retrospective: 'optional',
        };
        epicMap.set(epicNum, epic);
      }

      epic.stories.push({
        key,
        epicNum,
        storyNum,
        slug,
        status: value as StoryStatus,
      });
      continue;
    }

    const retroMatch = key.match(RETRO_PATTERN);
    if (retroMatch) {
      const epicNum = parseInt(retroMatch[1], 10);
      const epic = epicMap.get(epicNum);
      if (epic) {
        epic.retrospective = value as RetroStatus;
      }
    }
  }

  // Sort stories within each epic by story number
  for (const epic of epicMap.values()) {
    epic.stories.sort((a, b) => a.storyNum - b.storyNum);
  }

  // Sort epics by number
  const epics = Array.from(epicMap.values()).sort((a, b) => a.num - b.num);

  return { headers, epics, raw };
}

// ─── Next Action Logic ───

export function determineNextAction(status: SprintStatus): NextAction {
  for (const epic of status.epics) {
    // Skip completed epics
    if (epic.status === 'done') continue;

    // Check for in-progress stories needing attention
    for (const story of epic.stories) {
      if (story.status === 'review') {
        return {
          type: 'code-review',
          epicNum: epic.num,
          storyKey: story.key,
          reason: `Story ${story.key} is awaiting code review`,
        };
      }
      if (story.status === 'in-progress') {
        return {
          type: 'dev-story',
          epicNum: epic.num,
          storyKey: story.key,
          reason: `Story ${story.key} is in progress (may need resume)`,
        };
      }
      if (story.status === 'ready-for-dev') {
        return {
          type: 'dev-story',
          epicNum: epic.num,
          storyKey: story.key,
          reason: `Story ${story.key} is ready for development`,
        };
      }
    }

    // Check for next backlog story to create
    const nextBacklog = epic.stories.find((s) => s.status === 'backlog');
    if (nextBacklog) {
      return {
        type: 'create-story',
        epicNum: epic.num,
        storyKey: nextBacklog.key,
        reason: `Story ${nextBacklog.key} needs to be created`,
      };
    }

    // All stories done — check retrospective
    const allDone = epic.stories.every((s) => s.status === 'done');
    if (allDone && epic.retrospective !== 'done') {
      return {
        type: 'retrospective',
        epicNum: epic.num,
        reason: `All stories in epic ${epic.num} are done, retrospective needed`,
      };
    }

    // Epic is complete
    if (allDone && epic.retrospective === 'done') {
      return {
        type: 'epic-complete',
        epicNum: epic.num,
        reason: `Epic ${epic.num} is fully complete`,
      };
    }
  }

  return {
    type: 'all-done',
    epicNum: 0,
    reason: 'All epics are complete',
  };
}

// ─── File I/O ───

export async function readSprintStatusFile(filePath: string): Promise<SprintStatus> {
  const content = await readFile(filePath, 'utf-8');
  return parseSprintStatus(content);
}

// ─── Comment-Preserving Update ───

/**
 * Update a single key's value in sprint-status.yaml using string replacement.
 * Preserves all comments, blank lines, and formatting.
 */
export async function updateSprintStatusEntry(
  filePath: string,
  key: string,
  newValue: string
): Promise<void> {
  const content = await readFile(filePath, 'utf-8');
  const lines = content.split('\n');
  let found = false;

  const updated = lines.map((line) => {
    // Match "  key: value" pattern (with optional leading whitespace)
    const match = line.match(/^(\s*)([\w-]+):\s*\S+/);
    if (match && match[2] === key) {
      found = true;
      return `${match[1]}${key}: ${newValue}`;
    }
    return line;
  });

  if (!found) {
    throw new Error(`Key "${key}" not found in sprint-status.yaml`);
  }

  await writeFile(filePath, updated.join('\n'), 'utf-8');
}

/**
 * Validate that a status transition is legal.
 */
export function isValidStoryTransition(
  from: StoryStatus,
  to: StoryStatus
): boolean {
  const validTransitions: Record<StoryStatus, StoryStatus[]> = {
    'backlog': ['ready-for-dev'],
    'ready-for-dev': ['in-progress'],
    'in-progress': ['review'],
    'review': ['done', 'in-progress'],
    'done': [],
  };
  return validTransitions[from]?.includes(to) ?? false;
}

export function isValidEpicTransition(
  from: EpicStatus,
  to: EpicStatus
): boolean {
  const validTransitions: Record<EpicStatus, EpicStatus[]> = {
    'backlog': ['in-progress'],
    'in-progress': ['done'],
    'done': [],
  };
  return validTransitions[from]?.includes(to) ?? false;
}
