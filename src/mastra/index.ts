/**
 * Mastra instance registration
 * Registers agents, workflows, and storage
 */
import { Mastra } from '@mastra/core';
import { createOrchestrator } from './agents/orchestrator.js';
import { epicWorkflow } from './workflows/epic-workflow.js';

export function createMastraInstance(dbPath?: string) {
  const orchestrator = createOrchestrator({ dbPath });

  const mastra = new Mastra({
    agents: { orchestrator },
    workflows: { 'epic-workflow': epicWorkflow },
  });

  return { mastra, orchestrator };
}
