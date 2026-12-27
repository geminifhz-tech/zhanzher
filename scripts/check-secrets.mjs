// Local only. Report the filename and category, never a line, match, or environment value.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const localOnly =
  /(^|\/)(private|node_modules|\.ssh|\.aws|coverage|dist|参赛提交)(\/|$)|(^|\/)(?:\.env(?:\..+)?|[^/]*\.env(?:\..+)?|\.npmrc|\.envrc|id_rsa[^/]*|id_ed25519[^/]*|站这儿-形式B作品方案.*|站这儿-网址二维码.*|评委访问信息.*|手机预览\.png|符合性声明.*)$|\.(pem|p12|pfx|key|cer|crt|ppk|jks|keystore|sock|zip|log|mp4|mov|tar\.gz)$/i;
const example = (path) => ['.env.example', 'deploy/cloud.env.example'].includes(path);
const secretName = /(_KEY|_TOKEN|_PASSWORD|SECURITY_CODE|ACCESS_CODE|PREVIEW_CODE|_SECRET)$/;
const patterns = [
  ['明文访客码', /\bSPOT_ACCESS_CODE\s*['"]?\s*[:=]\s*['"]?\d{8}\b/],
  ['服务凭据', /\b(?:sk-[\w-]{20,}|gh[pousr]_[\w]{25,}|github_pat_\w{30,}|AKIA[A-Z0-9]{16})\b/],
  ['私钥', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['授权头或临时链接', /Bearer\s+[a-z0-9._-]{20,}|#(?:pair|ticket)=[\w-]{8,}/i],
  [
    '明文密钥',
    /(?:api[_-]?key|security[_-]?code|amap_(?:web|js)_key|access[_-]?token|secret)\s*['"]?\s*[:=]\s*['"][a-z0-9_-]{16,}['"]/i,
  ],
  ['带密钥的 URL', /[?&](?:key|jscode|access_token)=[\w-]{16,}|https?:\/\/[^/\s:]+:[^/\s@]+@/i],
];

export function check(path, bytes, literals = []) {
  if (localOnly.test(path) && !example(path)) return '私有路径';
  if (literals.some((value) => bytes.includes(value))) return '匹配本机私有配置';
  const text = bytes.toString('utf8');
  if (
    example(path) &&
    Object.entries(parseEnv(text)).some(([name, value]) => secretName.test(name) && value.trim())
  )
    return '示例配置非空';
  return patterns.find(([, pattern]) => pattern.test(text))?.[0];
}

function files(dir = '') {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '.git' || entry.name === '.DS_Store') return [];
    const path = join(dir, entry.name);
    if (localOnly.test(path) && !example(path)) return [];
    if (entry.isSymbolicLink()) throw new Error('请先检查符号链接 ' + path);
    if (entry.isDirectory()) return files(path);
    return entry.isFile() ? [path] : [];
  });
}

function main() {
  const literals = [
    '.env.local',
    'private/cloud.env',
    'private/entry.env',
    'private/amap.env',
    'private/flow.env',
  ]
    .map((path) => join(root, path))
    .filter((path) => existsSync(path))
    .flatMap((path) => Object.entries(parseEnv(readFileSync(path, 'utf8'))))
    .filter(([name, value]) => secretName.test(name) && value.length >= 8)
    .map(([, value]) => value);
  let count = 0;
  const inspect = (path, buf, where) => {
    const reason = check(path, buf, literals);
    count++;
    if (reason) {
      process.exitCode = 1;
      console.error(where, JSON.stringify(path), reason);
    }
  };
  for (const path of files()) inspect(path, readFileSync(join(root, path)), '工作区');
  // If Git is initialized, inspect the exact index even if a file was later ignored or modified.
  if (existsSync(join(root, '.git'))) {
    const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
    for (const path of git('ls-files', '-z').toString().split('\0').filter(Boolean)) {
      if (localOnly.test(path) && !example(path)) inspect(path, Buffer.alloc(0), 'Git 索引');
      else inspect(path, git('show', ':' + path), 'Git 索引');
    }
  }
  if (!process.exitCode) console.log('已检查 ' + count + ' 个文件或索引条目，未命中已知凭据或敏感模式。');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
