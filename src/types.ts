/**
 * Shared TypeScript types for bmad-auto-implementer
 */

// ─── Sprint Status Types ───

export type EpicStatus = 'backlog' | 'in-progress' | 'done';
export type StoryStatus = 'backlog' | 'ready-for-dev' | 'in-progress' | 'review' | 'done';
export type RetroStatus = 'optional' | 'done';

export interface StoryEntry {
  key: string;          // e.g. "1-2-user-authentication"
  epicNum: number;      // e.g. 1
  storyNum: number;     // e.g. 2
  slug: string;         // e.g. "user-authentication"
  status: StoryStatus;
}

export interface EpicEntry {
  key: string;          // e.g. "epic-1"
  num: number;          // e.g. 1
  status: EpicStatus;
  stories: StoryEntry[];
  retrospective: RetroStatus;
}

export interface SprintStatus {
  /** Raw header comments from the YAML file */
  headers: Record<string, string>;
  /** Structured epic hierarchy */
  epics: EpicEntry[];
  /** Raw development_status map (for serialization) */
  raw: Record<string, string>;
}

export type NextActionType =
  | 'create-story'
  | 'dev-story'
  | 'code-review'
  | 'retrospective'
  | 'epic-complete'
  | 'all-done';

export interface NextAction {
  type: NextActionType;
  epicNum: number;
  storyKey?: string;
  reason: string;
}

// ─── Orchestrator State Types ───

export interface OrchestratorRun {
  started: string;        // ISO timestamp
  currentEpic: string;    // e.g. "epic-1"
  currentStory: string;   // e.g. "1-2-user-authentication"
  currentStep: WorkflowStep;
}

export interface StoryAttempt {
  attempts: number;
  modelUsed: string;
  durationSeconds?: number;
  sessionId?: string;
  retryReason?: string;
}

export interface OrchestratorError {
  timestamp: string;
  storyKey: string;
  step: WorkflowStep;
  error: string;
  model: string;
}

export interface CircuitBreaker {
  blockedStories: number;
  totalRetries: number;
}

export interface OrchestratorState {
  run: OrchestratorRun;
  stories: Record<string, StoryAttempt>;
  errors: OrchestratorError[];
  circuitBreaker: CircuitBreaker;
}

// ─── Worker Types ───

export type WorkflowStep =
  | 'create-story'
  | 'dev-story'
  | 'code-review'
  | 'retrospective'
  | 'escalation';

export interface WorkerResult {
  success: boolean;
  storyKey: string;
  workflowStep: WorkflowStep;
  statusTransition: {
    from: string;
    to: string;
  } | null;
  filesChanged: string[];
  error: string | null;
  courseCorrection: boolean;
  turnsUsed: number;
}

export interface WorkerConfig {
  model: string;
  maxTurns: number;
  timeout?: number;   // ms
}

export interface WorkerConfigMap {
  workers: Record<WorkflowStep, WorkerConfig>;
}

// ─── BMad Config Types ───

export interface BmadConfig {
  projectRoot: string;
  outputFolder: string;
  planningArtifacts: string;
  implementationArtifacts: string;
  projectKnowledge: string;
  userName: string;
  communicationLanguage: string;
  documentOutputLanguage: string;
  userSkillLevel: string;
  /** Path to the installed BMad directory */
  bmadDir: string;
  /** Raw config values */
  raw: Record<string, string>;
}

// ─── Tool Allowed Lists ───

export const TOOL_PERMISSIONS: Record<WorkflowStep, string[]> = {
  'create-story': ['Read', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch'],
  'dev-story': ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep'],
  'code-review': ['Read', 'Glob', 'Grep', 'Edit', 'Write'],
  'retrospective': ['Read', 'Glob', 'Grep', 'Write'],
  'escalation': ['Read', 'Edit', 'Write', 'Bash', 'Glob', 'Grep'],
};

// ─── Status Transitions ───

export const VALID_STORY_TRANSITIONS: Record<StoryStatus, StoryStatus[]> = {
  'backlog': ['ready-for-dev'],
  'ready-for-dev': ['in-progress'],
  'in-progress': ['review'],
  'review': ['done', 'in-progress'],  // in-progress = review rejection
  'done': [],
};

export const VALID_EPIC_TRANSITIONS: Record<EpicStatus, EpicStatus[]> = {
  'backlog': ['in-progress'],
  'in-progress': ['done'],
  'done': [],
};
