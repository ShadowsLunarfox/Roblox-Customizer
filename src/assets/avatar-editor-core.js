(function (root) {
  'use strict';
  const axes = ['X', 'Y', 'Z'], groups = ['position', 'rotation', 'scale'];
  const copy = value => JSON.parse(JSON.stringify(value));
  function values(meta = {}) {
    return Object.fromEntries(groups.map(group => [group, Object.fromEntries(axes.map(axis =>
      [axis, Number.isFinite(meta[group]?.[axis]) ? meta[group][axis] : group === 'scale' ? 1 : 0]))]));
  }
  function clamp(value, limit) { return Math.min(limit.max, Math.max(limit.min, value)); }
  function drag(start, bounds, mode, axis, delta, snap = false) {
    const result = copy(start), step = snap ? mode === 'rotation' ? 15 : .1 : mode === 'rotation' ? .1 : .001;
    for (const name of axis ? [axis] : axes) {
      const amount = typeof delta === 'number' ? delta : delta[name] || 0;
      const next = mode === 'scale' && !axis ? start.scale[name] * Math.max(.01, 1 + amount) : start[mode][name] + amount;
      result[mode][name] = clamp(Number((Math.round(next / step) * step).toFixed(6)), bounds[mode][name]);
    }
    return result;
  }
  function axisDelta(dx, dy, vector) {
    const length = vector[0] ** 2 + vector[1] ** 2;
    return length > 1e-6 ? (dx * vector[0] + dy * vector[1]) / length : 0;
  }
  function planeDelta(dx, dy, vectors) {
    let pair, determinant = 0;
    for (let i = 0; i < axes.length; i++) for (let j = i + 1; j < axes.length; j++) {
      const a = vectors[axes[i]], b = vectors[axes[j]], cross = a[0] * b[1] - a[1] * b[0];
      if (Math.abs(cross) > Math.abs(determinant)) { determinant = cross; pair = [axes[i], axes[j]]; }
    }
    if (!pair || Math.abs(determinant) < 1e-6) return {};
    const [a, b] = pair, av = vectors[a], bv = vectors[b];
    return { [a]: (dx * bv[1] - dy * bv[0]) / determinant, [b]: (dy * av[0] - dx * av[1]) / determinant };
  }
  const api = Object.freeze({ axes, groups, values, drag, axisDelta, planeDelta, copy });
  root.RobloxCustomizerAvatarEditorCore = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
