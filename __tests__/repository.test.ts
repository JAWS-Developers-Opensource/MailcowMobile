import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { load } from 'js-yaml';

type Step = { uses?: string; with?: Record<string, unknown> };
type Permissions = Record<string, string>;
type Job = { name?: string; uses?: string; steps?: Step[]; needs?: string | string[]; if?: string; environment?: string; permissions?: Permissions };
type Workflow = { on: Record<string, Record<string, unknown> | null>; permissions?: Permissions; jobs: Record<string, Job> };

const root = join(__dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const workflows = readdirSync(join(root, '.github/workflows')).map((name) => {
  const text = read(`.github/workflows/${name}`);
  return { name, text, workflow: load(text) as Workflow };
});
const ci = workflows.find(({ name }) => name === 'ci.yml')!.workflow;
const needs = (job: Job) => [job.needs ?? []].flat().sort();

describe('workflows', () => {
  it.each(workflows)('$name keeps contributor code away from secrets and publishing', ({ name, text, workflow }) => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(workflow.on)).not.toContain('pull_request_target');
    expect(Object.keys(workflow.on)).not.toContain('workflow_run');
    expect(text).not.toMatch(/eas submit/);
    if (name === 'release.yml') return;
    expect(Object.values(workflow.jobs).filter((job) => job.permissions?.contents === 'write')).toEqual([]);
    expect(text).not.toMatch(/action-gh-release|gh release/);
    if (name === 'expo-build.yml') return;
    expect(text).not.toMatch(/\bsecrets(?:\.\w|\[)/);
    expect(text).not.toMatch(/eas build/);
  });

  it.each(workflows)('$name pins actions to commits and drops checkout credentials', ({ workflow }) => {
    for (const job of Object.values(workflow.jobs)) {
      expect(job.name).toMatch(/^[^-]+ - [^-]+ - [^-]+$/);
      expect(job.uses).toBeUndefined();
      for (const step of job.steps ?? []) {
        if (!step.uses) continue;
        expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
        if (step.uses.startsWith('actions/checkout@')) expect(step.with?.['persist-credentials']).toBe(false);
      }
    }
  });

  it('builds an APK for download only when a maintainer asks', () => {
    const build = workflows.find(({ name }) => name === 'android-build.yml')!.workflow;
    expect(Object.keys(build.on)).toEqual(['workflow_dispatch']);
  });

  it('uses the Expo token only in builds a maintainer starts', () => {
    const { text, workflow } = workflows.find(({ name }) => name === 'expo-build.yml')!;
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    expect(Object.values(workflow.jobs).map((job) => job.environment)).toEqual(['expo']);
    expect(new Set(text.match(/secrets\.\w+/g))).toEqual(new Set(['secrets.EXPO_TOKEN']));
  });

  it('publishes a release only from a version tag or by hand, even when a build fails', () => {
    const { text, workflow } = workflows.find(({ name }) => name === 'release.yml')!;
    expect(Object.keys(workflow.on).sort()).toEqual(['push', 'workflow_dispatch']);
    expect(workflow.on.push).toEqual({ tags: ['v*'] });
    const { release, ...builds } = workflow.jobs;
    expect(needs(release)).toEqual(Object.keys(builds).sort());
    expect(release.if).toBe('${{ !cancelled() }}');
    expect(release.permissions).toEqual({ contents: 'write' });
    expect(release.environment).toBeUndefined();
    for (const job of Object.values(builds)) {
      expect(job.permissions).toBeUndefined();
      expect(job.environment).toBe('expo');
    }
    expect(new Set(text.match(/secrets\.\w+/g))).toEqual(new Set(['secrets.EXPO_TOKEN']));
  });

  it('starts the full tests after the essential checks and the approval', () => {
    const essential = ['dependencies', 'quality', 'repository'];
    for (const id of essential) expect(needs(ci.jobs[id])).toEqual([]);
    expect(needs(ci.jobs.approval)).toEqual(essential);
    expect(ci.jobs.approval.environment).toContain("'full-tests'");
    for (const id of ['bundle', 'android', 'phone']) {
      expect(needs(ci.jobs[id])).toEqual(['approval']);
      expect(ci.jobs[id].if).toBeUndefined();
    }
  });

  it('requires every CI job, on every pull request', () => {
    expect(ci.on).toHaveProperty('pull_request', null);
    const gate = ci.jobs['ci-required'];
    expect(gate.if).toContain('always()');
    expect(needs(gate)).toEqual(Object.keys(ci.jobs).filter((id) => id !== 'ci-required').sort());
  });
});

describe('project files', () => {
  it('uses the same version everywhere', () => {
    const { version } = JSON.parse(read('package.json'));
    expect(JSON.parse(read('app.json')).version).toBe(version);
    expect(read('android/app/build.gradle')).toContain(`versionName "${version}"`);
  });

  it('keeps the TLS patch in step with the installed socket library', () => {
    const { packages } = JSON.parse(read('package-lock.json'));
    const { version } = packages['node_modules/react-native-tcp-socket'];
    expect(readdirSync(join(root, 'patches'))).toContain(`react-native-tcp-socket+${version}.patch`);
  });
});
