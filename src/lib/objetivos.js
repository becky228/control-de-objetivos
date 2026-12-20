import { addDays, dow, weekStartOf, NDIAS, sum, maxISO, minISO } from "./dates.js";

// ---------------------------------------------------------------------------
// Objetivos por cuenta de Facebook y por período de asignación.
//  - Las metas por cuenta están en "metas_cuenta" (una fila por día, versionada por semana: vigente_desde = lunes).
//  - Quién tuvo cada cuenta y cuándo está en "cuenta_asignaciones" (desde / hasta / deuda_cerrada).
// ---------------------------------------------------------------------------

const ordenVigente = (a, b) => (a.vigente_desde < b.vigente_desde ? 1 : a.vigente_desde > b.vigente_desde ? -1 : (b.id || 0) - (a.id || 0));
const cache = new WeakMap();
function indice(rows) {
  let m = cache.get(rows);
  if (!m) {
    m = new Map();
    rows.forEach((r) => {
      const k = r.cuenta_id + "|" + r.dia_semana;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    });
    m.forEach((l) => l.sort(ordenVigente));
    cache.set(rows, m);
  }
  return m;
}

// Meta de una cuenta en un día: la vigente esa semana. null = no hay ninguna fila que aplique; 0 = domingo.
export function metaCuentaDia(metasC, cuentaId, fecha) {
  const d = dow(fecha);
  if (d >= NDIAS) return 0;
  const wk = weekStartOf(fecha);
  const l = indice(metasC).get(cuentaId + "|" + d);
  const r = l && l.find((x) => x.vigente_desde <= wk);
  return r ? Number(r.valor) || 0 : null;
}

// Quién tenía una cuenta en una fecha
export const asigVid = (asig, cuentaId, fecha) =>
  (asig.find((x) => x.cuenta_id === cuentaId && x.desde <= fecha && (!x.hasta || fecha <= x.hasta)) || {}).vendedora_id || null;

export const cuentasEnRango = (asig, vid, a, b) =>
  [...new Set(asig.filter((x) => x.vendedora_id === vid && x.desde <= b && (!x.hasta || x.hasta >= a)).map((x) => x.cuenta_id))];

// Períodos en que una vendedora atendió cada cuenta dentro de [a, b], con la meta de copy que le tocaba
export function stintsDe(asig, metasC, vid, a, b) {
  return asig.filter((x) => x.vendedora_id === vid).map((s) => {
    const x = maxISO(s.desde, a), y = s.hasta ? minISO(s.hasta, b) : b;
    if (x > y) return null;
    let meta = 0;
    for (let d = x; d <= y; d = addDays(d, 1)) meta += metaCuentaDia(metasC, s.cuenta_id, d) || 0;
    return { s, x, y, meta };
  }).filter(Boolean);
}

// Meta y avance de una cuenta atendida por una vendedora en un rango (la meta cuenta solo los días en que ella la tenía)
export function cuentaVend({ asig, metasC, fbLog }, cuentaId, vid, a, b) {
  let meta = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) if (dow(d) < NDIAS && asigVid(asig, cuentaId, d) === vid) meta += metaCuentaDia(metasC, cuentaId, d) || 0;
  const hecho = sum(fbLog.filter((e) => e.cuenta_id === cuentaId && e.vendedora_id === vid && e.fecha >= a && e.fecha <= b).map((e) => e.total || 0));
  return { meta, hecho };
}

// Combinaciones (cuenta, vendedora) con actividad en el rango
export function paresEn({ asig, fbLog }, a, b) {
  const m = new Map();
  const add = (cuentaId, vid, x, y, cerr) => {
    const k = cuentaId + "|" + vid, o = m.get(k);
    m.set(k, { cuentaId, vid, desde: o ? minISO(o.desde, x) : x, hasta: o ? maxISO(o.hasta, y) : y, cerrada: !!((o && o.cerrada) || cerr) });
  };
  asig.forEach((x) => { const i = maxISO(x.desde, a), j = x.hasta ? minISO(x.hasta, b) : b; if (i <= j) add(x.cuenta_id, x.vendedora_id, i, j, x.deuda_cerrada); });
  fbLog.forEach((e) => { if (e.vendedora_id && e.fecha >= a && e.fecha <= b && !m.has(e.cuenta_id + "|" + e.vendedora_id)) add(e.cuenta_id, e.vendedora_id, e.fecha, e.fecha, false); });
  return [...m.values()];
}

// Deuda que se cierra al traspasar una cuenta: lo que le faltaba publicar a la vendedora saliente en el mes del traspaso
export function deudaTraspaso(ctx, cuentaId, vid, desde, hoy) {
  const ms = desde.slice(0, 7) + "-01", fin = minISO(addDays(desde, -1), hoy);
  if (ms > fin) return 0;
  const r = cuentaVend(ctx, cuentaId, vid, ms, fin);
  return Math.max(0, r.meta - r.hecho);
}

// ---------------------------------------------------------------------------
// Guardado de objetivos por semana.
//  - Cada semana tiene sus propios objetivos por día. Una semana nueva repite la última configurada (vigente_desde).
//  - Al corregir una semana ya transcurrida NO se reescribe el pasado: las semanas posteriores (hasta la actual) que
//    heredaban esa semana se "congelan" con los valores que tenían, y solo cambia la semana corregida.
// rows: filas del sujeto (una cuenta, o una vendedora+variable) con { dia_semana, valor, vigente_desde, id }
// Devuelve [{ semana, arr }] en el orden en que hay que insertarlas.
// ---------------------------------------------------------------------------
export function valoresSemana(rows, wk) {
  const arr = [0, 0, 0, 0, 0, 0, 0];
  for (let d = 0; d < 7; d++) {
    const c = rows.filter((r) => r.dia_semana === d && r.vigente_desde <= wk).sort(ordenVigente);
    if (c.length) arr[d] = c[0].valor;
  }
  return arr;
}
export function planGuardadoSemana(rows, wk, arr, wkActual) {
  const plan = [];
  for (let w = addDays(wk, 7); w <= wkActual; w = addDays(w, 7)) {
    if (!rows.some((r) => r.vigente_desde === w)) plan.push({ semana: w, arr: valoresSemana(rows, w) });
  }
  plan.push({ semana: wk, arr });
  return plan;
}

// La primera asignación de cada cuenta rige desde el principio: quien la tuvo primero la tenía antes de su primera publicación
// (la fecha "desde" que guarda la base es la de su primer registro, no la de cuando se le pusieron objetivos).
// Sin esto, las semanas anteriores a esa fecha no mostraban la cuenta ni sus objetivos.
export function extenderInicio(asig) {
  const primera = new Map();
  asig.forEach((x) => { const p = primera.get(x.cuenta_id); if (!p || x.desde < p.desde) primera.set(x.cuenta_id, x); });
  return asig.map((x) => (primera.get(x.cuenta_id) === x ? { ...x, desde: "2000-01-01" } : x));
}
