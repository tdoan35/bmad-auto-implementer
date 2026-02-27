import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { loadBmadConfig } from '../../src/lib/bmad-config.js';

// We create a mock project structure for testing
const FIXTURES_DIR = join(import.meta.dirname, '../fixtures');

describe('loadBmadConfig', () => {
  it('throws on missing config file', async () => {
    await expect(loadBmadConfig('/nonexistent/path')).rejects.toThrow(
      'Failed to read BMad config'
    );
  });

  it('loads config from fixture project', async () => {
    // Create a mock BMad project structure for testing
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { rmSync } = await import('node:fs');
    const mockRoot = join(FIXTURES_DIR, 'mock-project');
    const configDir = join(mockRoot, '_bmad/bmm');

    try {
      mkdirSync(configDir, { recursive: true });
      writeFileSync(
        join(configDir, 'config.yaml'),
        `user_name: TestUser
communication_language: English
document_output_language: English
user_skill_level: intermediate
output_folder: _bmad-output
planning_artifacts: _bmad-output/planning-artifacts
implementation_artifacts: _bmad-output/implementation-artifacts
project_knowledge: docs
`
      );

      const config = await loadBmadConfig(mockRoot);

      expect(config.userName).toBe('TestUser');
      expect(config.communicationLanguage).toBe('English');
      expect(config.userSkillLevel).toBe('intermediate');
      expect(config.planningArtifacts).toBe(
        join(mockRoot, '_bmad-output/planning-artifacts')
      );
      expect(config.implementationArtifacts).toBe(
        join(mockRoot, '_bmad-output/implementation-artifacts')
      );
      expect(config.bmadDir).toBe(join(mockRoot, '_bmad'));
    } finally {
      rmSync(mockRoot, { recursive: true, force: true });
    }
  });
});
