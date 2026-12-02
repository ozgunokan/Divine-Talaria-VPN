'use strict';
'require view';
'require ui';
'require dom';
'require poll';
'require talaria';

// Connection status and the single connect/disconnect control. The button
// follows the state: "Connect" when off, "Disconnect" when on, and while
// connected, choosing another server adds "Switch to this server".

function row(label, value, id) {
	return E('div', { 'class': 'tr' }, [
		E('div', { 'class': 'td left', 'style': 'width:35%' }, label),
		E('div', { 'class': 'td left', 'id': id }, value)
	]);
}

// tun0 counters seen from the router: rx = into the tunnel from the LAN
// (upload), tx = out of the tunnel to the LAN (download).
var last = null;
function traffic(st) {
	var t = st.tun;
	if (!t)
		return { up: '-', down: '-' };
	var now = Date.now(), upRate = 0, downRate = 0;
	if (last && now > last.at) {
		var secs = (now - last.at) / 1000;
		upRate = Math.max(0, (t.rx_bytes - last.rx) / secs);
		downRate = Math.max(0, (t.tx_bytes - last.tx) / secs);
	}
	last = { at: now, rx: t.rx_bytes, tx: t.tx_bytes };
	return {
		up: talaria.formatBytes(t.rx_bytes) + '  (' + talaria.formatRate(upRate) + ')',
		down: talaria.formatBytes(t.tx_bytes) + '  (' + talaria.formatRate(downRate) + ')'
	};
}

function serverCell(st) {
	if (!st.server)
		return E('em', {}, _('no server selected'));
	if (st.server.kind === 'group')
		return E('span', {}, [
			E('strong', {}, talaria.nodeLabel(st.server)),
			E('span', { 'class': 'talaria-dim' }, '  ' + talaria.transportLabel(st.server)),
			E('div', { 'class': 'talaria-dim' },
				st.server.members.map(function(m) { return m.label; }).join(', '))
		]);
	return E('span', {}, [
		E('strong', {}, talaria.nodeLabel(st.server)),
		E('span', { 'class': 'talaria-dim' }, '  ' + st.server.address + ':' + st.server.port +
			'  ·  ' + talaria.transportLabel(st.server))
	]);
}

function bootCell(st) {
	if (st.enabled && st.boot_enabled)
		return E('span', { 'style': 'color:#2e7d32' }, '✓ ' + _('on'));
	return E('span', { 'style': 'color:#9e9e9e' }, [
		'✗ ' + _('off'),
		E('span', { 'class': 'talaria-dim' }, ' — ' + _('the tunnel will not come up by itself after a reboot'))
	]);
}

function wanCell(st) {
	var w = st.wan;
	if (!w)
		return E('span', { 'style': 'color:#f44336' }, _('no default route — WAN is down'));
	return E('span', {}, [
		E('strong', {}, w.iface), ' (' + (w.device || '?') + ', ' + (w.proto || '?') + ')  ',
		E('span', { 'class': 'talaria-dim' }, (w.ipv4 || '') + (w.gateway ? ' → ' + w.gateway : ''))
	]);
}

// A modem's data session can drop silently while netifd keeps showing the
// interface as up. Seeing it here is the first answer to "why is the tunnel
// not working".
function modemCell(st) {
	var m = st.wan && st.wan.modem;
	if (!m)
		return '-';
	if (m === 'connected')
		return E('span', { 'style': 'color:#2e7d32' }, '✓ ' + _('connected'));
	return E('span', { 'style': 'color:#f44336' }, [
		E('strong', {}, m),
		E('div', { 'class': 'talaria-dim' },
			_('The interface looks up, but the modem\'s data session has dropped. Restart the WAN interface under Network → Interfaces.'))
	]);
}

// What the WAN watchdog last saw and did.
function watchdogCell(st) {
	var w = st.watchdog;
	if (!w)
		return E('span', { 'style': 'color:#9e9e9e' }, '✗ ' + _('off'));

	var parts = [];
	switch (w.health) {
	case 'ok':
		parts.push(E('span', { 'style': 'color:#2e7d32' }, '✓ ' + _('watching %s').format(w.iface || '?')));
		break;
	case 'failing':
		parts.push(E('span', { 'style': 'color:#e08800' }, _('%s is not answering, check %d').format(w.iface || '?', w.fails || 0)));
		break;
	case 'restarting':
		parts.push(E('span', { 'style': 'color:#e08800' }, _('restarting %s').format(w.iface || '?')));
		break;
	case 'no-route':
		parts.push(E('span', { 'style': 'color:#9e9e9e' }, _('waiting for the WAN to come up')));
		break;
	default:
		parts.push(E('span', { 'style': 'color:#9e9e9e' }, _('starting')));
	}

	if (w.restarts > 0) {
		var when = new Date(w.last_restart * 1000).toLocaleString();
		parts.push(E('div', { 'class': 'talaria-dim' }, (w.restarts === 1)
			? _('Restarted the WAN once, at %s: %s').format(when, w.last_reason || '?')
			: _('Restarted the WAN %d times, last at %s: %s').format(w.restarts, when, w.last_reason || '?')));
	}
	return E('span', {}, parts);
}

function memText(st) {
	if (!st.memory)
		return '-';
	return _('%d MB free of %d MB').format(st.memory.available_mb, st.memory.total_mb) +
		(st.shoes_rss_mb != null ? '  ·  shoes ' + st.shoes_rss_mb + ' MB' : '');
}

function errorBox(st) {
	if (st.connected || !st.enabled)
		return [];
	var err = talaria.lastError(st);
	if (!err)
		return [];
	return E('div', { 'class': 'alert-message warning' }, [
		E('strong', {}, _('Last error:') + ' '), err,
		E('div', { 'style': 'margin-top:.4em' },
			E('a', { 'href': L.url('admin', 'vpn', 'divine-talaria', 'logs') }, _('Open the log')))
	]);
}

var select = null;
var lastStatus = {};

function actionButtons(st) {
	var connected = st.connected || (st.enabled && st.running);
	var switching = connected && select.value && select.value !== (st.server_id || '');

	var connect = E('button', {
		'class': 'cbi-button cbi-button-apply',
		'click': ui.createHandlerFn(null, function() {
			if (!select.value) {
				ui.addNotification(null, E('p', _('Select a server first.')), 'warning');
				return;
			}
			return talaria.doConnect(select.value).then(refresh);
		})
	}, switching ? _('Switch to this server') : _('Connect'));

	var disconnect = E('button', {
		'class': 'cbi-button cbi-button-reset',
		'click': ui.createHandlerFn(null, function() {
			return talaria.doDisconnect().then(refresh);
		})
	}, _('Disconnect'));

	if (!connected)
		return [ connect ];
	return switching ? [ connect, disconnect ] : [ disconnect ];
}

function dnsText(st) {
	return st.dns_mode === 'tunnel' ? _('through the tunnel') : _('direct (ISP)');
}

// Whether the router's own traffic is in the tunnel: the setting, and
// whether the rules are actually in place (they need a known WAN device).
function routerText(st) {
	if (!st.proxy_router)
		return _('direct (ISP)');
	if (st.router_routed)
		return _('through the tunnel');
	if (st.connected)
		return E('span', { 'style': 'color:#e08800' }, _('on, but not active: the WAN device is unknown'));
	return _('through the tunnel, once connected');
}

function redraw(st) {
	lastStatus = st || lastStatus;
	st = lastStatus;
	var tr = traffic(st);
	var set = function(id, v) {
		var el = document.getElementById(id);
		if (el) dom.content(el, v);
	};
	set('talaria-state', talaria.badge(st));
	set('talaria-server', serverCell(st));
	set('talaria-mode', talaria.modeName(st.mode));
	set('talaria-lan', talaria.lanModeName(st));
	set('talaria-dns', dnsText(st));
	set('talaria-router', routerText(st));
	set('talaria-uptime', st.running && st.uptime != null ? talaria.formatUptime(st.uptime) : '-');
	set('talaria-boot', bootCell(st));
	set('talaria-up', tr.up);
	set('talaria-down', tr.down);
	set('talaria-error', errorBox(st));
	set('talaria-wan', wanCell(st));
	set('talaria-modem', modemCell(st));
	set('talaria-watchdog', watchdogCell(st));
	set('talaria-mem', memText(st));
	set('talaria-actions', actionButtons(st));
}

function refresh() {
	return talaria.status().then(redraw);
}

return view.extend({
	load: function() {
		return Promise.all([ talaria.status(), talaria.nodes() ]);
	},

	render: function(data) {
		var st = data[0] || {};
		var targets = talaria.targetOptions(data[1] || {}, st.server_id);
		lastStatus = st;
		last = null;

		select = E('select', {
			'class': 'cbi-input-select',
			'change': function() { redraw(null); }
		}, targets.length
			? targets
			: [ E('option', { 'value': '' }, _('No servers — add one on the Servers page')) ]);

		var tr = traffic(st);

		poll.add(refresh, 3);

		return E('div', { 'class': 'cbi-map talaria-page' }, [
			talaria.style(),
			E('h2', {}, 'Divine-Talaria'),
			E('div', { 'class': 'cbi-map-descr' },
				_('A VPN client built on shoes: carries LAN traffic to your server through a TUN device.')),

			E('div', { 'id': 'talaria-error' }, errorBox(st)),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Connection')),
				talaria.scroll(E('div', { 'class': 'table talaria-table' }, [
					row(_('Status'), talaria.badge(st), 'talaria-state'),
					row(_('Server'), serverCell(st), 'talaria-server'),
					row(_('Mode'), talaria.modeName(st.mode), 'talaria-mode'),
					row(_('Captured devices'), talaria.lanModeName(st), 'talaria-lan'),
					row(_('DNS'), dnsText(st), 'talaria-dns'),
					row(_('Router\'s own traffic'), routerText(st), 'talaria-router'),
					row(_('Uptime'), st.running && st.uptime != null ? talaria.formatUptime(st.uptime) : '-', 'talaria-uptime'),
					row(_('Start on boot'), bootCell(st), 'talaria-boot'),
					row(_('Upload traffic'), tr.up, 'talaria-up'),
					row(_('Download traffic'), tr.down, 'talaria-down')
				])),
				E('div', { 'style': 'margin-top:1em;display:flex;gap:.5em;flex-wrap:wrap;align-items:center' }, [
					select,
					E('span', { 'id': 'talaria-actions', 'style': 'display:flex;gap:.5em' }, actionButtons(st))
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Network and system')),
				talaria.scroll(E('div', { 'class': 'table talaria-table' }, [
					row(_('WAN'), wanCell(st), 'talaria-wan'),
					row(_('Modem data session'), modemCell(st), 'talaria-modem'),
					row(_('WAN watchdog'), watchdogCell(st), 'talaria-watchdog'),
					row(_('TUN device'), st.tun_device || '-'),
					row(_('Memory'), memText(st), 'talaria-mem'),
					row(_('Core'), st.version || '-')
				]))
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
