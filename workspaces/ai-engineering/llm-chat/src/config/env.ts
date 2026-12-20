import { loadEnvironment as loadEnvironmentFromPath } from '@workspaces/llm-client';
import { fileURLToPath } from 'node:url';

export type { AppConfig } from '@workspaces/llm-client';
export { DEFAULT_MODEL, loadConfig } from '@workspaces/llm-client';

export function loadEnvironment(envPath?: string): void {
  loadEnvironmentFromPath(envPath ?? fileURLToPath(new URL('../../.env', import.meta.url)));
}
