'use strict';
'require view';
'require form';
'require uci';
'require talaria';

// Settings are edited straight in UCI. Save & Apply fires the procd reload
// trigger, which restarts the service with the new settings if it is on.

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('divine-talaria'),
			talaria.hostHints().catch(function() { return {}; }),
			talaria.about().catch(function() { return {}; })
		]);
	},

	render: function(data) {
		var hints = data[1] || {};
		var aes = (data[2] || {}).cpu_aes;
		var m, s, o;

		// IP -> name list, so a device is picked rather than typed.
		var hosts = [];
		Object.keys(hints).forEach(function(mac) {
			var h = hints[mac];
			(h.ipaddrs || []).forEach(function(ip) {
				hosts.push([ ip, h.name ? ip + ' (' + h.name + ')' : ip + ' (' + mac + ')' ]);
			});
		});
		hosts.sort(function(a, b) {
			var pa = a[0].split('.').map(Number), pb = b[0].split('.').map(Number);
			for (var i = 0; i < 4; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
			return 0;
		});

		m = new form.Map('divine-talaria', _('Divine-Talaria settings'),
			_('Save & Apply re-establishes the connection with the new settings if it is on.'));

		s = m.section(form.NamedSection, 'main', 'main');
		s.anonymous = true;
		s.addremove = false;

		s.tab('general', _('General'));
		s.tab('devices', _('Devices'));
		s.tab('dns', _('DNS'));

		// --- general ---

		o = s.taboption('general', form.ListValue, 'mode', _('Mode'),
			_('TUN: traffic from LAN devices goes through the tunnel transparently; nothing to set up on the devices. Mixed: the router opens an HTTP + SOCKS5 proxy, and only apps configured to use it go through the tunnel.'));
		o.value('tun', _('TUN — transparent, all traffic (recommended)'));
		o.value('mixed', _('Mixed — HTTP/SOCKS5 proxy only'));
		o.value('both', _('Both'));
		o.default = 'tun';

		o = s.taboption('general', form.Flag, 'proxy_router', _('Route the router\'s own traffic through the tunnel'),
			_('Besides the LAN devices, also the router itself: the package manager, time sync, update checks. Turn it on when the line only works through the tunnel. shoes\' own connection to the server keeps using the WAN, so the tunnel does not loop into itself. TUN mode only.'));
		o.default = '0';

		o = s.taboption('general', form.Flag, 'sniff', _('Read site names'),
			_('Read the site name from each new connection (TLS SNI, HTTP Host). The Traffic page shows names instead of bare addresses, and domain rules need it. Apps where the server speaks first (SSH, mail) can wait up to 0.3 seconds longer to connect.'));
		o.default = '1';

		o = s.taboption('general', form.Flag, 'watchdog', _('WAN watchdog'),
			_('A mobile modem can lose its data session while the interface still looks up. Every 30 seconds the watchdog checks the WAN: the modem\'s own session state (QMI modems), and whether packets still arrive. When the line is dead it restarts the WAN interface — after 1 minute for a dropped modem session, after 2 minutes for a silent line. Repeated restarts wait longer each time, up to 30 minutes. It runs even while the tunnel is off.'));
		o.default = '0';

		o = s.taboption('general', form.ListValue, 'cipher', _('Encryption preference'),
			(aes == null ? '' : (aes
				? _('This router\'s CPU has AES instructions, so Automatic uses AES-GCM.')
				: _('This router\'s CPU has no AES instructions, so Automatic uses ChaCha20.')) + ' ') +
			_('AES-GCM is fast only on CPUs with AES instructions; without them ChaCha20-Poly1305 is several times faster and lightens the CPU. It applies to REALITY servers (ChaCha20 is offered first, the server follows) and to VMess servers set to Automatic. TLS, Hysteria2 and TUIC servers always offer AES-GCM first, and Shadowsocks uses the cipher in its link.'));
		o.value('auto', _('Automatic — by the CPU (recommended)'));
		o.value('aes', 'AES-GCM');
		o.value('chacha20', 'ChaCha20-Poly1305');
		o.default = 'auto';

		o = s.taboption('general', form.Flag, 'stats', _('Keep usage statistics'),
			_('Counts the traffic through the tunnel per hour, day and month for the charts on the Traffic page. Kept across reboots: written to flash once an hour.'));
		o.default = '1';

		o = s.taboption('general', form.ListValue, 'log_level', _('shoes log level'),
			_('Shown on the Log page. debug writes a line for every connection; turn it on only while hunting a problem.'));
		o.value('error', 'error');
		o.value('warn', 'warning');
		o.value('info', 'info');
		o.value('debug', 'debug');
		o.default = 'info';

		o = s.taboption('general', form.Value, 'threads', _('Worker threads'),
			_('Number of shoes worker threads; do not exceed the number of CPU cores.'));
		o.datatype = 'range(1,16)';
		o.default = '2';

		// --- devices ---

		o = s.taboption('devices', form.ListValue, 'lan_mode', _('Which devices use the tunnel'),
			_('Whole LAN: every device. Only selected: just the devices listed below (new devices stay outside the tunnel). All except selected: everyone but the listed devices (e.g. keep a smart TV or a game console out).'));
		o.value('all', _('Whole LAN (default)'));
		o.value('include', _('Only selected devices'));
		o.value('exclude', _('All except selected devices'));
		o.default = 'all';

		o = s.taboption('devices', form.DynamicList, 'lan_host', _('Devices'),
			_('IPv4 address or range (192.168.1.50, 192.168.1.64/26). Give the device a static DHCP lease so its address does not change.'));
		o.datatype = 'or(ip4addr, cidr4)';
		hosts.forEach(function(h) { o.value(h[0], h[1]); });
		o.depends('lan_mode', 'include');
		o.depends('lan_mode', 'exclude');

		o = s.taboption('devices', form.Value, 'lan_ifname', _('LAN interface'),
			_('The interface LAN clients arrive on; usually the bridge (br-lan).'));
		o.default = 'br-lan';

		// --- dns ---

		o = s.taboption('dns', form.ListValue, 'dns_mode', _('DNS'),
			_('Through the tunnel: the router\'s (dnsmasq) upstream queries enter the tunnel and shoes asks the servers below over it, so your ISP does not see them. Recommended in TUN mode. Note: devices outside the tunnel also get their DNS through it.'));
		o.value('tunnel', _('Through the tunnel (recommended)'));
		o.value('direct', _('Leave alone — ISP DNS'));
		o.default = 'tunnel';

		o = s.taboption('dns', form.DynamicList, 'dns_server', _('Tunnel DNS servers'),
			_('tcp://, tls:// or https:// addresses, tried in order.'));
		o.value('tcp://1.1.1.1', 'tcp://1.1.1.1 — Cloudflare');
		o.value('tcp://8.8.8.8', 'tcp://8.8.8.8 — Google');
		o.value('tls://1.1.1.1', 'tls://1.1.1.1 — Cloudflare DoT');
		o.value('https://1.1.1.1/dns-query', 'https://1.1.1.1/dns-query — Cloudflare DoH');
		o.validate = function(id, v) {
			if (!v || /^(tcp|tls|https):\/\/[^\s\/]+/.test(v))
				return true;
			return _('Must start with tcp://, tls:// or https:// (UDP does not go through the tunnel)');
		};
		o.depends('dns_mode', 'tunnel');

		// --- mixed proxy ---

		s = m.section(form.NamedSection, 'mixed', 'mixed', _('Mixed proxy (HTTP + SOCKS5)'),
			_('Used only in Mixed or Both mode.'));
		s.anonymous = true;
		s.addremove = false;

		o = s.option(form.Value, 'listen', _('Listen address'),
			_('0.0.0.0 for all interfaces; 192.168.1.1 for the LAN only.'));
		o.datatype = 'ip4addr';
		o.default = '0.0.0.0';

		o = s.option(form.Value, 'port', _('Port'));
		o.datatype = 'port';
		o.default = '1080';

		o = s.option(form.Value, 'username', _('Username'), _('Empty: no authentication.'));
		o = s.option(form.Value, 'password', _('Password'));
		o.password = true;

		// --- advanced ---

		s = m.section(form.NamedSection, 'tun', 'tun', _('Advanced'),
			_('Leave these alone unless you know why.'));
		s.anonymous = true;
		s.addremove = false;

		o = s.option(form.Value, 'device', _('TUN device name'),
			_('If you change it, update the device of the "talaria" zone under Network → Firewall too, or LAN traffic is dropped.'));
		o.default = 'tun0';

		o = s.option(form.Value, 'address', _('TUN address'));
		o.datatype = 'ip4addr';
		o.default = '10.233.0.1';

		o = s.option(form.Value, 'mtu', _('TUN MTU'));
		o.datatype = 'range(1280,9000)';
		o.default = '1500';

		o = s.option(form.Value, 'table', _('Routing table'));
		o.datatype = 'range(1,252)';
		o.default = '100';

		o = s.option(form.Value, 'mark', _('Packet mark (fwmark)'));
		o.default = '0x100';

		o = s.option(form.Value, 'tcp_buffer_size', _('TCP buffer size (bytes)'),
			_('Each TCP flow uses four times this much memory. 32768 is meant for low-memory routers.'));
		o.datatype = 'range(1024,16777216)';
		o.default = '32768';

		o = s.option(form.Value, 'tcp_memory_bytes', _('TCP memory limit (bytes)'),
			_('Total TCP buffer budget; caps the number of concurrent flows (32 MiB / (4 × 32 KiB) = 256 flows). Empty: unlimited.'));
		o.datatype = 'uinteger';

		return m.render().then(function(node) {
			return E('div', { 'class': 'talaria-page' }, [ talaria.style(), node ]);
		});
	}
});
