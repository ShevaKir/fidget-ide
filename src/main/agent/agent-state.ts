import { BrowserWindow } from 'electron';
import type { InstructionFile, RateLimitWindow } from '../../shared/agent/events';
import { mergeLimits } from '../../shared/agent/limits';
import { addSpend } from '../../shared/agent/spend';
import { IpcChannel, type AgentState } from '../../shared/ipc';
import { settings } from '../settings';

/**
 * What belongs to the agent rather than to a session (D-086).
 * The CLI reports limits only while a process runs, so the last values are kept
 * and survive a restart. No process is started just to read them (D-075).
 */
let state: AgentState = settings.getAgentState() ?? {
  limits: [],
  limitsUpdatedAt: null,
  globalInstructions: [],
  spend: null,
};

function publish(next: AgentState): void {
  state = next;
  settings.saveAgentState(next);
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IpcChannel.AgentStateChanged, next);
  }
}

export const agentState = {
  get: (): AgentState => state,

  updateLimits(windows: RateLimitWindow[], now = new Date()): void {
    const limits = mergeLimits(state.limits, windows);
    publish({ ...state, limits, limitsUpdatedAt: now.toISOString() });
  },

  addSpend(deltaUsd: number, now = new Date()): void {
    if (deltaUsd <= 0) return;
    publish({ ...state, spend: addSpend(state.spend, deltaUsd, now) });
  },

  /** Every report lists all loaded files, so the global ones are replaced as a whole. */
  updateInstructions(files: InstructionFile[]): void {
    const globalInstructions = files.filter((file) => file.scope === 'global');
    if (JSON.stringify(globalInstructions) === JSON.stringify(state.globalInstructions)) return;
    publish({ ...state, globalInstructions });
  },

  isGlobalInstruction: (file: string): boolean =>
    state.globalInstructions.some((item) => item.path === file),
};
