#!/usr/bin/env node
// Experiment harness: screenshots-only (A) vs layout-probe skill (B).
//
//   node experiment/run.mjs --setup B --model sonnet [--runs 1] [--budget 3] [--iteration 1]
//   node experiment/run.mjs --grade-only <run-dir>          # re-grade an existing run
//
// Each run gets a fresh sandbox (pages copied without answers.json), runs
// `claude -p` with the same prompt, then grades findings.json against
// testbed/answers.json. Output layout follows skill-creator's benchmark
// convention so its aggregate_benchmark.py works:
//   experiment/runs/iteration-N/eval-0-testbed/<config>/run-K/{grading.json,timing.json,...}
// config: with_skill (B) | without_skill (A).
import { spawnSync } from 'node:child_process';
import { mkdirSync, cpSync, writeFileSync, readFileSync, existsSync, readdirSync, chmodSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const answers = JSON.parse(readFileSync(join(ROOT, 'testbed/answers.json'), 'utf8'));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

export function grade(findings) {
  const exps = [];
  const used = new Set();
  for (const [file, spec] of Object.entries(answers.files)) {
    for (const b of spec.bugs) {
      const hit = findings.findIndex((f) => f.file === file && f.category === b.category);
      if (hit >= 0) findings.forEach((f, i) => { if (f.file === file && f.category === b.category) used.add(i); });
      exps.push({ text: `${file}: ${b.id} (${b.category}${b.compositing ? ', compositing' : ''})`, passed: hit >= 0, evidence: hit >= 0 ? findings[hit].description : 'not reported' });
    }
  }
  const falseAlarms = findings.filter((_, i) => !used.has(i));
  const onControls = falseAlarms.filter((f) => answers.files[f.file]?.control);
  const passed = exps.filter((e) => e.passed).length;
  return {
    expectations: exps,
    summary: { passed, failed: exps.length - passed, total: exps.length, pass_rate: Math.round((passed / exps.length) * 1000) / 1000 },
    false_alarms: falseAlarms.length,
    false_alarms_on_controls: onControls.length,
    false_alarm_list: falseAlarms,
  };
}

function setupSandbox(dir, setup) {
  mkdirSync(join(dir, 'site'), { recursive: true });
  mkdirSync(join(dir, 'shots'), { recursive: true });
  mkdirSync(join(dir, 'bin'), { recursive: true });
  for (const f of readdirSync(join(ROOT, 'testbed'))) if (f !== 'answers.json') cpSync(join(ROOT, 'testbed', f), join(dir, 'site', f));
  cpSync(join(HERE, `TOOLS.${setup}.md`), join(dir, 'TOOLS.md'));
  const wrap = (name, target) => { writeFileSync(join(dir, 'bin', name), `#!/bin/sh\nexec node ${target} "$@"\n`); chmodSync(join(dir, 'bin', name), 0o755); };
  if (setup === 'A') wrap('screenshot', join(HERE, 'tools/screenshot.mjs'));
  else {
    wrap('layout-probe', join(ROOT, 'bin/layout-probe.mjs'));
    mkdirSync(join(dir, '.claude/skills/layout-probe'), { recursive: true });
    cpSync(join(ROOT, 'skill/SKILL.md'), join(dir, '.claude/skills/layout-probe/SKILL.md'));
  }
  // project settings: deny reading page source in both setups
  mkdirSync(join(dir, '.claude'), { recursive: true });
  writeFileSync(join(dir, '.claude/settings.json'), JSON.stringify({ permissions: { deny: ['Read(./site/**)'] } }, null, 2));
}

function runOne({ setup, model, budget, runDir }) {
  const sb = join(runDir, 'sandbox');
  setupSandbox(sb, setup);
  const prompt = readFileSync(opt('prompt', join(HERE, 'prompt.md')), 'utf8');
  const tool = setup === 'A' ? 'screenshot' : 'layout-probe';
  const cli = ['-p', prompt, '--model', model, '--output-format', 'json', '--no-session-persistence',
    '--setting-sources', 'project', '--strict-mcp-config', '--max-budget-usd', String(budget),
    '--tools', 'Bash,Read,Write,Skill,Glob',
    '--allowedTools', `Bash(${tool}:*)`, `Bash(${tool} *)`, 'Bash(cat TOOLS.md)', 'Read', 'Write', 'Skill', 'Glob',
    '--disallowedTools', 'Read(./site/**)'];
  const t0 = Date.now();
  const r = spawnSync('claude', cli, { cwd: sb, encoding: 'utf8', env: { ...process.env, PATH: `${join(sb, 'bin')}:${process.env.PATH}` }, maxBuffer: 64 << 20, timeout: 30 * 60 * 1000 });
  const wall = (Date.now() - t0) / 1000;
  writeFileSync(join(runDir, 'claude-stdout.json'), r.stdout || '');
  if (r.stderr) writeFileSync(join(runDir, 'claude-stderr.txt'), r.stderr);
  let res = {};
  try { res = JSON.parse(r.stdout); } catch {}
  const u = res.usage || {};
  const tokens = (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  writeFileSync(join(runDir, 'timing.json'), JSON.stringify({ total_duration_seconds: wall, total_tokens: tokens, usage: u, total_cost_usd: res.total_cost_usd, num_turns: res.num_turns, duration_api_ms: res.duration_api_ms }, null, 2));
  return gradeRun(runDir, { setup, model, wall, tokens, cost: res.total_cost_usd, turns: res.num_turns, isError: res.is_error, subtype: res.subtype });
}

function gradeRun(runDir, meta) {
  const fp = join(runDir, 'sandbox/findings.json');
  let findings = [];
  try { findings = JSON.parse(readFileSync(fp, 'utf8')); } catch (e) { meta.findingsError = e.code === 'ENOENT' ? 'findings.json not written' : 'findings.json invalid: ' + e.message.split('\n')[0]; }
  const g = grade(findings);
  if (!meta.wall && existsSync(join(runDir, 'timing.json'))) {
    const t = JSON.parse(readFileSync(join(runDir, 'timing.json'), 'utf8'));
    Object.assign(meta, { wall: t.total_duration_seconds, tokens: t.total_tokens, cost: t.total_cost_usd, turns: t.num_turns });
  }
  // no timing block here: aggregate_benchmark then reads time + tokens from timing.json
  const grading = { ...g, execution_metrics: { total_tool_calls: meta.turns || 0 }, run: meta };
  writeFileSync(join(runDir, 'grading.json'), JSON.stringify(grading, null, 2));
  return grading;
}

if (args[0] === '--grade-only') {
  const g = gradeRun(resolve(args[1]), {});
  console.log(JSON.stringify({ summary: g.summary, false_alarms: g.false_alarms, false_alarms_on_controls: g.false_alarms_on_controls, run: g.run }, null, 2));
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const setup = opt('setup', 'B').toUpperCase();
  const model = opt('model', 'sonnet');
  const runs = +opt('runs', 1), budget = +opt('budget', 3), it = opt('iteration', '1'); // --prompt FILE overrides prompt.md (smoke tests)
  const config = setup === 'B' ? 'with_skill' : 'without_skill';
  const base = join(HERE, 'runs', `iteration-${it}`, 'eval-0-testbed');
  mkdirSync(base, { recursive: true });
  writeFileSync(join(base, 'eval_metadata.json'), JSON.stringify({ eval_id: 0, eval_name: 'testbed', prompt: readFileSync(join(HERE, 'prompt.md'), 'utf8') }, null, 2));
  for (let k = 1; k <= runs; k++) {
    let n = k; while (existsSync(join(base, `${config}-${model}`, `run-${n}`))) n++;
    const runDir = join(base, `${config}-${model}`, `run-${n}`);
    mkdirSync(runDir, { recursive: true });
    console.error(`setup ${setup} model ${model} -> ${runDir}`);
    const g = runOne({ setup, model, budget, runDir });
    console.log(JSON.stringify({ setup, model, run: n, found: `${g.summary.passed}/${g.summary.total}`, false_alarms: g.false_alarms, on_controls: g.false_alarms_on_controls, wall_s: g.run.wall, tokens: g.run.tokens, cost_usd: g.run.cost, turns: g.run.turns, missed: g.expectations.filter((e) => !e.passed).map((e) => e.text) }, null, 2));
  }
}
