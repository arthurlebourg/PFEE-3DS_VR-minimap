import { fork } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MINIMAP_CONFIG } from '../src/defaultConfig.ts';
import { TOLERANCE, WEIGHTS } from './evaluate.mjs';

const MODELS_DIR = fileURLToPath(new URL('../models/', import.meta.url));
const GROUND_TRUTH = fileURLToPath(new URL('./groundTruth.json', import.meta.url));
const WORKER = fileURLToPath(new URL('./worker.mjs', import.meta.url));
const REGISTER = fileURLToPath(new URL('./register.mjs', import.meta.url));
const DEFAULT_VIEWS_DIR = fileURLToPath(new URL('./out', import.meta.url));
const WORKER_MEMORY_MB = 8192;

const TUNABLE = {
    minFloorGap: [1.0, 1.25, 1.5, 1.75, 2.0, 2.5],
    voxYThr: [0.1, 0.15, 0.2, 0.25],
    histoHeightSize: [0.1, 0.15, 0.2, 0.3],
    minPeakArea: [1, 2, 4, 8],
    minWalkableArea: [1, 3, 6, 10],
    floorOpeningRadius: [0, 3, 5, 8],
    maxSlopeDeg: [45, 50, 55, 60, 65, 70],
    stairFlatTolerance: [0.02, 0.03, 0.05, 0.08],
    maxLandingRun: [1.2, 1.6, 2.0, 2.5, 3.0],
    minStairArea: [0.05, 0.15, 0.3, 0.6],
    maxStairArea: [15, 30, 60, 100],
};
const MIN_GAIN = 0.05;

const OK = '✓';
const FAIL = '✗';
const NONE = '–';
const mark = check => check == null ? '' : check ? ` ${OK}` : ` ${FAIL}`;

function parseArgs(argv) {
    const args = {
        filters: [], overrides: {}, tune: false, rounds: 2, trueScale: false, details: false, list: false,
        views: null, md: null, csv: null, json: null, jobs: Math.max(1, availableParallelism() - 1),
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const value = () => argv[++i];
        if (arg === '--set') {
            const [key, raw] = (value() ?? '').split('=');
            if (!(key in DEFAULT_MINIMAP_CONFIG)) throw new Error(`--set: unknown parameter "${key}"`);
            args.overrides[key] = Number(raw);
        } else if (arg === '--tune') args.tune = true;
        else if (arg === '--rounds') args.rounds = Number(value());
        else if (arg === '--true-scale') args.trueScale = true;
        else if (arg === '--details') args.details = true;
        else if (arg === '--list') args.list = true;
        else if (arg === '--views') args.views = argv[i + 1] && !argv[i + 1].startsWith('--') ? value() : DEFAULT_VIEWS_DIR;
        else if (arg === '--md') args.md = value();
        else if (arg === '--csv') args.csv = value();
        else if (arg === '--json') args.json = value();
        else if (arg === '--jobs') args.jobs = Number(value());
        else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
        else args.filters.push(arg.toLowerCase());
    }
    return args;
}

function startWorker() {
    const child = fork(WORKER, [], {
        execArgv: ['--import', REGISTER, `--max-old-space-size=${WORKER_MEMORY_MB}`, '--no-deprecation'],
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    const pending = new Map();
    let nextId = 0;
    child.on('message', ({ id, ok, value, error }) => {
        const call = pending.get(id);
        pending.delete(id);
        if (ok) call.resolve(value);
        else call.reject(new Error(error));
    });
    child.on('exit', code => {
        for (const call of pending.values()) call.reject(new Error(`worker exited (code ${code}), out of memory?`));
        pending.clear();
    });
    return {
        call: (cmd, payload) => new Promise((resolve, reject) => {
            const id = nextId++;
            pending.set(id, { resolve, reject });
            child.send({ id, cmd, ...payload });
        }),
        stop: () => child.connected && child.send({ cmd: 'exit' }),
    };
}

function limiter(n) {
    let active = 0;
    const waiting = [];
    return async fn => {
        while (active >= n) await new Promise(resolve => waiting.push(resolve));
        active++;
        try {
            return await fn();
        } finally {
            active--;
            waiting.shift()?.();
        }
    };
}

const isAnnotated = truth => truth.status === 'draft' || truth.status === 'checked';
const mean = values => values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
const fixed = (value, digits = 1) => value == null ? NONE : value.toFixed(digits);
const formatSize = size => size.map(v => v < 20 ? v.toFixed(1) : v.toFixed(0)).join(' × ');

function resultRow(model) {
    const { truth, info, result, error } = model;
    const name = truth.name + (truth.status === 'draft' ? ' *' : '');
    if (truth.status === 'excluded') return [name, 'excluded (see its notes)', '', '', '', '', '', '', '', '', '', ''];
    if (!info && !error) return [name, `missing: models/${truth.file}`, '', '', '', '', '', '', '', '', '', ''];
    if (error) return [name, `failed: ${error.message.split('\n')[0]}`, '', '', '', '', '', '', '', '', '', ''];

    const annotated = isAnnotated(truth);
    const c = result.checks;
    const unit = info.unit ?? `×${Number(info.scale.toPrecision(3))}`;
    const scale = (info.autoScale !== info.scale ? `×${info.autoScale} → ` : '') + unit + mark(result.scaleOk);
    const optional = result.optional ? ` (+${result.optional})` : '';
    return [
        name,
        `${(info.triangles / 1e6).toFixed(2)} M · ${info.meshes}`,
        scale,
        formatSize(info.size),
        `${result.peakCount} → ${result.levels.length}`,
        annotated ? `${result.levels.length}/${result.required}${optional}${mark(c.floorHeights)}` : `${result.levels.length}`,
        annotated && result.withArea ? `${result.floors.filter(f => f.areaOk).length}/${result.withArea}${mark(c.floorAreas)}` : NONE,
        annotated ? `${result.foundStairs}/${result.requiredStairs}${mark(c.stairs)}` : `${result.resolved} resolved`,
        annotated ? `${result.extraStairs + result.deadEnds}${mark(c.noFakeStairs)}` : `${result.deadEnds} dead ends`,
        `${result.seconds.toFixed(0)} s`,
        fixed(result.score),
        result.verdict ?? 'not annotated',
    ];
}

const HEADERS = ['Model', 'Triangles · meshes', 'Scale', 'Size (m)', 'Peaks → floors', 'Floors', 'Floor areas',
    'Stairs found', 'Fake stairs', 'Build', 'Score', 'Verdict'];

function markdownTable(headers, rows) {
    const widths = headers.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)));
    const line = cells => `| ${cells.map((cell, i) => String(cell).padEnd(widths[i])).join(' | ')} |`;
    return [line(headers), `|${widths.map(w => '-'.repeat(w + 2)).join('|')}|`, ...rows.map(line)].join('\n');
}

function csvTable(headers, rows) {
    const cell = value => /[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value);
    return [headers, ...rows].map(row => row.map(cell).join(',')).join('\n');
}

function printDetails(model) {
    const { truth, result } = model;
    console.log(`\n## ${truth.name}`);
    for (const floor of result.floors) {
        const area = floor.area == null ? '' : `, ${floor.area} m²`;
        const found = floor.detected
            ? `found y=${floor.detected.y.toFixed(2)}, ${floor.detected.area.toFixed(0)} m²${mark(floor.areaOk)}`
            : floor.optional ? `not found (optional) ${OK}` : `not found ${FAIL}`;
        console.log(`  floor ${floor.label ?? ''} y=${floor.y}${area}: ${found}`);
    }
    const matched = new Set(result.floors.filter(f => f.detected).map(f => f.detected.id));
    for (const level of result.levels.filter(l => !matched.has(l.id))) {
        console.log(`  extra floor y=${level.y.toFixed(2)}, ${level.area.toFixed(0)} m² ${FAIL}`);
    }
    for (const stair of result.stairs) {
        const missing = stair.optional ? `not found (optional) ${OK}` : `not found ${FAIL}`;
        console.log(`  stair ${stair.label ?? ''} ${stair.from}->${stair.to} at (${stair.x}, ${stair.z}): ${stair.found ? `found ${OK}` : missing}`);
    }
    console.log(`  ${result.extraStairs} extra stairs, ${result.deadEnds} dead ends`);
}

async function buildAll(models, config, limit, options = {}) {
    await Promise.all(models.filter(m => m.info).map(model => limit(async () => {
        try {
            model.result = await model.worker.call('build', { config, ...options });
        } catch (error) {
            model.error = error;
        }
    })));
}

function printResults(models, args) {
    for (const model of models.filter(m => m.result && args.details && isAnnotated(m.truth))) printDetails(model);
    for (const model of models.filter(m => m.result?.detected)) {
        console.log(`\n## ${model.truth.name}, detected, as ground truth:\n${JSON.stringify(model.result.detected)}`);
    }
    for (const model of models.filter(m => m.result?.images)) console.log(`images: ${model.result.images}`);

    const rows = models.map(resultRow);
    const scores = models.filter(m => m.result?.score != null).map(m => m.result.score);
    console.log(`\n${markdownTable(HEADERS, rows)}`);
    console.log(`\nMean score: ${fixed(mean(scores))} / 100 over ${scores.length} annotated models. * annotation not checked yet, `
        + '(+n) optional floors.');
    if (args.md) writeFileSync(args.md, `${markdownTable(HEADERS, rows)}\n`);
    if (args.csv) writeFileSync(args.csv, `${csvTable(HEADERS, rows)}\n`);
    if (args.json) {
        const results = models.map(({ truth, info, result, error }) => ({ name: truth.name, info, result, error: error?.message }));
        writeFileSync(args.json, JSON.stringify({ tolerance: TOLERANCE, weights: WEIGHTS, results }, null, 2));
    }
}

async function tune(models, baseConfig, args, limit) {
    const tuning = models.filter(m => m.info && isAnnotated(m.truth) && !m.truth.holdout);
    const holdout = models.filter(m => m.info && isAnnotated(m.truth) && m.truth.holdout);
    if (tuning.length === 0) throw new Error('--tune: no annotated model to tune on');
    console.log(`Tuning on ${tuning.map(m => m.truth.name).join(', ')}`
        + (holdout.length ? `; checked on ${holdout.map(m => m.truth.name).join(', ')} (holdout)` : ''));

    const cache = new Map();
    const meanScore = async config => {
        const key = JSON.stringify(config);
        if (!cache.has(key)) {
            await buildAll(tuning, config, limit);
            const failed = tuning.filter(m => m.error);
            if (failed.length) throw new Error(`${failed[0].truth.name}: ${failed[0].error.message}`);
            cache.set(key, mean(tuning.map(m => m.result.score)));
        }
        return cache.get(key);
    };

    let best = { config: baseConfig, score: await meanScore(baseConfig) };
    const startScore = best.score;
    console.log(`\nStart: mean score ${best.score.toFixed(1)}`);
    for (let round = 1; round <= args.rounds; round++) {
        let changed = false;
        console.log(`\nPass ${round}`);
        for (const [param, values] of Object.entries(TUNABLE)) {
            if (param in args.overrides) continue;
            const tried = [];
            for (const value of values) {
                const config = { ...best.config, [param]: value };
                const score = await meanScore(config);
                tried.push({ value, score });
                if (score > best.score + MIN_GAIN) {
                    best = { config, score };
                    changed = true;
                }
            }
            const line = tried.map(t => `${t.value}: ${t.score.toFixed(1)}${t.value === best.config[param] ? '*' : ''}`).join('  ');
            console.log(`  ${param.padEnd(20)} ${line}`);
        }
        if (!changed) break;
    }

    const scored = [...tuning, ...holdout];
    await buildAll(scored, baseConfig, limit);
    const before = new Map(scored.map(m => [m, m.result?.score]));
    await buildAll(scored, best.config, limit);
    const rows = scored.map(m => [m.truth.name + (m.truth.holdout ? ' (holdout)' : ''), fixed(before.get(m)), fixed(m.result?.score), m.result?.verdict ?? NONE]);
    console.log(`\n${markdownTable(['Model', 'Current parameters', 'Tuned parameters', 'Verdict'], rows)}`);
    console.log(`\nMean score on the tuning models: ${startScore.toFixed(1)} -> ${best.score.toFixed(1)}`);

    const changes = Object.keys(TUNABLE).filter(p => best.config[p] !== baseConfig[p]);
    if (changes.length === 0) console.log('The current parameters are already the best tried.');
    else {
        console.log('Parameters to change in src/defaultConfig.ts:');
        for (const p of changes) console.log(`  ${p}: ${baseConfig[p]} -> ${best.config[p]}`);
    }
    return scored;
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const config = { ...DEFAULT_MINIMAP_CONFIG, ...args.overrides };
    const { models: truths } = JSON.parse(readFileSync(GROUND_TRUTH, 'utf8'));
    const selected = truths.filter(t => args.filters.length === 0
        || args.filters.some(f => t.name.toLowerCase().includes(f) || t.file.toLowerCase().includes(f)));
    if (Object.keys(args.overrides).length) console.log('Parameters changed:', args.overrides);

    const models = selected.filter(t => !args.tune || isAnnotated(t)).map(truth => ({ truth, path: MODELS_DIR + truth.file }));
    const present = models.filter(m => m.truth.status !== 'excluded' && existsSync(m.path));
    const limit = limiter(args.jobs);
    console.log(`Loading ${present.length} models (${args.jobs} at a time)…`);
    for (const model of present) model.worker = startWorker();
    try {
        await Promise.all(present.map(model => limit(async () => {
            try {
                model.info = await model.worker.call('init', { truth: model.truth, path: model.path, trueScale: args.trueScale });
            } catch (error) {
                model.error = error;
            }
        })));

        if (args.tune) await tune(models, config, args, limit);
        else {
            await buildAll(models, config, limit, { views: args.views, list: args.list });
            printResults(models, args);
        }
    } finally {
        for (const model of present) model.worker.stop();
    }
}

await main();
