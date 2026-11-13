import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { AgentInfo, SkillInfo } from '../../../shared/agent/events';

const FRONTMATTER_NAME = /^---\s*\n(?:.*\n)*?name:\s*["']?([^"'\n]+?)["']?\s*\n/;

/** Agent name to its file in one folder: the frontmatter `name`, else the file name. */
async function agentFiles(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  let entries: string[];
  try {
    entries = await readdir(folder);
  } catch {
    return files;
  }
  for (const entry of entries.filter((name) => name.endsWith('.md'))) {
    const file = path.join(folder, entry);
    try {
      const head = (await readFile(file, 'utf8')).slice(0, 2000);
      const name = FRONTMATTER_NAME.exec(head)?.[1]?.trim() ?? path.basename(entry, '.md');
      files.set(name, file);
    } catch {
      // An unreadable file stays unknown; the agent still shows, without a source.
    }
  }
  return files;
}

function configFolder(env: NodeJS.ProcessEnv): string {
  return env['CLAUDE_CONFIG_DIR'] || path.join(homedir(), '.claude');
}

/** Skill name to `SKILL.md` in one folder: one subfolder per skill. */
async function skillFiles(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  let entries: string[];
  try {
    entries = await readdir(folder);
  } catch {
    return files;
  }
  for (const entry of entries) {
    const file = path.join(folder, entry, 'SKILL.md');
    try {
      const head = (await readFile(file, 'utf8')).slice(0, 2000);
      files.set(FRONTMATTER_NAME.exec(head)?.[1]?.trim() ?? entry, file);
      files.set(entry, file);
    } catch {
      // Not a skill folder.
    }
  }
  return files;
}

/** Skills live in `.claude/skills/<name>/SKILL.md` of the project and of the config folder. */
export async function locateSkills(
  skills: SkillInfo[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<SkillInfo[]> {
  const [project, user] = await Promise.all([
    skillFiles(path.join(cwd, '.claude', 'skills')),
    skillFiles(path.join(configFolder(env), 'skills')),
  ]);
  return skills.map((skill): SkillInfo => {
    const projectFile = project.get(skill.name);
    if (projectFile) return { ...skill, source: 'project', file: projectFile };
    const userFile = user.get(skill.name);
    if (userFile) return { ...skill, source: 'user', file: userFile };
    return skill;
  });
}

/**
 * The CLI names agents but not where they come from. The folders are documented:
 * `.claude/agents` of the project, `agents` of the config folder, plugins by prefix.
 */
export async function locateAgents(
  agents: AgentInfo[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<AgentInfo[]> {
  const config = configFolder(env);
  const [project, user] = await Promise.all([
    agentFiles(path.join(cwd, '.claude', 'agents')),
    agentFiles(path.join(config, 'agents')),
  ]);
  return agents.map((agent): AgentInfo => {
    const projectFile = project.get(agent.name);
    if (projectFile) return { ...agent, source: 'project', file: projectFile };
    const userFile = user.get(agent.name);
    if (userFile) return { ...agent, source: 'user', file: userFile };
    return { ...agent, source: agent.name.includes(':') ? 'plugin' : 'builtin' };
  });
}
