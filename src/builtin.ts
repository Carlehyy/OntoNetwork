/** 内置 Prompt 模板（从原版 BUILTIN_PROMPTS 原样提取，存于 data/builtin-prompts.json）*/
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

export interface BuiltinPrompt {
  name: string;
  domain: string;
  content: string;
}

export const BUILTIN_PROMPTS: BuiltinPrompt[] = JSON.parse(
  readFileSync(path.join(here, 'data/builtin-prompts.json'), 'utf-8'),
);
