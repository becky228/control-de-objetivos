import React, { useEffect, useState } from "react";
import { Card, CardTitle, Prog, Locked, COLORS, slab } from "../../components/ui.jsx";
import AsistenciaHoy from "../../components/AsistenciaHoy.jsx";
import { useAuth } from "../../context/AuthProvider.jsx";
import { usePendingVersion } from "../../context/PendingProvider.jsx";
import { fetchMetasGlobales, fetchFbLog, fetchRegistroApp, fetchVisibilidad, fetchCopyCtx, weekArrayFromRows, todayISO, currentWeekStart } from "../../lib/api.js";
import { metaRango, hechoCopy, hechoApp, pendienteCopy } from "../../lib/bono.js";
import { addDays, monthRange, fmtY, fmtLargo, DAYS, NDIAS, sum } from "../../lib/dates.js";

export default function Inicio() {
  const { profile } = useAuth();
  const { version } = usePendingVersion();
  const today = todayISO();
  const [metasG, setMetasG] = useState([]);
  const [fbLog, setFbLog] = useState([]);
  const [appLog, setAppLog] = useState([]);
  const [vis, setVis] = useState({});
  const [copyCtx, setCopyCtx] = useState({ asig: [], metasC: [] });
  const [loading, setLoading] = useState(true);

  const cargar = async () => {
    setLoading(true);
    const [mg, fb, app, v, cc] = await Promise.all([fetchMetasGlobales([profile.id]), fetchFbLog({ vid: profile.id }), fetchRegistroApp({ vid: profile.id }), fetchVisibilidad(), fetchCopyCtx()]);
    setMetasG(mg); setFbLog(fb); setAppLog(app); setVis(v); setCopyCtx(cc);
    setLoading(false);
  };
  useEffect(() => { cargar(); }, [profile.id, version]);

  if (loading) return <p className="text-sm" style={{ color: COLORS.muted }}>Cargando…</p>;

  const weekStart = currentWeekStart(today);
  const [ms] = monthRange(today.slice(0, 7));
  // meta de copy de cada día = suma de las cuentas que tenía ese día (si cambió de cuentas, cada semana respeta lo suyo)
  const arrCopy = [0, 1, 2, 3, 4, 5, 6].map((i) => metaRango(metasG, profile.id, "copy", addDays(weekStart, i), addDays(weekStart, i), copyCtx));
  const arrApp = weekArrayFromRows(metasG.filter((m) => m.variable === "app"), weekStart);
  const hechoDia = (fecha) => hechoCopy(fbLog, profile.id, fecha, fecha);
  const hechoDiaApp = (fecha) => hechoApp(appLog, profile.id, fecha, fecha);
  // Domingo: no es día laborable (sin meta), pero si trabajó se muestra en su resumen
  const domISO = addDays(weekStart, 6);
  const conDom = hechoDia(domISO) > 0 || hechoDiaApp(domISO) > 0;
  const dias = conDom ? [...DAYS, "Dom"] : DAYS;
  const diasSemana = dias.map((_, i) => addDays(weekStart, i));

  return (
    <div>
      <div className="mb-4">
        <div className="text-xs" style={{ color: COLORS.muted }}>Hoy · {fmtY(today)} · Ingreso: {fmtY(profile.ingreso_fecha)}</div>
        <h1 style={{ fontFamily: slab, fontSize: 24, color: COLORS.forest, fontWeight: 600 }}>Hola, {profile.nombre?.split(" ")[0]}</h1>
      </div>

      <div className="p-3 mb-4 text-xs flex items-center gap-2" style={{ background: "#FBEFD9", border: "1px solid #EFCB86", color: "#8A5A00" }}>
        ⏰ Puedes registrar y editar tus avances de hoy hasta las 11:59 pm. Después solo tu administradora puede modificarlos.
      </div>

      <AsistenciaHoy profile={profile} />

      <Card style={{ marginBottom: 16 }}>
        <CardTitle>Mis objetivos de la semana</CardTitle>
        <div className="text-xs mb-3 -mt-1" style={{ color: COLORS.amber, fontWeight: 600 }}>📅 {fmtLargo(weekStart)} – {fmtLargo(addDays(weekStart, conDom ? 6 : 5))}{conDom && <span style={{ color: COLORS.muted, fontWeight: 400 }}> · incluye lo que trabajaste el domingo (sin meta)</span>}</div>
        <ResumenSemana dias={dias}
          filas={[
            { grupo: "Copy", meta: arrCopy, hecho: diasSemana.map((f) => hechoDia(f)) },
            { grupo: "App", meta: arrApp, hecho: diasSemana.map((f) => hechoDiaApp(f)) },
          ]}
        />
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: COLORS.muted }}>Copy · mes (a la fecha)</span>
            <Prog hecho={hechoCopy(fbLog, profile.id, ms, today)} meta={metaRango(metasG, profile.id, "copy", ms, today, copyCtx)} />
          </div>
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: COLORS.muted }}>App · mes (a la fecha)</span>
            <Prog hecho={hechoApp(appLog, profile.id, ms, today)} meta={metaRango(metasG, profile.id, "app", ms, today)} />
          </div>
        </div>
      </Card>

      {vis.pendientes === "todas" ? (
        <Card style={{ marginBottom: 16 }}>
          <CardTitle>Mis pendientes del mes</CardTitle>
          <div className="flex gap-6 flex-wrap">
            <div><div style={{ fontFamily: slab, fontSize: 22, color: COLORS.forest, fontWeight: 600 }}>{hechoCopy(fbLog, profile.id, ms, today)}</div><div className="text-xs" style={{ color: COLORS.muted }}>Copys</div></div>
            <div><div style={{ fontFamily: slab, fontSize: 22, color: COLORS.amber, fontWeight: 600 }}>{pendienteCopy(metasG, copyCtx, fbLog, profile, ms, today).pend}</div><div className="text-xs" style={{ color: COLORS.muted }}>Pendiente copy</div></div>
            {pendienteCopy(metasG, copyCtx, fbLog, profile, ms, today).cerrada > 0 && (
              <div><div style={{ fontFamily: slab, fontSize: 22, color: COLORS.muted, fontWeight: 600 }}>{pendienteCopy(metasG, copyCtx, fbLog, profile, ms, today).cerrada}</div><div className="text-xs" style={{ color: COLORS.muted }}>Dejados al traspasar una cuenta<br />(cerrados: no cuentan como pendiente)</div></div>
            )}
            <div><div style={{ fontFamily: slab, fontSize: 22, color: COLORS.amber, fontWeight: 600 }}>{Math.max(0, metaRango(metasG, profile.id, "app", ms, today) - hechoApp(appLog, profile.id, ms, today))}</div><div className="text-xs" style={{ color: COLORS.muted }}>Pendiente App</div></div>
          </div>
        </Card>
      ) : <Locked label="Pendientes" />}

      {vis.avance === "todas" ? (
        <MiAvance metasG={metasG} copyCtx={copyCtx} fbLog={fbLog} appLog={appLog} profile={profile} today={today} />
      ) : <Locked label="Objetivos vs ejecución y pendientes (mes, mes anterior y total)" />}
    </div>
  );
}

// Objetivo vs ejecución y pendientes del mes, del mes anterior y del total (desde su ingreso). Solo si la administradora lo autorizó.
function MiAvance({ metasG, copyCtx, fbLog, appLog, profile, today }) {
  const ym = today.slice(0, 7);
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  const [pa, pb] = monthRange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  const ingreso = profile.ingreso_fecha || "2000-01-01";
  const periodos = [
    { t: "Este mes", a: `${ym}-01`, b: today },
    { t: "Mes anterior", a: pa, b: pb },
    { t: "Total", a: ingreso, b: today },
  ].map((p) => {
    const a = p.a < ingreso ? ingreso : p.a;
    if (a > p.b) return { ...p, vacio: true };
    const c = pendienteCopy(metasG, copyCtx, fbLog, profile, a, p.b);
    const metaA = metaRango(metasG, profile.id, "app", a, p.b), hechoA = hechoApp(appLog, profile.id, a, p.b);
    return { ...p, c, metaA, hechoA, pendA: Math.max(0, metaA - hechoA) };
  });
  const th = { color: COLORS.forest, fontWeight: 500 };
  const fila = (etq, f, bold) => (
    <tr style={{ borderTop: `1px solid ${COLORS.line}` }}>
      <td className="py-1.5 pr-3 text-xs" style={{ color: bold ? COLORS.forest : COLORS.muted, fontWeight: bold ? 600 : 400 }}>{etq}</td>
      {periodos.map((p) => <td key={p.t} className="py-1.5 px-2 text-center" style={{ fontFamily: slab, fontWeight: 600, color: COLORS.ink }}>{p.vacio ? "—" : f(p)}</td>)}
    </tr>
  );
  const hayCerrada = periodos.some((p) => !p.vacio && p.c.cerrada > 0);
  return (
    <Card style={{ marginBottom: 16 }}>
      <CardTitle>Mi avance: objetivo vs ejecución y pendientes</CardTitle>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: `2px solid ${COLORS.forest}` }}>
              <th className="text-left py-2 pr-3" style={th}></th>
              {periodos.map((p) => <th key={p.t} className="py-2 px-2 text-center" style={th}>{p.t}</th>)}
            </tr>
          </thead>
          <tbody>
            {fila("Copy · objetivo", (p) => p.c.meta)}
            {fila("Copy · ejecutado", (p) => p.c.hecho)}
            {fila("Copy · avance", (p) => <Prog hecho={p.c.hecho} meta={p.c.meta} />)}
            {fila("Copy · pendiente", (p) => <span style={{ color: p.c.pend ? COLORS.amber : "#2F5D3A" }}>{p.c.pend}</span>, true)}
            {hayCerrada && fila("Dejado al traspasar una cuenta (cerrado)", (p) => <span style={{ color: COLORS.muted }}>{p.c.cerrada || "—"}</span>)}
            {fila("App · objetivo", (p) => p.metaA)}
            {fila("App · ejecutado", (p) => p.hechoA)}
            {fila("App · avance", (p) => <Prog hecho={p.hechoA} meta={p.metaA} />)}
            {fila("App · pendiente", (p) => <span style={{ color: p.pendA ? COLORS.amber : "#2F5D3A" }}>{p.pendA}</span>, true)}
          </tbody>
        </table>
      </div>
      <p className="text-xs mt-2" style={{ color: COLORS.muted }}>"Total" cuenta desde tu ingreso. Lo que se cerró al traspasar una cuenta a otra compañera no cuenta como pendiente.</p>
    </Card>
  );
}

// Cuadro resumen: por cada objetivo (Copy y App) muestra la meta y lo realizado, de lunes a sábado.
function ResumenSemana({ filas, dias }) {
  const th = { color: COLORS.forest, fontWeight: 500 };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr style={{ borderBottom: `2px solid ${COLORS.forest}` }}>
            <th className="text-left py-2 pr-2" style={th}></th>
            {dias.map((d) => <th key={d} className="py-2 px-1 text-center" style={{ ...th, color: d === "Dom" ? COLORS.amber : COLORS.forest }}>{d}</th>)}
            <th className="py-2 pl-2 text-right" style={th}>Total</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => {
            const tm = sum(f.meta.slice(0, NDIAS)), th2 = sum(f.hecho);
            return (
              <React.Fragment key={f.grupo}>
                <tr style={{ borderTop: `1px solid ${COLORS.line}` }}>
                  <td className="py-1.5 pr-2 text-xs" style={{ color: COLORS.muted }}>{f.grupo} · meta</td>
                  {dias.map((_, i) => { const v = i < NDIAS ? f.meta[i] : 0; return <td key={i} className="px-1 text-center" style={{ color: v ? COLORS.ink : "#C9C5B4" }}>{v || "·"}</td>; })}
                  <td className="pl-2 text-right" style={{ fontFamily: slab, fontWeight: 700, color: COLORS.forest }}>{tm}</td>
                </tr>
                <tr style={{ borderBottom: `1px solid ${COLORS.line}` }}>
                  <td className="py-1.5 pr-2 text-xs" style={{ color: COLORS.forest, fontWeight: 600 }}>{f.grupo} · hecho</td>
                  {f.hecho.map((v, i) => <td key={i} className="px-1 text-center" style={{ color: v >= (f.meta[i] || 0) && f.meta[i] ? "#2F5D3A" : COLORS.ink, fontWeight: v ? 600 : 400 }}>{v || "·"}</td>)}
                  <td className="pl-2 text-right" style={{ fontFamily: slab, fontWeight: 700, color: COLORS.amber }}>{th2}</td>
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
