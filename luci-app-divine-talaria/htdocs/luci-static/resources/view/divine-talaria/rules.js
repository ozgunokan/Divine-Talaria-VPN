'use strict';
'require view';
'require form';
'require uci';
'require talaria';

// Routing rules, first match wins. Each rule sends matching traffic through
// the VPN, straight out over the WAN, or drops it. Traffic matching no rule
// follows the default below.

return view.extend({
	load: function() {
		return uci.load('divine-talaria');
	},

	render: function() {
		var m, s, o;

		m = new form.Map('divine-talaria', _('Rules'),
			_('Decide per site or address whether traffic goes through the VPN, goes out directly, or is blocked. Rules are checked top to bottom and the first match wins; drag them to reorder.'));

		// --- defaults ---

		s = m.section(form.NamedSection, 'main', 'main', _('Defaults'));
		s.anonymous = true;
		s.addremove = false;

		o = s.option(form.ListValue, 'default_action', _('Traffic matching no rule'));
		o.value('proxy', _('goes through the VPN'));
		o.value('direct', _('goes out directly'));
		o.default = 'proxy';
		o.description = _('"Directly" means over your own WAN connection, outside the tunnel. On a line whose data only works through the tunnel, direct traffic will not get anywhere.');

		o = s.option(form.Flag, 'block_quic', _('Refuse QUIC'),
			_('Domain rules can only read the site name from TCP connections (TLS SNI, HTTP Host). Browsers often use QUIC (UDP 443) instead, which domain rules cannot see. With this on, QUIC is refused and browsers fall back to TCP at once, so domain rules apply to them.'));
		o.default = '0';

		// --- rules ---

		s = m.section(form.GridSection, 'rule', _('Rules'));
		s.anonymous = true;
		s.addremove = true;
		s.sortable = true;
		s.addbtntitle = _('Add rule');
		s.modaltitle = _('Rule');
		s.nodescriptions = true;

		o = s.option(form.Flag, 'enabled', _('Enabled'));
		o.default = '1';
		o.editable = true;

		o = s.option(form.Value, 'label', _('Name'));
		o.placeholder = _('e.g. Bank');

		o = s.option(form.ListValue, 'action', _('Action'));
		o.value('proxy', _('through the VPN'));
		o.value('direct', _('directly (bypass the VPN)'));
		o.value('block', _('block'));
		o.default = 'proxy';
		o.textvalue = talaria.listLabel;

		o = s.option(form.DynamicList, 'domain', _('Domains'),
			_('A domain matches itself and all its subdomains: example.com also covers www.example.com.'));
		o.datatype = 'hostname';
		o.textvalue = summary;

		o = s.option(form.DynamicList, 'ip', _('IP addresses'),
			_('IPv4 addresses or ranges, e.g. 203.0.113.7 or 203.0.113.0/24.'));
		o.datatype = 'or(ip4addr, cidr4)';
		o.textvalue = summary;

		o = s.option(form.DynamicList, 'port', _('Ports'),
			_('Optional. Only connections to these destination ports match, e.g. 443 or 8000-9000.'));
		o.datatype = 'or(port, portrange)';
		o.modalonly = true;

		function summary(section_id) {
			var v = L.toArray(this.cfgvalue(section_id));
			if (!v.length)
				return '-';
			return v.slice(0, 3).join(', ') + (v.length > 3 ? ', +' + (v.length - 3) : '');
		}

		return m.render().then(function(node) {
			return E('div', { 'class': 'talaria-page' }, [
				talaria.style(),
				node,
				E('div', { 'class': 'cbi-section-descr talaria-dim' },
					_('A rule with neither domains nor IP addresses is ignored.'))
			]);
		});
	}
});
