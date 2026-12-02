'use strict';
'require view';
'require talaria';

// What this is, which versions are running, where the project lives.

function row(label, value) {
	return E('div', { 'class': 'tr' }, [
		E('div', { 'class': 'td left', 'style': 'width:35%' }, label),
		E('div', { 'class': 'td left' }, value)
	]);
}

function link(href, text) {
	return E('a', { 'href': href, 'target': '_blank', 'rel': 'noopener noreferrer' }, text || href);
}

function list(items) {
	return E('ul', { 'style': 'margin:.3em 0 0 1.2em' },
		items.map(function(i) { return E('li', { 'style': 'margin:.2em 0' }, i); }));
}

return view.extend({
	load: function() {
		return talaria.about().catch(function() { return {}; });
	},

	render: function(info) {
		info = info || {};
		var repo = talaria.REPO;

		return E('div', { 'class': 'cbi-map talaria-page' }, [
			talaria.style(),
			E('h2', {}, 'Divine-Talaria VPN'),
			E('div', { 'class': 'cbi-map-descr' },
				_('An OpenWrt VPN client built on shoes, a proxy written in Rust. It carries the traffic of your LAN devices to your own server through a TUN device, with nothing to set up on the devices themselves.')),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Versions')),
				talaria.scroll(E('div', { 'class': 'table talaria-table' }, [
					row(_('Divine-Talaria'), info.version || E('span', { 'class': 'talaria-dim' }, _('development build'))),
					row(_('Core'), info.core || '-'),
					row(_('Device'), info.model || '-'),
					row(_('Firmware'), info.system || '-'),
					row(_('Target'), info.arch || '-'),
					row(_('Kernel'), info.kernel || '-')
				]))
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Project')),
				talaria.scroll(E('div', { 'class': 'table talaria-table' }, [
					row(_('Source code'), link(repo)),
					row(_('Releases'), link(repo + '/releases')),
					row(_('Report a problem'), link(repo + '/issues')),
					row(_('License'), 'MIT')
				]))
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('What it supports today')),
				list([
					_('Protocol: VLESS over TCP, with TLS, REALITY or no encryption; XTLS Vision flow.'),
					_('Modes: TUN (transparent, whole LAN or selected devices), Mixed HTTP + SOCKS5 proxy, or both at once.'),
					_('DNS: the router\'s queries go through the tunnel to DNS over TCP, TLS or HTTPS.'),
					_('Servers are added by pasting share links; the service survives reboots and reconnects when the WAN comes back.'),
					_('IPv4 only for now.')
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Credits')),
				E('p', {}, [
					_('The tunnel itself is shoes by cfal, used unmodified under the MIT license:'), ' ',
					link('https://github.com/cfal/shoes', 'github.com/cfal/shoes')
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
