import { baseSchema, defineEnv } from '@workspaces/config';
import dotenv from 'dotenv';

dotenv.config();

export const env = defineEnv(baseSchema);
