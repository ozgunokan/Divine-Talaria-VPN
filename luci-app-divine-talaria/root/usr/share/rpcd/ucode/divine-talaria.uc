// Divine-Talaria: the ubus object the LuCI app talks to (rpcd-mod-ucode).
// The Settings page edits UCI directly; this covers what does not fit a UCI
// form: status, importing/editing servers, connect/disconnect, the log.

'use strict';

import { readfile, popen, access } from 'fs';
import { cursor } from 'uci';
import { connect } from 'ubus';
import { parse as link_parse } from '/usr/share/divine-talaria/links.uc';

const PKG = 'divine-talaria';
const INIT = '/etc/init.d/divine-talaria';

const TYPES = [ 'vless', 'vmess', 'trojan', 'shadowsocks', 'hysteria2', 'tuic' ];
const QUIC_TYPES = [ 'hysteria2', 'tuic' ];
const SS_CIPHERS = [ 'aes-128-gcm', 'aes-256-gcm', 'chacha20-ietf-poly1305',
	'2022-blake3-aes-128-gcm', '2022-blake3-aes-256-gcm', '2022-blake3-chacha20-ietf-poly1305' ];
const VMESS_CIPHERS = [ 'aes-128-gcm', 'chacha20-poly1305', 'none' ];

// Everything a node can hold besides 'type'.
const NODE_FIELDS = [ 'label', 'address', 'port', 'uuid', 'password', 'cipher',
	'network', 'path', 'host', 'xhttp_mode', 'security', 'sni', 'alpn', 'insecure',
	'flow', 'public_key', 'short_id', 'obfs_password', 'hop_ports', 'udp_relay_mode' ];

function shellquote(s) {
	return `'${replace(s, "'", "'\\''")}'`;
}

function cmd(c) {
	const p = popen(c);
	if (!p)
		return '';
	const out = p.read('all') ?? '';
	p.close();
	return out;
}

function num(s) {
	return +(trim(s ?? '') || 0);
}

function as_list(v) {
	if (v == null || v == '')
		return [];
	return type(v) == 'array' ? v : [ v ];
}

function node_view(s) {
	const n = { id: s['.name'] };
	for (let k in NODE_FIELDS)
		if (s[k] != null)
			n[k] = s[k];
	n.type = s.type ?? 'vless';
	if (s.url) {
		// A hand-written 'url' option: show the fields parsed from it.
		try {
			const p = link_parse(s.url);
			for (let k in keys(p))
				if (n[k] == null)
					n[k] = p[k];
		}
		catch (e) {
			n.url_error = e.message;
		}
	}
	if (n.alpn != null)
		n.alpn = as_list(n.alpn);
	return n;
}

function nodes(uci) {
	const list = [];
	uci.foreach(PKG, 'node', s => { push(list, node_view(s)); });
	return list;
}

function group_view(uci, s) {
	const g = {
		id: s['.name'],
		kind: 'group',
		label: s.label,
		type: s.type ?? 'url-test',
		members: [],
	};
	for (let id in as_list(s.member)) {
		const n = uci.get_all(PKG, id);
		if (n && n['.type'] == 'node')
			push(g.members, { id: id, label: n.label ?? `${n.address}:${n.port}` });
	}
	return g;
}

function groups(uci) {
	const list = [];
	uci.foreach(PKG, 'group', s => { push(list, group_view(uci, s)); });
	return list;
}

// The node or group 'main.server' points at, or null.
function target_view(uci, id) {
	const s = id ? uci.get_all(PKG, id) : null;
	if (!s)
		return null;
	if (s['.type'] == 'node')
		return node_view(s);
	if (s['.type'] == 'group')
		return group_view(uci, s);
	return null;
}

// Is node 'id' the active target, or a member of the active group?
function node_in_use(uci, id) {
	const cur = uci.get(PKG, 'main', 'server');
	if (cur == id)
		return true;
	return uci.get(PKG, cur ?? '') == 'group' &&
		(id in as_list(uci.get(PKG, cur, 'member')));
}

function service_state() {
	const st = { running: false };
	const bus = connect();
	if (!bus)
		return st;
	const res = bus.call('service', 'list', { name: PKG }) ?? {};
	const inst = res[PKG]?.instances?.shoes;
	if (inst) {
		st.running = !!inst.running;
		st.pid = inst.pid;
	}
	bus.disconnect();
	return st;
}

function proc_uptime(pid) {
	if (!pid)
		return null;
	const stat = readfile(`/proc/${pid}/stat`);
	const up = readfile('/proc/uptime');
	if (!stat || !up)
		return null;
	// field 22: start time in clock ticks (CLK_TCK=100)
	const f = split(trim(substr(stat, index(stat, ')') + 2)), ' ');
	return int(+split(up, ' ')[0] - (+f[19]) / 100);
}

function dev_stats(dev) {
	const base = `/sys/class/net/${dev}`;
	if (!access(base))
		return null;
	return {
		up: trim(readfile(`${base}/operstate`) ?? '') != 'down',
		rx_bytes: num(readfile(`${base}/statistics/rx_bytes`)),
		tx_bytes: num(readfile(`${base}/statistics/tx_bytes`)),
	};
}

function wan_info(uci) {
	const bus = connect();
	if (!bus)
		return null;
	const dump = bus.call('network.interface', 'dump') ?? {};
	bus.disconnect();

	for (let i in dump.interface ?? []) {
		if (!i.up)
			continue;
		for (let r in i.route ?? []) {
			if (r.target != '0.0.0.0' || r.mask != 0)
				continue;
			const w = {
				iface: i.interface,
				device: i.l3_device,
				proto: i.proto,
				uptime: i.uptime,
				ipv4: i['ipv4-address']?.[0]?.address,
				gateway: r.nexthop,
				dns: i['dns-server'] ?? [],
			};
			if (i.proto == 'qmi') {
				const d = uci.get('network', i.interface, 'device');
				if (d)
					w.modem = trim(replace(cmd(`timeout 3 uqmi -s -d ${shellquote(d)} --get-data-status 2>/dev/null`), /"/g, ''));
			}
			return w;
		}
	}
	return null;
}

function meminfo() {
	const m = {};
	for (let l in split(readfile('/proc/meminfo') ?? '', '\n')) {
		const x = match(l, /^(MemTotal|MemAvailable):\s+([0-9]+)/);
		if (x)
			m[x[1]] = int(+x[2] / 1024);
	}
	return { total_mb: m.MemTotal, available_mb: m.MemAvailable };
}

function rss_mb(pid) {
	const x = match(readfile(`/proc/${pid}/status`) ?? '', /VmRSS:\s+([0-9]+)/);
	return x ? int(+x[1] / 1024) : null;
}

let shoes_version_cache;
function shoes_version() {
	shoes_version_cache ??= trim(cmd('/usr/bin/shoes -V 2>/dev/null'));
	return shoes_version_cache;
}

// --- shoes controller API (127.0.0.1, see gen.uc) ---------------------------

const API_SECRET = '/etc/divine-talaria/api_secret';
const DEFAULT_PROBE = 'https://1.1.1.1/cdn-cgi/trace';

// GET (or another method) on the controller. Returns parsed JSON, {} for an
// empty success (DELETE answers 204), or null when shoes is not answering.
function api(uci, path, method) {
	const secret = trim(readfile(API_SECRET) ?? '');
	if (!secret)
		return null;
	const port = uci.get(PKG, 'main', 'api_port') || '9091';
	const m = method ? `--method=${method} ` : '';
	const p = popen(`uclient-fetch -q -O - -T 6 ${m}` +
		`--header=${shellquote('Authorization: Bearer ' + secret)} ` +
		`${shellquote(`http://127.0.0.1:${port}/${path}`)} 2>/dev/null; echo "rc=$?"`);
	if (!p)
		return null;
	let out = p.read('all') ?? '';
	p.close();
	const rc = match(out, /rc=([0-9]+)\n?$/);
	out = replace(out, /rc=[0-9]+\n?$/, '');
	if (!rc || rc[1] != '0')
		return null;
	if (trim(out) == '')
		return {};
	try {
		return json(out);
	}
	catch (e) {
		return null;
	}
}

function urlencode(s) {
	return replace(s, /[^A-Za-z0-9._~-]/g, c => sprintf('%%%02X', ord(c)));
}

// The node behind a controller member name (gen.uc names members by UCI id).
function member_label(uci, name) {
	const n = uci.get_all(PKG, name);
	if (n && n['.type'] == 'node')
		return n.label ?? `${n.address}:${n.port}`;
	return name;
}

// The watchdog's last report (key=value lines), or null when it is off.
function watchdog_state(on) {
	if (!on)
		return null;
	const w = { on: true };
	for (let l in split(readfile('/var/run/divine-talaria/watchdog') ?? '', '\n')) {
		const m = match(l, /^([a-z_]+)=(.*)$/);
		if (m)
			w[m[1]] = match(m[2], /^[0-9]+$/) ? +m[2] : m[2];
	}
	if (w.checked)
		w.age = time() - w.checked;
	return w;
}

const STATS_RAM = '/var/run/divine-talaria/stats.json';
const STATS_FLASH = '/etc/divine-talaria/stats.json';

// Same test as gen.uc: AES instructions listed by the CPU.
function cpu_has_aes() {
	for (let l in split(readfile('/proc/cpuinfo') ?? '', '\n')) {
		const m = match(l, /^(Features|flags)\s*:(.*)$/);
		if (m && match(m[2], /(^|\s)aes(\s|$)/))
			return true;
	}
	return false;
}

function routing_active(table) {
	return index(cmd('ip rule 2>/dev/null'), `lookup ${table}`) >= 0;
}

// The service's own messages (not shoes' lines), newest last.
function service_messages(limit) {
	const out = [];
	for (let l in split(cmd('logread -e divine-talaria 2>/dev/null'), '\n'))
		if (l != '')
			push(out, l);
	return slice(out, -limit);
}

function restart_async(action) {
	system(`(${INIT} ${action}) >/dev/null 2>&1 &`);
}

function is_uuid(s) {
	return match(s ?? '', /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/) != null;
}

function blank(s) {
	return trim('' + (s ?? '')) == '';
}

// The same rules gen.uc enforces, checked up front so a bad server is
// refused with a sentence rather than as a service that will not start.
function validate_node(n) {
	const t = n.type ?? 'vless';
	if (!(t in TYPES))
		return 'unsupported link type';
	if (blank(n.address))
		return 'the address is empty';
	const port = +(n.port ?? 0);
	if (!(port >= 1 && port <= 65535))
		return 'the port must be between 1 and 65535';

	if (t in [ 'vless', 'vmess', 'tuic' ] && !is_uuid(n.uuid))
		return 'the UUID is invalid';
	if (t in [ 'trojan', 'shadowsocks', 'hysteria2', 'tuic' ] && blank(n.password))
		return 'the password is empty';
	if (t == 'shadowsocks' && !(n.cipher in SS_CIPHERS))
		return 'unsupported Shadowsocks cipher';
	if (t == 'vmess' && !blank(n.cipher) && !(n.cipher in VMESS_CIPHERS))
		return 'unsupported VMess cipher';

	if (t in QUIC_TYPES)
		return null;

	if (!((n.network || 'tcp') in [ 'tcp', 'ws', 'xhttp' ]))
		return 'unsupported transport (tcp, ws and xhttp are supported)';
	const sec = n.security || 'none';
	if (!(sec in [ 'tls', 'reality', 'none' ]))
		return 'security must be tls, reality or none';
	if (t == 'shadowsocks' && sec != 'none')
		return 'Shadowsocks runs without TLS';
	if (sec == 'reality' && blank(n.public_key))
		return 'REALITY needs a public key';
	if (n.flow == 'xtls-rprx-vision') {
		if (t != 'vless')
			return 'vision needs VLESS';
		if (sec == 'none')
			return 'vision needs TLS or REALITY';
		if ((n.network || 'tcp') != 'tcp')
			return 'vision needs the tcp transport';
	}
	return null;
}

// Identity of a server, to skip duplicates on import.
function node_key(n) {
	return `${n.type ?? 'vless'}:${n.uuid ?? ''}:${n.password ?? ''}@${n.address}:${n.port}`;
}

function write_node(uci, id, n) {
	uci.delete(PKG, id, 'url');
	uci.set(PKG, id, 'type', n.type ?? 'vless');
	for (let k in NODE_FIELDS) {
		let v = n[k];
		if (k == 'alpn') {
			v = filter(as_list(v), a => a != '');
			if (length(v))
				uci.set(PKG, id, k, v);
			else
				uci.delete(PKG, id, k);
			continue;
		}
		v = (v == null) ? '' : trim('' + v);
		if (v != '')
			uci.set(PKG, id, k, v);
		else
			uci.delete(PKG, id, k);
	}
}

const methods = {
	status: {
		call: function() {
			const uci = cursor();
			uci.load(PKG);
			const main = uci.get_all(PKG, 'main') ?? {};
			const tun = uci.get_all(PKG, 'tun') ?? {};
			const svc = service_state();
			const mode = main.mode ?? 'tun';
			const dev = tun.device ?? 'tun0';
			const table = tun.table ?? '100';

			const shoes_pid = trim(cmd('pidof shoes'));
			const st = {
				enabled: main.enabled == '1',
				boot_enabled: access('/etc/rc.d/S99divine-talaria') ? true : false,
				running: svc.running,
				mode: mode,
				lan_mode: main.lan_mode ?? 'all',
				lan_hosts: as_list(main.lan_host),
				dns_mode: main.dns_mode ?? 'tunnel',
				proxy_router: main.proxy_router == '1',
				watchdog: watchdog_state(main.watchdog == '1'),
				router_routed: index(cmd('ip rule 2>/dev/null'), 'from all iif lo lookup') >= 0,
				server_id: main.server,
				tun_device: dev,
				version: shoes_version(),
				memory: meminfo(),
				wan: wan_info(uci),
			};

			st.server = target_view(uci, main.server);

			if (svc.running) {
				st.uptime = proc_uptime(svc.pid);
				if (shoes_pid) {
					st.shoes_pid = +split(shoes_pid, ' ')[0];
					st.shoes_rss_mb = rss_mb(st.shoes_pid);
				}
			}
			if (mode != 'mixed') {
				st.tun = dev_stats(dev);
				st.routing = routing_active(table);
			}
			st.connected = st.running && !!st.shoes_pid &&
				(mode == 'mixed' || (st.tun?.up && st.routing));
			st.messages = service_messages(6);
			return st;
		}
	},

	nodes: {
		call: function() {
			const uci = cursor();
			uci.load(PKG);
			return { nodes: nodes(uci), groups: groups(uci), active: uci.get(PKG, 'main', 'server') };
		}
	},

	import_links: {
		args: { text: '' },
		call: function(req) {
			const uci = cursor();
			uci.load(PKG);
			const have = {};
			for (let n in nodes(uci))
				have[node_key(n)] = true;

			let imported = 0, first = null;
			const skipped = [];
			for (let line in split(req.args.text ?? '', /[\r\n]+/)) {
				line = trim(line);
				if (line == '')
					continue;
				let n;
				try {
					n = link_parse(line);
				}
				catch (e) {
					push(skipped, { line: substr(line, 0, 40), reason: e.message });
					continue;
				}
				const key = node_key(n);
				if (have[key]) {
					// not 'key' as the fallback: it holds the credentials
					push(skipped, { line: n.label ?? `${n.address}:${n.port}`, reason: 'already added' });
					continue;
				}
				n.label ??= `${n.address}:${n.port}`;
				const err = validate_node(n);
				if (err) {
					push(skipped, { line: n.label, reason: err });
					continue;
				}
				const id = uci.add(PKG, 'node');
				write_node(uci, id, n);
				have[key] = true;
				first ??= id;
				imported++;
			}

			// With no active server yet, the first one added becomes active.
			const cur = uci.get(PKG, 'main', 'server');
			if (first && (!cur || !(uci.get(PKG, cur) in [ 'node', 'group' ])))
				uci.set(PKG, 'main', 'server', first);

			if (imported)
				uci.commit(PKG);
			return { imported: imported, skipped: skipped, first_id: first };
		}
	},

	save_node: {
		args: { id: '', node: {} },
		call: function(req) {
			const uci = cursor();
			uci.load(PKG);
			const id = req.args.id;
			if (uci.get(PKG, id) != 'node')
				return { error: 'server not found' };

			const n = { ...node_view(uci.get_all(PKG, id)), ...(req.args.node ?? {}) };
			const err = validate_node(n);
			if (err)
				return { error: err };

			write_node(uci, id, n);
			uci.commit(PKG);

			// If the server in use changed, restart the service with it.
			let restarted = false;
			if (node_in_use(uci, id) && service_state().running) {
				restart_async('restart');
				restarted = true;
			}
			return { ok: true, restarted: restarted };
		}
	},

	delete_node: {
		args: { id: '' },
		call: function(req) {
			const uci = cursor();
			uci.load(PKG);
			const id = req.args.id;
			if (uci.get(PKG, id) != 'node')
				return { error: 'server not found' };
			if (node_in_use(uci, id) && service_state().running)
				return { error: 'the server in use cannot be deleted; disconnect first' };
			uci.delete(PKG, id);
			if (uci.get(PKG, 'main', 'server') == id)
				uci.delete(PKG, 'main', 'server');
			// and out of every group it was a member of
			uci.foreach(PKG, 'group', g => {
				const m = as_list(g.member);
				if (id in m) {
					const rest = filter(m, x => x != id);
					if (length(rest))
						uci.set(PKG, g['.name'], 'member', rest);
					else
						uci.delete(PKG, g['.name'], 'member');
				}
			});
			uci.commit(PKG);
			return { ok: true };
		}
	},

	connect: {
		args: { id: '' },
		call: function(req) {
			const uci = cursor();
			uci.load(PKG);
			const id = req.args.id || uci.get(PKG, 'main', 'server');
			const kind = id ? uci.get(PKG, id) : null;
			if (kind == 'node') {
				const err = validate_node(node_view(uci.get_all(PKG, id)));
				if (err)
					return { error: err };
			}
			else if (kind == 'group') {
				const members = as_list(uci.get(PKG, id, 'member'));
				if (!length(members))
					return { error: 'the group has no servers' };
				for (let m in members) {
					const n = uci.get_all(PKG, m);
					const err = (n && n['.type'] == 'node') ? validate_node(node_view(n)) : 'server not found';
					if (err)
						return { error: err };
				}
			}
			else {
				return { error: 'select a server first' };
			}

			uci.set(PKG, 'main', 'server', id);
			uci.set(PKG, 'main', 'enabled', '1');
			uci.commit(PKG);
			system(`${INIT} enable >/dev/null 2>&1`);
			restart_async('restart');
			return { ok: true };
		}
	},

	disconnect: {
		call: function() {
			const uci = cursor();
			uci.load(PKG);
			uci.set(PKG, 'main', 'enabled', '0');
			uci.commit(PKG);
			// restart rather than stop: the tunnel stays off (enabled=0), but the
			// WAN watchdog, if on, keeps running
			restart_async('restart');
			return { ok: true };
		}
	},

	// Live connections, totals and the state of the 'proxy' group, in one call.
	traffic: {
		args: { limit: 300 },
		call: function(req) {
			const uci = cursor();
			uci.load(PKG);
			const c = api(uci, 'connections');
			if (c == null)
				return { error: 'the tunnel is not running' };

			const out = {
				upload_total: c.uploadTotal ?? 0,
				download_total: c.downloadTotal ?? 0,
				memory: c.memory,
				connections: [],
			};

			for (let x in c.connections ?? []) {
				const md = x.metadata ?? {};
				const chains = x.chains ?? [];
				push(out.connections, {
					id: x.id,
					start: x.start,
					network: md.network,
					source: md.sourceIP,
					host: md.sniffHost || md.host || '',
					destination: `${md.destinationIP}:${md.destinationPort}`,
					// chains run last hop first: [member, group] or [DIRECT]
					via: (chains[0] == 'DIRECT') ? 'direct' : member_label(uci, chains[0]),
					direct: chains[0] == 'DIRECT',
					upload: x.upload ?? 0,
					download: x.download ?? 0,
				});
			}
			// newest first
			out.connections = slice(sort(out.connections, (a, b) => (a.start < b.start) ? 1 : ((a.start > b.start) ? -1 : 0)),
				0, req.args.limit || 300);
			out.count = length(c.connections ?? []);

			const p = api(uci, 'proxies');
			const g = p?.proxies?.proxy;
			if (g) {
				out.group = {
					type: g.type,
					now: g.now ? member_label(uci, g.now) : null,
					members: map(g.all ?? [], name => {
						const m = p.proxies[name] ?? {};
						const h = m.history ?? [];
						return {
							name: name,
							label: member_label(uci, name),
							alive: m.alive,
							delay: length(h) ? h[length(h) - 1].delay : null,
						};
					}),
				};
			}
			return out;
		}
	},

	// Delay of every member of the 'proxy' group, measured through each one.
	delay_test: {
		call: function() {
			const uci = cursor();
			uci.load(PKG);
			const target = uci.get(PKG, 'main', 'server');
			const url = (uci.get(PKG, target ?? '') == 'group' && uci.get(PKG, target, 'url')) || DEFAULT_PROBE;
			const r = api(uci, `group/proxy/delay?url=${urlencode(url)}&timeout=5000`);
			if (r == null)
				return { error: 'the tunnel is not running' };
			const res = {};
			for (let name in keys(r))
				res[member_label(uci, name)] = r[name];
			return { results: res, url: url };
		}
	},

	// Close one connection by id, or all of them with an empty id.
	close_connection: {
		args: { id: '' },
		call: function(req) {
			const uci = cursor();
			uci.load(PKG);
			const id = req.args.id ?? '';
			if (id != '' && !match(id, /^[0-9A-Za-z-]+$/))
				return { error: 'invalid connection id' };
			const r = api(uci, id == '' ? 'connections' : `connections/${id}`, 'DELETE');
			return (r == null) ? { error: 'the tunnel is not running' } : { ok: true };
		}
	},

	about: {
		call: function() {
			const bus = connect();
			const board = bus?.call('system', 'board') ?? {};
			bus?.disconnect();
			return {
				version: trim(readfile('/usr/share/divine-talaria/VERSION') ?? '') || null,
				core: shoes_version(),
				model: board.model,
				system: board.release?.description,
				arch: board.release?.target,
				kernel: board.kernel,
				cpu_aes: cpu_has_aes(),
			};
		}
	},

	// Usage per hour (last 48), day (last 62) and month (last 24), oldest
	// first, as [ key, upload, download ]. Written by stats.uc.
	stats: {
		call: function() {
			let s;
			for (let f in [ STATS_RAM, STATS_FLASH ]) {
				try { s = json(readfile(f) ?? ''); } catch (e) { s = null; }
				if (s)
					break;
			}
			// the router's current hour/day/month, so the page counts back
			// from the router's clock and time zone, not the browser's
			const tm = localtime(time());
			const d = sprintf('%04d-%02d-%02d', tm.year, tm.mon, tm.mday);
			const out = { current: { hour: sprintf('%s %02d', d, tm.hour), day: d, month: substr(d, 0, 7) } };
			for (let b in [ 'hour', 'day', 'month' ]) {
				const o = s?.[b] ?? {};
				out[b] = map(sort(keys(o)), k => [ k, o[k][0], o[k][1] ]);
			}
			const uci = cursor();
			uci.load(PKG);
			out.enabled = (uci.get(PKG, 'main', 'stats') ?? '1') == '1';
			return out;
		}
	},

	stats_reset: {
		call: function() {
			system('ucode /usr/share/divine-talaria/stats.uc reset >/dev/null 2>&1');
			return { ok: true };
		}
	},

	logs: {
		args: { limit: 300 },
		call: function(req) {
			const limit = req.args.limit || 300;
			const out = [];
			for (let l in split(cmd('logread 2>/dev/null'), '\n')) {
				// service messages + output of shoes running under run.sh
				const m = match(l, /^(\w+ \w+ +\d+ [0-9:]+ \d+) [a-z]+\.([a-z]+) (divine-talaria|run\.sh\[\d+\]|procd): (.*)$/);
				if (!m)
					continue;
				if (m[3] == 'procd' && index(m[4], 'divine-talaria') < 0)
					continue;
				let level = 'info', msg = m[4];
				const s = match(msg, /^\[[0-9T:.\-]+ (TRACE|DEBUG|INFO|WARN|ERROR) ([^\]]+)\] (.*)$/);
				if (s) {
					level = lc(s[1]);
					if (level == 'warn')
						level = 'warning';
					msg = `${s[2]}: ${s[3]}`;
				}
				else if (m[2] == 'err' || match(msg, /failed|could not|did not appear|invalid|not found|unsupported|error/i)) {
					level = 'error';
				}
				push(out, { time: m[1], level: level, source: s ? 'shoes' : 'service', message: msg });
			}
			return { entries: slice(out, -limit) };
		}
	},
};

return { 'divine-talaria': methods };
