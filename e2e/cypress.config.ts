import { defineConfig } from 'cypress';
import { nxE2EPreset } from '@nx/cypress/plugins/cypress-preset';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const LOG_DIR = join(__dirname, 'test_results');
const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const time = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

// Same layout as the backend report (backend/tests/conftest.py), written after every `cypress run`.
function writeReport(results: any, started: Date) {
  if (results.status === 'failed') return;
  const finished = new Date();

  const tests = results.runs.flatMap((run: any) => {
    const relative = run.spec.relative.replace(/\\/g, '/');
    const spec = relative.startsWith('e2e/') ? relative : `e2e/${relative}`;
    return run.tests.map((test: any) => ({
      nodeid: `${spec}::${test.title[test.title.length - 1]}`,
      outcome:
        test.state === 'passed' ? 'passed' : test.state === 'failed' ? 'failed' : 'skipped',
      duration:
        test.attempts.reduce((sum: number, attempt: any) => sum + (attempt.duration || 0), 0) / 1000,
      error: test.displayError || '',
    }));
  });
  const count = (outcome: string) => tests.filter((t) => t.outcome === outcome).length;

  const lines = [
    'Who Eats Whom - test report',
    `Started:  ${day(started)} ${time(started)}`,
    `Finished: ${day(finished)} ${time(finished)}  (${((finished.getTime() - started.getTime()) / 1000).toFixed(1)}s)`,
    `Cypress:  ${results.cypressVersion} (${results.browserName} ${results.browserVersion})`,
    `Result:   ${count('passed')} passed, ${count('failed')} failed, ${count('skipped')} skipped`,
    '',
    'Tests',
    '-----',
    ...tests.map((t) => `${t.outcome.toUpperCase().padEnd(8)} ${t.nodeid}  (${t.duration.toFixed(2)}s)`),
  ];

  const problems = tests.filter((t) => t.outcome !== 'passed');
  if (problems.length) {
    lines.push('', 'Failures and skips', '------------------');
    for (const t of problems) {
      lines.push(`\n${t.outcome.toUpperCase()}: ${t.nodeid}`);
      lines.push(t.outcome === 'skipped' ? '  skipped in the spec (it.skip / describe.skip)' : t.error);
    }
  }

  const text = lines.join('\n') + '\n';
  mkdirSync(LOG_DIR, { recursive: true });
  writeFileSync(join(LOG_DIR, `report_${day(started)}_${time(started).replace(/:/g, '-')}.txt`), text, 'utf-8');
  writeFileSync(join(LOG_DIR, 'latest.txt'), text, 'utf-8');
  console.log(`Test report written to ${join(LOG_DIR, 'latest.txt')}`);
}

const preset = nxE2EPreset(__dirname, { bundler: 'vite' });

export default defineConfig({
  e2e: {
    ...preset,
    setupNodeEvents(on, config) {
      let started = new Date();
      on('before:run', () => {
        started = new Date();
      });
      on('after:run', (results: any) => writeReport(results, started));
      return (preset as any).setupNodeEvents?.(on, config);
    },
  },
});