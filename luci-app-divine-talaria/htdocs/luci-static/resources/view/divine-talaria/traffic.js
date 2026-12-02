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
			talaria.hostHints().catch(function() { return {}; })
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
			set('talaria-traffic-group', []);
			set('talaria-traffic-conns', []);
			return;
		}
		set('talaria-traffic-summary', summary(d));
		set('talaria-traffic-group', groupSection(d, this));
		set('talaria-traffic-conns', connectionTable(d, this));
	},

	refresh: function() {
		return talaria.traffic(LIMIT).then(L.bind(this.draw, this)).catch(L.bind(function(e) {
			this.draw({ error: e.message });
		}, this));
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
			E('div', { 'class': 'cbi-section' }, E('div', { 'id': 'talaria-traffic-summary' })),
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

		window.setTimeout(L.bind(function() { this.draw(data[0]); }, this), 0);
		poll.add(L.bind(this.refresh, this), 3);
		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
