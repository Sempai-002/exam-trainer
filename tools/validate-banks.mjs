#!/usr/bin/env node
/* ============================================================
ЭКЗАМЕН-ТРЕНАЖЁР · tools/validate-banks.mjs
------------------------------------------------------------
Ревизор банка вопросов для модели A («репозиторий = админка»).
Проверяет data/bank-*.js по тем же правилам, что применяет
js/storage.js в браузере, — чтобы правка админа не потеряла
данные молча при санитизации и не сломала билет.

Запуск (нужен Node 18+, зависимостей нет):
  node tools/validate-banks.mjs
  node tools/validate-banks.mjs --strict        предупреждения = ошибки
  node tools/validate-banks.mjs --json bank.json
  node tools/validate-banks.mjs --json new.json --json more.json

Коды возврата: 0 — чисто, 1 — есть ошибки (или предупреждения
при --strict). Это позволяет GitHub Actions блокировать PR.

Что считается ОШИБКОЙ (данные потеряются или билет сломается):
· файл не читается / синтаксис JS неверен;
· нет ни одного предмета, дубли id предметов, предметов > 24;
· предмет без названия, id вне [a-zA-Z0-9_-]{1,40};
· вопросов > 1000, тем > 12;
· вопрос без текста, вариантов < 2 или > 10, пустой вариант;
· ключ пуст, содержит не целые числа или индексы вне массива;
· дубли id вопросов внутри предмета;
· код ИД вне допустимого набора;
· цвет не #rrggbb (санитайзер подменит на первый из палитры);
· текст длиннее лимита (санитайзер обрежет).

Что считается ПРЕДУПРЕЖДЕНИЕМ (работать будет, но лучше поправить):
· вопрос не попал ни в одну тему;
· диапазоны тем пересекаются;
· одинаковый текст у двух вопросов;
· одинаковые варианты внутри вопроса;
· пробелы по краям или управляющие символы — санитайзер их уберёт;
· warn: 1 без пояснения ex;
· встроенный предмет помечен builtin: false (или наоборот).
============================================================ */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DATA_DIR = path.join(ROOT, 'data');

/* ---------- Правила: зеркало CONFIG из js/config.js ---------- */
const LIMITS = {
  subjects: 24,
  questions: 1000,
  options: 10,
  text: 2000,
  name: 80,
  code: 16,
  topics: 12,
  topicName: 40
};
const K_SET = ['З1', 'З2', 'У1', 'У2', 'Н1', 'Н2'];
const BUILTIN_IDS = ['it', 'se', 'pis'];
const ID_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
/* Та же регулярка, что в U.cleanText */
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/* ---------- Отчёт ---------- */
const errors = [];
const warnings = [];
const stats = [];

const err = (where, msg) => errors.push({ where, msg });
const warn = (where, msg) => warnings.push({ where, msg });

const cleanText = v => (typeof v === 'string' ? v.replace(CTRL_RE, '').slice(0, LIMITS.text) : '');
const norm = s => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const isInt = n => Number.isInteger(n);
const plural = (n, a, b, c) => {
  const m = n % 100;
  if (m >= 11 && m <= 14) return c;
  const d = n % 10;
  return d === 1 ? a : (d >= 2 && d <= 4 ? b : c);
};

/* ============================================================
   ЗАГРУЗКА БАНКОВ
   Файлы — обычные IIFE-скрипты вида (function(global){…})(window).
   Исполняем их в песочнице vm с подставным window: ровно так же,
   как это делает браузер, но без DOM и без сети.
   ============================================================ */
function loadBanks() {
  if (!fs.existsSync(DATA_DIR)) {
    err('data/', 'папка не найдена — запускать нужно из корня проекта');
    return {};
  }
  const files = fs.readdirSync(DATA_DIR)
    .filter(f => /^bank-.*\.js$/i.test(f))
    .sort();

  if (!files.length) {
    err('data/', 'не найдено ни одного файла bank-*.js');
    return {};
  }

  /* Один контекст на все файлы: BANKS накапливается, как в браузере */
  const sandbox = { console: { log() {}, warn() {}, error() {}, info() {} } };
  sandbox.window = sandbox;
  vm.createContext(sandbox);

  for (const file of files) {
    const full = path.join(DATA_DIR, file);
    let code;
    try {
      code = fs.readFileSync(full, 'utf8');
    } catch (e) {
      err(file, 'не удалось прочитать: ' + e.message);
      continue;
    }
    try {
      vm.runInContext(code, sandbox, { filename: file, timeout: 5000 });
    } catch (e) {
      err(file, 'ошибка выполнения JS: ' + e.message);
      continue;
    }
    const expected = file.replace(/^bank-/i, '').replace(/\.js$/i, '');
    const bank = sandbox.BANKS && sandbox.BANKS[expected];
    if (!bank) {
      err(file, `ожидался window.BANKS.${expected}, но он не создан`);
      continue;
    }
    if (bank.id !== expected) {
      warn(file, `id предмета «${bank.id}» не совпадает с именем файла («${expected}»)`);
    }
  }
  return sandbox.BANKS || {};
}

/* ============================================================
   ПРОВЕРКА ТЕМ
   ============================================================ */
function checkTopics(subject, label) {
  const topics = Array.isArray(subject.topics) ? subject.topics : [];
  if (topics.length > LIMITS.topics) {
    err(label, `тем ${topics.length}, лимит ${LIMITS.topics} — лишние будут отброшены`);
  }
  const ranges = [];
  topics.forEach((t, i) => {
    const at = `${label} · тема ${i + 1}`;
    if (!t || typeof t !== 'object') { err(at, 'тема не объект'); return; }
    const name = cleanText(t.name).trim();
    if (!name) err(at, 'пустое название темы');
    if (typeof t.name === 'string' && t.name.length > LIMITS.topicName) {
      err(at, `название длиннее ${LIMITS.topicName} символов — будет обрезано`);
    }
    if (!isInt(t.a) || t.a < 1 || !isInt(t.b) || t.b < 1) {
      err(at, 'границы a/b должны быть целыми ≥ 1');
      return;
    }
    if (t.a > t.b) { err(at, `диапазон перевёрнут: a=${t.a} > b=${t.b}`); return; }
    if (!COLOR_RE.test(String(t.color))) {
      err(at, `цвет «${t.color}» не #rrggbb — будет подменён`);
    }
    ranges.push({ a: t.a, b: t.b, name });
  });

  /* Пересечения диапазонов */
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      const x = ranges[i], y = ranges[j];
      if (x.a <= y.b && y.a <= x.b) {
        warn(label, `темы «${x.name}» и «${y.name}» пересекаются (${x.a}–${x.b} и ${y.a}–${y.b})`);
      }
    }
  }
  return ranges;
}

/* ============================================================
   ПРОВЕРКА ВОПРОСА
   ============================================================ */
function checkQuestion(q, id, label) {
  const at = `${label} · №${id}`;
  if (!q || typeof q !== 'object') { err(at, 'вопрос не объект'); return null; }

  /* Текст */
  if (typeof q.t !== 'string' || !q.t.trim()) {
    err(at, 'пустой текст вопроса');
    return null;
  }
  if (q.t.length > LIMITS.text) {
    err(at, `текст ${q.t.length} символов, лимит ${LIMITS.text} — будет обрезан`);
  }
  if (q.t !== q.t.trim()) warn(at, 'пробелы по краям текста — санитайзер их уберёт');
  if (CTRL_RE.test(q.t)) { CTRL_RE.lastIndex = 0; warn(at, 'управляющие символы в тексте'); }
  CTRL_RE.lastIndex = 0;
  if (q.t.trim().length < 8) warn(at, 'подозрительно короткий текст');

  /* Варианты */
  if (!Array.isArray(q.o)) { err(at, 'варианты o не массив'); return null; }
  if (q.o.length < 2) { err(at, `вариантов ${q.o.length}, нужно минимум 2`); return null; }
  if (q.o.length > LIMITS.options) {
    err(at, `вариантов ${q.o.length}, лимит ${LIMITS.options} — лишние будут отброшены`);
  }
  const opts = q.o.slice(0, LIMITS.options);
  let badOpt = false;
  opts.forEach((o, i) => {
    if (typeof o !== 'string' || !o.trim()) {
      err(at, `вариант ${i + 1} пуст — вопрос будет отброшен целиком`);
      badOpt = true;
      return;
    }
    if (o.length > LIMITS.text) err(at, `вариант ${i + 1} длиннее ${LIMITS.text} символов`);
    if (o !== o.trim()) warn(at, `вариант ${i + 1}: пробелы по краям`);
  });
  if (badOpt) return null;

  const seenOpt = new Map();
  opts.forEach((o, i) => {
    const k = norm(o);
    if (seenOpt.has(k)) warn(at, `варианты ${seenOpt.get(k) + 1} и ${i + 1} одинаковы`);
    else seenOpt.set(k, i);
  });

  /* Ключ */
  if (!Array.isArray(q.c) || !q.c.length) {
    err(at, 'ключ c пуст — вопрос будет отброшен');
    return null;
  }
  const key = [];
  q.c.forEach(ci => {
    if (!isInt(ci)) { err(at, `ключ содержит не целое: ${JSON.stringify(ci)}`); return; }
    if (ci < 0 || ci >= opts.length) {
      err(at, `ключ ${ci} вне массива вариантов (0…${opts.length - 1})`);
      return;
    }
    if (key.includes(ci)) warn(at, `ключ ${ci} продублирован`);
    else key.push(ci);
  });
  if (!key.length) return null;

  /* Код ИД и флаги */
  if (!K_SET.includes(q.k)) {
    err(at, `код ИД «${q.k}» вне набора ${K_SET.join('/')} — будет заменён на ${K_SET[0]}`);
  }
  if (q.m !== undefined && q.m !== 0 && q.m !== 1) {
    warn(at, `флаг m = ${JSON.stringify(q.m)}, ожидается 0 или 1`);
  }
  if (q.warn && !cleanText(q.ex).trim()) {
    warn(at, 'помечен как спорный (warn), но без пояснения ex');
  }
  ['ex', 'src'].forEach(f => {
    if (q[f] !== undefined && typeof q[f] !== 'string') err(at, `поле ${f} должно быть строкой`);
    else if (typeof q[f] === 'string' && q[f].length > LIMITS.text) {
      err(at, `поле ${f} длиннее ${LIMITS.text} символов`);
    }
  });

  return { id, t: norm(q.t), multi: key.length > 1 };
}

/* ============================================================
   ПРОВЕРКА ПРЕДМЕТА
   ============================================================ */
function checkSubject(subject, label) {
  if (!subject || typeof subject !== 'object') { err(label, 'предмет не объект'); return; }

  const name = cleanText(subject.name).trim();
  if (!name) { err(label, 'пустое название предмета'); return; }
  if (typeof subject.name === 'string' && subject.name.length > LIMITS.name) {
    err(label, `название длиннее ${LIMITS.name} символов — будет обрезано`);
  }
  if (!ID_RE.test(String(subject.id))) {
    err(label, `id «${subject.id}» вне шаблона [a-zA-Z0-9_-]{1,40} — будет перегенерирован`);
  }
  if (typeof subject.code === 'string' && subject.code.length > LIMITS.code) {
    err(label, `код длиннее ${LIMITS.code} символов — будет обрезан`);
  }
  if (!COLOR_RE.test(String(subject.color))) {
    err(label, `цвет «${subject.color}» не #rrggbb — будет подменён`);
  }

  const builtinExpected = BUILTIN_IDS.includes(subject.id);
  if (builtinExpected && subject.builtin !== true) {
    warn(label, 'встроенный предмет без builtin: true — пропадёт кнопка «Сбросить к эталону»');
  }
  if (!builtinExpected && subject.builtin === true) {
    warn(label, 'builtin: true у незнакомого id — сброс к эталону работать не будет');
  }

  const ranges = checkTopics(subject, label);

  const qs = Array.isArray(subject.questions) ? subject.questions : [];
  if (!qs.length) warn(label, 'в предмете нет вопросов — билет не соберётся');
  if (qs.length > LIMITS.questions) {
    err(label, `вопросов ${qs.length}, лимит ${LIMITS.questions} — лишние будут отброшены`);
  }

  const ids = new Set();
  const texts = new Map();
  const covered = new Set();
  let multi = 0;
  let ok = 0;

  qs.slice(0, LIMITS.questions).forEach((q, i) => {
    const id = isInt(q && q.id) && q.id > 0 ? q.id : i + 1;
    if (!isInt(q && q.id) || q.id < 1) {
      err(`${label} · позиция ${i + 1}`, 'нет корректного id — будет присвоен по порядку');
    }
    if (ids.has(id)) err(`${label} · №${id}`, 'дубль id — второй вопрос будет отброшен');
    ids.add(id);

    const res = checkQuestion(q, id, label);
    if (!res) return;
    ok++;
    if (res.multi) multi++;
    if (texts.has(res.t)) warn(`${label} · №${id}`, `текст совпадает с вопросом №${texts.get(res.t)}`);
    else texts.set(res.t, id);
    if (ranges.some(r => id >= r.a && id <= r.b)) covered.add(id);
  });

  const uncovered = [...ids].filter(id => !covered.has(id));
  if (ranges.length && uncovered.length) {
    const list = uncovered.slice(0, 12).join(', ') + (uncovered.length > 12 ? '…' : '');
    warn(label, `${uncovered.length} ${plural(uncovered.length, 'вопрос', 'вопроса', 'вопросов')} вне тем (${list}) — попадут в «Без темы»`);
  }

  stats.push({ label, name, total: qs.length, ok, multi, topics: ranges.length });
}

/* ============================================================
   ИМПОРТНЫЙ JSON (то, что админ готовит для кнопки «Импорт»)
   ============================================================ */
function checkJsonFile(file) {
  const label = path.basename(file);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    err(label, 'не удалось прочитать: ' + e.message);
    return;
  }
  if (Buffer.byteLength(raw, 'utf8') > 2 * 1024 * 1024) {
    err(label, 'файл больше 2 МБ — браузер отклонит импорт');
    return;
  }
  let data;
  try {
    data = JSON.parse(raw, (k, v) =>
      (k === '__proto__' || k === 'constructor' || k === 'prototype') ? undefined : v);
  } catch (e) {
    err(label, 'неверный JSON: ' + e.message);
    return;
  }

  if (Array.isArray(data)) {
    /* Массив вопросов — добавление в текущий предмет */
    const pseudo = {
      id: 'jsonimport', name: label, code: 'БАНК', color: '#22d3ee',
      builtin: false, topics: [],
      questions: data.map((q, i) => Object.assign({}, q, { id: isInt(q && q.id) && q.id > 0 ? q.id : i + 1 }))
    };
    checkSubject(pseudo, label + ' (массив вопросов)');
    return;
  }
  if (data && typeof data === 'object' && Array.isArray(data.questions)) {
    /* Готовый предмет: id и builtin подставляет импортёр */
    const pseudo = Object.assign({}, data, {
      id: ID_RE.test(String(data.id)) ? data.id : 'jsonimport',
      builtin: false,
      questions: data.questions.map((q, i) =>
        Object.assign({}, q, { id: isInt(q && q.id) && q.id > 0 ? q.id : i + 1 }))
    });
    checkSubject(pseudo, label + ' (предмет)');
    return;
  }
  err(label, 'ожидается массив вопросов или объект с полем questions');
}

/* ============================================================
   ЗАПУСК
   ============================================================ */
function usage() {
  console.log(`
Ревизор банка «Экзамен-тренажёр»

  node tools/validate-banks.mjs [--strict] [--json <файл>]…

  --strict   предупреждения тоже считаются провалом проверки
  --json     проверить импортный JSON (можно несколько раз)
  --help     эта справка
`);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) { usage(); return 0; }

  const strict = argv.includes('--strict');
  const jsonFiles = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') {
      const f = argv[++i];
      if (!f) { console.log('[X] после --json нужен путь к файлу'); return 1; }
      jsonFiles.push(path.resolve(process.cwd(), f));
    }
  }

  console.log('==================================================');
  console.log(' ЭКЗАМЕН-ТРЕНАЖЁР · ревизор банка');
  console.log('==================================================');
  console.log('Корень: ' + ROOT);
  console.log('');

  const banks = loadBanks();
  const ids = Object.keys(banks);

  if (ids.length > LIMITS.subjects) {
    err('data/', `предметов ${ids.length}, лимит ${LIMITS.subjects}`);
  }
  const seen = new Set();
  ids.forEach(key => {
    const s = banks[key];
    const sid = String(s && s.id);
    if (seen.has(sid)) err('data/', `дубль id предмета «${sid}»`);
    seen.add(sid);
    checkSubject(s, `data/bank-${key}.js`);
  });
  BUILTIN_IDS.forEach(id => {
    if (!seen.has(id)) err('data/', `нет встроенного предмета «${id}» — сайт уйдёт на аварийный банк`);
  });

  jsonFiles.forEach(checkJsonFile);

  /* ---------- Отчёт ---------- */
  if (stats.length) {
    console.log('ПРЕДМЕТЫ');
    stats.forEach(s => {
      console.log(`  ${s.ok === s.total ? '[OK]' : '[!!]'} ${s.name}`);
      console.log(`       ${s.ok}/${s.total} ${plural(s.total, 'вопрос', 'вопроса', 'вопросов')} валидно · multi: ${s.multi} · тем: ${s.topics}`);
    });
    console.log('');
  }

  if (warnings.length) {
    console.log('ПРЕДУПРЕЖДЕНИЯ (' + warnings.length + ')');
    warnings.forEach(w => console.log(`  [!]  ${w.where} — ${w.msg}`));
    console.log('');
  }
  if (errors.length) {
    console.log('ОШИБКИ (' + errors.length + ')');
    errors.forEach(e => console.log(`  [X]  ${e.where} — ${e.msg}`));
    console.log('');
  }

  const totalQ = stats.reduce((n, s) => n + s.total, 0);
  const totalOk = stats.reduce((n, s) => n + s.ok, 0);
  console.log('--------------------------------------------------');
  console.log(`ИТОГ: ${stats.length} ${plural(stats.length, 'предмет', 'предмета', 'предметов')}, `
    + `${totalOk}/${totalQ} ${plural(totalQ, 'вопрос', 'вопроса', 'вопросов')} валидно, `
    + `ошибок ${errors.length}, предупреждений ${warnings.length}`);

  if (errors.length) { console.log('ПРОВЕРКА ПРОВАЛЕНА'); return 1; }
  if (strict && warnings.length) { console.log('ПРОВЕРКА ПРОВАЛЕНА (--strict)'); return 1; }
  console.log('ПРОВЕРКА ПРОЙДЕНА');
  return 0;
}

process.exitCode = main();