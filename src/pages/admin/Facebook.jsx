import React, { useEffect, useState } from "react";
import { SectionHeader, LedgerTable, Tag, PrimaryBtn, FilterBar, newFilter, COLORS, inputStyle, Field, TextInput } from "../../components/ui.jsx";
import { fetchVendedoras, fetchCuentas, fetchCategorias, fetchFbLog, fetchAsignaciones, fetchMetasCuenta, traspasarCuenta, todayISO } from "../../lib/api.js";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../context/AuthProvider.jsx";
import { sum, addDays, fmt, fmtY } from "../../lib/dates.js";
import { deudaTraspaso, extenderInicio } from "../../lib/objetivos.js";
import FbTracker from "../../components/FbTracker.jsx";
import ObjetivosFb from "../../components/ObjetivosFb.jsx";

export default function Facebook() {
  const today = todayISO();
  const { profile } = useAuth();
  const esAdmin = profile?.rol === "admin";
  const [vendedoras, setVendedoras] = useState([]);
  const [cuentas, setCuentas] = useState([]);
  const [cats, setCats] = useState([]);
  const [fbLog, setFbLog] = useState([]);
  const [asig, setAsig] = useState([]);
  const [metasC, setMetasC] = useState([]);
  const [loading, setLoading] = useState(true);
  const asigCalc = extenderInicio(asig); // para calcular metas y deudas; "asig" tal cual se usa para mostrar las fechas reales
  const [sel, setSel] = useState(null);
  const [sub, setSub] = useState("cuentas"); // cuentas | objetivos
  const [f, setF] = useState(newFilter("mes", today));
  const [showAll, setShowAll] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [nc, setNc] = useState({ nombre: "", vid: "" });
  const [nuevaCat, setNuevaCat] = useState("");
  const [reas, setReas] = useState(null); // traspaso pendiente de autorización

  const cargar = async () => {
    setLoading(true);
    const [vs, cu, ca, log, as] = await Promise.all([fetchVendedoras(), fetchCuentas(), fetchCategorias(), fetchFbLog(), fetchAsignaciones().catch(() => [])]);
    const mc = await fetchMetasCuenta(cu.map((c) => c.id)).catch(() => []);
    setVendedoras(vs); setCuentas(cu); setCats(ca); setFbLog(log); setAsig(as); setMetasC(mc);
    setLoading(false);
  };
  useEffect(() => { cargar(); }, []);

  const crearCuenta = async () => {
    if (!nc.nombre.trim()) return;
    await supabase.from("facebook_accounts").insert({ nombre: nc.nombre.trim(), vendedora_id: nc.vid || null });
    setNc({ nombre: "", vid: "" }); setAddOpen(false); cargar();
  };
  const cambiarEstado = async (cuenta, estado) => { await supabase.from("facebook_accounts").update({ estado }).eq("id", cuenta.id); cargar(); };
  const agregarCat = async () => {
    const n = nuevaCat.trim();
    if (!n) return;
    await supabase.from("categorias_fb").insert({ nombre: n });
    setNuevaCat(""); cargar();
  };

  // Cambiar la vendedora de una cuenta NO se aplica directo: abre la ventana de autorización de la administradora.
  const pedirTraspaso = (cuenta, nuevaId) => {
    if ((nuevaId || null) === (cuenta.vendedora_id || null)) return;
    setReas({ cuenta, nuevaId: nuevaId || null, desde: today, ok: false, motivo: "", busy: false, err: "" });
  };
  const nombreV = (id) => (id ? vendedoras.find((v) => v.id === id)?.nombre || "—" : "Sin asignar");
  const confirmarTraspaso = async () => {
    const { cuenta, nuevaId, desde, motivo } = reas;
    const ant = cuenta.vendedora_id;
    const deuda = ant ? deudaTraspaso({ asig: asigCalc, metasC, fbLog }, cuenta.id, ant, desde, today) : 0;
    const detalle = `«${cuenta.nombre}»: ${nombreV(ant)} → ${nombreV(nuevaId)} desde ${fmt(desde)}. Deuda cerrada: ${deuda} copys.${motivo ? " Motivo: " + motivo : ""}`;
    setReas({ ...reas, busy: true, err: "" });
    try {
      await traspasarCuenta({ cuentaId: cuenta.id, nuevaId, desde, motivo, detalle });
      setReas(null);
      cargar();
    } catch (e) {
      setReas((r) => ({ ...r, busy: false, err: e.message || "No se pudo hacer el traspaso" }));
    }
  };

  if (loading) return <p className="text-sm" style={{ color: COLORS.muted }}>Cargando…</p>;

  if (sel) {
    const c = cuentas.find((x) => x.id === sel);
    return (
      <div>
        <button onClick={() => setSel(null)} className="text-xs mb-3" style={{ color: COLORS.forest }}>← Volver a la lista</button>
        <SectionHeader eyebrow={`Asignada a ${c.profiles?.nombre || "nadie (sin asignar)"}`} title={`Cuenta: ${c.nombre}`} />
        <div className="flex items-center gap-1.5 flex-wrap mb-3 text-xs" style={{ color: COLORS.muted }}>
          <span>Quién la atendió:</span>
          {asig.filter((x) => x.cuenta_id === c.id).map((x, i) => (
            <React.Fragment key={x.id}>
              {i > 0 && <span>→</span>}
              <Tag tone={x.hasta ? "neutral" : "good"}>{x.vendedora_nombre} · {fmt(x.desde)} – {x.hasta ? fmt(x.hasta) : "hoy"}{x.deuda_cerrada ? " · deuda cerrada" : ""}</Tag>
            </React.Fragment>
          ))}
        </div>
        <p className="text-xs mb-4" style={{ color: COLORS.muted }}>Aquí ves el historial completo de la cuenta, sin importar quién la atendió.</p>
        <FbTracker cuenta={c} admin />
      </div>
    );
  }

  const lista = cuentas.filter((c) => (showAll || c.estado === "Activa") && (!f.vid || c.vendedora_id === f.vid));

  return (
    <div>
      <SectionHeader eyebrow="Solo la administradora autoriza el cambio de vendedora de una cuenta" title="Cuentas de Facebook"
        action={<PrimaryBtn onClick={() => { setSub("cuentas"); setAddOpen(!addOpen); }}>+ Nueva cuenta</PrimaryBtn>} />

      <div className="flex gap-1.5 mb-4">
        {[["cuentas", "Cuentas y asignación"], ["objetivos", "Objetivos y avance"]].map(([k, l]) => (
          <button key={k} onClick={() => setSub(k)} className="text-sm px-3 py-1.5"
            style={{ background: sub === k ? COLORS.forest : "transparent", color: sub === k ? "#fff" : COLORS.forest, border: `1px solid ${COLORS.forest}` }}>{l}</button>
        ))}
      </div>

      {sub === "objetivos" ? (
        <ObjetivosFb today={today} vendedoras={vendedoras} cuentas={cuentas} asig={asigCalc} metasC={metasC} fbLog={fbLog} onOpen={(id) => setSel(id)} />
      ) : (
        <>
          {reas && <TraspasoModal reas={reas} setReas={setReas} esAdmin={esAdmin} nombreV={nombreV} today={today}
            deuda={reas.cuenta.vendedora_id ? deudaTraspaso({ asig: asigCalc, metasC, fbLog }, reas.cuenta.id, reas.cuenta.vendedora_id, reas.desde, today) : 0}
            nHist={fbLog.filter((e) => e.cuenta_id === reas.cuenta.id).length}
            minDesde={(() => { const ab = asig.find((x) => x.cuenta_id === reas.cuenta.id && !x.hasta); return ab ? addDays(ab.desde, 1) : "2020-01-01"; })()}
            onConfirm={confirmarTraspaso} />}

          {addOpen && (
            <div className="bg-white p-4 mb-4 flex items-end gap-3 flex-wrap" style={{ border: `1px solid ${COLORS.line}`, borderLeft: `3px solid ${COLORS.amber}` }}>
              <Field label="Nombre de la cuenta"><TextInput style={{ width: 200 }} value={nc.nombre} onChange={(e) => setNc({ ...nc, nombre: e.target.value })} /></Field>
              <Field label="Asignar a">
                <select className="px-3 py-2 text-sm" style={inputStyle} value={nc.vid} onChange={(e) => setNc({ ...nc, vid: e.target.value })}>
                  <option value="">Sin asignar</option>
                  {vendedoras.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
                </select>
              </Field>
              <PrimaryBtn onClick={crearCuenta}>Agregar</PrimaryBtn>
            </div>
          )}

          <FilterBar f={f} setF={setF} vendedoras={vendedoras} modes={["todo"]} />
          <LedgerTable
            columns={["Cuenta", "Asignada a", "Estado", "Publicaciones (total)", ""]}
            rows={lista.map((c) => {
              const es = fbLog.filter((e) => e.cuenta_id === c.id);
              return [
                c.nombre,
                <select className="text-sm px-2 py-1" style={inputStyle} value={c.vendedora_id || ""} onChange={(e) => pedirTraspaso(c, e.target.value)}>
                  <option value="">Sin asignar</option>
                  {vendedoras.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
                </select>,
                <select className="text-sm px-2 py-1" style={inputStyle} value={c.estado} onChange={(e) => cambiarEstado(c, e.target.value)}>
                  <option>Activa</option><option>Inactiva</option><option>Bloqueada</option>
                </select>,
                sum(es.map((e) => e.total || 0)),
                <button onClick={() => setSel(c.id)} className="text-xs" style={{ color: COLORS.forest }}>Ver avance →</button>,
              ];
            })}
          />
          <label className="flex items-center gap-1.5 text-xs mt-3" style={{ color: COLORS.muted }}>
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Mostrar también inactivas y bloqueadas
          </label>
          <p className="text-xs mt-1" style={{ color: COLORS.muted }}>Al cambiar la asignación la administradora debe autorizar: la cuenta empieza desde deuda 0 (la deuda de la vendedora anterior se cierra y no se arrastra), conserva todo su historial (la nueva vendedora lo ve en solo lectura) y el avance anterior sigue contando para quien lo hizo.</p>

          <div className="mt-8 bg-white p-4" style={{ border: `1px solid ${COLORS.line}` }}>
            <div className="text-sm mb-2" style={{ color: COLORS.forest, fontWeight: 600 }}>Categorías disponibles</div>
            <div className="flex flex-wrap gap-1.5 mb-3">{cats.map((c) => <Tag key={c}>{c}</Tag>)}</div>
            <div className="flex gap-2">
              <TextInput style={{ width: 220 }} placeholder="Nueva categoría" value={nuevaCat} onChange={(e) => setNuevaCat(e.target.value)} />
              <PrimaryBtn onClick={agregarCat}>Añadir categoría</PrimaryBtn>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Ventana de autorización: la cuenta pasa a otra vendedora y empieza desde deuda 0.
function TraspasoModal({ reas, setReas, esAdmin, nombreV, deuda, nHist, minDesde, today, onConfirm }) {
  const { cuenta, nuevaId, desde, ok, motivo, busy, err } = reas;
  const ant = cuenta.vendedora_id;
  const listo = esAdmin && (!ant || ok) && !busy && desde >= minDesde;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(28,27,23,.55)" }}>
      <div className="bg-white w-full" style={{ maxWidth: 540, maxHeight: "92vh", overflowY: "auto", border: `1px solid ${COLORS.line}`, borderTop: `4px solid ${COLORS.amber}` }}>
        <div className="p-5">
          <div className="text-xs mb-1" style={{ color: COLORS.amber, fontWeight: 600 }}>🛡 AUTORIZACIÓN DE LA ADMINISTRADORA</div>
          <h3 style={{ fontFamily: "'Zilla Slab', serif", fontSize: 20, color: COLORS.forest, fontWeight: 600 }}>Traspaso de la cuenta «{cuenta.nombre}»</h3>
          <div className="flex items-center gap-2 mt-2 text-sm"><Tag>{nombreV(ant)}</Tag><span>→</span><Tag tone="good">{nombreV(nuevaId)}</Tag></div>
          {ant && (
            <div className="mt-4 p-3 text-sm" style={{ background: "#FBEFD9", border: "1px solid #EFCB86", color: "#6B4500" }}>
              <b>Esta cuenta empezará desde deuda 0.</b> Como pasa a {nuevaId ? nombreV(nuevaId) : "otra vendedora"}, los pendientes de {nombreV(ant)} en esta cuenta quedan <b>cerrados</b>
              {deuda > 0 ? <> ({deuda} copys pendientes este mes)</> : <> (no tenía pendientes este mes)</>}{nuevaId ? <> y {nombreV(nuevaId)} no los arrastra.</> : "."}
            </div>
          )}
          <ul className="text-xs mt-3 flex flex-col gap-1" style={{ color: COLORS.muted }}>
            <li>• El historial completo ({nHist} registros) se conserva.{nuevaId && ant ? ` ${nombreV(nuevaId)} lo verá, pero no podrá modificar lo que hizo ${nombreV(ant)}.` : ""}</li>
            <li>• Lo ya publicado sigue contando para quien lo hizo.</li>
            <li>• El cambio queda registrado en Auditoría.</li>
          </ul>
          <div className="flex gap-3 flex-wrap mt-4">
            <div>
              <label className="block text-xs mb-1" style={{ color: COLORS.muted }}>La nueva asignación rige desde</label>
              <input type="date" className="px-2 py-1.5 text-sm" style={inputStyle} value={desde} min={minDesde}
                onChange={(e) => e.target.value && setReas({ ...reas, desde: e.target.value })} />
            </div>
            <div className="flex-1" style={{ minWidth: 180 }}>
              <label className="block text-xs mb-1" style={{ color: COLORS.muted }}>Motivo (opcional)</label>
              <input className="px-2 py-1.5 text-sm w-full" style={inputStyle} placeholder="Ej.: vacaciones, cambio de turno…" value={motivo} onChange={(e) => setReas({ ...reas, motivo: e.target.value })} />
            </div>
          </div>
          {esAdmin && ant && (
            <label className="flex items-start gap-2 text-sm mt-4" style={{ color: COLORS.forest }}>
              <input type="checkbox" className="mt-1" checked={ok} onChange={(e) => setReas({ ...reas, ok: e.target.checked })} />
              Autorizo el traspaso y que la cuenta empiece desde deuda 0.
            </label>
          )}
          {!esAdmin && <p className="text-xs mt-4" style={{ color: COLORS.rust }}>Solo la administradora puede autorizar el traspaso de una cuenta.</p>}
          {err && <p className="text-xs mt-3" style={{ color: COLORS.rust }}>{err}</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3" style={{ borderTop: `1px solid ${COLORS.line}`, background: "#F6F4EE" }}>
          <button onClick={() => setReas(null)} className="text-sm px-3 py-2" style={{ border: `1px solid ${COLORS.forest}`, color: COLORS.forest, background: "#fff" }}>Cancelar</button>
          {esAdmin && (
            <button disabled={!listo} onClick={onConfirm} className="text-sm px-3 py-2" style={{ background: listo ? COLORS.forest : "#B5B19E", color: "#fff" }}>
              {busy ? "Guardando…" : "✓ Autorizar y cambiar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
