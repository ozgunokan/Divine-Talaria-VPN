'use strict';
'require view';
'require dom';
'require poll';
'require ui';
'require talaria';

// The service's and shoes' lines from the system log (logread), filtered.
// shoes writes a "Resource usage" line every minute; those are hidden by
// default so the real messages are not buried.

var LIMIT = 400;
var filters = { level: 'info', source: '', noise: true };
var RANK = { trace: 0, debug: 1, info: 2, warning: 3, error: 4 };

function color(level) {
	switch (level) {
	case 'error':   return '#f44336';
	case 'warning': return '#e08800';
	case 'debug':
	case 'trace':   return '#9e9e9e';
	default:        return 'inherit';
	}
}

function visible(e) {
	if (filters.level && (RANK[e.level] || 0) < RANK[filters.level])
		return false;
	if (filters.source && e.source !== filters.source)
		return false;
	if (filters.noise && /Resource usage:/.test(e.message))
		return false;
	return true;
}

function renderEntries(entries) {
	var shown = (entries || []).filter(visible);
	if (!shown.length)
		return [ E('em', {}, _('No entries match these filters.')) ];
	return shown.map(function(e) {
		return E('div', { 'class': 'talaria-mono' }, [
			E('span', { 'style': 'color:#9e9e9e' }, e.time.replace(/^\w+ /, '') + '  '),
			E('span', { 'style': 'color:#9e9e9e' }, (e.source === 'service' ? _('service') : e.source) + '  '),
			E('span', {
				'style': 'color:' + color(e.level) + (e.level === 'error' ? ';font-weight:bold' : '')
			}, e.message)
		]);
	});
}

var cache = [];

function draw() {
	var el = document.getElementById('talaria-log');
	if (!el)
		return;
	var atBottom = (el.scrollHeight - el.scrollTop - el.clientHeight) < 40;
	dom.content(el, renderEntries(cache));
	if (atBottom)
		el.scrollTop = el.scrollHeight;
}

function refresh() {
	return talaria.logs(LIMIT).then(function(res) {
		cache = (res && res.entries) || [];
		draw();
	});
}

function selector(label, key, options) {
	var sel = E('select', {
		'class': 'cbi-input-select',
		'change': function(ev) { filters[key] = ev.target.value; draw(); }
	}, options.map(function(o) { return E('option', { 'value': o[0] }, o[1]); }));
	sel.value = filters[key];
	return E('label', { 'style': 'display:flex;align-items:center;gap:.4em' }, [ label, sel ]);
}

return view.extend({
	load: function() {
		return talaria.logs(LIMIT);
	},

	render: function(data) {
		cache = (data && data.entries) || [];

		var noise = E('input', { 'type': 'checkbox' });
		noise.checked = filters.noise;
		noise.addEventListener('change', function() { filters.noise = noise.checked; draw(); });

		var box = E('div', {
			'id': 'talaria-log',
			'style': 'max-height:32em;overflow:auto;background:rgba(127,127,127,.12);padding:.6em;border-radius:4px'
		}, renderEntries(cache));

		poll.add(refresh, 5);

		window.setTimeout(function() { box.scrollTop = box.scrollHeight; }, 0);

		return E('div', { 'class': 'cbi-map talaria-page' }, [
			talaria.style(),
			E('h2', {}, _('Log')),
			E('div', { 'class': 'cbi-map-descr' }, [
				_('Read from the system log (logread); cleared when the router restarts. Over SSH:'), ' ',
				E('code', {}, 'logread -e divine-talaria')
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('div', { 'style': 'display:flex;gap:1.2em;flex-wrap:wrap;align-items:center;margin-bottom:.7em' }, [
					selector(_('Level'), 'level', [
						[ 'info', _('info and above') ],
						[ '', _('everything (incl. debug)') ],
						[ 'warning', _('warnings and errors') ],
						[ 'error', _('errors only') ]
					]),
					selector(_('Source'), 'source', [
						[ '', _('all') ],
						[ 'service', _('service') ],
						[ 'shoes', 'shoes' ]
					]),
					E('label', { 'style': 'display:flex;align-items:center;gap:.4em' }, [
						noise, _('hide the per-minute resource lines')
					]),
					E('button', {
						'class': 'cbi-button cbi-button-neutral',
						'click': function() { box.scrollTop = box.scrollHeight; }
					}, _('Jump to the end'))
				]),
				box
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
