import { esTardeEntrada, HORARIO_DEFECTO } from "./horario.js";
import { addDays, maxISO, minISO, dow, weekStartOf, sum, cycleFor } from "./dates.js";
import { metaCuentaDia, stintsDe } from "./objetivos.js";

// Valor de meta vigente para un día concreto, a partir de las filas versionadas.
function metaValorDia(rows, vendedoraId, variable, fechaISO) {
  const semanaInicio = weekStartOf(fechaISO);
  const d = dow(fechaISO);
  if (d === 6) return 0; // domingo: no se trabaja
  const candidatos = rows.filter(
    (r) => r.vendedora_id === vendedoraId && r.variable === variable && r.dia_semana === d && r.vigente_desde <= semanaInicio
  );
  if (!candidatos.length) return 0;
  candidatos.sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : a.vigente_desde > b.vigente_desde ? -1 : (b.id || 0) - (a.id || 0)));
  return candidatos[0].valor;
}
// Meta de copy por período de asignación: cada día cuenta la suma de las cuentas que la vendedora tenía ESE día
// (copyCtx = { asig, metasC }). Antes de su primera cuenta, o sin historial de cuentas, se usa la meta global de siempre.
export function metaCopyRango(rows, copyCtx, vendedoraId, a, b) {
  const mine = (copyCtx?.asig || []).filter((x) => x.vendedora_id === vendedoraId);
  if (!mine.length) { let t0 = 0; for (let d = a; d <= b; d = addDays(d, 1)) t0 += metaValorDia(rows, vendedoraId, "copy", d); return t0; }
  const primera = mine.reduce((m, x) => (x.desde < m ? x.desde : m), mine[0].desde);
  let t = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) {
    if (dow(d) === 6) continue;
    if (d < primera) { t += metaValorDia(rows, vendedoraId, "copy", d); continue; }
    let alguna = false, s = 0;
    mine.forEach((x) => {
      if (x.desde <= d && (!x.hasta || d <= x.hasta)) { const m = metaCuentaDia(copyCtx.metasC, x.cuenta_id, d); if (m != null) { alguna = true; s += m; } }
    });
    const activa = mine.some((x) => x.desde <= d && (!x.hasta || d <= x.hasta));
    t += activa ? (alguna ? s : metaValorDia(rows, vendedoraId, "copy", d)) : 0;
  }
  return t;
}
export function metaRango(rows, vendedoraId, variable, a, b, copyCtx) {
  if (variable === "copy" && copyCtx?.asig?.length) return metaCopyRango(rows, copyCtx, vendedoraId, a, b);
  let t = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) t += metaValorDia(rows, vendedoraId, variable, d);
  return t;
}
export function hechoCopy(fbLog, vendedoraId, a, b) {
  return sum(fbLog.filter((e) => e.vendedora_id === vendedoraId && e.fecha >= a && e.fecha <= b).map((e) => e.total || 0));
}
// Pendiente de copy = meta − publicado SOLO de las cuentas que la vendedora sigue atendiendo.
// Lo que le faltaba en una cuenta traspasada con autorización (deuda_cerrada) queda cerrado: ahí termina y no se arrastra.
export function pendienteCopy(rows, copyCtx, fbLog, v, a, b) {
  const meta = metaRango(rows, v.id, "copy", a, b, copyCtx);
  const hecho = hechoCopy(fbLog, v.id, a, b);
  const st = copyCtx?.asig?.length ? stintsDe(copyCtx.asig, copyCtx.metasC, v.id, a, b).filter((z) => z.s.deuda_cerrada) : [];
  if (!st.length) return { meta, hecho, pend: Math.max(0, meta - hecho), cerrada: 0 };
  const hz = (z) => sum(fbLog.filter((e) => e.vendedora_id === v.id && e.cuenta_id === z.s.cuenta_id && e.fecha >= z.x && e.fecha <= z.y).map((e) => e.total || 0));
  const metaC = sum(st.map((z) => z.meta)), hechoC = sum(st.map(hz));
  return { meta, hecho, pend: Math.max(0, (meta - metaC) - (hecho - hechoC)), cerrada: sum(st.map((z) => Math.max(0, z.meta - hz(z)))) };
}
export function hechoApp(appLog, vendedoraId, a, b) {
  return sum(appLog.filter((e) => e.user_id === vendedoraId && e.fecha >= a && e.fecha <= b).map((e) => e.cantidad || 0));
}

const tier = (p, c) => (p >= 100 ? c.a : p >= c.min ? c.b : c.c);

// Calcula el bono de una vendedora para su período de pago actual.
export function computeBonoVendedora(v, { metasGlobales, fbLog, appLog, asist, puntos, ventas, bonoConfig, todayISO, horario, copyCtx }) {
  const c = cycleFor(v.ingreso_fecha, todayISO);
  const a = maxISO(c.start, v.ingreso_fecha), b = minISO(c.end, todayISO);

  const metaCopy = metaRango(metasGlobales, v.id, "copy", a, b, copyCtx);
  const metaApp = metaRango(metasGlobales, v.id, "app", a, b);
  const hCopy = hechoCopy(fbLog, v.id, a, b);
  const hApp = hechoApp(appLog, v.id, a, b);
  const copyP = metaCopy ? (hCopy / metaCopy) * 100 : 100;
  const appP = metaApp ? (hApp / metaApp) * 100 : 100;

  const vt = ventas.find((x) => x.vendedora_id === v.id && x.periodo_inicio === c.start) || { meta: 0, logrado: 0 };
  const ventasP = vt.meta ? (vt.logrado / vt.meta) * 100 : 100;

  // retraso = primera entrada del día posterior a la entrada de SU turno + tolerancia (turno libre: no hay retraso)
  const retr = asist.filter((x) => x.user_id === v.id && x.fecha >= a && x.fecha <= b && esTardeEntrada(horario || HORARIO_DEFECTO, v, x.hora_entrada)).length;
  const rp = bonoConfig.puntualidad;
  const punt = retr <= rp.p1 ? rp.p1pct : retr <= rp.p2 ? rp.p2pct : rp.p3pct;

  const pv = puntos.filter((p) => p.vendedora_id === v.id && p.fecha >= c.start && p.fecha <= c.end);
  const medias = pv.filter((p) => p.gravedad === "Media").length;
  const fuertes = pv.filter((p) => p.gravedad === "Fuerte").length;
  const rs = bonoConfig.seguimiento;
  const seg = fuertes >= rs.sFuerteMax || medias > rs.sMediasMax ? rs.s3pct : medias >= 1 ? rs.s2pct : rs.s1pct;

  const copyT = tier(copyP, bonoConfig.copy);
  const appT = tier(appP, bonoConfig.app);
  const ventasT = tier(ventasP, bonoConfig.ventas);

  const w = { p: +rp.peso || 0, s: +rs.peso || 0, c: +bonoConfig.copy.peso || 0, a: +bonoConfig.app.peso || 0, v: +bonoConfig.ventas.peso || 0 };
  const tot = w.p + w.s + w.c + w.a + w.v || 1;
  const cum = Math.round((punt * w.p + seg * w.s + copyT * w.c + appT * w.a + ventasT * w.v) / tot);
  const desc = sum(pv.map((p) => p.descuento));
  const final = Math.max(0, Math.round((v.bono_base * cum) / 100 - desc));

  return { v, c, retr, copyP, appP, ventasP, copyT, appT, ventasT, punt, seg, cum, desc, final, metaCopy, hCopy, metaApp, hApp };
}
