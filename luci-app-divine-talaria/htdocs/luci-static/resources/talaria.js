'use strict';
'require baseclass';
'require rpc';
'require ui';

// Divine-Talaria: RPC bindings, styles and helpers shared by the views.

var callStatus = rpc.declare({ object: 'divine-talaria', method: 'status' });
var callNodes = rpc.declare({ object: 'divine-talaria', method: 'nodes' });
var callImport = rpc.declare({
	object: 'divine-talaria', method: 'import_links', params: [ 'text' ]
});
var callSaveNode = rpc.declare({
	object: 'divine-talaria', method: 'save_node', params: [ 'id', 'node' ]
});
var callDeleteNode = rpc.declare({
	object: 'divine-talaria', method: 'delete_node', params: [ 'id' ]
});
var callConnect = rpc.declare({
	object: 'divine-talaria', method: 'connect', params: [ 'id' ]
});
var callDisconnect = rpc.declare({ object: 'divine-talaria', method: 'disconnect' });
var callLogs = rpc.declare({
	object: 'divine-talaria', method: 'logs', params: [ 'limit' ]
});
var callAbout = rpc.declare({ object: 'divine-talaria', method: 'about' });
var callTraffic = rpc.declare({
	object: 'divine-talaria', method: 'traffic', params: [ 'limit' ]
});
var callDelayTest = rpc.declare({ object: 'divine-talaria', method: 'delay_test' });
var callCloseConnection = rpc.declare({
	object: 'divine-talaria', method: 'close_connection', params: [ 'id' ]
});
var callStats = rpc.declare({ object: 'divine-talaria', method: 'stats' });
var callStatsReset = rpc.declare({ object: 'divine-talaria', method: 'stats_reset' });
var callHostHints = rpc.declare({
	object: 'luci-rpc', method: 'getHostHints', expect: { '': {} }
});

// Tables stay tables whatever the theme says; below 720px each row turns
// into a card whose cells are labelled with their column title.
var CSS = [
	'.talaria-table { display: table !important; width: 100%; border-collapse: collapse; }',
	'.talaria-table > .tr { display: table-row !important; }',
	'.talaria-table > .tr > .th, .talaria-table > .tr > .td {',
	'  display: table-cell !important; padding: .5em .65em; vertical-align: middle; }',
	'.talaria-table > .tr + .tr > .td { border-top: 1px solid rgba(128,128,128,.18); }',
	'.talaria-table > .tr.table-titles > .th { font-weight: 600; opacity: .7; white-space: nowrap; }',
	'.talaria-wrap { overflow-x: auto; max-width: 100%; }',
	'.talaria-actions { display: inline-flex; gap: .35em; flex-wrap: nowrap; }',
	'.talaria-actions > .cbi-button { margin: 0 !important; flex: none !important; }',
	'.talaria-table > .tr > .td.talaria-act { text-align: right; white-space: nowrap; }',
	'.talaria-none { padding: .8em .2em; opacity: .7; font-style: italic; }',
	'.talaria-badge { color: #fff; padding: .15em .75em; border-radius: 1em; font-weight: 600; white-space: nowrap; }',
	'.talaria-dim { opacity: .65; font-size: 92%; }',
	'.modal .cbi-value-field input, .modal .cbi-value-field select { max-width: 100%; box-sizing: border-box; }',
	// themes give dialogs a fixed width; on a window narrower than that the
	// dialog spills over both edges and its text is cut off
	'.modal { max-width: calc(100vw - 2em) !important; box-sizing: border-box; }',
	'.talaria-mono { font-family: monospace; font-size: 12px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; }',
	'@media (max-width: 720px) {',
	'  .talaria-card, .talaria-card > .tr, .talaria-card > .tr > .td { display: block !important; width: auto !important; }',
	'  .talaria-card > .tr.table-titles { display: none !important; }',
	'  .talaria-card > .tr { padding: .6em 0; border-top: 1px solid rgba(128,128,128,.25); }',
	'  .talaria-card > .tr > .td { border: 0 !important; padding: .15em 0 !important; display: flex !important;',
	'    justify-content: space-between; gap: 1em; text-align: left !important; overflow-wrap: anywhere; }',
	'  .talaria-card > .tr > .td[data-label]::before { content: attr(data-label); font-weight: 600; opacity: .6; flex: none; }',
	'  .talaria-card > .tr > .td.talaria-act { justify-content: flex-start; padding-top: .5em !important; }',
	'  .talaria-card .talaria-actions { flex-wrap: wrap; }',
	'  .talaria-page select, .talaria-page input, .talaria-page textarea,',
	'  .modal select, .modal input, .modal textarea { max-width: 100%; box-sizing: border-box; }',
	'  .talaria-page .cbi-value, .modal .cbi-value { display: block !important; }',
	'  .talaria-page .cbi-value-title, .talaria-page .cbi-value-field,',
	'  .modal .cbi-value-title, .modal .cbi-value-field {',
	'    display: block !important; width: auto !important; float: none !important; text-align: left !important; padding-left: 0 !important; }',
	'  .talaria-page .cbi-value-description { overflow-wrap: anywhere; }',
	'  .talaria-page .cbi-tabmenu, ul.tabs { display: flex !important; flex-wrap: wrap !important; overflow: visible !important; }',
	'}'
].join('\n');

// Backend errors are fixed English sentences, so they can be translated
// here like any other string. Anything unknown is shown as it came.
function errText(msg) {
	return msg ? _(String(msg)) : '';
}

return baseclass.extend({
	status: callStatus,
	nodes: callNodes,
	importLinks: callImport,
	saveNode: callSaveNode,
	deleteNode: callDeleteNode,
	connect: callConnect,
	disconnect: callDisconnect,
	logs: callLogs,
	about: callAbout,
	traffic: callTraffic,
	delayTest: callDelayTest,
	closeConnection: callCloseConnection,
	stats: callStats,
	statsReset: callStatsReset,
	hostHints: callHostHints,
	errText: errText,

	REPO: 'https://github.com/ozgunokan/Divine-Talaria-VPN',

	style: function() {
		return E('style', { 'type': 'text/css' }, CSS);
	},

	// For a form.ListValue shown in a GridSection: the option's label in the
	// table, not the raw stored value.
	listLabel: function(section_id) {
		var v = this.cfgvalue(section_id);
		if (v == null || v === '')
			v = this.default;
		var i = this.keylist.indexOf(v);
		return i >= 0 ? this.vallist[i] : (v || '-');
	},

	// Turns the RPC error shape ({ error: '...' }) into an exception.
	checked: function(res) {
		if (res && res.error)
			throw new Error(errText(res.error));
		return res;
	},

	rowActions: function(buttons) {
		return E('div', { 'class': 'td talaria-act' },
			E('span', { 'class': 'talaria-actions' }, buttons));
	},

	// Wraps a table: labels each cell with its column title (for the phone
	// card layout) and moves a "placeholder" row below the table as a note.
	scroll: function(table) {
		var rows = Array.prototype.slice.call(table.querySelectorAll(':scope > .tr'));
		var head = rows.filter(function(r) { return r.classList.contains('table-titles'); })[0];
		var notes = [];

		rows.forEach(function(r) {
			if (r.classList.contains('placeholder')) {
				notes.push(E('div', { 'class': 'talaria-none' }, r.textContent));
				r.remove();
			}
		});

		if (head) {
			var labels = Array.prototype.map.call(head.children, function(c) { return c.textContent.trim(); });
			rows.forEach(function(r) {
				if (r === head || !r.parentNode)
					return;
				Array.prototype.forEach.call(r.children, function(c, i) {
					if (labels[i] && !c.classList.contains('talaria-act'))
						c.setAttribute('data-label', labels[i]);
				});
			});
			table.classList.add('talaria-card');
			if (notes.length && table.children.length === 1)
				head.remove();
		}

		return E('div', {}, [ E('div', { 'class': 'talaria-wrap' }, table) ].concat(notes));
	},

	modeName: function(mode) {
		switch (mode) {
		case 'tun':   return 'TUN';
		case 'mixed': return _('Mixed (HTTP + SOCKS5)');
		case 'both':  return _('TUN + Mixed');
		default:      return mode || '-';
		}
	},

	lanModeName: function(st) {
		var n = (st.lan_hosts || []).length;
		switch (st.lan_mode) {
		case 'all':     return _('Whole LAN');
		case 'include': return _('Only selected devices (%d)').format(n);
		case 'exclude': return _('All except selected devices (%d)').format(n);
		default:        return st.lan_mode || '-';
		}
	},

	nodeLabel: function(n) {
		if (!n)
			return '';
		if (n.kind === 'group')
			return n.label || n.id;
		return n.label || ((n.address || '?') + ':' + (n.port || '?'));
	},

	// The connect picker: groups first (they are the ones that fail over),
	// then the servers.
	targetOptions: function(data, current) {
		var self = this, out = [];
		var groups = data.groups || [], nodes = data.nodes || [];
		function opt(n) {
			return E('option', { 'value': n.id, 'selected': n.id === current ? '' : null },
				self.nodeLabel(n) + '  —  ' + self.transportLabel(n));
		}
		if (groups.length)
			out.push(E('optgroup', { 'label': _('Groups') }, groups.map(opt)));
		if (nodes.length)
			out.push(E('optgroup', { 'label': _('Servers') }, nodes.map(opt)));
		return out;
	},

	groupTypeName: function(type) {
		switch (type) {
		case 'round-robin': return _('in turn (round-robin)');
		default:            return _('fastest, with failover (url-test)');
		}
	},

	transportLabel: function(n) {
		if (!n)
			return '';
		if (n.kind === 'group')
			return _('group of %d').format((n.members || []).length) + ', ' + this.groupTypeName(n.type);
		var t = n.type || 'vless';
		if (t === 'hysteria2' || t === 'tuic')
			return [ t, 'quic' ].concat(n.obfs_password ? [ 'salamander' ] : []).join(' / ');
		if (t === 'shadowsocks')
			return [ 'shadowsocks', n.cipher || '?' ].join(' / ');
		var parts = [ t, n.network || 'tcp' ];
		if (n.security && n.security !== 'none')
			parts.push(n.security);
		if (n.flow)
			parts.push(n.flow === 'xtls-rprx-vision' ? 'vision' : n.flow);
		return parts.join(' / ');
	},

	formatBytes: function(n) {
		n = Number(n) || 0;
		var units = [ 'B', 'KiB', 'MiB', 'GiB', 'TiB' ];
		var i = 0;
		while (n >= 1024 && i < units.length - 1) {
			n /= 1024;
			i++;
		}
		return (i === 0 ? Math.round(n) : n.toFixed(1)) + ' ' + units[i];
	},

	formatRate: function(n) {
		return this.formatBytes(n) + '/s';
	},

	formatUptime: function(s) {
		s = Number(s) || 0;
		var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600),
		    m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
		if (d > 0) return _('%dd %dh %dm').format(d, h, m);
		if (h > 0) return _('%dh %dm').format(h, m);
		if (m > 0) return _('%dm %ds').format(m, x);
		return _('%ds').format(x);
	},

	// Connected / starting / not running / off.
	state: function(st) {
		if (st.connected)
			return { text: _('Connected'), color: '#4caf50' };
		if (st.enabled && st.running)
			return { text: _('Starting…'), color: '#ff9800' };
		if (st.enabled)
			return { text: _('Not running'), color: '#f44336' };
		return { text: _('Not connected'), color: '#9e9e9e' };
	},

	badge: function(st) {
		var s = this.state(st);
		return E('span', { 'class': 'talaria-badge', 'style': 'background:' + s.color }, s.text);
	},

	// Connect/disconnect restart the service in the background; poll the
	// status until the outcome (connected, or an error) is visible.
	waitFor: function(pred, timeoutSec) {
		var self = this;
		var deadline = Date.now() + (timeoutSec || 20) * 1000;
		function tick() {
			return self.status().then(function(st) {
				if (pred(st))
					return st;
				if (Date.now() > deadline)
					return Promise.reject(Object.assign(new Error('timeout'), { status: st }));
				return new Promise(function(r) { setTimeout(r, 1000); }).then(tick);
			});
		}
		return new Promise(function(r) { setTimeout(r, 1200); }).then(tick);
	},

	// The most recent service error since routing last came up, if any.
	lastError: function(st) {
		var msgs = (st && st.messages) || [];
		for (var i = msgs.length - 1; i >= 0; i--) {
			if (/routing up:/.test(msgs[i]))
				return null;
			if (/failed|could not|did not appear|invalid|not found|unsupported/i.test(msgs[i]))
				return msgs[i].replace(/^.*?divine-talaria(\[\d+\])?: /, '').replace(/^.*?S99divine-talaria: /, '');
		}
		return null;
	},

	doConnect: function(id) {
		var self = this;
		ui.showModal(_('Connecting…'), [
			E('p', { 'class': 'spinning' }, _('Starting shoes and setting up routing'))
		]);
		return self.connect(id).then(function(res) {
			self.checked(res);
			return self.waitFor(function(st) {
				return st.connected || (!st.running && self.lastError(st));
			}, 25);
		}).then(function(st) {
			ui.hideModal();
			if (st.connected)
				ui.addNotification(null, E('p', _('Connected to %s.').format(self.nodeLabel(st.server))), 'info');
			else
				ui.addNotification(null, E('p', _('Could not connect: %s').format(self.lastError(st) || '?')), 'error');
			return st;
		}).catch(function(err) {
			ui.hideModal();
			var st = err.status;
			var why = (st && self.lastError(st)) ||
				(err.message === 'timeout' ? _('no connection after 25 seconds; see the Log page') : err.message);
			ui.addNotification(null, E('p', _('Could not connect: %s').format(why)), 'error');
		});
	},

	doDisconnect: function() {
		var self = this;
		ui.showModal(_('Disconnecting…'), [
			E('p', { 'class': 'spinning' }, _('Removing the routing rules'))
		]);
		return self.disconnect().then(function(res) {
			self.checked(res);
			return self.waitFor(function(st) { return !st.running; }, 15);
		}).then(function() {
			ui.hideModal();
			ui.addNotification(null, E('p', _('Disconnected.')), 'info');
		}).catch(function(err) {
			ui.hideModal();
			ui.addNotification(null, E('p', _('Could not disconnect: %s').format(err.message)), 'error');
		});
	}
});
