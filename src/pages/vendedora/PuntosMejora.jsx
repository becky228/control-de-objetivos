import React, { useEffect, useState } from "react";
import { SectionHeader, LedgerTable, Tag, COLORS, inputStyle } from "../../components/ui.jsx";
import { useAuth } from "../../context/AuthProvider.jsx";
import { fetchPuntos, fetchVisibilidad, todayISO } from "../../lib/api.js";
import { cycleFor, fmt } from "../../lib/dates.js";

export default function PuntosMejora() {
  const { profile } = useAuth();
  const [rows, setRows] = useState([]);      // período de pago actual
  const [rowsAnio, setRowsAnio] = useState([]); // todo el año (solo si la administradora lo autorizó)
  const [vis, setVis] = useState({});
  const [loading, setLoading] = useState(true);
  const [vista, setVista] = useState("periodo"); // periodo | anio
  const today = todayISO();
  const [anio, setAnio] = useState(today.slice(0, 4));
  const autorizado = vis.puntos_anio === "todas";

  useEffect(() => {
    (async () => {
      const c = cycleFor(profile.ingreso_fecha, today);
      const [p, v] = await Promise.all([fetchPuntos({ vid: profile.id, desde: c.start, hasta: c.end }), fetchVisibilidad()]);
      setRows(p); setVis(v); setLoading(false);
    })();
  }, [profile.id]);

  useEffect(() => {
    if (!autorizado || vista !== "anio") return;
    fetchPuntos({ vid: profile.id, desde: `${anio}-01-01`, hasta: `${anio}-12-31` }).then(setRowsAnio);
  }, [autorizado, vista, anio, profile.id]);

  if (loading) return <p className="text-sm" style={{ color: COLORS.muted }}>Cargando…</p>;

  const verAnio = autorizado && vista === "anio";
  const lista = verAnio ? rowsAnio : rows;
  const conDescuento = vis.descuento === "todas";
  const anios = [];
  for (let y = Number((profile.ingreso_fecha || today).slice(0, 4)); y <= Number(today.slice(0, 4)); y++) anios.push(String(y));
  const porGravedad = (g) => lista.filter((p) => p.gravedad === g).length;

  return (
    <div>
      <SectionHeader eyebrow={verAnio ? `Todo el año ${anio}` : "En tu período de pago actual"} title="Mis puntos de mejora" />

      {autorizado ? (
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          {[["periodo", "Período de pago actual"], ["anio", "Todo el año"]].map(([k, l]) => (
            <button key={k} onClick={() => setVista(k)} className="text-sm px-3 py-1.5"
              style={{ background: vista === k ? COLORS.forest : "#fff", color: vista === k ? "#fff" : COLORS.forest, border: `1px solid ${COLORS.forest}` }}>{l}</button>
          ))}
          {vista === "anio" && (
            <select className="text-sm px-2 py-1.5" style={inputStyle} value={anio} onChange={(e) => setAnio(e.target.value)}>
              {anios.map((y) => <option key={y}>{y}</option>)}
            </select>
          )}
        </div>
      ) : (
        <p className="text-xs mb-3" style={{ color: COLORS.muted }}>🔒 El historial de todo el año no está habilitado para ti.</p>
      )}

      {verAnio && lista.length > 0 && (
        <div className="flex gap-2 flex-wrap mb-3 text-xs">
          <Tag>{lista.length} en total</Tag>
          <Tag tone="neutral">Leves: {porGravedad("Leve")}</Tag>
          <Tag tone="warn">Medias: {porGravedad("Media")}</Tag>
          <Tag tone="bad">Fuertes: {porGravedad("Fuerte")}</Tag>
        </div>
      )}

      {lista.length === 0 && <p className="text-sm" style={{ color: COLORS.muted }}>{verAnio ? `Sin puntos de mejora en ${anio}. 🎉` : "Sin puntos de mejora en este período. 🎉"}</p>}
      <LedgerTable
        columns={conDescuento ? ["Fecha", "Motivo", "Gravedad", "Descuento"] : ["Fecha", "Motivo", "Gravedad"]}
        rows={lista.map((p) => {
          const base = [fmt(p.fecha), p.motivo, <Tag tone={p.gravedad === "Fuerte" ? "bad" : p.gravedad === "Media" ? "warn" : "neutral"}>{p.gravedad}</Tag>];
          return conDescuento ? [...base, `-$${p.descuento}`] : base;
        })}
      />
      {!conDescuento && lista.length > 0 && <p className="text-xs mt-2" style={{ color: COLORS.muted }}>🔒 El descuento no está habilitado para ti.</p>}
    </div>
  );
}
