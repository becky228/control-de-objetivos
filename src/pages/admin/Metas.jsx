import React, { useEffect, useState } from "react";
import { SectionHeader, Tag, SaveBtn, COLORS, inputStyle } from "../../components/ui.jsx";
import DayGrid from "../../components/DayGrid.jsx";
import {
  fetchVendedoras, fetchCuentas, fetchMetasGlobales, fetchMetasCuenta, fetchAsignaciones,
  registrarCambiosMetas, weekArrayFromRows, todayISO, currentWeekStart,
} from "../../lib/api.js";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../context/AuthProvider.jsx";
import { addDays, fmt, monthRange, weekStartOf, toDate, zeros, sum, sumSemana, NDIAS } from "../../lib/dates.js";
import { asigVid, cuentasEnRango, planGuardadoSemana, valoresSemana, extenderInicio } from "../../lib/objetivos.js";

// Los objetivos son individuales por semana y por día. Una semana nueva repite la última semana configurada si no se
// modifica; al corregir una semana pasada solo cambia esa semana (las posteriores conservan lo que ya tenían).
export default function Metas() {
  const today = todayISO();
  const { profile } = useAuth();
  const esAdmin = profile?.rol === "admin";
  const wk0 = currentWeekStart(today); // lunes de la semana actual
  const [vendedoras, setVendedoras] = useState([]);
  const [cuentas, setCuentas] = useState([]);
  const [asig, setAsig] = useState([]);
  const [metasG, setMetasG] = useState([]);
  const [metasC, setMetasC] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modo, setModo] = useState("global");
  const [variable, setVariable] = useState("copy");
  const [per, setPer] = useState("semana"); // semana o mes
  const [semanaOffset, setSemanaOffset] = useState(0);
  const [mes, setMes] = useState(today.slice(0, 7));
  const [selV, setSelV] = useState(null);
  const [filtroV, setFiltroV] = useState("");
  const [motivo, setMotivo] = useState("");
  const [draft, setDraft] = useState({}); // { "global:copy:vid:semana": [7], "cuenta:cid:semana": [7] }

  const ws = addDays(wk0, semanaOffset * 7);
  const semanas = per === "semana" ? [ws] : (() => { const [a, b] = monthRange(mes); const o = []; for (let w = weekStartOf(a); w <= b; w = addDays(w, 7)) o.push(w); return o; })();

  const cargar = async () => {
    setLoading(true);
    const vs = await fetchVendedoras();
    const cu = await fetchCuentas();
    const as = extenderInicio(await fetchAsignaciones().catch(() => []));
    const [mg, mc] = await Promise.all([fetchMetasGlobales(vs.map((v) => v.id)), fetchMetasCuenta(cu.map((c) => c.id))]);
    setVendedoras(vs); setCuentas(cu); setAsig(as); setMetasG(mg); setMetasC(mc);
    setDraft({}); setMotivo("");
    setSelV((v) => v || vs[0]?.id || null);
    setLoading(false);
  };
  useEffect(() => { cargar(); }, []);

  if (loading) return <p className="text-sm" style={{ color: COLORS.muted }}>Cargando…</p>;

  const bloqueada = (wk) => !esAdmin && wk < wk0; // la supervisora no modifica semanas anteriores
  // cuentas que la vendedora tenía asignadas esa semana (sin historial: las actuales)
  const cuentasSemana = (vid, wk) => {
    if (asig.length) return cuentasEnRango(asig, vid, wk, addDays(wk, 6)).map((id) => cuentas.find((c) => c.id === id)).filter(Boolean);
    return cuentas.filter((c) => c.vendedora_id === vid && c.estado === "Activa");
  };
  const cuentaDe = (vid, wk, i) => (c) => (asig.length ? asigVid(asig, c.id, addDays(wk, i)) === vid : true);

  const arrCuenta = (cid, wk) => draft[`cuenta:${cid}:${wk}`] || weekArrayFromRows(metasC.filter((m) => m.cuenta_id === cid), wk);
  // copy global derivado: suma, día por día, de las cuentas que tenía ESE día
  const sumaCopy = (vid, wk) => {
    const s = zeros();
    cuentasSemana(vid, wk).forEach((c) => {
      const arr = arrCuenta(c.id, wk);
      for (let i = 0; i < NDIAS; i++) if (cuentaDe(vid, wk, i)(c)) s[i] += Number(arr[i]) || 0;
    });
    return s;
  };
  const arrGlobal = (vid, varb, wk) => {
    const key = `global:${varb}:${vid}:${wk}`;
    if (draft[key]) return draft[key];
    if (varb === "copy" && cuentasSemana(vid, wk).length) return sumaCopy(vid, wk);
    return weekArrayFromRows(metasG.filter((m) => m.vendedora_id === vid && m.variable === varb), wk);
  };
  const setGlobal = (vid, varb, wk, i, val) => {
    if (bloqueada(wk)) return;
    const base = [...arrGlobal(vid, varb, wk)]; base[i] = val;
    setDraft((d) => ({ ...d, [`global:${varb}:${vid}:${wk}`]: base }));
  };
  const setCuenta = (cid, wk, i, val) => {
    if (bloqueada(wk)) return;
    const base = [...arrCuenta(cid, wk)]; base[i] = val;
    setDraft((d) => ({ ...d, [`cuenta:${cid}:${wk}`]: base }));
  };

  const guardar = async () => {
    const claves = Object.keys(draft);
    if (!claves.length) return;
    // copias de trabajo: así cada semana ve lo ya insertado (necesario para "congelar" semanas posteriores sin reescribir el pasado)
    let rowsG = [...metasG], rowsC = [...metasC];
    const insG = [], insC = [], hist = [];
    const aplicarCuenta = (cid, wk, arr) => {
      const sujeto = rowsC.filter((m) => m.cuenta_id === cid);
      const antes = valoresSemana(sujeto, wk);
      planGuardadoSemana(sujeto, wk, arr, wk0).forEach((p) => {
        const filas = p.arr.map((valor, dia_semana) => ({ cuenta_id: cid, dia_semana, valor, vigente_desde: p.semana }));
        insC.push(...filas); rowsC = [...rowsC, ...filas];
      });
      return antes;
    };
    const aplicarGlobal = (vid, varb, wk, arr) => {
      const sujeto = rowsG.filter((m) => m.vendedora_id === vid && m.variable === varb);
      const antes = valoresSemana(sujeto, wk);
      planGuardadoSemana(sujeto, wk, arr, wk0).forEach((p) => {
        const filas = p.arr.map((valor, dia_semana) => ({ vendedora_id: vid, variable: varb, dia_semana, valor, vigente_desde: p.semana }));
        insG.push(...filas); rowsG = [...rowsG, ...filas];
      });
      return antes;
    };
    const cambio = (a, b) => a.slice(0, NDIAS).some((x, i) => Number(x) !== Number(b[i]));

    // 1) lo que se editó a mano, semana por semana (de la más antigua a la más reciente)
    const ordenadas = claves.map((k) => ({ k, wk: k.split(":").pop() })).sort((a, b) => (a.wk < b.wk ? -1 : 1));
    const semanasTocadas = new Set();
    for (const { k, wk } of ordenadas) {
      const arr = draft[k];
      if (k.startsWith("cuenta:")) {
        const cid = k.split(":")[1];
        const antes = aplicarCuenta(cid, wk, arr);
        semanasTocadas.add(wk);
        if (cambio(antes, arr)) hist.push({ variable: "cuenta", cuenta_id: cid, vendedora_id: asigVid(asig, cid, addDays(wk, 2)) || cuentas.find((c) => c.id === cid)?.vendedora_id || null, semana: wk, antes, despues: arr });
      } else {
        const [, varb, vid] = k.split(":");
        const antes = aplicarGlobal(vid, varb, wk, arr);
        if (cambio(antes, arr)) hist.push({ variable: varb, cuenta_id: null, vendedora_id: vid, semana: wk, antes, despues: arr });
      }
    }
    // 2) el total global de Copy de una vendedora con cuentas SIEMPRE es la suma de sus cuentas (día por día)
    for (const wk of [...semanasTocadas].sort()) {
      for (const v of vendedoras) {
        const cu = cuentasSemana(v.id, wk);
        if (!cu.length) continue;
        const suma = zeros();
        cu.forEach((c) => {
          const arr = valoresSemana(rowsC.filter((m) => m.cuenta_id === c.id), wk);
          for (let i = 0; i < NDIAS; i++) if (cuentaDe(v.id, wk, i)(c)) suma[i] += Number(arr[i]) || 0;
        });
        const guardado = valoresSemana(rowsG.filter((m) => m.vendedora_id === v.id && m.variable === "copy"), wk);
        if (cambio(suma, guardado)) aplicarGlobal(v.id, "copy", wk, suma);
      }
    }

    if (insC.length) { const { error } = await supabase.from("metas_cuenta").insert(insC); if (error) throw error; }
    if (insG.length) { const { error } = await supabase.from("metas_globales").insert(insG); if (error) throw error; }

    // 3) cada modificación queda guardada (antes / después) y un resumen en Auditoría
    if (hist.length) {
      const nombreV = (id) => vendedoras.find((v) => v.id === id)?.nombre || "—";
      const nombreC = (id) => cuentas.find((c) => c.id === id)?.nombre || "cuenta";
      const filas = hist.map((h) => ({ ...h, admin_id: profile.id, motivo: motivo || null }));
      const det = hist.slice(0, 3).map((h) => `${nombreV(h.vendedora_id)}${h.cuenta_id ? " · «" + nombreC(h.cuenta_id) + "»" : " · " + h.variable} ${sumSemana(h.antes)}→${sumSemana(h.despues)}`).join("; ") + (hist.length > 3 ? "…" : "");
      const semanasTxt = [...new Set(hist.map((h) => "semana del " + fmt(h.semana)))].join(", ");
      const unicaV = [...new Set(hist.map((h) => h.vendedora_id))];
      await registrarCambiosMetas(filas, {
        vendedora_id: unicaV.length === 1 ? unicaV[0] : null, admin_id: profile.id, accion: "Cambio de objetivos",
        motivo: `${hist.length} modificación(es) en ${semanasTxt}: ${det}.${motivo ? " Motivo: " + motivo : ""}`, tabla_afectada: "metas_cuenta", registro_id: null,
      });
    }
    await cargar();
  };

  // etiqueta de cada semana: propia, repite la última configurada, o sin objetivos
  const semanasConRegistro = [...new Set([...metasG.map((m) => m.vigente_desde), ...metasC.map((m) => m.vigente_desde)])].sort();
  const estadoSem = (wk) => {
    if (semanasConRegistro.includes(wk)) return <Tag tone="warn">Objetivo propio de esta semana</Tag>;
    const prev = [...semanasConRegistro].reverse().find((k) => k < wk);
    return prev ? <Tag>Repite la semana del {fmt(prev)}</Tag> : <Tag tone="bad">Sin objetivos</Tag>;
  };
  const vs = vendedoras.filter((v) => !filtroV || v.id === filtroV);
  const addMes = (n) => { const [y, mo] = mes.split("-").map(Number); const d = new Date(y, mo - 1 + n, 1); setMes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); };
  const cambiarPer = (k) => {
    if (k === per) return;
    if (k === "mes") setMes(addDays(ws, 2).slice(0, 7));
    else setSemanaOffset(Math.floor((toDate(mes + "-01") - toDate(wk0)) / 604800000));
    setPer(k);
  };
  const pendientes = Object.keys(draft).length;

  const bloque = (wk) => {
    const bloq = bloqueada(wk);
    const mis = selV ? cuentasSemana(selV, wk) : [];
    return (
      <div key={wk} className="mb-6">
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="text-sm" style={{ color: COLORS.forest, fontWeight: 600 }}>Semana {fmt(wk)} – {fmt(addDays(wk, 5))}</span>
          {wk === wk0 && <Tag tone="good">Esta semana</Tag>}
          {estadoSem(wk)}
          {wk < wk0 && <Tag>🔒 Semana anterior: modificarla cambia su cumplimiento y su bono</Tag>}
          {bloq && <span className="text-xs" style={{ color: COLORS.rust }}>Solo la administradora puede modificar semanas anteriores.</span>}
        </div>
        {modo === "global" ? (
          <DayGrid totalLabel={`TOTAL ${variable.toUpperCase()}`}
            rows={vs.map((v) => {
              const derivado = variable === "copy" && cuentasSemana(v.id, wk).length > 0;
              return { label: v.nombre, hint: derivado ? "suma de sus cuentas de Facebook" : undefined, arr: arrGlobal(v.id, variable, wk), edit: derivado || bloq ? null : (i, x) => setGlobal(v.id, variable, wk, i, x) };
            })} />
        ) : mis.length === 0 ? (
          <p className="text-sm" style={{ color: COLORS.muted }}>Esta vendedora no tenía cuentas de Facebook asignadas esa semana (asígnalas en Cuentas Facebook).</p>
        ) : (
          <>
            <div className="mb-2"><Tag tone="good">Total copy de esa semana: {sumSemana(arrGlobal(selV, "copy", wk))}</Tag></div>
            <DayGrid totalLabel="TOTAL COPY" rows={mis.map((c) => ({ label: c.nombre, arr: arrCuenta(c.id, wk), edit: bloq ? null : (i, x) => setCuenta(c.id, wk, i, x) }))} />
          </>
        )}
      </div>
    );
  };

  return (
    <div>
      <SectionHeader eyebrow="Objetivos por día · cada semana tiene los suyos" title="Metas"
        action={
          <>
            <div className="flex">
              {[["semana", "Semana"], ["mes", "Mes"]].map(([k, l]) => (
                <button key={k} onClick={() => cambiarPer(k)} className="text-xs px-2.5 py-1.5"
                  style={{ background: per === k ? COLORS.forest : "#fff", color: per === k ? "#fff" : COLORS.forest, border: `1px solid ${COLORS.forest}` }}>{l}</button>
              ))}
            </div>
            {per === "semana" ? (
              <div className="flex items-center gap-2">
                <button onClick={() => setSemanaOffset(semanaOffset - 1)} className="p-1.5" style={{ border: `1px solid ${COLORS.line}`, background: "#fff" }}>◀</button>
                <span className="text-sm px-1" style={{ color: COLORS.forest }}>Semana {fmt(ws)} – {fmt(addDays(ws, 5))}</span>
                <button onClick={() => setSemanaOffset(semanaOffset + 1)} className="p-1.5" style={{ border: `1px solid ${COLORS.line}`, background: "#fff" }}>▶</button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <button onClick={() => addMes(-1)} className="p-1.5" style={{ border: `1px solid ${COLORS.line}`, background: "#fff" }}>◀</button>
                <input type="month" className="text-sm px-2 py-1" style={inputStyle} value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
                <button onClick={() => addMes(1)} className="p-1.5" style={{ border: `1px solid ${COLORS.line}`, background: "#fff" }}>▶</button>
              </div>
            )}
            <SaveBtn onSave={guardar} label={pendientes ? `Actualizar (${pendientes})` : "Actualizar"} />
          </>
        } />

      <div className="flex gap-2 mb-4">
        {[["global", "Global por vendedora"], ["cuentas", "Por cuentas de Facebook"]].map(([k, l]) => (
          <button key={k} onClick={() => setModo(k)} className="text-sm px-3 py-1.5"
            style={{ background: modo === k ? COLORS.forest : "#fff", color: modo === k ? "#fff" : COLORS.forest, border: `1px solid ${COLORS.forest}` }}>{l}</button>
        ))}
      </div>

      {modo === "global" ? (
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          {[["copy", "Copy"], ["app", "App"]].map(([k, l]) => (
            <button key={k} onClick={() => setVariable(k)} className="text-sm px-3 py-1.5"
              style={{ background: variable === k ? COLORS.amber : "#fff", color: variable === k ? "#fff" : COLORS.forest, border: `1px solid ${COLORS.amber}` }}>{l}</button>
          ))}
          <select className="text-xs px-2 py-1.5 ml-auto" style={inputStyle} value={filtroV} onChange={(e) => setFiltroV(e.target.value)}>
            <option value="">Todas las vendedoras</option>
            {vendedoras.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
        </div>
      ) : (
        <div className="flex items-center gap-3 mb-4 flex-wrap">
          <span className="text-xs" style={{ color: COLORS.muted }}>Vendedora:</span>
          <select className="text-sm px-2 py-1.5" style={inputStyle} value={selV || ""} onChange={(e) => setSelV(e.target.value)}>
            {vendedoras.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
          <span className="text-xs" style={{ color: COLORS.muted }}>En cada semana se muestran las cuentas que tenía asignadas esa semana.</span>
        </div>
      )}

      {semanas.map(bloque)}

      <div className="mt-2 bg-white p-3 flex items-end gap-3 flex-wrap" style={{ border: `1px solid ${COLORS.line}` }}>
        <div className="flex-1" style={{ minWidth: 220 }}>
          <label className="block text-xs mb-1" style={{ color: COLORS.muted }}>Motivo del cambio (opcional; queda guardado con la modificación)</label>
          <input className="px-2 py-1.5 text-sm w-full" style={inputStyle} placeholder="Ej.: corrección de meta, vacaciones, baja de stock…" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        </div>
        <SaveBtn onSave={guardar} label={pendientes ? `Actualizar (${pendientes})` : "Actualizar"} />
      </div>

      <div className="mt-5 p-3 text-xs" style={{ background: "#fff", border: `1px solid ${COLORS.line}`, color: "#6B6858" }}>
        Cada semana tiene sus propios objetivos por día y por cuenta. Una semana nueva repite la última semana configurada mientras no la modifiques; si corriges una semana anterior, solo cambia esa semana y las demás conservan lo que ya tenían. Cada modificación guardada queda registrada (fecha, quién, antes y después) y aparece en Auditoría. Se trabaja de lunes a sábado.
      </div>
    </div>
  );
}
