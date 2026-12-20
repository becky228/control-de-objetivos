import React, { useState } from "react";
import { LedgerTable, Tag, Prog, PrimaryBtn, COLORS, inputStyle, slab } from "./ui.jsx";
import { addDays, fmt, fmtY, monthRange, maxISO, minISO, sum, pct, DAYS, NDIAS, dow, weekStartOf } from "../lib/dates.js";
import { metaCuentaDia, asigVid, paresEn, cuentaVend } from "../lib/objetivos.js";

function descargarCSV(nombre, headers, rows) {
  const csv = [headers, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

// Objetivo y avance de cada cuenta de Facebook, por vendedora: semana (igual a la vista de la vendedora), mes, año o rango de fechas.
// El objetivo de una cuenta cuenta solo los días en que esa vendedora la tenía asignada.
export default function ObjetivosFb({ today, vendedoras, cuentas, asig, metasC, fbLog, onOpen, cuentaFija }) {
  const [p, setP] = useState({ mode: cuentaFija ? "todo" : "semana", sem: 0, mes: today.slice(0, 7), anio: today.slice(0, 4), desde: addDays(today, -13), hasta: today });
  const [vid, setVid] = useState("");
  const [cid, setCid] = useState(cuentaFija || "");
  const [grp, setGrp] = useState(cuentaFija ? "cuenta" : "vend");
  const ctx = { asig, metasC, fbLog };
  const modos = { ...(cuentaFija ? { todo: "Todo el historial" } : {}), semana: "Semana", mes: "Mes completo", anio: "Año", dias: "Rango de fechas" };
  const nVend = (id) => vendedoras.find((v) => v.id === id)?.nombre || asig.find((x) => x.vendedora_id === id)?.vendedora_nombre || "—";
  const nCuenta = (id) => cuentas.find((c) => c.id === id)?.nombre || "—";
  const ok = (x) => (!vid || x.vid === vid) && (!cid || x.cuentaId === cid);
  const gKey = (x) => (grp === "vend" ? x.vid : x.cuentaId);
  const gName = (x) => (grp === "vend" ? nVend(x.vid) : nCuenta(x.cuentaId));
  const oName = (x) => (grp === "vend" ? nCuenta(x.cuentaId) : nVend(x.vid));
  const agrupar = (list) => {
    const m = new Map();
    list.forEach((x) => m.set(gKey(x), [...(m.get(gKey(x)) || []), x]));
    return [...m.values()].sort((x, y) => gName(x[0]).localeCompare(gName(y[0]), "es")).map((g) => [...g].sort((x, y) => oName(x).localeCompare(oName(y), "es")));
  };
  const cellMeta = (x, d) => (dow(d) < NDIAS && asigVid(asig, x.cuentaId, d) === x.vid ? metaCuentaDia(metasC, x.cuentaId, d) || 0 : 0);
  const cellHecho = (x, d) => sum(fbLog.filter((e) => e.cuenta_id === x.cuentaId && e.vendedora_id === x.vid && e.fecha === d).map((e) => e.total || 0));

  // desde cuándo hay datos de la cuenta (objetivos o registros): inicio de "todo el historial"
  const fechasDatos = [...metasC.filter((m) => !cuentaFija || m.cuenta_id === cuentaFija).map((m) => m.vigente_desde), ...fbLog.filter((e) => !cuentaFija || e.cuenta_id === cuentaFija).map((e) => e.fecha), ...asig.map((x) => x.desde).filter((d) => d > "2000-01-02")];
  const inicioDatos = fechasDatos.length ? fechasDatos.reduce((m, d) => (d < m ? d : m)) : addDays(today, -90);
  const ws = addDays(weekStartOf(today), p.sem * 7);
  const barra = (
    <div className="flex items-center gap-2 flex-wrap mb-4 p-2" style={{ background: "#fff", border: `1px solid ${COLORS.line}` }}>
      {Object.entries(modos).map(([m, l]) => (
        <button key={m} onClick={() => setP({ ...p, mode: m })} className="text-xs px-2.5 py-1.5"
          style={{ background: p.mode === m ? COLORS.forest : "transparent", color: p.mode === m ? "#fff" : COLORS.forest, border: `1px solid ${COLORS.forest}` }}>{l}</button>
      ))}
      {p.mode === "semana" && (
        <div className="flex items-center gap-1">
          <button onClick={() => setP({ ...p, sem: p.sem - 1 })} className="p-1.5" style={{ border: `1px solid ${COLORS.line}`, background: "#fff" }}>◀</button>
          <span className="text-xs px-1" style={{ color: COLORS.forest }}>Semana {fmt(ws)} – {fmt(addDays(ws, 5))}{p.sem === 0 && <span style={{ color: COLORS.muted }}> (esta semana)</span>}</span>
          <button disabled={p.sem >= 0} onClick={() => setP({ ...p, sem: p.sem + 1 })} className="p-1.5" style={{ border: `1px solid ${COLORS.line}`, background: "#fff", opacity: p.sem >= 0 ? 0.4 : 1 }}>▶</button>
        </div>
      )}
      {p.mode === "mes" && <input type="month" className="text-xs px-2 py-1.5" style={inputStyle} value={p.mes} onChange={(e) => e.target.value && setP({ ...p, mes: e.target.value })} />}
      {p.mode === "anio" && (
        <select className="text-xs px-2 py-1.5" style={inputStyle} value={p.anio} onChange={(e) => setP({ ...p, anio: e.target.value })}>
          {["2024", "2025", "2026", "2027"].map((y) => <option key={y}>{y}</option>)}
        </select>
      )}
      {p.mode === "dias" && (
        <div className="flex items-center gap-1 text-xs" style={{ color: COLORS.muted }}>
          De <input type="date" className="px-2 py-1.5" style={inputStyle} value={p.desde} onChange={(e) => e.target.value && setP({ ...p, desde: e.target.value, hasta: p.hasta < e.target.value ? e.target.value : p.hasta })} />
          a <input type="date" className="px-2 py-1.5" style={inputStyle} value={p.hasta} min={p.desde} onChange={(e) => e.target.value && setP({ ...p, hasta: e.target.value })} />
        </div>
      )}
      {!cuentaFija && <div className="flex items-center gap-2 ml-auto flex-wrap">
        <select className="text-xs px-2 py-1.5" style={inputStyle} value={vid} onChange={(e) => setVid(e.target.value)}>
          <option value="">Todas las vendedoras</option>
          {vendedoras.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
        </select>
        <select className="text-xs px-2 py-1.5" style={inputStyle} value={cid} onChange={(e) => setCid(e.target.value)}>
          <option value="">Todas las cuentas</option>
          {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.estado !== "Activa" ? ` (${c.estado.toLowerCase()})` : ""}</option>)}
        </select>
        <div className="flex">
          {[["vend", "Por vendedora"], ["cuenta", "Por cuenta"]].map(([k, l]) => (
            <button key={k} onClick={() => setGrp(k)} className="text-xs px-2.5 py-1.5"
              style={{ background: grp === k ? COLORS.amber : "#fff", color: grp === k ? "#fff" : COLORS.forest, border: `1px solid ${grp === k ? COLORS.amber : COLORS.line}` }}>{l}</button>
          ))}
        </div>
      </div>}
    </div>
  );

  // ----- SEMANA: igual a la tabla que ve la vendedora (meta y hecho por día) -----
  if (p.mode === "semana") {
    const dom = addDays(ws, 6);
    const pares = paresEn(ctx, ws, dom).filter(ok);
    const conDom = pares.some((x) => cellHecho(x, dom) > 0);
    const dias = conDom ? [...DAYS, "Dom"] : DAYS;
    const celda = (v, i, extra = {}) => <td key={i} className="px-1 text-center" style={{ color: v ? COLORS.ink : "#C9C5B4", ...extra }}>{v || "·"}</td>;
    return (
      <div>
        {barra}
        <p className="text-xs mb-3" style={{ color: COLORS.muted }}>
          Misma vista semanal que ve la vendedora, con la meta y lo hecho de cada cuenta. Las celdas grises son días en que esa vendedora todavía no tenía la cuenta o ya no la tenía. Toca el nombre de una cuenta para ver su historial completo.
        </p>
        {pares.length === 0 && <p className="text-xs py-4" style={{ color: COLORS.muted }}>No hay cuentas asignadas con este filtro en esa semana.</p>}
        {agrupar(pares).map((g) => {
          const tm = dias.map((_, i) => sum(g.map((x) => cellMeta(x, addDays(ws, i)))));
          const tc = dias.map((_, i) => sum(g.map((x) => cellHecho(x, addDays(ws, i)))));
          return (
            <div key={gKey(g[0])} className="bg-white p-4 mb-3" style={{ border: `1px solid ${COLORS.line}` }}>
              <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                <span style={{ fontFamily: slab, color: COLORS.forest, fontWeight: 600 }}>{gName(g[0])}</span>
                <Prog hecho={sum(tc)} meta={sum(tm)} />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs" style={{ borderCollapse: "collapse" }}>
                  <thead>
                    <tr style={{ borderBottom: `2px solid ${COLORS.forest}` }}>
                      <th className="py-1.5 pr-2"></th>
                      {dias.map((d, i) => <th key={d} className="py-1.5 px-1 text-center font-medium" style={{ color: d === "Dom" ? COLORS.amber : COLORS.forest }}>{d}<div style={{ color: COLORS.muted, fontWeight: 400 }}>{Number(addDays(ws, i).slice(8))}</div></th>)}
                      <th className="py-1.5 pl-2 text-right" style={{ color: COLORS.forest }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.map((x) => {
                      const ms = dias.map((_, i) => cellMeta(x, addDays(ws, i)));
                      const hs = dias.map((_, i) => cellHecho(x, addDays(ws, i)));
                      const fuera = (i) => (asigVid(asig, x.cuentaId, addDays(ws, i)) === x.vid ? {} : { background: "#F3F1EC" });
                      return (
                        <React.Fragment key={x.cuentaId + "|" + x.vid}>
                          <tr style={{ borderTop: `1px solid ${COLORS.line}` }}>
                            <td className="py-1.5 pr-2" style={{ color: COLORS.muted }}>
                              {grp === "vend"
                                ? <button onClick={() => onOpen && onOpen(x.cuentaId)} style={{ color: COLORS.forest, textDecoration: "underline" }}>{oName(x)}</button>
                                : oName(x)} · meta
                              {x.desde > ws && <span className="ml-1"><Tag tone="warn">desde {fmt(x.desde)}</Tag></span>}
                              {x.hasta < dom && <span className="ml-1"><Tag>hasta {fmt(x.hasta)}{x.cerrada ? " · deuda cerrada" : ""}</Tag></span>}
                            </td>
                            {ms.map((v, i) => celda(v, i, fuera(i)))}
                            <td className="pl-2 text-right" style={{ fontFamily: slab, fontWeight: 700, color: COLORS.forest }}>{sum(ms)}</td>
                          </tr>
                          <tr style={{ borderBottom: `1px solid ${COLORS.line}` }}>
                            <td className="py-1.5 pr-2" style={{ color: COLORS.forest, fontWeight: 600 }}>{oName(x)} · hecho</td>
                            {hs.map((v, i) => celda(v, i, { ...fuera(i), color: ms[i] && v >= ms[i] ? "#2F5D3A" : COLORS.ink, fontWeight: v ? 600 : 400 }))}
                            <td className="pl-2 text-right" style={{ fontFamily: slab, fontWeight: 700, color: COLORS.amber }}>{sum(hs)}</td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                    <tr style={{ borderTop: `2px solid ${COLORS.forest}` }}>
                      <td className="py-1.5 pr-2" style={{ color: COLORS.forest, fontWeight: 600 }}>TOTAL COPY · meta</td>
                      {tm.map((v, i) => <td key={i} className="text-center" style={{ color: COLORS.forest, fontWeight: 600 }}>{v || "·"}</td>)}
                      <td className="pl-2 text-right" style={{ fontFamily: slab, fontWeight: 700, color: COLORS.forest }}>{sum(tm)}</td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-2" style={{ color: COLORS.forest, fontWeight: 600 }}>TOTAL COPY · hecho</td>
                      {tc.map((v, i) => <td key={i} className="text-center" style={{ color: COLORS.forest, fontWeight: 600 }}>{v || "·"}</td>)}
                      <td className="pl-2 text-right" style={{ fontFamily: slab, fontWeight: 700, color: COLORS.amber }}>{sum(tc)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // ----- MES / AÑO / RANGO: objetivo vs publicado por cuenta y vendedora -----
  const [a0, b0] = p.mode === "todo" ? [inicioDatos, today] : p.mode === "mes" ? monthRange(p.mes) : p.mode === "anio" ? [`${p.anio}-01-01`, `${p.anio}-12-31`] : [p.desde, p.hasta];
  const a = a0, b = minISO(b0, today); // el objetivo se calcula hasta hoy
  const filas = a <= b ? paresEn(ctx, a, b).filter(ok).map((x) => ({ ...x, ...cuentaVend(ctx, x.cuentaId, x.vid, a, b) })) : [];
  // Saldo: lo que faltó publicar. En una asignación terminada con traspaso queda CERRADO: se ve lo que dejó, pero no pasa a la siguiente vendedora.
  const pend = (x) => Math.max(0, x.meta - x.hecho);
  const saldo = (x) => (x.cerrada
    ? (pend(x) ? <Tag>dejó {pend(x)} pendientes · cerrado, no se arrastra</Tag> : <Tag tone="good">cerró al día</Tag>)
    : pend(x) ? <Tag tone="warn">{pend(x)} pendientes</Tag> : x.hecho > x.meta ? <Tag tone="good">+{x.hecho - x.meta} a favor</Tag> : <Tag tone="good">al día</Tag>);
  const saldoGrupo = (g) => {
    const vig = sum(g.filter((x) => !x.cerrada).map(pend)), cer = sum(g.filter((x) => x.cerrada).map(pend));
    return <span className="text-xs" style={{ color: COLORS.muted }}>{vig ? `${vig} pendientes` : "al día"}{cer ? ` · cerrado ${cer}` : ""}</span>;
  };
  const rows = [];
  agrupar(filas).forEach((g) => {
    rows.push([<b style={{ color: COLORS.forest }}>{gName(g[0])}</b>, "", "", <b>{sum(g.map((x) => x.meta))}</b>, <b style={{ color: COLORS.amber }}>{sum(g.map((x) => x.hecho))}</b>, <Prog hecho={sum(g.map((x) => x.hecho))} meta={sum(g.map((x) => x.meta))} />, saldoGrupo(g)]);
    g.forEach((x) => rows.push([
      "",
      grp === "vend" ? <button onClick={() => onOpen && onOpen(x.cuentaId)} style={{ color: COLORS.forest, textDecoration: "underline" }}>{oName(x)}</button> : oName(x),
      <span className="text-xs flex items-center gap-1.5 whitespace-nowrap" style={{ color: COLORS.muted }}>{fmt(x.desde)} – {fmt(x.hasta)}{x.cerrada && <Tag>deuda cerrada</Tag>}</span>,
      x.meta, x.hecho, <Prog hecho={x.hecho} meta={x.meta} />, saldo(x),
    ]));
  });
  if (filas.length) rows.push([<b style={{ color: COLORS.forest }}>TOTAL</b>, "", "", <b>{sum(filas.map((x) => x.meta))}</b>, <b style={{ color: COLORS.amber }}>{sum(filas.map((x) => x.hecho))}</b>, <Prog hecho={sum(filas.map((x) => x.hecho))} meta={sum(filas.map((x) => x.meta))} />, saldoGrupo(filas)]);

  const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const meses = p.mode === "anio" ? Array.from({ length: 12 }, (_, i) => {
    const ym = `${p.anio}-${String(i + 1).padStart(2, "0")}`, [x, y] = monthRange(ym), aa = x, bb = minISO(y, today);
    if (aa > bb) return null;
    const r = paresEn(ctx, aa, bb).filter(ok).map((q) => cuentaVend(ctx, q.cuentaId, q.vid, aa, bb));
    return { i, meta: sum(r.map((z) => z.meta)), hecho: sum(r.map((z) => z.hecho)) };
  }).filter(Boolean) : [];

  return (
    <div>
      {barra}
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <p className="text-xs" style={{ color: COLORS.muted }}>
          Objetivo = suma de las metas diarias de cada cuenta, solo los días en que esa vendedora la tenía asignada (lun–sáb, hasta hoy). Publicado = lo que registró.
          {a <= b && <> Período: {fmtY(a)} – {fmtY(b)}.</>}
        </p>
        <button onClick={() => descargarCSV("objetivos-facebook.csv", ["Vendedora", "Cuenta", "Desde", "Hasta", "Objetivo", "Publicado", "Avance %", "Saldo pendiente", "Estado"], filas.map((x) => [nVend(x.vid), nCuenta(x.cuentaId), x.desde, x.hasta, x.meta, x.hecho, pct(x.hecho, x.meta), pend(x), x.cerrada ? "deuda cerrada (traspaso)" : "vigente"]))}
          className="text-xs px-2.5 py-1.5" style={{ border: `1px solid ${COLORS.forest}`, color: COLORS.forest }}>⬇ Descargar Excel</button>
      </div>
      <LedgerTable columns={[grp === "vend" ? "Vendedora" : "Cuenta", grp === "vend" ? "Cuenta" : "Vendedora", "La atendió", "Objetivo", "Publicado", "Avance", "Saldo"]} rows={rows} maxH={420} />
      {meses.length > 0 && (
        <div className="bg-white p-4 mt-5" style={{ border: `1px solid ${COLORS.line}` }}>
          <div className="text-sm mb-2" style={{ color: COLORS.forest, fontWeight: 600 }}>Detalle mes a mes · {p.anio}</div>
          <LedgerTable columns={["Mes", "Objetivo", "Publicado", "Avance"]} rows={meses.map((m) => [MES[m.i], m.meta, m.hecho, <Prog hecho={m.hecho} meta={m.meta} />])} />
        </div>
      )}
    </div>
  );
}
