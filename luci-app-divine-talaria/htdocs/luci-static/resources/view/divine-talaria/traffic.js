'use strict';
'require view';
'require dom';
'require poll';
'require ui';
'require talaria';

// What is going through the tunnel right now: totals, the server (or the
// group member) in use, and every open connection with its device, site and
// byte counts. Read from shoes' controller API through the rpcd backend.

var LIMIT = 300;
var hostNames = {};          // LAN IP -> device name
var prev = null;             // previous totals, for the speed
var prevConn = {};           // connection id -> { at, up, down }, for per-row speed
var filterText = '';
var lastData = null;
var delays = null;           // results of the last delay test
var speeds = [];             // last SPEED_POINTS rates, for the live chart
var usage = null;            // hour/day/month counts from the router
var usageRange = 'hour';
var usageTick = 0;

var SPEED_POINTS = 60;       // 3 minutes at one sample every 3 seconds
var COLOR_DOWN = '#2196f3';
var COLOR_UP = '#ff9800';
var SVGNS = 'http://www.w3.org/2000/svg';

// --- charts (plain SVG, no library) ------------------------------------------

function svg(tag, attrs, children) {
	var el = document.createElementNS(SVGNS, tag);
	Object.keys(attrs || {}).forEach(function(k) { el.setAttribute(k, attrs[k]); });
	(children || []).forEach(function(c) {
		el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
	});
	return el;
}

// A round axis maximum above v, in the binary units the labels use
// (KiB, MiB, ...): 1, 2, 4, 8, 10, 20, 40, 80, ... of that unit, so that
// quarters of it are round too.
function niceMax(v) {
	if (!(v > 0))
		return 1024;
	var unit = Math.pow(1024, Math.max(0, Math.floor(Math.log(v) / Math.log(1024))));
	var m = v / unit;
	var p = Math.pow(10, Math.floor(Math.log10(m)));
	var r = m / p;
	return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 4 ? 4 : r <= 8 ? 8 : 10) * p * unit;
}

function chartWidth(id) {
	var el = document.getElementById(id);
	return Math.max(280, (el && el.clientWidth) || 600);
}

// Horizontal grid lines with labels on the left; returns the plot box.
function frame(width, height, max, fmt) {
	var box = { l: 64, r: 8, t: 8, b: 22 };
	box.w = width - box.l - box.r;
	box.h = height - box.t - box.b;
	var g = [];
	for (var i = 0; i <= 4; i++) {
		var y = box.t + box.h - box.h * i / 4;
		g.push(svg('line', { x1: box.l, x2: width - box.r, y1: y, y2: y,
			stroke: 'currentColor', 'stroke-opacity': i ? 0.12 : 0.35 }));
		g.push(svg('text', { x: box.l - 6, y: y + 4, 'text-anchor': 'end',
			'font-size': 11, fill: 'currentColor', 'fill-opacity': 0.65 }, [ fmt(max * i / 4) ]));
	}
	box.grid = g;
	return box;
}

function legend(items) {
	return E('div', { 'style': 'display:flex;gap:1.2em;flex-wrap:wrap;margin:.3em 0 .5em' },
		items.map(function(it) {
			return E('span', { 'style': 'white-space:nowrap' }, [
				E('span', { 'style': 'display:inline-block;width:.8em;height:.8em;border-radius:2px;margin-right:.35em;vertical-align:-1px;background:' + it[0] }),
				it[1]
			]);
		}));
}

function speedChart() {
	var width = chartWidth('talaria-speed'), height = 170;
	var max = niceMax(Math.max.apply(null, speeds.map(function(s) { return Math.max(s.up, s.down); }).concat([ 1024 ])));
	var box = frame(width, height, max, function(v) { return talaria.formatRate(v); });
	var step = box.w / (SPEED_POINTS - 1);
	var off = SPEED_POINTS - speeds.length;
	var x = function(i) { return box.l + (off + i) * step; };
	var y = function(v) { return box.t + box.h - box.h * Math.min(v, max) / max; };

	var line = function(key) {
		return speeds.map(function(s, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(s[key]).toFixed(1); }).join('');
	};
	var parts = box.grid.slice();
	if (speeds.length > 1) {
		var base = (box.t + box.h).toFixed(1);
		parts.push(svg('path', { d: line('down') + 'L' + x(speeds.length - 1).toFixed(1) + ',' + base + 'L' + x(0).toFixed(1) + ',' + base + 'Z',
			fill: COLOR_DOWN, 'fill-opacity': 0.18, stroke: 'none' }));
		parts.push(svg('path', { d: line('down'), fill: 'none', stroke: COLOR_DOWN, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
		parts.push(svg('path', { d: line('up'), fill: 'none', stroke: COLOR_UP, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
	}
	parts.push(svg('text', { x: box.l, y: height - 5, 'font-size': 11, fill: 'currentColor', 'fill-opacity': 0.65 }, [ _('3 minutes ago') ]));
	parts.push(svg('text', { x: width - box.r, y: height - 5, 'text-anchor': 'end', 'font-size': 11, fill: 'currentColor', 'fill-opacity': 0.65 }, [ _('now') ]));

	var last = speeds[speeds.length - 1] || { up: 0, down: 0 };
	return [
		legend([ [ COLOR_DOWN, _('Download speed') + ': ' + talaria.formatRate(last.down) ],
		         [ COLOR_UP, _('Upload speed') + ': ' + talaria.formatRate(last.up) ] ]),
		svg('svg', { width: width, height: height, viewBox: '0 0 ' + width + ' ' + height, style: 'display:block;max-width:100%' }, parts)
	];
}

// Keys going back from the router's current one: "YYYY-MM-DD HH", "YYYY-MM-DD", "YYYY-MM".
function pad(n) { return (n < 10 ? '0' : '') + n; }

function lastKeys(range, current, count) {
	var p = current.split(/[- ]/).map(Number);
	var out = [];
	for (var i = count - 1; i >= 0; i--) {
		var d;
		if (range === 'hour') {
			d = new Date(Date.UTC(p[0], p[1] - 1, p[2], p[3] - i));
			out.push(d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()));
		}
		else if (range === 'day') {
			d = new Date(Date.UTC(p[0], p[1] - 1, p[2] - i));
			out.push(d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()));
		}
		else {
			d = new Date(Date.UTC(p[0], p[1] - 1 - i, 1));
			out.push(d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1));
		}
	}
	return out;
}

var MONTHS = null;
function monthName(m) {
	MONTHS = MONTHS || [ _('Jan'), _('Feb'), _('Mar'), _('Apr'), _('May'), _('Jun'),
		_('Jul'), _('Aug'), _('Sep'), _('Oct'), _('Nov'), _('Dec') ];
	return MONTHS[m - 1];
}

function keyLabel(range, key) {
	var p = key.split(/[- ]/).map(Number);
	if (range === 'hour')
		return pad(p[3]) + ':00';
	if (range === 'day')
		return p[2] + ' ' + monthName(p[1]);
	return monthName(p[1]) + ' ' + p[0];
}

function sumOf(list, key) {
	var t = [ 0, 0 ];
	(list || []).forEach(function(r) { if (r[0].indexOf(key) === 0) { t[0] += r[1]; t[1] += r[2]; } });
	return t;
}

function usageChart() {
	var counts = { hour: 24, day: 30, month: 12 }[usageRange];
	var keys = lastKeys(usageRange, usage.current[usageRange], counts);
	var byKey = {};
	(usage[usageRange] || []).forEach(function(r) { byKey[r[0]] = r; });
	var rows = keys.map(function(k) { var r = byKey[k]; return [ k, r ? r[1] : 0, r ? r[2] : 0 ]; });

	var width = chartWidth('talaria-usage'), height = 200;
	var max = niceMax(Math.max.apply(null, rows.map(function(r) { return r[1] + r[2]; }).concat([ 1024 ])));
	var box = frame(width, height, max, function(v) { return talaria.formatBytes(v); });
	var slot = box.w / rows.length;
	var bw = Math.max(2, slot * 0.7);
	var y = function(v) { return box.h * v / max; };
	var parts = box.grid.slice();
	// a label every few bars, so they do not overlap
	var every = Math.ceil(rows.length / Math.max(1, Math.floor(box.w / 56)));

	rows.forEach(function(r, i) {
		var x = box.l + i * slot + (slot - bw) / 2;
		var hd = y(r[2]), hu = y(r[1]);
		var base = box.t + box.h;
		var tip = keyLabel(usageRange, r[0]) + (usageRange === 'hour' ? ' (' + r[0].substr(0, 10) + ')' : '') +
			'\n↓ ' + talaria.formatBytes(r[2]) + '\n↑ ' + talaria.formatBytes(r[1]);
		parts.push(svg('g', {}, [
			svg('title', {}, [ tip ]),
			// a full-height hover target, so thin or empty bars still show their numbers
			svg('rect', { x: box.l + i * slot, y: box.t, width: slot, height: box.h, fill: 'transparent' }),
			svg('rect', { x: x, y: base - hd, width: bw, height: hd, fill: COLOR_DOWN }),
			svg('rect', { x: x, y: base - hd - hu, width: bw, height: hu, fill: COLOR_UP })
		]));
		if ((rows.length - 1 - i) % every === 0)
			parts.push(svg('text', { x: box.l + i * slot + slot / 2, y: height - 5, 'text-anchor': 'middle',
				'font-size': 11, fill: 'currentColor', 'fill-opacity': 0.65 }, [ keyLabel(usageRange, r[0]) ]));
	});

	return svg('svg', { width: width, height: height, viewBox: '0 0 ' + width + ' ' + height, style: 'display:block;max-width:100%' }, parts);
}

function usageSection(view) {
	if (!usage)
		return E('em', { 'class': 'talaria-dim' }, _('Loading…'));

	var today = sumOf(usage.day, usage.current.day);
	var month = sumOf(usage.month, usage.current.month);
	var fmt = function(t) {
		return talaria.formatBytes(t[0] + t[1]) + '  (↓ ' + talaria.formatBytes(t[1]) + '  ↑ ' + talaria.formatBytes(t[0]) + ')';
	};

	var tabs = [ [ 'hour', _('Last 24 hours') ], [ 'day', _('Last 30 days') ], [ 'month', _('Last 12 months') ] ];
	return [
		usage.enabled ? '' : E('div', { 'class': 'alert-message' }, [
			_('Usage statistics are off, so nothing new is counted.'), ' ',
			E('a', { 'href': L.url('admin', 'vpn', 'divine-talaria', 'settings') }, _('Settings'))
		]),
		talaria.scroll(E('div', { 'class': 'table talaria-table' }, [
			E('div', { 'class': 'tr' }, [
				E('div', { 'class': 'td left', 'style': 'width:35%' }, _('Today')),
				E('div', { 'class': 'td left' }, fmt(today))
			]),
			E('div', { 'class': 'tr' }, [
				E('div', { 'class': 'td left' }, _('This month')),
				E('div', { 'class': 'td left' }, fmt(month))
			])
		])),
		E('div', { 'style': 'display:flex;gap:.4em;flex-wrap:wrap;margin:.8em 0 .2em' }, tabs.map(function(t) {
			return E('button', {
				'class': 'cbi-button' + (t[0] === usageRange ? ' cbi-button-action' : ''),
				'click': function() { usageRange = t[0]; view.drawUsage(); }
			}, t[1]);
		}).concat([
			E('button', {
				'class': 'cbi-button cbi-button-remove', 'style': 'margin-left:auto',
				'click': ui.createHandlerFn(view, 'handleStatsReset')
			}, _('Reset statistics'))
		])),
		legend([ [ COLOR_DOWN, _('Download traffic') ], [ COLOR_UP, _('Upload traffic') ] ]),
		usageChart()
	];
}

function deviceName(ip) {
	if (!ip)
		return '-';
	return hostNames[ip] ? E('span', { 'title': ip }, hostNames[ip]) : ip;
}

function duration(start) {
	var t = Date.parse(start);
	if (isNaN(t))
		return '-';
	return talaria.formatUptime(Math.max(0, (Date.now() - t) / 1000));
}

function delayCell(ms) {
	if (ms == null)
		return E('span', { 'class': 'talaria-dim' }, '-');
	if (ms <= 0)
		return E('span', { 'style': 'color:#f44336' }, _('no answer'));
	return E('span', { 'style': 'color:' + (ms < 300 ? '#2e7d32' : '#e08800') }, ms + ' ms');
}

function summary(d) {
	var now = Date.now(), up = 0, down = 0;
	if (prev && now > prev.at) {
		var s = (now - prev.at) / 1000;
		up = Math.max(0, (d.upload_total - prev.up) / s);
		down = Math.max(0, (d.download_total - prev.down) / s);
		speeds.push({ up: up, down: down });
		if (speeds.length > SPEED_POINTS)
			speeds.shift();
	}
	prev = { at: now, up: d.upload_total, down: d.download_total };

	return talaria.scroll(E('div', { 'class': 'table talaria-table' }, [
		E('div', { 'class': 'tr' }, [
			E('div', { 'class': 'td left', 'style': 'width:35%' }, _('Upload traffic')),
			E('div', { 'class': 'td left' }, talaria.formatBytes(d.upload_total) + '  (' + talaria.formatRate(up) + ')')
		]),
		E('div', { 'class': 'tr' }, [
			E('div', { 'class': 'td left' }, _('Download traffic')),
			E('div', { 'class': 'td left' }, talaria.formatBytes(d.download_total) + '  (' + talaria.formatRate(down) + ')')
		]),
		E('div', { 'class': 'tr' }, [
			E('div', { 'class': 'td left' }, _('Open connections')),
			E('div', { 'class': 'td left' }, String(d.count || 0))
		])
	]));
}

function groupSection(d, view) {
	var g = d.group;
	if (!g)
		return [];

	var auto = g.type === 'URLTest';
	var rows = g.members.map(function(m) {
		var inUse = auto ? (m.label === g.now) : (g.members.length === 1);
		var tested = delays ? delays[m.label] : undefined;
		return E('div', { 'class': 'tr' }, [
			E('div', { 'class': 'td' }, [
				inUse ? E('span', { 'style': 'color:#4caf50;font-weight:bold' }, '● ') : '',
				inUse ? E('strong', {}, m.label) : m.label
			]),
			E('div', { 'class': 'td' }, delayCell(tested !== undefined ? tested : m.delay))
		]);
	});

	var how = auto
		? _('Fastest, with failover: new connections use %s.').format(g.now || '?')
		: (g.members.length > 1 ? _('In turn: connections are spread over all servers.') : '');

	return E('div', { 'class': 'cbi-section' }, [
		E('h3', {}, g.members.length > 1 ? _('Servers in use') : _('Server in use')),
		how ? E('div', { 'class': 'cbi-section-descr' }, how) : '',
		talaria.scroll(E('div', { 'class': 'table talaria-table' }, [
			E('div', { 'class': 'tr table-titles' }, [
				E('div', { 'class': 'th' }, _('Server')),
				E('div', { 'class': 'th' }, _('Latency'))
			])
		].concat(rows))),
		E('div', { 'style': 'margin-top:.7em' },
			E('button', {
				'class': 'cbi-button cbi-button-action',
				'click': ui.createHandlerFn(view, 'handleDelayTest')
			}, _('Test latency')))
	]);
}

function matches(c) {
	if (!filterText)
		return true;
	var t = filterText.toLowerCase();
	return [ c.host, c.destination, c.source, hostNames[c.source], c.via, c.network ]
		.some(function(v) { return v && String(v).toLowerCase().indexOf(t) >= 0; });
}

function connectionTable(d, view) {
	var now = Date.now();
	var seen = {};
	var list = (d.connections || []).filter(matches);

	var rows = list.map(function(c) {
		seen[c.id] = true;
		var p = prevConn[c.id], rate = '';
		if (p && now > p.at) {
			var s = (now - p.at) / 1000;
			var r = Math.max(0, (c.download - p.down) / s) + Math.max(0, (c.upload - p.up) / s);
			if (r >= 1)
				rate = talaria.formatRate(r);
		}
		prevConn[c.id] = { at: now, up: c.upload, down: c.download };

		return E('div', { 'class': 'tr' }, [
			E('div', { 'class': 'td' }, deviceName(c.source)),
			E('div', { 'class': 'td', 'style': 'word-break:break-all' }, c.host
				? [ c.host, E('div', { 'class': 'talaria-dim' }, c.destination) ]
				: c.destination),
			E('div', { 'class': 'td' }, (c.network || '').toUpperCase()),
			E('div', { 'class': 'td' }, c.direct ? E('span', { 'class': 'talaria-dim' }, _('direct')) : c.via),
			E('div', { 'class': 'td', 'style': 'white-space:nowrap' }, [
				'↑ ' + talaria.formatBytes(c.upload), E('br'), '↓ ' + talaria.formatBytes(c.download),
				rate ? E('div', { 'class': 'talaria-dim' }, rate) : ''
			]),
			E('div', { 'class': 'td' }, duration(c.start)),
			talaria.rowActions([
				E('button', {
					'class': 'cbi-button cbi-button-remove',
					'click': ui.createHandlerFn(view, function() { return view.handleClose(c.id); })
				}, _('Close'))
			])
		]);
	});

	// forget speeds of connections that are gone
	Object.keys(prevConn).forEach(function(id) { if (!seen[id]) delete prevConn[id]; });

	if (!rows.length)
		rows = [ E('div', { 'class': 'tr placeholder' }, [
			E('div', { 'class': 'td' }, E('em', {}, filterText
				? _('No connections match this filter.')
				: _('No open connections right now.')))
		]) ];

	var shown = (d.count > list.length && !filterText)
		? E('div', { 'class': 'talaria-dim', 'style': 'margin-top:.4em' },
			_('Showing the newest %d of %d connections.').format(list.length, d.count))
		: '';

	return [ talaria.scroll(E('div', { 'class': 'table cbi-section-table talaria-table' }, [
		E('div', { 'class': 'tr table-titles' }, [
			E('div', { 'class': 'th' }, _('Device')),
			E('div', { 'class': 'th' }, _('Destination')),
			E('div', { 'class': 'th' }, _('Protocol')),
			E('div', { 'class': 'th' }, _('Via')),
			E('div', { 'class': 'th' }, _('Traffic')),
			E('div', { 'class': 'th' }, _('Duration')),
			E('div', { 'class': 'th talaria-act' }, '')
		])
	].concat(rows))), shown ];
}

function notRunning() {
	return E('div', { 'class': 'alert-message' }, [
		_('The tunnel is not running, so there is no traffic to show.'), ' ',
		E('a', { 'href': L.url('admin', 'vpn', 'divine-talaria', 'status') }, _('Open the Status page'))
	]);
}

return view.extend({
	load: function() {
		return Promise.all([
			talaria.traffic(LIMIT).catch(function(e) { return { error: e.message }; }),
			talaria.hostHints().catch(function() { return {}; }),
			talaria.stats().catch(function() { return null; })
		]);
	},

	draw: function(d) {
		lastData = d;
		var set = function(id, v) {
			var el = document.getElementById(id);
			if (el) dom.content(el, v);
		};
		if (!d || d.error) {
			set('talaria-traffic-summary', notRunning());
			set('talaria-speed', []);
			set('talaria-traffic-group', []);
			set('talaria-traffic-conns', []);
			return;
		}
		set('talaria-traffic-summary', summary(d));
		set('talaria-speed', speedChart());
		set('talaria-traffic-group', groupSection(d, this));
		set('talaria-traffic-conns', connectionTable(d, this));
	},

	drawUsage: function() {
		var el = document.getElementById('talaria-usage');
		if (el)
			dom.content(el, usageSection(this));
	},

	loadUsage: function() {
		return talaria.stats().then(L.bind(function(s) {
			usage = s;
			this.drawUsage();
		}, this)).catch(function() {});
	},

	refresh: function() {
		// the counts move once a minute; the live numbers every poll
		if (++usageTick >= 20) {
			usageTick = 0;
			this.loadUsage();
		}
		return talaria.traffic(LIMIT).then(L.bind(this.draw, this)).catch(L.bind(function(e) {
			this.draw({ error: e.message });
		}, this));
	},

	handleStatsReset: function() {
		if (!confirm(_('Delete all usage statistics? This cannot be undone.')))
			return;
		return talaria.statsReset().then(L.bind(function(res) {
			talaria.checked(res);
			return this.loadUsage();
		}, this)).catch(function(err) {
			ui.addNotification(null, E('p', _('Could not reset: %s').format(err.message)), 'error');
		});
	},

	handleDelayTest: function() {
		ui.showModal(_('Testing latency…'), [
			E('p', { 'class': 'spinning' }, _('Each server is asked for a test page through its own connection.'))
		]);
		return talaria.delayTest().then(L.bind(function(res) {
			ui.hideModal();
			talaria.checked(res);
			delays = res.results || {};
			this.draw(lastData);
		}, this)).catch(function(err) {
			ui.hideModal();
			ui.addNotification(null, E('p', _('Could not test: %s').format(err.message)), 'error');
		});
	},

	handleClose: function(id) {
		return talaria.closeConnection(id).then(L.bind(function(res) {
			talaria.checked(res);
			return this.refresh();
		}, this)).catch(function(err) {
			ui.addNotification(null, E('p', _('Could not close: %s').format(err.message)), 'error');
		});
	},

	handleCloseAll: function() {
		if (!confirm(_('Close every open connection? Apps reconnect on their own.')))
			return;
		return this.handleClose('');
	},

	render: function(data) {
		var hints = data[1] || {};
		hostNames = {};
		Object.keys(hints).forEach(function(mac) {
			var h = hints[mac];
			(h.ipaddrs || []).forEach(function(ip) {
				if (h.name)
					hostNames[ip] = h.name.replace(/\.lan$/, '');
			});
		});
		prev = null;
		prevConn = {};
		delays = null;
		speeds = [];
		usage = data[2] || null;
		usageTick = 0;

		var self = this;
		var filter = E('input', {
			'class': 'cbi-input-text', 'type': 'search',
			'placeholder': _('Filter: site, IP or device'),
			'style': 'min-width:16em',
			'input': function(ev) { filterText = ev.target.value.trim(); self.draw(lastData); }
		});

		var page = E('div', { 'class': 'cbi-map talaria-page' }, [
			talaria.style(),
			E('h2', {}, _('Traffic')),
			E('div', { 'class': 'cbi-map-descr' },
				_('What is going through the tunnel right now. Site names are read from the connection itself (TLS SNI or HTTP Host); where there is none, the address is shown.')),
			E('div', { 'class': 'cbi-section' }, [
				E('div', { 'id': 'talaria-traffic-summary' }),
				E('div', { 'id': 'talaria-speed', 'style': 'margin-top:.6em' })
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Usage')),
				E('div', { 'id': 'talaria-usage' })
			]),
			E('div', { 'id': 'talaria-traffic-group' }),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Connections')),
				E('div', { 'style': 'display:flex;gap:.6em;flex-wrap:wrap;align-items:center;margin-bottom:.7em' }, [
					filter,
					E('button', {
						'class': 'cbi-button cbi-button-remove',
						'click': ui.createHandlerFn(this, 'handleCloseAll')
					}, _('Close all'))
				]),
				E('div', { 'id': 'talaria-traffic-conns' })
			])
		]);

		window.setTimeout(L.bind(function() { this.draw(data[0]); this.drawUsage(); }, this), 0);
		// charts are drawn to the width they have; redraw when it changes
		var resized = null;
		window.addEventListener('resize', L.bind(function() {
			window.clearTimeout(resized);
			resized = window.setTimeout(L.bind(function() { this.drawUsage(); this.draw(lastData); }, this), 200);
		}, this));
		poll.add(L.bind(this.refresh, this), 3);
		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
