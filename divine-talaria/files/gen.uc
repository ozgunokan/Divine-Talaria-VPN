#!/usr/bin/ucode
// Divine-Talaria: UCI (/etc/config/divine-talaria) -> shoes config.
// The output is JSON, which is valid YAML, so shoes reads it as is.

'use strict';

import { cursor } from 'uci';
import { readfile, writefile, popen, mkdir } from 'fs';
import { parse as link_parse } from '/usr/share/divine-talaria/links.uc';

const PKG = 'divine-talaria';
const CACHE_DIR = '/etc/divine-talaria';
const DEFAULT_PROBE = 'https://1.1.1.1/cdn-cgi/trace';
const RUN_DIR = '/var/etc/divine-talaria';

// TALARIA_CONFDIR lets the test harness point this at a scratch config.
const uci = cursor(getenv('TALARIA_CONFDIR'));

// With main.proxy_router on, the router's own traffic goes into the tunnel
// too. shoes' own connections must not: they are bound to the WAN device,
// and route.sh keeps sockets bound there on the main table.
let WAN = null;

function bound(client) {
	if (WAN)
		client.bind_interface = WAN;
	return client;
}

function direct_client() {
	return bound({ protocol: { type: 'direct' } });
}

function fail(msg) {
	warn(`divine-talaria: ${msg}\n`);
	exit(1);
}

function note(msg) {
	warn(`divine-talaria: ${msg}\n`);
}

function as_list(v) {
	if (v == null || v == '')
		return [];
	return type(v) == 'array' ? v : [ v ];
}

function is_ipv4(s) {
	return match(s, /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/) != null;
}

// --- cipher preference -------------------------------------------------------

// AES-GCM is fast only with AES instructions in the CPU; without them (MIPS,
// most 32-bit ARM, Raspberry Pi 4) ChaCha20-Poly1305 is several times faster.
// ARM lists them as "aes" under Features, x86 under flags.
function cpu_has_aes() {
	for (let l in split(readfile('/proc/cpuinfo') ?? '', '\n')) {
		const m = match(l, /^(Features|flags)\s*:(.*)$/);
		if (m && match(m[2], /(^|\s)aes(\s|$)/))
			return true;
	}
	return false;
}

// main.cipher: auto (by the CPU), aes or chacha20.
function prefer_chacha() {
	const c = uci.get(PKG, 'main', 'cipher') ?? 'auto';
	if (c == 'chacha20')
		return true;
	if (c == 'aes')
		return false;
	return !cpu_has_aes();
}

let CHACHA = false;

// --- server address resolution ---------------------------------------------

function cache_path(host) {
	return `${CACHE_DIR}/${replace(host, /[^A-Za-z0-9._-]/g, '_')}.ip`;
}

// Keep the last good answer; write flash only when it changes.
function cache_store(host, ip) {
	const f = cache_path(host);
	if (trim(readfile(f) ?? '') != ip) {
		mkdir(CACHE_DIR, 0700);
		writefile(f, ip + '\n');
	}
	return ip;
}

// Ask the WAN DNS servers directly: dnsmasq may itself be routed into the
// tunnel, which is not up yet while this runs.
function resolve_live(host) {
	const servers = [];
	for (let f in [ '/tmp/resolv.conf.d/resolv.conf.auto', '/tmp/resolv.conf.auto' ]) {
		for (let l in split(readfile(f) ?? '', '\n')) {
			const m = match(l, /^nameserver[ \t]+([0-9.]+)/);
			if (m)
				push(servers, m[1]);
		}
	}
	push(servers, '');	// last resort: the system resolver

	for (let s in servers) {
		const p = popen(`nslookup -type=a '${replace(host, /'/g, '')}' ${s} 2>/dev/null`);
		if (!p)
			continue;
		const out = p.read('all');
		p.close();
		// the first IPv4 "Address" line after the "Name:" line
		let seen = false;
		for (let l in split(out ?? '', '\n')) {
			if (match(l, /^Name:/))
				seen = true;
			const m = seen ? match(l, /^Address( [0-9]+)?:[ \t]*([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)/) : null;
			if (m)
				return m[2];
		}
	}
	return null;
}

// Returns null when neither DNS nor the cache has an answer (e.g. at boot,
// before the WAN is up, for a server never resolved before).
function resolve(host) {
	if (is_ipv4(host))
		return host;

	const ip = resolve_live(host);
	if (ip)
		return cache_store(host, ip);

	const cached = trim(readfile(cache_path(host)) ?? '');
	if (is_ipv4(cached)) {
		note(`${host} could not be resolved, using the cached address ${cached}`);
		return cached;
	}
	return null;
}

// --- servers ---------------------------------------------------------------

function load_node(id) {
	let n = uci.get_all(PKG, id);
	if (!n || n['.type'] != 'node')
		return null;
	if (n.url) {
		try {
			n = { ...n, ...link_parse(n.url) };
		}
		catch (e) {
			fail(`server ${id}: ${e.message}`);
		}
	}
	return n;
}

// The innermost protocol layer of a TCP-carried server.
function base_protocol(n, id) {
	switch (n.type ?? 'vless') {
	case 'vless':
		if (!n.uuid)
			fail(`server ${id}: uuid is empty`);
		return { type: 'vless', user_id: n.uuid };
	case 'vmess':
		if (!n.uuid)
			fail(`server ${id}: uuid is empty`);
		return { type: 'vmess', user_id: n.uuid,
			cipher: n.cipher || (CHACHA ? 'chacha20-poly1305' : 'aes-128-gcm') };
	case 'trojan':
		if (!n.password)
			fail(`server ${id}: password is empty`);
		return { type: 'trojan', password: n.password };
	case 'shadowsocks':
		if (!n.password || !n.cipher)
			fail(`server ${id}: cipher/password is empty`);
		return { type: 'shadowsocks', cipher: n.cipher, password: n.password, udp_enabled: true };
	}
	fail(`server ${id}: unsupported type ${n.type}`);
}

// vless / vmess / trojan / shadowsocks over TCP:
// protocol -> [websocket | xhttp] -> [tls | reality]
function tcp_protocol(n, id) {
	let proto = base_protocol(n, id);
	const net = n.network || 'tcp';
	const vision = (n.flow == 'xtls-rprx-vision');

	if (vision && (n.type ?? 'vless') != 'vless')
		fail(`server ${id}: vision needs VLESS`);
	if (vision && net != 'tcp')
		fail(`server ${id}: vision needs the tcp transport`);

	switch (net) {
	case 'tcp':
		break;
	case 'ws':
		proto = { type: 'websocket', matching_path: n.path || '/', protocol: proto };
		if (n.host)
			proto.matching_headers = { Host: n.host };
		break;
	case 'xhttp':
		proto = { type: 'xhttp', path: n.path || '/', protocol: proto };
		if (n.host)
			proto.host = n.host;
		if (n.xhttp_mode)
			proto.mode = n.xhttp_mode;
		break;
	default:
		fail(`server ${id}: unknown transport ${net}`);
	}

	switch (n.security ?? 'none') {
	case 'tls':
		proto = {
			type: 'tls',
			verify: n.insecure != '1',
			sni_hostname: n.sni || n.address,
			vision: vision,
			protocol: proto,
		};
		// h3 is QUIC's; it means nothing over TCP/TLS
		const alpn = filter(as_list(n.alpn), a => a != 'h3');
		if (length(alpn))
			proto.alpn_protocols = alpn;
		break;

	case 'reality':
		if (!n.public_key)
			fail(`server ${id}: reality needs public_key`);
		proto = {
			type: 'reality',
			public_key: n.public_key,
			short_id: n.short_id ?? '',
			sni_hostname: n.sni,
			vision: vision,
			protocol: proto,
		};
		// The server takes the client's first choice it supports (Xray does,
		// like Go's TLS), so listing ChaCha20 first gets ChaCha20.
		if (CHACHA)
			proto.cipher_suites = [ 'TLS_CHACHA20_POLY1305_SHA256',
				'TLS_AES_128_GCM_SHA256', 'TLS_AES_256_GCM_SHA384' ];
		break;

	case 'none':
		if (vision)
			fail(`server ${id}: vision needs TLS or REALITY`);
		break;

	default:
		fail(`server ${id}: unknown security ${n.security}`);
	}
	return { protocol: proto };
}

// hysteria2 / tuic: QUIC with its own TLS settings.
function quic_protocol(n, id) {
	const qs = { verify: n.insecure != '1', sni_hostname: n.sni || n.address };
	const alpn = as_list(n.alpn);
	if (length(alpn))
		qs.alpn_protocols = alpn;

	let proto;
	if (n.type == 'hysteria2') {
		if (!n.password)
			fail(`server ${id}: password is empty`);
		proto = { type: 'hysteria2', password: n.password, udp_enabled: true };
		if (n.obfs_password)
			proto.obfs = { type: 'salamander', password: n.obfs_password };
		if (n.hop_ports)
			proto.hopping = { ports: n.hop_ports };
	}
	else {
		if (!n.uuid || !n.password)
			fail(`server ${id}: uuid/password is empty`);
		proto = {
			type: 'tuic', uuid: n.uuid, password: n.password, udp_enabled: true,
			udp_relay_mode: n.udp_relay_mode || 'native',
		};
	}
	return { transport: 'quic', quic_settings: qs, protocol: proto };
}

function build_proxy(n) {
	const id = n['.name'];
	if (!n.address || !n.port)
		fail(`server ${id}: address/port is empty`);

	const c = (n.type in [ 'hysteria2', 'tuic' ]) ? quic_protocol(n, id) : tcp_protocol(n, id);

	const ip = resolve(n.address);
	if (!ip)
		return null;

	return bound({ name: id, address: `${ip}:${n.port}`, ...c });
}

// The 'proxy' client group: one server, or a group of them.
function build_upstream(target) {
	const sec = uci.get_all(PKG, target ?? '');
	if (!sec)
		fail(`server '${target}' not found`);

	if (sec['.type'] == 'node') {
		const p = build_proxy(load_node(target));
		if (!p)
			fail(`could not resolve the server address: ${sec.address}`);
		return { client_group: 'proxy', client_chains: [ p ] };
	}

	if (sec['.type'] != 'group')
		fail(`server '${target}' not found`);

	const chains = [];
	for (let id in as_list(sec.member)) {
		const n = load_node(id);
		if (!n) {
			note(`group ${target}: member ${id} not found, skipped`);
			continue;
		}
		const p = build_proxy(n);
		if (!p) {
			note(`group ${target}: could not resolve ${n.address}, member skipped`);
			continue;
		}
		push(chains, { chain: [ p ] });
	}
	if (!length(chains))
		fail(`group ${target}: no usable members`);

	const g = { client_group: 'proxy', client_chains: chains };
	if ((sec.type ?? 'url-test') == 'url-test') {
		g.type = 'url-test';
		g.url = sec.url || DEFAULT_PROBE;
		g.interval = +(sec.interval || 300);
		g.tolerance = +(sec.tolerance || 50);
		g.timeout = 5000;
	}
	// otherwise shoes' default: round-robin
	return g;
}

// --- rules -----------------------------------------------------------------

function port_predicates(ports) {
	const single = [], ranges = [];
	for (let p in ports) {
		const r = match(p, /^([0-9]+)[-:]([0-9]+)$/);
		if (r)
			push(ranges, `${r[1]}:${r[2]}`);
		else if (match(p, /^[0-9]+$/))
			push(single, +p);
	}
	const preds = [];
	if (length(single))
		push(preds, { destination_port: single });
	if (length(ranges))
		push(preds, { destination_port_range: ranges });
	return preds;
}

let has_domain_rules = false;

function build_rules(main) {
	const out = [];
	const proxy = 'proxy';

	// Hostnames are read from TCP only (TLS SNI / HTTP Host); refusing QUIC
	// makes browsers fall back to TCP, where domain rules can see them.
	if (main.block_quic == '1')
		push(out, {
			conditions: { all: [ { network: 'udp' }, { destination_port: [ 443 ] } ] },
			action: 'block',
		});

	uci.foreach(PKG, 'rule', s => {
		if (s.enabled == '0')
			return;
		const domains = filter(as_list(s.domain), d => trim(d) != '');
		const ips = filter(as_list(s.ip), d => trim(d) != '');
		const masks = [ ...domains, ...ips ];
		if (!length(masks))
			return;
		if (length(domains))
			has_domain_rules = true;

		const ports = port_predicates(as_list(s.port));
		const r = {};
		if (length(ports))
			r.conditions = { all: [ { masks: masks },
				length(ports) == 1 ? ports[0] : { any: ports } ] };
		else
			r.masks = masks;

		switch (s.action ?? 'proxy') {
		case 'block':
			r.action = 'block';
			break;
		case 'direct':
			r.action = 'allow';
			r.client_chain = direct_client();
			break;
		default:
			r.action = 'allow';
			r.client_chain = proxy;
		}
		push(out, r);
	});

	const fallback = (main.default_action == 'direct') ? direct_client() : proxy;

	// shoes reads site names only while some rule matches on a hostname. For
	// the Traffic page (main.sniff) one is added that can never match: the
	// .invalid TLD is reserved and never resolves (RFC 2606).
	if (main.sniff != '0' && !has_domain_rules)
		push(out, { masks: [ 'sniff.talaria.invalid' ], action: 'allow', client_chain: fallback });

	push(out, { masks: '0.0.0.0/0', action: 'allow', client_chain: fallback });
	return out;
}

// --- controller API ---------------------------------------------------------

// shoes' Clash-compatible API, used by the LuCI Traffic page. Loopback only;
// the secret is made once and kept in the root-only cache directory.
function api_secret() {
	const f = `${CACHE_DIR}/api_secret`;
	let s = trim(readfile(f) ?? '');
	if (!match(s, /^[0-9a-f]{32}$/)) {
		const r = readfile('/dev/urandom', 16) ?? '';
		s = join('', map(split(r, ''), c => sprintf('%02x', ord(c))));
		mkdir(CACHE_DIR, 0700);
		writefile(f, s + '\n');
	}
	return s;
}

// --- WAN device (for proxy_router) ------------------------------------------

// The device of the main default route; remembered on flash so a boot
// before the WAN is up still binds to the right device.
function wan_device(main) {
	if (main.wan_device)
		return main.wan_device;

	const p = popen('ip -4 route show default 2>/dev/null');
	const out = p ? p.read('all') : '';
	p?.close();
	const m = match(out ?? '', /dev ([^ \n]+)/);
	const cache = `${CACHE_DIR}/wan_device`;

	if (m && !match(m[1], /^tun/)) {
		if (trim(readfile(cache) ?? '') != m[1]) {
			mkdir(CACHE_DIR, 0700);
			writefile(cache, m[1] + '\n');
		}
		return m[1];
	}
	return trim(readfile(cache) ?? '') || null;
}

// --- assemble --------------------------------------------------------------

const main = uci.get_all(PKG, 'main') ?? fail('main section missing');
const tun = uci.get_all(PKG, 'tun') ?? {};
const mixed = uci.get_all(PKG, 'mixed') ?? {};
const mode = main.mode ?? 'tun';

if (!(mode in [ 'tun', 'mixed', 'both' ]))
	fail(`unknown mode: ${mode}`);

const dns_tunnel = (main.dns_mode ?? 'tunnel') == 'tunnel';

// route.sh reads the WAN device from here; no file = router traffic stays direct.
mkdir(RUN_DIR, 0700);
if (main.proxy_router == '1' && mode != 'mixed') {
	WAN = wan_device(main);
	if (WAN)
		writefile(`${RUN_DIR}/wan_device`, WAN + '\n');
	else
		note('router traffic: the WAN device is unknown, so it stays outside the tunnel');
}
if (!WAN)
	writefile(`${RUN_DIR}/wan_device`, '');

const rules = build_rules(main);
CHACHA = prefer_chacha();

const cfg = [
	build_upstream(main.server),
	{ clash_api_address: `127.0.0.1:${+(main.api_port || 9091)}`, secret: api_secret() },
];

if (dns_tunnel) {
	const servers = map(as_list(main.dns_server), s => ({
		url: s,
		client_chain: 'proxy',
		ip_strategy: 'ipv4_only',
		timeout_secs: 5,
	}));
	if (!length(servers))
		push(servers, { url: 'tcp://1.1.1.1', client_chain: 'proxy', ip_strategy: 'ipv4_only' });
	push(cfg, { dns_group: 'tunnel-dns', dns_servers: servers });
}

if (mode == 'tun' || mode == 'both') {
	const t = {
		device_name: tun.device ?? 'tun0',
		address: tun.address ?? '10.233.0.1',
		netmask: tun.netmask ?? '255.255.255.252',
		mtu: +(tun.mtu ?? 1500),
		tcp_enabled: true,
		udp_enabled: true,
		icmp_enabled: true,
		resource_limits: {
			tcp_buffer_size: +(tun.tcp_buffer_size ?? 32768),
		},
		rules: rules,
	};
	if (tun.tcp_memory_bytes)
		t.resource_limits.tcp_memory_bytes = +tun.tcp_memory_bytes;
	// TUN sees IP addresses only; domain rules need the hostname sniffed, and
	// the Traffic page shows it (main.sniff, on by default).
	if (has_domain_rules || main.sniff != '0')
		t.sniff = true;
	if (dns_tunnel) {
		t.dns_hijack = true;
		t.dns = { servers: 'tunnel-dns' };
	}
	push(cfg, t);
}

if (mode == 'mixed' || mode == 'both') {
	const m = {
		address: `${mixed.listen ?? '0.0.0.0'}:${mixed.port ?? 1080}`,
		protocol: { type: 'mixed', udp_enabled: true },
		rules: rules,
	};
	if (mixed.username) {
		m.protocol.username = mixed.username;
		m.protocol.password = mixed.password ?? '';
	}
	if (dns_tunnel)
		m.dns = { servers: 'tunnel-dns' };
	push(cfg, m);
}

printf('%.J\n', cfg);
