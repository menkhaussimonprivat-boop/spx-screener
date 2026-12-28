/* Prüft Eingaben gegen das kleine Stück JSON Schema, das die Werkzeuge benutzen. Liefert den ersten Fehler als Satz oder ''.
   Claude bekommt diesen Satz zu sehen und kann den Aufruf damit selbst berichtigen. */
'use strict';

const TYPE = {
  object: (v) => !!v && typeof v === 'object' && !Array.isArray(v), array: Array.isArray, string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v), integer: Number.isInteger, boolean: (v) => typeof v === 'boolean'
};

function check(s, v, at) {
  const name = at || 'The input';
  if (!TYPE[s.type](v)) return `${name} has to be of type ${s.type}.`;
  if (s.enum && !s.enum.includes(v)) return `${name} has to be one of: ${s.enum.join(', ')}.`;
  if (s.minimum !== undefined && v < s.minimum) return `${name} has to be at least ${s.minimum}.`;
  if (s.maximum !== undefined && v > s.maximum) return `${name} can be at most ${s.maximum}.`;
  if (s.minLength !== undefined && v.trim().length < s.minLength) return `${name} is empty.`;
  if (s.maxLength !== undefined && v.length > s.maxLength) return `${name} is longer than ${s.maxLength} characters.`;
  if (s.type === 'array') {
    if (s.minItems !== undefined && v.length < s.minItems) return `${name} needs at least ${s.minItems} entries.`;
    if (s.maxItems !== undefined && v.length > s.maxItems) return `${name} can have at most ${s.maxItems} entries.`;
    for (let i = 0; i < v.length; i++) { const e = check(s.items, v[i], `${at || 'input'}[${i}]`); if (e) return e; }
  }
  if (s.type === 'object') {
    const props = s.properties || {}, extra = Object.keys(v).filter((k) => !Object.hasOwn(props, k));
    if (extra.length) return `Unknown field ${extra.join(', ')}. Valid are: ${Object.keys(props).join(', ') || 'none'}.`;
    for (const k of s.required || []) if (v[k] === undefined) return `${at ? at + '.' : ''}${k} is missing.`;
    for (const k of Object.keys(v)) { const e = v[k] === undefined ? '' : check(props[k], v[k], (at ? at + '.' : '') + k); if (e) return e; }
  }
  return '';
}

module.exports = { check };
