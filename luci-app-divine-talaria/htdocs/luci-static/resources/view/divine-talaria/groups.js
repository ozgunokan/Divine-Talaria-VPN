'use strict';
'require view';
'require form';
'require uci';
'require ui';
'require talaria';

// Server groups. A group is connected to like a server; shoes then picks a
// member for each new connection: the fastest healthy one (url-test, which
// also fails over) or each in turn (round-robin).

// Members as a list of checkboxes. LuCI's multi-select dropdown is hard to
// use inside the edit dialog: its "required" tooltip covers the open list.
var MemberList = form.Value.extend({
	__name__: 'CBI.TalariaMemberList',

	renderWidget: function(section_id, option_index, cfgvalue) {
		var have = L.toArray(cfgvalue);
		var keys = this.keylist, vals = this.vallist;
		if (!keys.length)
			return E('em', {}, _('Add servers on the Servers page first.'));
		return E('div', { 'id': this.cbid(section_id) }, keys.map(function(k, i) {
			return E('label', { 'style': 'display:flex;align-items:center;gap:.45em;padding:.15em 0' }, [
				E('input', { 'type': 'checkbox', 'value': k, 'checked': have.indexOf(k) >= 0 ? '' : null }),
				vals[i]
			]);
		}));
	},

	formvalue: function(section_id) {
		var el = this.map.findElement('id', this.cbid(section_id));
		if (!el)
			return this.cfgvalue(section_id);
		return Array.prototype.filter.call(el.querySelectorAll('input[type=checkbox]'),
			function(c) { return c.checked; }).map(function(c) { return c.value; });
	}
});

return view.extend({
	load: function() {
		return uci.load('divine-talaria');
	},

	render: function() {
		var m, s, o;
		var nodes = uci.sections('divine-talaria', 'node');

		m = new form.Map('divine-talaria', _('Server groups'),
			_('Connect to a group instead of a single server and the tunnel survives one server going down. Groups are connected to from the Status page or with the Connect button here.'));

		s = m.section(form.GridSection, 'group', _('Groups'));
		s.anonymous = true;
		s.addremove = true;
		s.addbtntitle = _('Add group');
		s.modaltitle = _('Group');
		s.nodescriptions = true;

		// The group the service is using cannot be removed from under it.
		s.handleRemove = function(section_id, ev) {
			if (uci.get('divine-talaria', 'main', 'server') === section_id &&
			    uci.get('divine-talaria', 'main', 'enabled') === '1') {
				ui.addNotification(null, E('p', _('The group in use cannot be deleted; disconnect first.')), 'warning');
				return Promise.resolve();
			}
			return form.GridSection.prototype.handleRemove.apply(this, arguments);
		};

		o = s.option(form.Value, 'label', _('Name'));
		o.rmempty = false;
		o.placeholder = _('e.g. Fastest');

		o = s.option(form.ListValue, 'type', _('Strategy'),
			_('Fastest: every member is tested regularly through its own server and new connections use the quickest healthy one; a member that stops answering is skipped. In turn: connections are spread over all members, with no health check.'));
		o.value('url-test', _('fastest, with failover (url-test)'));
		o.value('round-robin', _('in turn (round-robin)'));
		o.default = 'url-test';
		o.textvalue = talaria.listLabel;

		o = s.option(MemberList, 'member', _('Servers'));
		nodes.forEach(function(n) {
			o.value(n['.name'], n.label || (n.address + ':' + n.port));
		});
		o.textvalue = function(section_id) {
			var ids = L.toArray(this.cfgvalue(section_id));
			return ids.map(function(id) {
				var n = uci.get('divine-talaria', id);
				return n ? (n.label || (n.address + ':' + n.port)) : '?';
			}).join(', ') || '-';
		};

		o = s.option(form.Value, 'url', _('Test address'),
			_('Requested through each member to measure it. Any HTTP answer counts as healthy. An IP address avoids depending on DNS.'));
		o.modalonly = true;
		o.placeholder = 'https://1.1.1.1/cdn-cgi/trace';
		o.depends('type', 'url-test');
		o.validate = function(id, v) {
			return (!v || /^https?:\/\/[^\s\/]+/.test(v)) ? true : _('Must start with http:// or https://');
		};

		o = s.option(form.Value, 'interval', _('Test interval (seconds)'),
			_('How often the members are tested; also the longest time a dead server can keep being used.'));
		o.modalonly = true;
		o.datatype = 'range(10,86400)';
		o.placeholder = '300';
		o.depends('type', 'url-test');

		o = s.option(form.Value, 'tolerance', _('Tolerance (ms)'),
			_('Switch to a faster member only when it is at least this much quicker, so the choice does not flap.'));
		o.modalonly = true;
		o.datatype = 'range(0,65535)';
		o.placeholder = '50';
		o.depends('type', 'url-test');

		o = s.option(form.Button, '_connect', ' ');
		o.inputtitle = _('Connect');
		o.inputstyle = 'apply';
		o.modalonly = false;
		o.editable = true;
		o.onclick = function(ev, section_id) {
			if (uci.get('divine-talaria', section_id) == null || !uci.get('divine-talaria', section_id, 'member')) {
				ui.addNotification(null, E('p', _('Save the group first.')), 'warning');
				return;
			}
			return talaria.doConnect(section_id);
		};

		if (!nodes.length)
			s.description = _('Add servers on the Servers page first.');

		return m.render().then(function(node) {
			return E('div', { 'class': 'talaria-page' }, [ talaria.style(), node ]);
		});
	}
});
