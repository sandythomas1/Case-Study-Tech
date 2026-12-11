import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { accessCopy, noticeCopy } from '../src/access/copy';
import { EDUCATIONAL_BOUNDARY } from '../src/auth/copy';

// #165: the product has no instructor role (POLICY §1), and only the admin decides access (ACC-6).
// So no student-facing text may send a student to an instructor. The ETH-1 boundary, which says
// the app doesn't replace a licensed instructor or supervisor, is the one allowed mention.

const src = resolve(__dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

// Source lines that mention an instructor, with comments removed so a code comment isn't a hit.
function instructorMentions(): string[] {
  return files(src).flatMap((path) => {
    const code = readFileSync(path, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/([^:'"`])\/\/.*$/gm, '$1');
    const file = relative(src, path).split(sep).join('/');
    return code
      .split('\n')
      .filter((line) => /instructor/i.test(line))
      .map((line) => `${file}: ${line.trim()}`);
  });
}

describe('access contact wording (#165)', () => {
  it('names an instructor only in the ETH-1 boundary (AC1)', () => {
    expect(instructorMentions()).toEqual(["auth/copy.ts: 'instructor or supervisor.',"]);
    expect(EDUCATIONAL_BOUNDARY).toContain('replace a licensed instructor or supervisor.');
  });

  it('sends a denied student to their program administrator (AC2, OD-1)', () => {
    expect(accessCopy.denied.intro).toBe(
      "This account doesn't have access to practice sessions. If you think this is a mistake, contact your program administrator.",
    );
  });

  it("sends a student whose account can't request access to their program administrator (AC2, OD-1)", () => {
    expect(noticeCopy.profileUnusable.body).toBe(
      "This account can't be used to request access. Sign out and try a different Google account, or contact your program administrator.",
    );
  });
});
