import React, { useEffect, useState } from "react";
import { COLORS } from "./ui.jsx";
import { fetchVisibilidad } from "../lib/api.js";
import { supabase } from "../lib/supabase.js";
import { useAuth } from "../context/AuthProvider.jsx";

// Caja con botón para que la ADMINISTRADORA autorice (o retire) que las vendedoras vean una sección.
// Guarda en la tabla visibilidad_config (clave -> 'admin' | 'todas'). Solo la administradora ve el botón.
export default function AutorizarVisibilidad({ clave, siTexto, noTexto, botonSi = "Autorizar visibilidad", botonNo = "Ocultar a vendedoras" }) {
  const { profile } = useAuth();
  const [visible, setVisible] = useState("admin");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { fetchVisibilidad().then((v) => setVisible(v[clave] || "admin")).catch(() => {}); }, [clave]);

  const cambiar = async () => {
    const nuevo = visible === "todas" ? "admin" : "todas";
    setBusy(true); setErr("");
    const { data, error } = await supabase.from("visibilidad_config").update({ valor: nuevo }).eq("clave", clave).select();
    setBusy(false);
    if (error) { setErr(error.message); return; }
    if (!data || data.length === 0) { setErr("No se pudo guardar: falta correr la migración 5 en Supabase, o no tienes permiso de administradora."); return; }
    setVisible(nuevo);
  };

  const si = visible === "todas";
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap bg-white px-3 py-2 mb-4" style={{ border: `1px solid ${COLORS.line}`, borderLeft: `3px solid ${si ? "#2F5D3A" : COLORS.amber}` }}>
      <div className="text-sm">
        {si ? siTexto : noTexto}
        {err && <div className="text-xs mt-1" style={{ color: COLORS.rust }}>{err}</div>}
      </div>
      {profile?.rol === "admin" && (
        <button onClick={cambiar} disabled={busy} className="text-sm px-3 py-1.5 disabled:opacity-50"
          style={{ background: si ? "#fff" : COLORS.forest, color: si ? COLORS.rust : "#fff", border: `1px solid ${si ? COLORS.rust : COLORS.forest}` }}>
          {busy ? "Guardando…" : si ? botonNo : botonSi}
        </button>
      )}
    </div>
  );
}
