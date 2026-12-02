// Divine-Talaria: share link parser.
//   vless://  vmess://  trojan://  ss://  hysteria2:// hy2://  tuic://
// Used by gen.uc and the rpcd plugin (LuCI). Returns node fields as stored
// in UCI; throws via die() with a fixed English sentence (the UI translates
// those) when a link cannot be used.

'use strict';

const TCP_NETWORKS = [ 'tcp', 'ws', 'xhttp' ];

function urldecode(s) {
	return replace(replace(s ?? '', /\+/g, ' '), /%([0-9A-Fa-f]{2})/g,
		(m, h) => chr(hex(h)));
}

// base64 and base64url, with or without padding
function b64(s) {
	s = replace(replace(trim(s ?? ''), /-/g, '+'), /_/g, '/');
	while (length(s) % 4)
		s += '=';
	return b64dec(s);
}

function query(qs) {
	const q = {};
	for (let kv in split(qs ?? '', '&')) {
		if (kv == '')
			continue;
		const i = index(kv, '=');
		if (i < 0)
			q[urldecode(kv)] = '';
		else
			q[urldecode(substr(kv, 0, i))] = urldecode(substr(kv, i + 1));
	}
	return q;
}

// scheme://userinfo@host:port[/][?query][#fragment]
function split_url(url) {
	const m = match(url, /^([a-z0-9]+):\/\/([^@]*)@(\[[^\]]+\]|[^:\/?#]+):([0-9]+)\/?(\?[^#]*)?(#.*)?$/);
	if (!m)
		die('invalid link');
	return {
		user: urldecode(m[2]),
		address: replace(m[3], /^\[|\]$/g, ''),
		port: m[4],
		q: query(substr(m[5] ?? '?', 1)),
		label: (m[6] && length(m[6]) > 1) ? urldecode(substr(m[6], 1)) : null,
	};
}

function csv(s) {
	return s ? filter(split(s, ','), x => x != '') : null;
}

function truthy(v) {
	return v == '1' || v == 'true';
}

// The transport/TLS part shared by vless, vmess and trojan links.
function stream_fields(n, q, default_security) {
	const net = q.type || 'tcp';
	if (net == 'raw')
		n.network = 'tcp';
	else if (net in TCP_NETWORKS)
		n.network = net;
	else
		die('unsupported transport (tcp, ws and xhttp are supported)');

	if (q.headerType && q.headerType != 'none')
		die('unsupported transport (tcp, ws and xhttp are supported)');

	n.security = q.security || default_security;
	if (!(n.security in [ 'tls', 'reality', 'none' ]))
		die('unsupported security (tls, reality or none)');

	if (q.sni || q.peer)
		n.sni = q.sni || q.peer;
	if (q.alpn)
		n.alpn = csv(q.alpn);
	n.insecure = (truthy(q.allowInsecure) || truthy(q.insecure) || truthy(q.allow_insecure)) ? '1' : '0';
	if (q.pbk)
		n.public_key = q.pbk;
	if (q.sid)
		n.short_id = q.sid;
	if (q.path)
		n.path = q.path;
	if (q.host)
		n.host = q.host;
	if (n.network == 'xhttp' && q.mode)
		n.xhttp_mode = q.mode;
	return n;
}

function parse_vless(url) {
	const u = split_url(url);
	const n = { type: 'vless', uuid: u.user, address: u.address, port: u.port };
	stream_fields(n, u.q, 'none');
	if (u.q.flow)
		n.flow = u.q.flow;
	n.label = u.label;
	return n;
}

function parse_trojan(url) {
	const u = split_url(url);
	const n = { type: 'trojan', password: u.user, address: u.address, port: u.port };
	stream_fields(n, u.q, 'tls');
	n.label = u.label;
	return n;
}

// vmess://base64(JSON), the v2rayN format.
function parse_vmess(url) {
	let j;
	try {
		j = json(b64(substr(url, 8)));
	}
	catch (e) {
		die('invalid vmess link');
	}
	if (type(j) != 'object' || !j.add || !j.port || !j.id)
		die('invalid vmess link');
	if (+(j.aid ?? 0) > 0)
		die('legacy VMess (alterId) is not supported');

	const q = {
		type: j.net || 'tcp',
		headerType: j.type,
		security: (j.tls == 'tls') ? 'tls' : 'none',
		sni: j.sni, alpn: j.alpn, path: j.path, host: j.host,
		allowInsecure: j.allowInsecure ?? j.skip_cert_verify,
	};
	if (q.headerType == '')
		delete q.headerType;
	const n = { type: 'vmess', uuid: j.id, address: '' + j.add, port: '' + j.port };
	stream_fields(n, q, 'none');

	// "auto" is left empty: gen.uc then picks AES-GCM or ChaCha20 by the
	// main.cipher setting and whether the CPU has AES instructions
	switch (j.scy || 'auto') {
	case 'auto':              break;
	case 'aes-128-gcm':       n.cipher = 'aes-128-gcm'; break;
	case 'chacha20-poly1305': n.cipher = 'chacha20-poly1305'; break;
	case 'none':
	case 'zero':              n.cipher = 'none'; break;
	default: die('unsupported VMess cipher');
	}
	n.label = j.ps || null;
	return n;
}

// ss://base64(method:password)@host:port  (SIP002)
// ss://method:password@host:port           (plain userinfo, common for 2022)
// ss://base64(method:password@host:port)   (legacy)
function parse_ss(url) {
	let rest = substr(url, 5), label = null;
	const h = index(rest, '#');
	if (h >= 0) {
		label = urldecode(substr(rest, h + 1)) || null;
		rest = substr(rest, 0, h);
	}
	if (index(rest, '@') < 0)
		rest = b64(replace(rest, /\/?\?.*$/, '')) ?? '';

	const u = split_url('ss://' + rest);
	if (u.q.plugin)
		die('Shadowsocks plugins are not supported');

	let cred = u.user;
	if (index(cred, ':') < 0)
		cred = b64(cred) ?? '';
	const c = index(cred, ':');
	if (c < 0)
		die('invalid link');

	return {
		type: 'shadowsocks',
		cipher: lc(substr(cred, 0, c)),
		password: substr(cred, c + 1),
		address: u.address,
		port: u.port,
		label: label ?? u.label,
	};
}

function parse_hysteria2(url) {
	const u = split_url(replace(url, /^hy2:/, 'hysteria2:'));
	const q = u.q;
	const n = {
		type: 'hysteria2',
		password: u.user,
		address: u.address,
		port: u.port,
		insecure: truthy(q.insecure) ? '1' : '0',
		label: u.label,
	};
	if (q.sni)
		n.sni = q.sni;
	if (q.alpn)
		n.alpn = csv(q.alpn);
	if (q.obfs && q.obfs != 'none') {
		if (q.obfs != 'salamander')
			die('unsupported Hysteria2 obfuscation');
		n.obfs_password = q['obfs-password'] ?? '';
	}
	if (q.mport)
		n.hop_ports = q.mport;
	return n;
}

function parse_tuic(url) {
	const u = split_url(url);
	const c = index(u.user, ':');
	if (c < 0)
		die('invalid link');
	const q = u.q;
	const n = {
		type: 'tuic',
		uuid: substr(u.user, 0, c),
		password: substr(u.user, c + 1),
		address: u.address,
		port: u.port,
		insecure: (truthy(q.allow_insecure) || truthy(q.insecure)) ? '1' : '0',
		label: u.label,
	};
	if (q.sni)
		n.sni = q.sni;
	if (q.alpn)
		n.alpn = csv(q.alpn);
	if (q.udp_relay_mode == 'quic')
		n.udp_relay_mode = 'quic';
	return n;
}

export function parse(url) {
	url = trim(url ?? '');
	const s = match(url, /^([a-z0-9]+):\/\//);
	let n;
	switch (s ? s[1] : '') {
	case 'vless':     n = parse_vless(url); break;
	case 'vmess':     n = parse_vmess(url); break;
	case 'trojan':    n = parse_trojan(url); break;
	case 'ss':        n = parse_ss(url); break;
	case 'hysteria2':
	case 'hy2':       n = parse_hysteria2(url); break;
	case 'tuic':      n = parse_tuic(url); break;
	default:          die('unsupported link type');
	}
	for (let k in keys(n))
		if (n[k] == null)
			delete n[k];
	return n;
};
