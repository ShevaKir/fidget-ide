import type { z } from 'zod';

export type CommandSource = { kind: 'user' } | { kind: 'session'; sessionId: string };

export interface Command<Schema extends z.ZodType = z.ZodType> {
  id: string;
  params: Schema;
  /** Sessions may only call commands that explicitly allow it. */
  agentAllowed?: boolean;
  run(params: z.output<Schema>, source: CommandSource): void | Promise<void>;
}

/** Single entry point for app actions: buttons, menus, shortcuts and the palette all use it. */
export class CommandRegistry {
  private readonly commands = new Map<string, Command>();

  register<Schema extends z.ZodType>(command: Command<Schema>): void {
    if (this.commands.has(command.id)) throw new Error(`Duplicate command: ${command.id}`);
    this.commands.set(command.id, command as unknown as Command);
  }

  execute(id: string, params?: unknown, source: CommandSource = { kind: 'user' }): void {
    const result = this.start(id, params, source);
    if (result instanceof Promise) {
      result.catch((error: unknown) => console.error(`Command ${id} failed:`, error));
    }
  }

  /** For callers that show the outcome, such as a field that clears after saving. */
  async executeAsync(
    id: string,
    params?: unknown,
    source: CommandSource = { kind: 'user' },
  ): Promise<void> {
    await this.start(id, params, source);
  }

  private start(id: string, params: unknown, source: CommandSource): void | Promise<void> {
    const command = this.commands.get(id);
    if (!command) throw new Error(`Unknown command: ${id}`);
    if (source.kind === 'session' && !command.agentAllowed) {
      throw new Error(`Command is not available to sessions: ${id}`);
    }
    return command.run(command.params.parse(params), source);
  }

  list(): Command[] {
    return [...this.commands.values()];
  }
}
