#!/usr/bin/ucode
// Divine-Talaria usage statistics: what went through shoes, per hour, day
// and month, for the charts on the Traffic page.
//
//   stats.uc sample   add the traffic since the last sample (stats.sh, every minute)
//   stats.uc save     write the counts to flash
//
// shoes' controller API reports totals since shoes started; each sample adds
// the growth since the previous one. When the total went down, shoes was
// restarted, and the new total is all growth.
//
// The working copy lives in RAM; it goes to flash at most once an hour and
// when the service stops, so the flash is not worn by the minute.

'use strict';

import { readfile, writefile, rename, mkdir, popen, unlink } from 'fs';
import { cursor } from 'uci';

const PKG = 'divine-talaria';
const RAM = '/var/run/divine-talaria/stats.json';
const FLASH = '/etc/divine-talaria/stats.json';
const SECRET = '/etc/divine-talaria/api_secret';
const KEEP = { hour: 48, day: 62, month: 24 };

function load(path) {
	try {
		return json(readfile(path) ?? '');
	}
	catch (e) {
		return null;
	}
}

function store(path, data) {
	writefile(path + '.tmp', sprintf('%J', data));
	rename(path + '.tmp', path);
}

function totals() {
	const secret = trim(readfile(SECRET) ?? '');
	if (!secret)
		return null;
	const uci = cursor();
	uci.load(PKG);
	const port = uci.get(PKG, 'main', 'api_port') || '9091';
	const p = popen(`uclient-fetch -q -O - -T 6 --header='Authorization: Bearer ${replace(secret, /'/g, '')}' ` +
		`http://127.0.0.1:${+port}/connections 2>/dev/null`);
	if (!p)
		return null;
	const out = p.read('all');
	p.close();
	try {
		const c = json(out ?? '');
		return { up: +(c.uploadTotal ?? 0), down: +(c.downloadTotal ?? 0) };
	}
	catch (e) {
		return null;
	}
}

function keys_of(t) {
	const tm = localtime(t);
	const d = sprintf('%04d-%02d-%02d', tm.year, tm.mon, tm.mday);
	return {
		hour: sprintf('%s %02d', d, tm.hour),
		day: d,
		month: sprintf('%04d-%02d', tm.year, tm.mon),
	};
}

function prune(o, n) {
	const k = sort(keys(o));
	for (let i = 0; i < length(k) - n; i++)
		delete o[k[i]];
}

// The working copy, or the saved one at boot, or a fresh one.
function state() {
	let s = load(RAM) ?? load(FLASH) ?? {};
	for (let b in keys(KEEP))
		if (type(s[b]) != 'object')
			s[b] = {};
	return s;
}

function save(s) {
	mkdir('/etc/divine-talaria', 0700);
	store(FLASH, { hour: s.hour, day: s.day, month: s.month });
	s.saved = time();
	store(RAM, s);
}

function sample() {
	mkdir('/var/run/divine-talaria', 0700);
	const s = state();
	const now = time();
	const t = totals();

	if (t) {
		if (s.last) {
			const up = (t.up >= s.last.up) ? t.up - s.last.up : t.up;
			const down = (t.down >= s.last.down) ? t.down - s.last.down : t.down;
			if (up || down) {
				const k = keys_of(now);
				for (let b in keys(KEEP)) {
					const v = s[b][k[b]] ?? [ 0, 0 ];
					s[b][k[b]] = [ v[0] + up, v[1] + down ];
					prune(s[b], KEEP[b]);
				}
			}
		}
		s.last = t;
	}

	if (!s.saved || keys_of(s.saved).hour != keys_of(now).hour)
		save(s);
	else
		store(RAM, s);
}

switch (ARGV[0]) {
case 'sample':
	sample();
	break;
case 'save':
	save(state());
	break;
case 'reset':
	unlink(RAM);
	unlink(FLASH);
	break;
default:
	warn('usage: stats.uc sample|save|reset\n');
	exit(1);
}
