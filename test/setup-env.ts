import { config } from 'dotenv';
import { existsSync } from 'fs';
import { resolve } from 'path';

const testEnvPath = resolve(__dirname, '../.env.test');
const fallbackEnvPath = resolve(__dirname, '../.env.test.example');

config({
  path: existsSync(testEnvPath) ? testEnvPath : fallbackEnvPath,
  override: true,
});
process.env.NODE_ENV = 'test';
