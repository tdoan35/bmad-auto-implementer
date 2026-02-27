/**
 * BMad config.yaml parser
 * Reads _bmad/bmm/config.yaml and resolves artifact paths
 */
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { BmadConfig } from '../types.js';

const BMAD_DIR = '_bmad';
const BMM_CONFIG = '_bmad/bmm/config.yaml';

export async function loadBmadConfig(projectRoot: string): Promise<BmadConfig> {
  const absRoot = resolve(projectRoot);
  const configPath = join(absRoot, BMM_CONFIG);

  let raw: Record<string, string>;
  try {
    const content = await readFile(configPath, 'utf-8');
    raw = parseYaml(content) as Record<string, string>;
  } catch (err) {
    throw new Error(
      `Failed to read BMad config at ${configPath}: ${(err as Error).message}`
    );
  }

  // Resolve paths — config values use {project-root} and {value} templates
  const outputFolder = resolveConfigPath(
    raw.output_folder ?? '_bmad-output',
    absRoot
  );

  return {
    projectRoot: absRoot,
    outputFolder,
    planningArtifacts: resolveConfigPath(
      raw.planning_artifacts ?? `${outputFolder}/planning-artifacts`,
      absRoot
    ),
    implementationArtifacts: resolveConfigPath(
      raw.implementation_artifacts ?? `${outputFolder}/implementation-artifacts`,
      absRoot
    ),
    projectKnowledge: resolveConfigPath(
      raw.project_knowledge ?? 'docs',
      absRoot
    ),
    userName: raw.user_name ?? 'BMad',
    communicationLanguage: raw.communication_language ?? 'English',
    documentOutputLanguage: raw.document_output_language ?? 'English',
    userSkillLevel: raw.user_skill_level ?? 'intermediate',
    bmadDir: join(absRoot, BMAD_DIR),
    raw,
  };
}

/**
 * Resolve a config path value.
 * If the value is already absolute, return it.
 * Otherwise, join with projectRoot.
 */
function resolveConfigPath(value: string, projectRoot: string): string {
  // Strip {project-root}/ prefix if present
  const cleaned = value.replace(/^\{project-root\}\/?/, '');
  if (cleaned.startsWith('/')) return cleaned;
  return join(projectRoot, cleaned);
}

/**
 * Validate that required BMad artifacts exist
 */
export async function validateBmadProject(config: BmadConfig): Promise<string[]> {
  const { readFile: rf } = await import('node:fs/promises');
  const errors: string[] = [];

  const requiredFiles = [
    join(config.bmadDir, 'bmm/config.yaml'),
    join(config.implementationArtifacts, 'sprint-status.yaml'),
  ];

  for (const f of requiredFiles) {
    try {
      await rf(f);
    } catch {
      errors.push(`Missing required file: ${f}`);
    }
  }

  return errors;
}
