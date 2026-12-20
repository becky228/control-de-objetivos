import { supabase } from "./supabase.js";
import { extenderInicio } from "./objetivos.js";
import { zeros, dow, weekStartOf, isoToday } from "./dates.js";

// Supabase devuelve como MÁXIMO 1000 filas por consulta. Las tablas que crecen (objetivos, registros, asistencia) pasan de ese
// límite y las filas más antiguas quedaban fuera sin avisar (objetivos viejos "desaparecidos", cambios en semanas anteriores que
// no se veían). Esto pide los datos por tandas de 1000 hasta traerlos TODOS.
async function traerTodo(q) {
  const paso = 1000, todo = [];
  q = q.order("id", { ascending: true }); // orden estable para no repetir ni saltar filas entre tandas
  for (let desde = 0; ; desde += paso) {
    const { data, error } = await q.range(desde, desde + paso - 1);
    if (error) throw error;
    todo.push(...data);
    if (data.length < paso) break;
  }
  return todo;
}


// ---------- Perfiles / vendedoras ----------
export async function fetchVendedoras() {
  const { data, error } = await supabase.from("profiles").select("*").eq("rol", "vendedora").order("nombre");
  if (error) throw error;
  return data;
}
export async function fetchProfile(id) {
  const { data, error } = await supabase.from("profiles").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

// ---------- Metas versionadas: arma el arreglo Lun..Dom vigente para una semana ----------
// rows: [{dia_semana, valor, vigente_desde}], semanaInicioISO: lunes de la semana consultada
export function weekArrayFromRows(rows, semanaInicioISO) {
  const arr = zeros();
  for (let d = 0; d < 7; d++) {
    const candidatos = rows.filter((r) => r.dia_semana === d && r.vigente_desde <= semanaInicioISO);
    if (candidatos.length) {
      // la más reciente; si hay dos con la misma fecha, gana la última guardada (id mayor)
      candidatos.sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : a.vigente_desde > b.vigente_desde ? -1 : (b.id || 0) - (a.id || 0)));
      arr[d] = candidatos[0].valor;
    }
  }
  return arr;
}

export async function fetchMetasGlobales(vendedoraIds) {
  if (!vendedoraIds.length) return [];
  return traerTodo(supabase
    .from("metas_globales")
    .select("*")
    .in("vendedora_id", vendedoraIds)
    .order("vigente_desde", { ascending: false }));
}

export async function guardarMetaGlobal(vendedoraId, variable, semanaInicioISO, arr) {
  const rows = arr.map((valor, dia_semana) => ({
    vendedora_id: vendedoraId, variable, dia_semana, valor, vigente_desde: semanaInicioISO,
  }));
  const { error } = await supabase.from("metas_globales").insert(rows);
  if (error) throw error;
}

export async function fetchMetasCuenta(cuentaIds) {
  if (!cuentaIds.length) return [];
  return traerTodo(supabase
    .from("metas_cuenta")
    .select("*")
    .in("cuenta_id", cuentaIds)
    .order("vigente_desde", { ascending: false }));
}
export async function guardarMetaCuenta(cuentaId, semanaInicioISO, arr) {
  const rows = arr.map((valor, dia_semana) => ({ cuenta_id: cuentaId, dia_semana, valor, vigente_desde: semanaInicioISO }));
  const { error } = await supabase.from("metas_cuenta").insert(rows);
  if (error) throw error;
}

// ---------- Asistencia ----------
export async function fetchAsistencia({ desde, hasta, vid } = {}) {
  let q = supabase.from("attendance").select("*, profiles(nombre)").order("fecha", { ascending: false });
  if (desde) q = q.gte("fecha", desde);
  if (hasta) q = q.lte("fecha", hasta);
  if (vid) q = q.eq("user_id", vid);
  return traerTodo(q);
}
export async function upsertAsistencia(row) {
  const { error } = await supabase.from("attendance").upsert(row, { onConflict: "user_id,fecha" });
  if (error) throw error;
}

// ---------- Registro en la APP ----------
export async function fetchRegistroApp({ desde, hasta, vid } = {}) {
  let q = supabase.from("registro_app").select("*, profiles(nombre)").order("fecha", { ascending: false });
  if (desde) q = q.gte("fecha", desde);
  if (hasta) q = q.lte("fecha", hasta);
  if (vid) q = q.eq("user_id", vid);
  return traerTodo(q);
}
export async function upsertRegistroApp(row) {
  const { error } = await supabase.from("registro_app").upsert(row, { onConflict: "user_id,fecha" });
  if (error) throw error;
}

// ---------- Facebook ----------
export async function fetchCuentas() {
  const { data, error } = await supabase.from("facebook_accounts").select("*, profiles(nombre)").order("nombre");
  if (error) throw error;
  return data;
}
export async function fetchFbLog({ cuentaId, desde, hasta, vid } = {}) {
  let q = supabase.from("fb_publicaciones").select("*").order("fecha", { ascending: false });
  if (cuentaId) q = q.eq("cuenta_id", cuentaId);
  if (desde) q = q.gte("fecha", desde);
  if (hasta) q = q.lte("fecha", hasta);
  if (vid) q = q.eq("vendedora_id", vid);
  return traerTodo(q);
}
export async function fetchCategorias() {
  const { data, error } = await supabase.from("categorias_fb").select("*").order("nombre");
  if (error) throw error;
  return data.map((c) => c.nombre);
}

// ---------- Puntos de mejora ----------
export async function fetchPuntos({ desde, hasta, vid } = {}) {
  let q = supabase.from("puntos_mejora").select("*, profiles!puntos_mejora_vendedora_id_fkey(nombre)").order("fecha", { ascending: false });
  if (desde) q = q.gte("fecha", desde);
  if (hasta) q = q.lte("fecha", hasta);
  if (vid) q = q.eq("vendedora_id", vid);
  return traerTodo(q);
}

// ---------- Config de bono y visibilidad ----------
export async function fetchBonoConfig() {
  const { data, error } = await supabase.from("bono_config").select("*");
  if (error) throw error;
  const cfg = {};
  data.forEach((r) => (cfg[r.clave] = r.valor));
  return cfg;
}
export async function fetchVisibilidad() {
  const { data, error } = await supabase.from("visibilidad_config").select("*");
  if (error) throw error;
  const v = {};
  data.forEach((r) => (v[r.clave] = r.valor));
  return v;
}
export async function fetchVentas() {
  const { data, error } = await supabase.from("ventas_mensuales").select("*");
  if (error) throw error;
  return data;
}

// ---------- Auditoría ----------
export async function fetchAuditoria({ vid } = {}) {
  let q = supabase.from("auditoria").select("*, admin:admin_id(nombre), vendedora:vendedora_id(nombre)").order("fecha", { ascending: false }).limit(200);
  if (vid) q = q.eq("vendedora_id", vid);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

export const currentWeekStart = (todayISO) => weekStartOf(todayISO);
export const todayISO = () => isoToday(); // fecha LOCAL (antes usaba UTC y a partir de las 20:00 en Bolivia ya era "mañana")

// ---------- Horario, turnos y marcas de entrada/salida ----------
export async function fetchHorario() {
  const [t, c] = await Promise.all([
    supabase.from("turnos").select("*").order("id"),
    supabase.from("horario_config").select("*").eq("id", 1).maybeSingle(),
  ]);
  if (t.error) throw t.error;
  const cfg = c.data || {};
  return {
    tolerancia: cfg.tolerancia_min ?? 5,
    cierreMin: cfg.cierre_min ?? 10,
    defecto: cfg.turno_defecto ?? t.data[0]?.id,
    turnos: t.data.map((x) => ({ id: x.id, nombre: x.nombre, tipo: x.tipo, inicio: (x.hora_inicio || "").slice(0, 5), fin: (x.hora_fin || "19:00").slice(0, 5) })),
  };
}
export async function fetchMarcas({ desde, hasta, vid } = {}) {
  let q = supabase.from("asistencia_marcas").select("*").order("fecha", { ascending: false }).order("hora_entrada");
  if (desde) q = q.gte("fecha", desde);
  if (hasta) q = q.lte("fecha", hasta);
  if (vid) q = q.eq("user_id", vid);
  return traerTodo(q);
}
// Cierra las salidas olvidadas (la base de datos también lo hace sola cada 10 minutos)
export async function cerrarSalidasOlvidadas() {
  try { await supabase.rpc("cerrar_salidas_olvidadas"); } catch (e) { /* no es crítico */ }
}

// ---------- Quién atendió cada cuenta de Facebook (traspasos con "deuda 0") ----------
export async function fetchAsignaciones({ cuentaId } = {}) {
  let q = supabase.from("cuenta_asignaciones").select("*").order("desde");
  if (cuentaId) q = q.eq("cuenta_id", cuentaId);
  return traerTodo(q);
}
// Datos para calcular la meta de copy por período de asignación. Si la migración 4 aún no se corrió, devuelve vacío
// y todo sigue funcionando como antes.
export async function fetchCopyCtx() {
  try {
    const asig = extenderInicio(await fetchAsignaciones());
    const metasC = await fetchMetasCuenta([...new Set(asig.map((x) => x.cuenta_id))]);
    return { asig, metasC };
  } catch (e) {
    return { asig: [], metasC: [] };
  }
}
// Solo la administradora (la base de datos lo exige): pasa la cuenta a otra vendedora y cierra la deuda de la anterior.
export async function traspasarCuenta({ cuentaId, nuevaId, desde, motivo, detalle }) {
  const { error } = await supabase.rpc("traspasar_cuenta", {
    p_cuenta: cuentaId, p_nueva: nuevaId || null, p_desde: desde, p_motivo: motivo || null, p_detalle: detalle || null,
  });
  if (error) throw error;
}
// Cada modificación de objetivos queda guardada (antes / después) + un resumen en Auditoría
export async function registrarCambiosMetas(filas, resumen) {
  if (!filas.length) return;
  const { error } = await supabase.from("metas_historial").insert(filas);
  if (error) throw error;
  const { error: e2 } = await supabase.from("auditoria").insert(resumen);
  if (e2) throw e2;
}
