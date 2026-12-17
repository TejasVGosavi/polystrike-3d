/** dom.js — tiny helpers for building the lobby / settings UI without a framework. */

/** h('div', {class:'x', onclick: fn}, child, 'text', [more]) */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el[k] = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  for (const c of kids.flat(2)) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

export const clear = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };

export function slider(label, value, min, max, step, onInput, fmt = (v) => v) {
  const out = h('span', { class: 'val' }, fmt(value));
  const inp = h('input', { type: 'range', min, max, step, value });
  inp.oninput = () => { const v = parseFloat(inp.value); out.textContent = fmt(v); onInput(v); };
  return h('label', { class: 'row slider' }, h('span', { class: 'lbl' }, label), inp, out);
}

export function toggle(label, value, onChange) {
  const inp = h('input', { type: 'checkbox' }); inp.checked = !!value;
  inp.onchange = () => onChange(inp.checked);
  return h('label', { class: 'row toggle' }, inp, h('span', { class: 'lbl' }, label));
}

export function selectRow(label, value, options, onChange) {
  const sel = h('select', null, options.map((o) => h('option', { value: o.id, selected: o.id === value }, o.name)));
  sel.value = value; sel.onchange = () => onChange(sel.value);
  return h('label', { class: 'row select' }, h('span', { class: 'lbl' }, label), sel);
}

export function colorRow(label, value, onInput) {
  const inp = h('input', { type: 'color', value });
  inp.oninput = () => onInput(inp.value);
  return h('label', { class: 'row color' }, h('span', { class: 'lbl' }, label), inp);
}

/** A row of mutually exclusive chips. */
export function chips(options, value, onPick, cls = '') {
  const wrap = h('div', { class: 'chips ' + cls });
  const refresh = (v) => { for (const b of wrap.children) b.classList.toggle('on', b.dataset.id === String(v)); };
  for (const o of options) {
    const b = h('button', { class: 'chip', type: 'button', 'data-id': o.id, title: o.title || '' }, o.name);
    if (o.disabled) b.disabled = true;
    b.onclick = () => { if (b.disabled) return; refresh(o.id); onPick(o.id); };
    wrap.append(b);
  }
  refresh(value);
  return wrap;
}

export const prettyKey = (code) => {
  if (!code) return 'Unbound';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const m = { Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', Tab: 'Tab', CapsLock: 'Caps', Backquote: '`' };
  return m[code] || code;
};
