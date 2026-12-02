'use strict';
'require view';
'require ui';
'require dom';
'require talaria';

// Server list: add by pasting share links, connect, edit, delete.

var QUIC = [ 'hysteria2', 'tuic' ];
var STREAM = [ 'vless', 'vmess', 'trojan' ];

function isQuic(n) { return QUIC.indexOf(n.type) >= 0; }
function isStream(n) { return STREAM.indexOf(n.type || 'vless') >= 0; }
function usesTls(n) { return isQuic(n) || (isStream(n) && n.security === 'tls'); }

// The edit form's fields and when each one matters for the server being
// edited (`when`). On save, fields that do not apply are cleared, so a value
// left over from another transport or security (a WebSocket path on a server
// switched to TCP) does not linger in the config.
var FIELDS = [
	{ key: 'label',    label: _('Name'), always: true },
	{ key: 'address',  label: _('Address'), always: true },
	{ key: 'port',     label: _('Port'), always: true },
	{ key: 'uuid',     label: _('UUID'),
	  when: function(n) { return [ 'vless', 'vmess', 'tuic' ].indexOf(n.type || 'vless') >= 0; } },
	{ key: 'password', label: _('Password'),
	  when: function(n) { return [ 'trojan', 'shadowsocks', 'hysteria2', 'tuic' ].indexOf(n.type) >= 0; } },
	{ key: 'cipher',   label: _('Encryption'), when: function(n) { return n.type === 'shadowsocks'; },
	  options: [ [ 'aes-128-gcm', 'aes-128-gcm' ], [ 'aes-256-gcm', 'aes-256-gcm' ],
		[ 'chacha20-ietf-poly1305', 'chacha20-ietf-poly1305' ],
		[ '2022-blake3-aes-128-gcm', '2022-blake3-aes-128-gcm' ],
		[ '2022-blake3-aes-256-gcm', '2022-blake3-aes-256-gcm' ],
		[ '2022-blake3-chacha20-ietf-poly1305', '2022-blake3-chacha20-ietf-poly1305' ] ] },
	{ key: 'cipher',   label: _('Encryption'), when: function(n) { return n.type === 'vmess'; },
	  options: [ [ '', _('Automatic (Settings → Encryption preference)') ], [ 'aes-128-gcm', 'aes-128-gcm' ],
		[ 'chacha20-poly1305', 'chacha20-poly1305' ], [ 'none', _('None') ] ] },
	{ key: 'network',  label: _('Transport'), when: isStream, reload: true,
	  options: [ [ 'tcp', 'TCP' ], [ 'ws', 'WebSocket' ], [ 'xhttp', 'XHTTP' ] ] },
	{ key: 'path',     label: _('Path'),
	  when: function(n) { return isStream(n) && [ 'ws', 'xhttp' ].indexOf(n.network) >= 0; } },
	{ key: 'host',     label: _('Host header'),
	  when: function(n) { return isStream(n) && [ 'ws', 'xhttp' ].indexOf(n.network) >= 0; },
	  hint: function() { return _('Empty: the server address is used.'); } },
	{ key: 'xhttp_mode', label: _('XHTTP mode'),
	  when: function(n) { return isStream(n) && n.network === 'xhttp'; },
	  options: [ [ '', _('automatic') ], [ 'packet-up', 'packet-up' ], [ 'stream-up', 'stream-up' ], [ 'stream-one', 'stream-one' ] ] },
	{ key: 'security', label: _('Security'), when: isStream, reload: true,
	  options: [ [ 'tls', 'TLS' ], [ 'reality', 'REALITY' ], [ 'none', _('None') ] ] },
	{ key: 'flow',     label: _('Flow'), when: function(n) { return (n.type || 'vless') === 'vless'; },
	  options: [ [ '', _('None') ], [ 'xtls-rprx-vision', 'xtls-rprx-vision' ] ] },
	{ key: 'sni',      label: _('SNI (server name)'),
	  when: function(n) { return usesTls(n) || n.security === 'reality'; },
	  hint: function() { return _('If empty, TLS uses the address. Required for REALITY.'); } },
	{ key: 'alpn',     label: 'ALPN', when: usesTls, multi: [ 'h2', 'http/1.1', 'h3' ],
	  hint: function() { return _('h3 belongs to QUIC: it is used by Hysteria2 and TUIC, and dropped over TCP.'); } },
	{ key: 'insecure', label: _('Skip certificate verification'), when: usesTls, flag: true,
	  hint: function() { return _('allowInsecure=1. Must be ticked when the SNI belongs to another site (e.g. chatgpt.com), otherwise the certificate does not match and the connection fails.'); } },
	{ key: 'public_key', label: _('REALITY public key'), when: function(n) { return n.security === 'reality'; } },
	{ key: 'short_id', label: _('REALITY short ID'), when: function(n) { return n.security === 'reality'; } },
	{ key: 'obfs_password', label: _('Salamander obfuscation password'),
	  when: function(n) { return n.type === 'hysteria2'; },
	  hint: function() { return _('Only if the server uses Salamander; empty: off.'); } },
	{ key: 'hop_ports', label: _('Port hopping'),
	  when: function(n) { return n.type === 'hysteria2'; },
	  hint: function() { return _('Ports to hop between, e.g. 443,20000-30000; empty: off.'); } },
	{ key: 'udp_relay_mode', label: _('UDP relay mode'), when: function(n) { return n.type === 'tuic'; },
	  options: [ [ '', _('native (default)') ], [ 'quic', 'quic' ] ] }
];

function shows(f, n) {
	return !!(f.always || f.when(n));
}

// What gets saved: every field cleared, then the shown ones filled in.
// (Two fields can share a key, like 'cipher' for VMess and Shadowsocks.)
function formValues(draft) {
	var out = {};
	FIELDS.forEach(function(f) {
		if (!(f.key in out))
			out[f.key] = f.flag ? '0' : (f.multi ? [] : '');
	});
	FIELDS.forEach(function(f) {
		if (shows(f, draft))
			out[f.key] = draft[f.key];
	});
	return out;
}

var TYPE_NAMES = { vless: 'VLESS', vmess: 'VMess', trojan: 'Trojan',
	shadowsocks: 'Shadowsocks', hysteria2: 'Hysteria2', tuic: 'TUIC v5' };

return view.extend({
	load: function() {
		return Promise.all([ talaria.nodes(), talaria.status() ]);
	},

	reload: function() {
		return this.load().then(L.bind(function(data) {
			var body = document.getElementById('talaria-body');
			if (body)
				dom.content(body, this.renderTable(data));
		}, this));
	},

	handleImport: function() {
		var self = this;
		var textarea = E('textarea', {
			'class': 'cbi-input-textarea', 'rows': 8, 'style': 'width:100%',
			'placeholder': 'vless://…\nvmess://…\ntrojan://…\nss://…\nhysteria2://…\ntuic://…'
		});

		ui.showModal(_('Add config'), [
			E('p', {}, _('Paste one or more share links, one per line.')),
			textarea,
			E('div', { 'class': 'talaria-dim', 'style': 'margin-top:.4em' },
				_('Supported: VLESS, VMess and Trojan over TCP, WebSocket or XHTTP, with TLS or REALITY; Shadowsocks (including 2022); Hysteria2; TUIC v5. Not supported: gRPC, legacy VMess (alterId), Shadowsocks plugins. fp (browser fingerprint) is ignored.')),
			E('div', { 'class': 'right', 'style': 'margin-top:1em' }, [
				E('button', { 'class': 'cbi-button', 'click': ui.hideModal }, _('Cancel')), ' ',
				E('button', {
					'class': 'cbi-button cbi-button-positive',
					'click': ui.createHandlerFn(self, function() {
						var text = (textarea.value || '').trim();
						if (!text) {
							ui.addNotification(null, E('p', _('There is nothing to add.')), 'warning');
							return;
						}
						return talaria.importLinks(text).then(function(res) {
							ui.hideModal();
							talaria.checked(res);
							var skipped = res.skipped || [];
							var msg = [ E('p', {}, _('%d servers added, %d skipped.').format(res.imported || 0, skipped.length)) ];
							if (skipped.length)
								msg.push(E('ul', {}, skipped.map(function(s) {
									return E('li', {}, s.line + ': ' + talaria.errText(s.reason));
								})));
							ui.addNotification(null, msg, skipped.length && !res.imported ? 'warning' : 'info');
							return self.reload();
						}).catch(function(err) {
							ui.hideModal();
							ui.addNotification(null, E('p', _('Could not add: %s').format(err.message)), 'error');
						});
					})
				}, _('Add'))
			])
		]);
	},

	handleEdit: function(n) {
		var self = this;
		var draft = {};
		Object.keys(n).forEach(function(k) { draft[k] = n[k]; });
		draft.type = draft.type || 'vless';
		if (isStream(draft)) {
			draft.network = draft.network || 'tcp';
			draft.security = draft.security || 'none';
		}
		var body = E('div', {});

		function input(f) {
			var v = draft[f.key];
			if (f.flag) {
				var cb = E('input', { 'type': 'checkbox' });
				cb.checked = v === '1';
				cb.addEventListener('change', function() { draft[f.key] = cb.checked ? '1' : '0'; });
				return cb;
			}
			if (f.multi) {
				var have = Array.isArray(v) ? v : (v ? [ v ] : []);
				var known = f.multi.slice();
				have.forEach(function(x) { if (known.indexOf(x) < 0) known.push(x); });
				var boxes = known.map(function(x) {
					var cb = E('input', { 'type': 'checkbox' });
					cb.checked = have.indexOf(x) >= 0;
					cb.addEventListener('change', function() {
						// declaration order = preference order
						draft[f.key] = known.filter(function(k, i) { return boxes[i].checked; });
					});
					return cb;
				});
				return E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:.9em' },
					known.map(function(x, i) {
						return E('label', { 'style': 'display:flex;align-items:center;gap:.35em' }, [ boxes[i], x ]);
					}));
			}
			if (f.options) {
				var opts = f.options.slice();
				if (v && !opts.some(function(o) { return o[0] === v; }))
					opts.push([ v, v ]);
				var sel = E('select', { 'class': 'cbi-input-select', 'style': 'width:100%' },
					opts.map(function(o) { return E('option', { 'value': o[0] }, o[1]); }));
				// a list with no empty choice starts on its first value
				if (!v && !opts.some(function(o) { return o[0] === ''; }))
					draft[f.key] = v = opts[0][0];
				sel.value = v || '';
				sel.addEventListener('change', function() {
					draft[f.key] = sel.value;
					if (f.reload)
						fill();
				});
				return sel;
			}
			var el = E('input', {
				'class': 'cbi-input-text', 'style': 'width:100%',
				'value': v == null ? '' : String(v)
			});
			var write = function() { draft[f.key] = el.value; };
			el.addEventListener('input', write);
			el.addEventListener('change', write);
			return el;
		}

		function fill() {
			var parts = [ E('div', { 'class': 'talaria-dim', 'style': 'margin-bottom:.6em' },
				_('Protocol: %s. To change it, paste a new link instead.').format(TYPE_NAMES[draft.type] || draft.type)) ];
			parts = parts.concat(FIELDS.filter(function(f) { return shows(f, draft); }).map(function(f) {
				var field = [ input(f) ];
				if (f.hint)
					field.push(E('div', { 'class': 'talaria-dim', 'style': 'margin-top:.25em' }, f.hint()));
				return E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, f.label),
					E('div', { 'class': 'cbi-value-field' }, field)
				]);
			}));

			parts.push(E('div', { 'class': 'right', 'style': 'margin-top:1em' }, [
				E('button', { 'class': 'cbi-button', 'click': ui.hideModal }, _('Cancel')), ' ',
				E('button', {
					'class': 'cbi-button cbi-button-positive',
					'click': ui.createHandlerFn(self, function() {
						return talaria.saveNode(n.id, formValues(draft)).then(function(res) {
							talaria.checked(res);
							ui.hideModal();
							ui.addNotification(null, E('p', res.restarted
								? _('Saved. This server is in use, so the connection is being re-established.')
								: _('Saved.')), 'info');
							return self.reload();
						}).catch(function(err) {
							ui.addNotification(null, E('p', _('Could not save: %s').format(err.message)), 'error');
						});
					})
				}, _('Save'))
			]));
			dom.content(body, parts);
		}

		fill();
		ui.showModal(_('Edit server'), [ body ]);
	},

	handleDelete: function(n) {
		var self = this;
		if (!confirm(_('Delete the server "%s"?').format(talaria.nodeLabel(n))))
			return;
		return talaria.deleteNode(n.id).then(function(res) {
			talaria.checked(res);
			return self.reload();
		}).catch(function(err) {
			ui.addNotification(null, E('p', _('Could not delete: %s').format(err.message)), 'error');
		});
	},

	renderTable: function(data) {
		var self = this;
		var nodes = (data[0] && data[0].nodes) || [];
		var st = data[1] || {};

		var rows = nodes.map(function(n) {
			// 'live': this server is the active target and connected.
			// 'grouped': it is a member of the active, connected group.
			var live = st.connected && st.server_id === n.id;
			var grouped = st.connected && !!(st.server && st.server.kind === 'group' &&
				st.server.members.some(function(m) { return m.id === n.id; }));
			var mark = live
				? E('span', { 'style': 'color:#4caf50;font-weight:bold', 'title': _('Connected right now') }, '● ')
				: grouped
					? E('span', { 'style': 'color:#4caf50', 'title': _('Member of the active group') }, '◐ ')
					: '';
			return E('div', { 'class': 'tr' }, [
				E('div', { 'class': 'td' }, E('span', {}, [
					mark,
					(live || grouped) ? E('strong', {}, talaria.nodeLabel(n)) : talaria.nodeLabel(n),
					n.url_error ? E('div', { 'style': 'color:#f44336' }, talaria.errText(n.url_error)) : ''
				])),
				E('div', { 'class': 'td' }, (n.address || '?') + ':' + (n.port || '?')),
				E('div', { 'class': 'td' }, talaria.transportLabel(n)),
				E('div', { 'class': 'td' }, n.sni || E('span', { 'class': 'talaria-dim' }, '-')),
				talaria.rowActions([
					live ? E('button', { 'class': 'cbi-button', 'disabled': '' }, _('Connected'))
						: E('button', {
							'class': 'cbi-button cbi-button-apply',
							'click': ui.createHandlerFn(self, function() {
								return talaria.doConnect(n.id).then(function() { return self.reload(); });
							})
						}, _('Connect')),
					E('button', {
						'class': 'cbi-button cbi-button-neutral',
						'click': ui.createHandlerFn(self, function() { return self.handleEdit(n); })
					}, _('Edit')),
					E('button', {
						'class': 'cbi-button cbi-button-remove',
						'click': ui.createHandlerFn(self, function() { return self.handleDelete(n); })
					}, _('Delete'))
				])
			]);
		});

		if (!rows.length)
			rows = [ E('div', { 'class': 'tr placeholder' }, [
				E('div', { 'class': 'td' }, E('em', {}, _('No servers yet. Paste a config to get started.')))
			]) ];

		return talaria.scroll(E('div', { 'class': 'table cbi-section-table talaria-table' }, [
			E('div', { 'class': 'tr table-titles' }, [
				E('div', { 'class': 'th' }, _('Name')),
				E('div', { 'class': 'th' }, _('Endpoint')),
				E('div', { 'class': 'th' }, _('Transport')),
				E('div', { 'class': 'th' }, _('SNI')),
				E('div', { 'class': 'th talaria-act' }, '')
			])
		].concat(rows)));
	},

	render: function(data) {
		return E('div', { 'class': 'cbi-map talaria-page' }, [
			talaria.style(),
			E('h2', {}, _('Servers')),
			E('div', { 'class': 'cbi-map-descr' },
				_('Add a server by pasting its share link; use Connect to switch to it.')),
			E('div', { 'style': 'margin-bottom:1em;display:flex;gap:.5em;flex-wrap:wrap' }, [
				E('button', {
					'class': 'cbi-button cbi-button-add',
					'click': ui.createHandlerFn(this, 'handleImport')
				}, _('Add config'))
			]),
			E('div', { 'class': 'cbi-section' }, E('div', { 'id': 'talaria-body' }, this.renderTable(data)))
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
