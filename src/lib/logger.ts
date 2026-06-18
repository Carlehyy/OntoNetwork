/**
 * 轻量日志工具。带时间戳与彩色级别标签，便于在控制台快速定位问题。
 */
const COLORS = {
  reset: '\x1b[0m',
  gray: '\x1b[90m',
  blue: '\x1b[34m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
};

function ts(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function line(color: string, label: string, args: unknown[]): void {
  const prefix = `${COLORS.gray}${ts()}${COLORS.reset} ${color}${label}${COLORS.reset}`;
  // eslint-disable-next-line no-console
  console.log(prefix, ...args);
}

export const log = {
  info: (...a: unknown[]) => line(COLORS.blue, '[信息]', a),
  ok: (...a: unknown[]) => line(COLORS.green, '[成功]', a),
  warn: (...a: unknown[]) => line(COLORS.yellow, '[警告]', a),
  error: (...a: unknown[]) => line(COLORS.red, '[错误]', a),
  step: (...a: unknown[]) => line(COLORS.cyan, '[步骤]', a),
  banner: (msg: string) => {
    // eslint-disable-next-line no-console
    console.log(`\n${COLORS.cyan}${msg}${COLORS.reset}\n`);
  },
};
