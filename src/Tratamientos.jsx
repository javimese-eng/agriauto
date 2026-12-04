import { useState, useEffect, useMemo, useRef } from 'react';
import { generarInformePdf } from './informePdf.js';

// ── Constantes ───────────────────────────────────────────
const VERDE = '#3a9e3f';
const UNIDADES = ['Kg-Lt/1000', 'Kg-Lt/Ha', 'L/cuba', 'kg/cuba', 'g/cuba', 'cc/cuba'];
const UNIDAD_TXT = {
  'Kg-Lt/1000': 'Kg-Lt / 1000', 'Kg-Lt/Ha': 'Kg-Lt / Hectárea',
  'L/cuba': 'L por cuba', 'kg/cuba': 'kg por cuba', 'g/cuba': 'g por cuba', 'cc/cuba': 'cc por cuba',
};
const unidadTxt = u => UNIDAD_TXT[u] || u;
const RESULTADOS = [
  { id: 'pendiente',     label: 'Pendiente de valorar', bg: '#f0f0ec', color: '#888' },
  { id: 'satisfactorio', label: 'Satisfactorio',        bg: '#e8f5e9', color: '#2e7d32' },
  { id: 'reaccion',      label: 'Reacción extraña',     bg: '#fdecea', color: '#c0392b' },
];
const FILAS_INICIALES = 5;

const CONF_NUEVO = {
  cliente:  { titulo: 'Nuevo cliente',               tabla: 'clientes',  campos: [
    { key: 'codigo', label: 'Nº de cliente', placeholder: 'Opcional' },
    { key: 'nombre', label: 'Nombre', requerido: true },
  ]},
  tecnico:  { titulo: 'Nuevo técnico',               tabla: 'tecnicos',  campos: [{ key: 'nombre', label: 'Nombre', requerido: true }] },
  cultivo:  { titulo: 'Nuevo cultivo',               tabla: 'cultivos',  campos: [{ key: 'nombre', label: 'Cultivo', requerido: true }] },
  finca:    { titulo: 'Nueva finca', tabla: 'fincas', campos: [
    { key: 'nombre', label: 'Nombre de la finca', requerido: true },
    { key: 'poblacion', label: 'Población', requerido: true },
  ]},
  variedad: { titulo: 'Nueva variedad', tabla: 'variedades', campos: [{ key: 'nombre', label: 'Variedad', requerido: true }] },
  plaga:    { titulo: 'Nueva plaga / enfermedad',    tabla: 'plagas',    campos: [{ key: 'nombre', label: 'Plaga o enfermedad', requerido: true }] },
  objetivo: { titulo: 'Nuevo objetivo del tratamiento', tabla: 'objetivos', campos: [{ key: 'nombre', label: 'Objetivo', requerido: true }] },
};

const SELECT_TRATAMIENTO = `
  id, anio, num_informe, fecha_aplicacion, creado_en, conclusiones, resultado, origen, creado_por,
  caldo_litros, plaga_texto, notas_importacion,
  cliente_id, tecnico_id, cultivo_id, variedad_id, finca_id,
  cliente:clientes(codigo, nombre),
  tecnico:tecnicos(nombre, ropo),
  cultivo:cultivos(nombre),
  variedad:variedades(nombre),
  finca:fincas(nombre, poblacion),
  plagas_rel:tratamiento_plagas(id, plaga_id, plaga:plagas(nombre)),
  objetivos_rel:tratamiento_objetivos(id, objetivo_id, objetivo:objetivos(nombre)),
  productos:tratamiento_productos(id, producto, dosis, unidad, orden, materia_activa)
`;

const inp = {
  width: '100%', border: '0.5px solid #ddd', borderRadius: 9, padding: '10px 12px',
  fontSize: 16, color: '#1a1a1a', background: '#fff', outline: 'none',
  fontFamily: 'DM Sans, sans-serif', boxSizing: 'border-box',
};

// ── Utilidades ───────────────────────────────────────────
function hoy() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function fmtFecha(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
function norm(s) {
  return (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function numero(s) {
  const n = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}
function fmtDosis(n) {
  return String(Number(n)).replace('.', ',');
}
// Convierte un tratamiento leído de la base de datos al formato del informe PDF
function aInforme(t) {
  return {
    id: t.id,
    referencia: t.anio ? `T${t.anio}${t.num_informe}` : null,
    fecha_aplicacion: t.fecha_aplicacion,
    cliente: t.cliente,
    finca: t.finca || null,
    tecnico: t.tecnico?.nombre || '',
    tecnico_ropo: t.tecnico?.ropo || '',
    cultivo: t.cultivo?.nombre || '',
    variedad: t.variedad?.nombre || null,
    plagas: (t.plagas_rel || []).map(r => r.plaga?.nombre).filter(Boolean),
    objetivos: (t.objetivos_rel || []).map(r => r.objetivo?.nombre).filter(Boolean),
    productos: [...(t.productos || [])].sort((a, b) => a.orden - b.orden),
    conclusiones: t.conclusiones,
    resultado: t.resultado,
    caldo_litros: t.caldo_litros,
  };
}
function ordenarPorNombre(arr) {
  return [...arr].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
async function cargarTodos(sb, tabla, orden) {
  const out = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from(tabla).select('*').order(orden).range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out.filter(x => x.activo !== false);
}
function filasVacias() {
  return Array.from({ length: FILAS_INICIALES }, () => ({ producto: '', dosis: '', unidad: UNIDADES[0], materia_activa: '' }));
}

// ── Componentes pequeños ─────────────────────────────────
function Campo({ label, requerido, hint, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 10, fontWeight: 600, color: '#aaa', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
        {label}{requerido && <span style={{ color: '#e05c3a' }}> *</span>}
      </div>
      {children}
      {hint && <div style={{ fontSize: 11, color: '#aaa', marginTop: 4 }}>{hint}</div>}
    </div>
  );
}

// Desplegable con buscador. Si recibe onNuevo, añade la opción "+ Nuevo" al final.
function CatalogSelect({ items, value, onChange, onNuevo, placeholder, getLabel, getSub, buscar }) {
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function fuera(e) { if (ref.current && !ref.current.contains(e.target)) setAbierto(false); }
    document.addEventListener('mousedown', fuera);
    document.addEventListener('touchstart', fuera);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('touchstart', fuera);
    };
  }, []);

  const filtrados = useMemo(() => {
    const terminos = norm(q).split(' ').filter(Boolean);
    if (!terminos.length) return items.slice(0, 60);
    return items.filter(it => {
      const h = norm(buscar ? buscar(it) : getLabel(it));
      return terminos.every(t => h.includes(t));
    }).slice(0, 60);
  }, [items, q]);

  if (value) {
    return (
      <div style={{ ...inp, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{getLabel(value)}</div>
          {getSub && getSub(value) && <div style={{ fontSize: 11, color: '#aaa' }}>{getSub(value)}</div>}
        </div>
        <button type="button" onClick={() => { onChange(null); setQ(''); }}
          style={{ background: '#f0f0ec', border: 'none', borderRadius: 6, width: 26, height: 26, cursor: 'pointer', color: '#888', fontSize: 13, flexShrink: 0 }}>✕</button>
      </div>
    );
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <input value={q} autoComplete="off" placeholder={placeholder}
        onChange={e => { setQ(e.target.value); setAbierto(true); }}
        onFocus={() => setAbierto(true)} style={inp} />
      {abierto && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: 4, background: '#fff', border: '0.5px solid #ddd', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.14)', zIndex: 50, maxHeight: 260, overflowY: 'auto' }}>
          {filtrados.map(it => (
            <div key={it.id} onClick={() => { onChange(it); setAbierto(false); setQ(''); }}
              style={{ padding: '9px 12px', cursor: 'pointer', borderBottom: '0.5px solid #f3f3f0' }}
              onMouseEnter={e => { e.currentTarget.style.background = '#f5faf5'; }}
              onMouseLeave={e => { e.currentTarget.style.background = '#fff'; }}>
              <div style={{ fontSize: 14, color: '#1a1a1a' }}>{getLabel(it)}</div>
              {getSub && getSub(it) && <div style={{ fontSize: 11, color: '#aaa' }}>{getSub(it)}</div>}
            </div>
          ))}
          {filtrados.length === 0 && <div style={{ padding: '10px 12px', fontSize: 13, color: '#bbb' }}>Sin coincidencias</div>}
          {onNuevo && (
            <div onClick={() => { setAbierto(false); onNuevo(q.trim()); }}
              style={{ padding: '11px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 600, color: VERDE, background: '#f5faf5', position: 'sticky', bottom: 0, borderTop: '0.5px solid #e4e4e0' }}>
              + Nuevo{q.trim() ? ` «${q.trim()}»` : ''}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Campo de texto libre con sugerencias del catálogo de productos
function ProductoInput({ productos, value, onChange, placeholder }) {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    function fuera(e) { if (ref.current && !ref.current.contains(e.target)) setAbierto(false); }
    document.addEventListener('mousedown', fuera);
    document.addEventListener('touchstart', fuera);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('touchstart', fuera); };
  }, []);
  const sugerencias = useMemo(() => {
    const ts = norm(value).split(' ').filter(Boolean);
    if (!ts.length) return [];
    return productos.filter(p => { const h = norm(p.nombre); return ts.every(t => h.includes(t)); }).slice(0, 8);
  }, [productos, value]);
  const exacto = sugerencias.length === 1 && norm(sugerencias[0].nombre) === norm(value);
  return (
    <div ref={ref} style={{ position: 'relative', flex: '1 1 100%' }}>
      <input value={value} autoComplete="off" placeholder={placeholder}
        onChange={e => { onChange(e.target.value); setAbierto(true); }}
        onFocus={() => setAbierto(true)} style={inp} />
      {abierto && sugerencias.length > 0 && !exacto && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: 4, background: '#fff', border: '0.5px solid #ddd', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.14)', zIndex: 50, maxHeight: 260, overflowY: 'auto' }}>
          {sugerencias.map(p => (
            <div key={p.id} onClick={() => { onChange(p.nombre); setAbierto(false); }}
              style={{ padding: '9px 12px', cursor: 'pointer', fontSize: 14, borderBottom: '0.5px solid #f3f3f0' }}
              onMouseEnter={e => { e.currentTarget.style.background = '#f5faf5'; }}
              onMouseLeave={e => { e.currentTarget.style.background = '#fff'; }}>{p.nombre}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function NuevoModal({ titulo, campos, inicial, aviso, onGuardar, onCerrar }) {
  const [vals, setVals] = useState(inicial || {});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    for (const c of campos) {
      if (c.requerido && !(vals[c.key] || '').trim()) { setError(`${c.label} es obligatorio.`); return; }
    }
    setGuardando(true); setError('');
    try { await onGuardar(vals); }
    catch (e) { setError(e.message || 'No se pudo guardar.'); setGuardando(false); }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 300 }}
      onClick={e => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 380, overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,0.28)' }}>
        <div style={{ background: VERDE, padding: '14px 18px', color: '#fff', fontSize: 15, fontWeight: 600 }}>{titulo}</div>
        <div style={{ padding: '18px 18px 8px' }}>
          {campos.map((c, i) => (
            <Campo key={c.key} label={c.label} requerido={c.requerido}>
              <input autoFocus={i === campos.length - 1 || i === 0} autoComplete="off" value={vals[c.key] || ''} placeholder={c.placeholder || ''}
                list={c.list ? `lista-${c.key}` : undefined}
                onChange={e => setVals(v => ({ ...v, [c.key]: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') guardar(); }} style={inp} />
              {c.list && <datalist id={`lista-${c.key}`}>{c.list.map(x => <option key={x} value={x} />)}</datalist>}
            </Campo>
          ))}
          {aviso && <div style={{ fontSize: 12, color: '#8a6d1d', background: '#fff8e1', borderRadius: 8, padding: '8px 10px', marginBottom: 10 }}>{aviso}</div>}
          {error && <div style={{ fontSize: 12, color: '#c0392b', marginBottom: 10 }}>{error}</div>}
        </div>
        <div style={{ display: 'flex', gap: 8, padding: '0 18px 18px' }}>
          <button type="button" onClick={onCerrar} style={{ flex: 1, background: '#f0f0ec', border: '0.5px solid #ddd', borderRadius: 9, padding: '10px', fontSize: 14, fontWeight: 600, color: '#888', cursor: 'pointer' }}>Cancelar</button>
          <button type="button" onClick={guardar} disabled={guardando} style={{ flex: 1, background: VERDE, border: 'none', borderRadius: 9, padding: '10px', fontSize: 14, fontWeight: 600, color: '#fff', cursor: 'pointer', opacity: guardando ? 0.6 : 1 }}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Formulario: Subir tratamiento ────────────────────────
function NuevoTratamiento({ sb, perfil, cat, abrirNuevo, abrirEditarFinca, onGuardado, inicial, onCancelar }) {
  const editando = !!inicial;
  const buscar = (lista, id) => (id ? lista.find(x => x.id === id) || null : null);
  const [cliente, setCliente] = useState(() => buscar(cat.clientes, inicial?.cliente_id));
  const [finca, setFinca] = useState(() => buscar(cat.fincas, inicial?.finca_id));
  const [fecha, setFecha] = useState(inicial ? inicial.fecha_aplicacion : hoy());
  const [tecnico, setTecnico] = useState(() => buscar(cat.tecnicos, inicial?.tecnico_id));
  const [cultivo, setCultivo] = useState(() => buscar(cat.cultivos, inicial?.cultivo_id));
  const [variedad, setVariedad] = useState(() => buscar(cat.variedades, inicial?.variedad_id));
  const [plagasSel, setPlagasSel] = useState(() => {
    const ps = (inicial?.plagas_rel || []).map(r => buscar(cat.plagas, r.plaga_id)).filter(Boolean);
    return ps.length ? ps : [null];
  });
  const plagasElegidas = plagasSel.filter(Boolean);
  const setPlagaEn = (i, v) => setPlagasSel(ps => ps.map((x, j) => (j === i ? v : x)));
  const [objetivosSel, setObjetivosSel] = useState(() => {
    const os = (inicial?.objetivos_rel || []).map(r => buscar(cat.objetivos, r.objetivo_id)).filter(Boolean);
    return os.length ? os : [null];
  });
  const objetivosElegidos = objetivosSel.filter(Boolean);
  const setObjetivoEn = (i, v) => setObjetivosSel(os => os.map((x, j) => (j === i ? v : x)));
  const [productos, setProductos] = useState(() => {
    if (!inicial) return filasVacias();
    const ps = [...(inicial.productos || [])].sort((a, b) => a.orden - b.orden)
      .map(p => ({ producto: p.producto, dosis: fmtDosis(p.dosis), unidad: p.unidad, materia_activa: p.materia_activa || '' }));
    return ps.length ? ps : filasVacias();
  });
  const [caldo, setCaldo] = useState(inicial?.caldo_litros ? String(inicial.caldo_litros) : '');
  const [conclusiones, setConclusiones] = useState(inicial?.conclusiones || '');
  const [resultado, setResultado] = useState(inicial?.resultado || 'pendiente');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  function setProd(i, campo, valor) {
    setProductos(ps => ps.map((p, j) => {
      if (j !== i) return p;
      const n = { ...p, [campo]: valor };
      if (campo === 'producto') {
        // si el nombre coincide con un producto del catálogo, se rellena su composición
        const c = cat.productos.find(x => norm(x.nombre) === norm(valor));
        n.materia_activa = c && c.materia_activa ? c.materia_activa : (c ? '' : p.materia_activa);
      }
      return n;
    }));
  }

  // Si un producto del catálogo no tenía composición y se ha escrito una, se guarda para próximas veces
  async function completarCatalogo(filas) {
    for (const p of filas) {
      const ma = (p.materia_activa || '').trim();
      if (!ma) continue;
      const c = cat.productos.find(x => norm(x.nombre) === norm(p.producto));
      if (c && !c.materia_activa) {
        const { error } = await sb.from('catalogo_productos').update({ materia_activa: ma }).eq('id', c.id);
        if (!error) c.materia_activa = ma;
      }
    }
  }

  const conCuba = productos.some(p => (p.unidad || '').endsWith('/cuba'));

  function validar() {
    if (!cliente) return 'Selecciona un cliente.';
    if (!fecha) return 'Indica la fecha de aplicación.';
    const importado = inicial?.origen === 'importado'; // los importados pueden tener datos sin completar
    if (!tecnico && !importado) return 'Selecciona el técnico.';
    if (!cultivo && !importado) return 'Selecciona el cultivo.';
    if (plagasElegidas.length === 0 && objetivosElegidos.length === 0 && !importado) return 'Indica la plaga/enfermedad o el objetivo del tratamiento (al menos uno).';
    const rellenas = productos.filter(p => p.producto.trim() || String(p.dosis).trim());
    if (rellenas.length === 0) return 'Añade al menos un producto con su dosis.';
    for (const p of rellenas) {
      if (!p.producto.trim()) return 'Hay una dosis sin producto.';
      if (!Number.isFinite(numero(p.dosis))) return `Revisa la dosis de «${p.producto.trim()}».`;
    }
    return '';
  }

  function reiniciar() {
    setCliente(null); setFinca(null); setFecha(hoy()); setCultivo(null); setVariedad(null); setPlagasSel([null]); setObjetivosSel([null]);
    setProductos(filasVacias()); setConclusiones(''); setResultado('pendiente'); setError('');
  }

  async function guardar(conPdf = false) {
    const err = validar();
    if (err) { setError(err); if (!editando) window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setGuardando(true); setError('');

    const filas = productos.filter(p => p.producto.trim() || String(p.dosis).trim());
    const datos = {
      cliente_id: cliente.id,
      tecnico_id: tecnico ? tecnico.id : null,
      cultivo_id: cultivo ? cultivo.id : null,
      caldo_litros: conCuba && Number.isFinite(numero(caldo)) ? Math.round(numero(caldo)) : null,
      variedad_id: variedad ? variedad.id : null,
      finca_id: finca ? finca.id : null,
      fecha_aplicacion: fecha,
      conclusiones: conclusiones.trim() || null,
      resultado,
    };
    const idsPlagas = [...new Set(plagasElegidas.map(x => x.id))];
    const filasPlagas = id => idsPlagas.map(pid => ({ tratamiento_id: id, plaga_id: pid }));
    const informeDe = (id, referencia) => ({
      id,
      referencia,
      fecha_aplicacion: fecha,
      cliente: { codigo: cliente.codigo, nombre: cliente.nombre },
      finca: finca ? { nombre: finca.nombre, poblacion: finca.poblacion } : null,
      tecnico: tecnico ? tecnico.nombre : '',
      tecnico_ropo: tecnico?.ropo || '',
      cultivo: cultivo ? cultivo.nombre : '',
      caldo_litros: conCuba && Number.isFinite(numero(caldo)) ? Math.round(numero(caldo)) : null,
      variedad: variedad ? variedad.nombre : null,
      plagas: plagasElegidas.map(x => x.nombre),
      objetivos: objetivosElegidos.map(x => x.nombre),
      productos: filas.map(p => ({ producto: p.producto.trim(), dosis: numero(p.dosis), unidad: p.unidad, materia_activa: p.materia_activa.trim() || null })),
      conclusiones: conclusiones.trim(),
      resultado,
    });
    const intentaPdf = async (id, referencia) => {
      if (!conPdf) return null;
      try { await generarInformePdf(informeDe(id, referencia)); return null; }
      catch (e) { return 'Guardado, pero no se pudo generar el PDF: ' + (e.message || e); }
    };
    const idsObjetivos = [...new Set(objetivosElegidos.map(x => x.id))];
    const filasObjetivos = id => idsObjetivos.map(oid => ({ tratamiento_id: id, objetivo_id: oid }));
    const filasDb = id => filas.map((p, i) => ({ tratamiento_id: id, orden: i, producto: p.producto.trim(), dosis: numero(p.dosis), unidad: p.unidad, materia_activa: p.materia_activa.trim() || null }));

    if (editando) {
      const { error: u1 } = await sb.from('tratamientos').update(datos).eq('id', inicial.id);
      if (u1) { setError('No se pudo guardar: ' + u1.message); setGuardando(false); return; }
      // primero se insertan los nuevos productos y solo después se borran los antiguos
      const { error: u2 } = await sb.from('tratamiento_productos').insert(filasDb(inicial.id));
      if (u2) { setError('No se pudieron guardar los productos: ' + u2.message); setGuardando(false); return; }
      const actuales = inicial.plagas_rel || [];
      const quitar = actuales.filter(r => !idsPlagas.includes(r.plaga_id)).map(r => r.id);
      const anadir = idsPlagas.filter(pid => !actuales.some(r => r.plaga_id === pid));
      if (anadir.length) {
        const { error: pa } = await sb.from('tratamiento_plagas').insert(anadir.map(pid => ({ tratamiento_id: inicial.id, plaga_id: pid })));
        if (pa) { setError('No se pudieron guardar las plagas: ' + pa.message); setGuardando(false); return; }
      }
      if (quitar.length) {
        const { error: pq } = await sb.from('tratamiento_plagas').delete().in('id', quitar);
        if (pq) { setError('No se pudieron actualizar las plagas: ' + pq.message); setGuardando(false); return; }
      }
      const actualesO = inicial.objetivos_rel || [];
      const quitarO = actualesO.filter(r => !idsObjetivos.includes(r.objetivo_id)).map(r => r.id);
      const anadirO = idsObjetivos.filter(oid => !actualesO.some(r => r.objetivo_id === oid));
      if (anadirO.length) {
        const { error: oa } = await sb.from('tratamiento_objetivos').insert(anadirO.map(oid => ({ tratamiento_id: inicial.id, objetivo_id: oid })));
        if (oa) { setError('No se pudieron guardar los objetivos: ' + oa.message); setGuardando(false); return; }
      }
      if (quitarO.length) {
        const { error: oq } = await sb.from('tratamiento_objetivos').delete().in('id', quitarO);
        if (oq) { setError('No se pudieron actualizar los objetivos: ' + oq.message); setGuardando(false); return; }
      }
      const viejos = (inicial.productos || []).map(p => p.id);
      if (viejos.length) {
        const { error: u3 } = await sb.from('tratamiento_productos').delete().in('id', viejos);
        if (u3) { setError('Guardado, pero no se pudieron quitar los productos antiguos: ' + u3.message); setGuardando(false); return; }
      }
      const avisoPdf = await intentaPdf(inicial.id, inicial.anio ? `T${inicial.anio}${inicial.num_informe}` : null);
      setGuardando(false);
      await completarCatalogo(filas);
      onGuardado(avisoPdf);
      return;
    }

    const { data: t, error: e1 } = await sb.from('tratamientos').insert({
      ...datos, origen: 'app', creado_por: perfil.id,
    }).select('id, anio, num_informe').single();

    if (e1) { setError('No se pudo guardar: ' + e1.message); setGuardando(false); return; }

    const { error: e2 } = await sb.from('tratamiento_productos').insert(filasDb(t.id));
    if (e2) {
      await sb.from('tratamientos').delete().eq('id', t.id); // deshacer para no dejar un tratamiento sin productos
      setError('No se pudieron guardar los productos: ' + e2.message);
      setGuardando(false);
      return;
    }

    if (idsPlagas.length) {
      const { error: e3 } = await sb.from('tratamiento_plagas').insert(filasPlagas(t.id));
      if (e3) {
        await sb.from('tratamientos').delete().eq('id', t.id);
        setError('No se pudieron guardar las plagas: ' + e3.message);
        setGuardando(false);
        return;
      }
    }

    if (idsObjetivos.length) {
      const { error: e4 } = await sb.from('tratamiento_objetivos').insert(filasObjetivos(t.id));
      if (e4) {
        await sb.from('tratamientos').delete().eq('id', t.id);
        setError('No se pudieron guardar los objetivos: ' + e4.message);
        setGuardando(false);
        return;
      }
    }

    const avisoPdf = await intentaPdf(t.id, t.anio ? `T${t.anio}${t.num_informe}` : null);
    setGuardando(false);
    reiniciar();
    await completarCatalogo(filas);
    onGuardado(avisoPdf);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div>
      {error && (
        <div style={{ background: '#fdecea', border: '0.5px solid #f5c0bc', color: '#c0392b', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginBottom: 14 }}>{error}</div>
      )}

      <Campo label="Cliente" requerido hint="Escribe el nombre o el número de cliente">
        <CatalogSelect items={cat.clientes} value={cliente}
          onChange={c => { setCliente(c); if (finca && (!c || finca.cliente_id !== c.id)) setFinca(null); }}
          onNuevo={texto => abrirNuevo('cliente', texto, setCliente)}
          placeholder="Buscar cliente…"
          getLabel={c => c.nombre} getSub={c => (c.codigo ? `Nº ${c.codigo}` : '')}
          buscar={c => `${c.codigo || ''} ${c.nombre}`} />
      </Campo>

      <Campo label="Finca y población" hint="Opcional. Solo salen las fincas de este cliente; si es nueva, créala con «+ Nuevo».">
        {cliente ? (
          <>
            <CatalogSelect key={cliente.id} items={cat.fincas.filter(f => f.cliente_id === cliente.id)} value={finca} onChange={setFinca}
              onNuevo={texto => abrirNuevo('finca', texto, setFinca, {
                cliente_id: cliente.id, cliente_nombre: cliente.nombre,
                poblaciones: [...new Set(cat.fincas.map(f => f.poblacion).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
              })}
              placeholder="Seleccionar finca…" getLabel={f => f.nombre} getSub={f => f.poblacion} buscar={f => `${f.nombre} ${f.poblacion}`} />
            {finca && (
              <button type="button" onClick={() => abrirEditarFinca(finca, setFinca)}
                style={{ marginTop: 6, background: 'none', border: 'none', color: '#2e7d32', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                ✏️ Corregir nombre o población de esta finca
              </button>
            )}
          </>
        ) : (
          <div style={{ ...inp, background: '#f8f8f6', color: '#bbb' }}>Primero elige el cliente</div>
        )}
      </Campo>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 180px' }}>
          <Campo label="Fecha de aplicación" requerido>
            <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={inp} />
          </Campo>
        </div>
        <div style={{ flex: '1 1 180px' }}>
          <Campo label="Fecha de creación">
            <div style={{ ...inp, background: '#f8f8f6', color: '#888' }}>{fmtFecha(inicial ? inicial.creado_en : hoy())} (automática)</div>
          </Campo>
        </div>
      </div>

      <Campo label="Técnico" requerido>
        <CatalogSelect items={cat.tecnicos} value={tecnico} onChange={setTecnico}
          onNuevo={texto => abrirNuevo('tecnico', texto, setTecnico)}
          placeholder="Seleccionar técnico…" getLabel={t => t.nombre} />
      </Campo>

      <Campo label="Cultivo" requerido>
        <CatalogSelect items={cat.cultivos} value={cultivo}
          onChange={c => { setCultivo(c); if (variedad && (!c || variedad.cultivo_id !== c.id)) setVariedad(null); }}
          onNuevo={texto => abrirNuevo('cultivo', texto, setCultivo)}
          placeholder="Seleccionar cultivo…" getLabel={c => c.nombre} />
      </Campo>

      <Campo label="Variedad" hint="Opcional. Solo aparecen las variedades del cultivo elegido.">
        {cultivo ? (
          <CatalogSelect key={cultivo.id} items={cat.variedades.filter(v => v.cultivo_id === cultivo.id)} value={variedad} onChange={setVariedad}
            onNuevo={texto => abrirNuevo('variedad', texto, setVariedad, { cultivo_id: cultivo.id, cultivo_nombre: cultivo.nombre })}
            placeholder={`Variedad de ${cultivo.nombre.toLowerCase()}…`} getLabel={v => v.nombre} />
        ) : (
          <div style={{ ...inp, background: '#f8f8f6', color: '#bbb' }}>Primero elige el cultivo</div>
        )}
      </Campo>

      <div style={{ background: '#fff', border: '0.5px solid #e4e4e0', borderRadius: 12, padding: '14px 14px 2px', marginBottom: 14 }}>
        <div style={{ fontSize: 11, color: '#999', marginBottom: 10 }}>Rellena la plaga/enfermedad, el objetivo, o ambos (al menos uno).</div>
        <Campo label="Plaga / Enfermedad">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {plagasSel.map((pl, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <CatalogSelect items={cat.plagas.filter(x => !plagasSel.some((y, j) => y && y.id === x.id && j !== i))}
                    value={pl} onChange={v => setPlagaEn(i, v)}
                    onNuevo={texto => abrirNuevo('plaga', texto, v => setPlagaEn(i, v))}
                    placeholder={i === 0 ? 'Seleccionar plaga o enfermedad…' : 'Otra plaga o enfermedad…'} getLabel={x => x.nombre} />
                </div>
                {plagasSel.length > 1 && (
                  <button type="button" onClick={() => setPlagasSel(ps => ps.filter((_, j) => j !== i))}
                    style={{ background: '#fdecea', border: 'none', borderRadius: 8, width: 36, height: 42, cursor: 'pointer', color: '#c0392b', fontSize: 14, flexShrink: 0 }}>✕</button>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setPlagasSel(ps => [...ps, null])}
            style={{ marginTop: 8, background: '#e8f5e9', border: '0.5px solid #b5d9b6', color: '#2e7d32', borderRadius: 9, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            + Añadir otra plaga o enfermedad
          </button>
        </Campo>
        <Campo label="Objetivo del tratamiento">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {objetivosSel.map((ob, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <CatalogSelect items={cat.objetivos.filter(x => !objetivosSel.some((y, j) => y && y.id === x.id && j !== i))}
                    value={ob} onChange={v => setObjetivoEn(i, v)}
                    onNuevo={texto => abrirNuevo('objetivo', texto, v => setObjetivoEn(i, v))}
                    placeholder={i === 0 ? 'Ej: estimular enraizamiento…' : 'Otro objetivo…'} getLabel={x => x.nombre} />
                </div>
                {objetivosSel.length > 1 && (
                  <button type="button" onClick={() => setObjetivosSel(os => os.filter((_, j) => j !== i))}
                    style={{ background: '#fdecea', border: 'none', borderRadius: 8, width: 36, height: 42, cursor: 'pointer', color: '#c0392b', fontSize: 14, flexShrink: 0 }}>✕</button>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setObjetivosSel(os => [...os, null])}
            style={{ marginTop: 8, background: '#e8f5e9', border: '0.5px solid #b5d9b6', color: '#2e7d32', borderRadius: 9, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            + Añadir otro objetivo
          </button>
        </Campo>
      </div>

      <div style={{ fontSize: 15, fontWeight: 700, color: '#1a1a1a', margin: '22px 0 10px' }}>Tratamiento</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {productos.map((p, i) => (
          <div key={i} style={{ background: '#fff', border: '0.5px solid #e4e4e0', borderRadius: 12, padding: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <ProductoInput productos={cat.productos} value={p.producto} onChange={v => setProd(i, 'producto', v)}
              placeholder={`Producto ${i + 1} (escribe para buscar)`} />
            <input value={p.materia_activa} autoComplete="off" onChange={e => setProd(i, 'materia_activa', e.target.value)}
              placeholder="Materia activa / composición (opcional)" style={{ ...inp, flex: '1 1 100%', fontSize: 13 }} />
            <input value={p.dosis} inputMode="decimal" autoComplete="off" onChange={e => setProd(i, 'dosis', e.target.value)}
              placeholder="Dosis" style={{ ...inp, flex: '1 1 90px', width: 'auto' }} />
            <select value={p.unidad} onChange={e => setProd(i, 'unidad', e.target.value)} style={{ ...inp, flex: '1 1 130px', width: 'auto' }}>
              {UNIDADES.map(u => <option key={u} value={u}>{unidadTxt(u)}</option>)}
            </select>
            {productos.length > 1 && (
              <button type="button" onClick={() => setProductos(ps => ps.filter((_, j) => j !== i))}
                style={{ background: '#fdecea', border: 'none', borderRadius: 8, width: 36, height: 40, cursor: 'pointer', color: '#c0392b', fontSize: 14 }}>✕</button>
            )}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setProductos(ps => [...ps, { producto: '', dosis: '', unidad: UNIDADES[0], materia_activa: '' }])}
        style={{ marginTop: 10, background: '#e8f5e9', border: '0.5px solid #b5d9b6', color: '#2e7d32', borderRadius: 9, padding: '9px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
        + Añadir otro producto
      </button>
      {conCuba && (
        <div style={{ marginTop: 14 }}>
          <Campo label="Caldo por cuba (litros)" hint="Opcional. Volumen de caldo al que se refieren las dosis «por cuba».">
            <input value={caldo} inputMode="numeric" autoComplete="off" onChange={e => setCaldo(e.target.value)} placeholder="Ej: 2000" style={{ ...inp, maxWidth: 200 }} />
          </Campo>
        </div>
      )}

      <div style={{ fontSize: 15, fontWeight: 700, color: '#1a1a1a', margin: '26px 0 10px' }}>Resumen de conclusiones</div>
      <div style={{ fontSize: 11, color: '#999', marginBottom: 10 }}>Opcional. Se puede completar más adelante desde Consultar.</div>
      <Campo label="Valoración">
        <select value={resultado} onChange={e => setResultado(e.target.value)} style={inp}>
          {RESULTADOS.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
      </Campo>
      <Campo label="Observaciones">
        <textarea value={conclusiones} onChange={e => setConclusiones(e.target.value)} rows={4}
          placeholder="Resultado del tratamiento, reacciones observadas…" style={{ ...inp, resize: 'vertical' }} />
      </Campo>

      <div style={{ display: 'flex', gap: 10, marginTop: 6, marginBottom: 40, flexWrap: 'wrap' }}>
        {editando && (
          <button type="button" onClick={onCancelar}
            style={{ flex: '1 1 100px', background: '#f0f0ec', color: '#888', border: '0.5px solid #ddd', borderRadius: 11, padding: '14px', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
        )}
        <button type="button" onClick={() => guardar(false)} disabled={guardando}
          style={{ flex: '1 1 150px', background: '#fff', color: VERDE, border: `1.5px solid ${VERDE}`, borderRadius: 11, padding: '14px', fontSize: 15, fontWeight: 700, cursor: 'pointer', opacity: guardando ? 0.6 : 1 }}>
          {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Guardar'}
        </button>
        <button type="button" onClick={() => guardar(true)} disabled={guardando}
          style={{ flex: '2 1 200px', background: VERDE, color: '#fff', border: 'none', borderRadius: 11, padding: '14px', fontSize: 15, fontWeight: 700, cursor: 'pointer', opacity: guardando ? 0.6 : 1 }}>
          {guardando ? 'Guardando…' : '📄 Guardar y generar informe PDF'}
        </button>
      </div>
    </div>
  );
}

// ── Tarjeta de un tratamiento (en Consultar) ─────────────
function TarjetaTratamiento({ sb, t, perfil, cat, abrirNuevo, abrirEditarFinca, onEditado, onActualizado, onEliminado, onToast }) {
  const [editandoTodo, setEditandoTodo] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [editando, setEditando] = useState(false);
  const [concl, setConcl] = useState(t.conclusiones || '');
  const [res, setRes] = useState(t.resultado || 'pendiente');
  const [guardando, setGuardando] = useState(false);

  const r = RESULTADOS.find(x => x.id === t.resultado) || RESULTADOS[0];
  const productos = [...(t.productos || [])].sort((a, b) => a.orden - b.orden);
  const reciente = t.creado_en && (Date.now() - new Date(t.creado_en).getTime()) < 24 * 3600 * 1000;
  const puedeEliminar = !!perfil?.es_admin || (t.creado_por === perfil?.id && reciente);

  async function guardarConclusiones() {
    setGuardando(true);
    const nuevo = { conclusiones: concl.trim() || null, resultado: res };
    const { error } = await sb.from('tratamientos').update(nuevo).eq('id', t.id);
    setGuardando(false);
    if (error) { onToast('No se pudo guardar: ' + error.message); return; }
    onActualizado(t.id, nuevo);
    setEditando(false);
    onToast('✓ Conclusiones guardadas');
  }

  async function eliminar() {
    if (!confirm('¿Eliminar este tratamiento? No se puede deshacer.')) return;
    const { error } = await sb.from('tratamientos').delete().eq('id', t.id);
    if (error) { onToast('No se pudo eliminar: ' + error.message); return; }
    onEliminado(t.id);
    onToast('Tratamiento eliminado');
  }

  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: '14px 16px', boxShadow: '0 1px 6px rgba(0,0,0,0.06)', border: '0.5px solid #ecece8' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#1a1a1a' }}>{t.cliente?.nombre}</div>
          <div style={{ fontSize: 11, color: '#aaa' }}>{t.cliente?.codigo ? `Nº ${t.cliente.codigo} · ` : ''}{t.tecnico?.nombre || 'Técnico sin indicar'}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontFamily: 'DM Mono, monospace', fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>{fmtFecha(t.fecha_aplicacion)}</div>
          {t.anio && <div style={{ fontFamily: 'DM Mono, monospace', fontSize: 11, color: VERDE, fontWeight: 600 }}>T{t.anio}{t.num_informe}</div>}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
        {t.finca && <span style={{ fontSize: 11, fontWeight: 600, background: '#fff3e0', color: '#b26a00', padding: '3px 9px', borderRadius: 20 }}>📍 {t.finca.nombre}{t.finca.poblacion ? ` · ${t.finca.poblacion}` : ''}</span>}
        <span style={{ fontSize: 11, fontWeight: 600, background: '#e8f5e9', color: '#2e7d32', padding: '3px 9px', borderRadius: 20 }}>🌱 {t.cultivo?.nombre || 'Cultivo sin indicar'}{t.variedad ? ` · ${t.variedad.nombre}` : ''}</span>
        {(t.plagas_rel || []).map(r => (
          <span key={r.id} style={{ fontSize: 11, fontWeight: 600, background: '#fdecea', color: '#c0392b', padding: '3px 9px', borderRadius: 20 }}>🐛 {r.plaga?.nombre}</span>
        ))}
        {(t.plagas_rel || []).length === 0 && t.plaga_texto && (
          <span style={{ fontSize: 11, fontWeight: 600, background: '#fdecea', color: '#c0392b', padding: '3px 9px', borderRadius: 20 }}>🐛 {t.plaga_texto}</span>
        )}
        {t.origen === 'importado' && (
          <span style={{ fontSize: 11, fontWeight: 600, background: '#f0f0ec', color: '#888', padding: '3px 9px', borderRadius: 20 }}>Importado</span>
        )}
        {(t.objetivos_rel || []).map(r => (
          <span key={r.id} style={{ fontSize: 11, fontWeight: 600, background: '#eef3fb', color: '#2c5aa0', padding: '3px 9px', borderRadius: 20 }}>🎯 {r.objetivo?.nombre}</span>
        ))}
        <span style={{ fontSize: 11, fontWeight: 600, background: r.bg, color: r.color, padding: '3px 9px', borderRadius: 20 }}>{r.label}</span>
      </div>

      <div style={{ borderTop: '0.5px solid #f0f0ec', paddingTop: 8 }}>
        {productos.map((p, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, padding: '3px 0' }}>
            <span style={{ color: '#1a1a1a' }}>{p.producto}{p.materia_activa && <span style={{ display: 'block', fontSize: 11, color: '#888' }}>{p.materia_activa}</span>}</span>
            <span style={{ color: '#666', whiteSpace: 'nowrap' }}>{fmtDosis(p.dosis)} {unidadTxt(p.unidad)}</span>
          </div>
        ))}
        {t.caldo_litros && productos.some(p => (p.unidad || '').endsWith('/cuba')) && (
          <div style={{ fontSize: 11, color: '#999', marginTop: 4 }}>Dosis por cuba de {t.caldo_litros} L de caldo</div>
        )}
      </div>
      {t.notas_importacion && (
        <div style={{ fontSize: 11, color: '#aaa', marginTop: 8, lineHeight: 1.4 }}>{t.notas_importacion}</div>
      )}

      {editando ? (
        <div style={{ marginTop: 10 }}>
          <select value={res} onChange={e => setRes(e.target.value)} style={{ ...inp, marginBottom: 8 }}>
            {RESULTADOS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          <textarea value={concl} onChange={e => setConcl(e.target.value)} rows={3} placeholder="Conclusiones…" style={{ ...inp, resize: 'vertical', marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => setEditando(false)} style={{ flex: 1, background: '#f0f0ec', border: '0.5px solid #ddd', borderRadius: 9, padding: 9, fontSize: 13, fontWeight: 600, color: '#888', cursor: 'pointer' }}>Cancelar</button>
            <button type="button" onClick={guardarConclusiones} disabled={guardando} style={{ flex: 1, background: VERDE, border: 'none', borderRadius: 9, padding: 9, fontSize: 13, fontWeight: 600, color: '#fff', cursor: 'pointer', opacity: guardando ? 0.6 : 1 }}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </div>
      ) : (
        <div style={{ marginTop: 10 }}>
          {t.conclusiones && <div style={{ fontSize: 13, color: '#444', background: '#f8f8f6', borderRadius: 8, padding: '8px 10px', marginBottom: 8, whiteSpace: 'pre-wrap' }}>{t.conclusiones}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setEditando(true)} style={{ background: '#f0f0ec', border: '0.5px solid #ddd', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, color: '#555', cursor: 'pointer' }}>
              {t.conclusiones ? 'Editar conclusiones' : '+ Añadir conclusiones'}
            </button>
            <button type="button" disabled={generando} onClick={async () => {
              setGenerando(true);
              try { await generarInformePdf(aInforme(t)); }
              catch (e) { onToast('No se pudo generar el PDF: ' + (e.message || e)); }
              setGenerando(false);
            }} style={{ background: VERDE, border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, color: '#fff', cursor: 'pointer', opacity: generando ? 0.6 : 1 }}>{generando ? 'Generando…' : '📄 Informe PDF'}</button>
            <button type="button" onClick={() => setEditandoTodo(true)} style={{ background: '#e8f5e9', border: '0.5px solid #b5d9b6', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, color: '#2e7d32', cursor: 'pointer' }}>✏️ Editar tratamiento</button>
            {puedeEliminar && (
              <button type="button" onClick={eliminar} style={{ background: '#fdecea', border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, color: '#c0392b', cursor: 'pointer', marginLeft: 'auto' }}>Eliminar</button>
            )}
          </div>
        </div>
      )}
      {editandoTodo && (
        <div style={{ position: 'fixed', inset: 0, background: '#f5faf5', zIndex: 200, overflowY: 'auto' }}>
          <div style={{ maxWidth: 720, margin: '0 auto', padding: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: '#1a1a1a', marginBottom: 14 }}>✏️ Editar tratamiento</div>
            <NuevoTratamiento sb={sb} perfil={perfil} cat={cat} abrirNuevo={abrirNuevo} abrirEditarFinca={abrirEditarFinca} inicial={t}
              onCancelar={() => setEditandoTodo(false)}
              onGuardado={aviso => { setEditandoTodo(false); onEditado(); onToast(aviso || '✓ Tratamiento actualizado'); }} />
          </div>
        </div>
      )}
    </div>
  );
}

// ── Consultar con filtros ────────────────────────────────
function Consultar({ sb, perfil, cat, abrirNuevo, abrirEditarFinca, onToast }) {
  const [recarga, setRecarga] = useState(0);
  const [fCliente, setFCliente] = useState(null);
  const [fCultivo, setFCultivo] = useState(null);
  const [fPlaga, setFPlaga] = useState(null);
  const [fVariedad, setFVariedad] = useState(null);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [filas, setFilas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const reqId = useRef(0);

  useEffect(() => {
    const mi = ++reqId.current;
    setCargando(true); setError('');
    let q = sb.from('tratamientos').select(fPlaga ? SELECT_TRATAMIENTO + ', filtro_plaga:tratamiento_plagas!inner(plaga_id)' : SELECT_TRATAMIENTO)
      .order('fecha_aplicacion', { ascending: false })
      .order('creado_en', { ascending: false })
      .limit(100);
    if (fCliente) q = q.eq('cliente_id', fCliente.id);
    if (fCultivo) q = q.eq('cultivo_id', fCultivo.id);
    if (fVariedad) q = q.eq('variedad_id', fVariedad.id);
    if (fPlaga) q = q.eq('filtro_plaga.plaga_id', fPlaga.id);
    if (desde) q = q.gte('fecha_aplicacion', desde);
    if (hasta) q = q.lte('fecha_aplicacion', hasta);
    q.then(({ data, error }) => {
      if (mi !== reqId.current) return; // llegó una respuesta más antigua
      if (error) setError(error.message); else setFilas(data || []);
      setCargando(false);
    });
  }, [fCliente, fCultivo, fVariedad, fPlaga, desde, hasta, recarga]);

  const hayFiltros = fCliente || fCultivo || fVariedad || fPlaga || desde || hasta;

  return (
    <div>
      <div style={{ background: '#fff', border: '0.5px solid #e4e4e0', borderRadius: 12, padding: '14px 14px 2px', marginBottom: 16 }}>
        <Campo label="Cliente">
          <CatalogSelect items={cat.clientes} value={fCliente} onChange={setFCliente} placeholder="Todos los clientes"
            getLabel={c => c.nombre} getSub={c => (c.codigo ? `Nº ${c.codigo}` : '')} buscar={c => `${c.codigo || ''} ${c.nombre}`} />
        </Campo>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 180px' }}>
            <Campo label="Cultivo">
              <CatalogSelect items={cat.cultivos} value={fCultivo} onChange={c => { setFCultivo(c); setFVariedad(null); }} placeholder="Todos los cultivos" getLabel={c => c.nombre} />
            </Campo>
          </div>
          {fCultivo && (
            <div style={{ flex: '1 1 180px' }}>
              <Campo label="Variedad">
                <CatalogSelect key={fCultivo.id} items={cat.variedades.filter(v => v.cultivo_id === fCultivo.id)} value={fVariedad} onChange={setFVariedad} placeholder="Todas las variedades" getLabel={v => v.nombre} />
              </Campo>
            </div>
          )}
          <div style={{ flex: '1 1 180px' }}>
            <Campo label="Plaga / Enfermedad">
              <CatalogSelect items={cat.plagas} value={fPlaga} onChange={setFPlaga} placeholder="Todas" getLabel={p => p.nombre} />
            </Campo>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 150px' }}>
            <Campo label="Aplicado desde"><input type="date" value={desde} onChange={e => setDesde(e.target.value)} style={inp} /></Campo>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <Campo label="Hasta"><input type="date" value={hasta} onChange={e => setHasta(e.target.value)} style={inp} /></Campo>
          </div>
        </div>
        {hayFiltros && (
          <button type="button" onClick={() => { setFCliente(null); setFCultivo(null); setFVariedad(null); setFPlaga(null); setDesde(''); setHasta(''); }}
            style={{ background: '#f0f0ec', border: '0.5px solid #ddd', borderRadius: 8, padding: '7px 12px', fontSize: 12, fontWeight: 600, color: '#888', cursor: 'pointer', marginBottom: 14 }}>✕ Limpiar filtros</button>
        )}
      </div>

      {error && <div style={{ background: '#fdecea', color: '#c0392b', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {cargando ? (
        <div style={{ textAlign: 'center', padding: 40, color: '#bbb', fontSize: 13 }}>Cargando…</div>
      ) : (
        <>
          <div style={{ fontSize: 12, color: '#999', marginBottom: 10 }}>
            {filas.length === 0 ? 'Sin resultados' : `${filas.length} tratamiento${filas.length !== 1 ? 's' : ''}${filas.length === 100 ? ' (mostrando los 100 más recientes; afina con los filtros)' : ''}`}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 40 }}>
            {filas.map(t => (
              <TarjetaTratamiento key={t.id} sb={sb} t={t} perfil={perfil} cat={cat} abrirNuevo={abrirNuevo} abrirEditarFinca={abrirEditarFinca} onToast={onToast}
                onEditado={() => setRecarga(n => n + 1)}
                onActualizado={(id, cambios) => setFilas(fs => fs.map(f => (f.id === id ? { ...f, ...cambios } : f)))}
                onEliminado={id => setFilas(fs => fs.filter(f => f.id !== id))} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Pantalla principal de Tratamientos ───────────────────
export default function Tratamientos({ sb, perfil, onVolver }) {
  const [tab, setTab] = useState('nuevo');
  const [cat, setCat] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [nuevo, setNuevo] = useState(null); // { tipo, texto, aplicar }
  const [toast, setToast] = useState(null);

  function showToast(msg) { setToast(msg); setTimeout(() => setToast(null), 2800); }

  useEffect(() => {
    Promise.all([
      cargarTodos(sb, 'clientes', 'nombre'),
      cargarTodos(sb, 'tecnicos', 'nombre'),
      cargarTodos(sb, 'cultivos', 'nombre'),
      cargarTodos(sb, 'variedades', 'nombre'),
      cargarTodos(sb, 'fincas', 'nombre'),
      cargarTodos(sb, 'plagas', 'nombre'),
      cargarTodos(sb, 'objetivos', 'nombre'),
      cargarTodos(sb, 'catalogo_productos', 'nombre'),
    ]).then(([clientes, tecnicos, cultivos, variedades, fincas, plagas, objetivos, productos]) => {
      setCat({ clientes, tecnicos, cultivos, variedades, fincas, plagas, objetivos, productos });
    }).catch(e => setErrorCarga(e.message || 'Error cargando datos'));
  }, []);

  async function crearCatalogo(tipo, vals, extra) {
    const conf = CONF_NUEVO[tipo];
    const fila = { nombre: vals.nombre.trim() };
    if (tipo === 'variedad') fila.cultivo_id = extra.cultivo_id;
    if (tipo === 'finca') { fila.cliente_id = extra.cliente_id; fila.poblacion = vals.poblacion.trim(); }
    if (tipo === 'cliente') fila.codigo = (vals.codigo || '').trim() || null;
    const { data, error } = await sb.from(conf.tabla).insert(fila).select().single();
    if (error) {
      if (error.code === '23505') throw new Error('Ya existe uno con ese nombre o número (en variedades, para ese cultivo; en fincas, para ese cliente). Búscalo en la lista.');
      throw error;
    }
    setCat(prev => ({ ...prev, [conf.tabla]: ordenarPorNombre([...prev[conf.tabla], data]) }));
    return data;
  }

  const abrirNuevo = (tipo, texto, aplicar, extra) => setNuevo({ tipo, texto, aplicar, extra });
  const abrirEditarFinca = (finca, aplicar) => setNuevo({
    tipo: 'finca', editar: finca, aplicar,
    extra: { poblaciones: [...new Set(cat.fincas.map(f => f.poblacion).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')) },
  });

  return (
    <div style={{ minHeight: '100vh', background: '#f5faf5', fontFamily: 'DM Sans, sans-serif' }}>
      <header style={{ background: '#fff', borderBottom: '0.5px solid #e4e4e0', padding: '0 16px', height: 56, display: 'flex', alignItems: 'center', gap: 12, boxShadow: '0 1px 8px rgba(0,0,0,0.06)', position: 'sticky', top: 0, zIndex: 40 }}>
        <button type="button" onClick={onVolver}
          style={{ background: VERDE, color: '#fff', border: 'none', borderRadius: 8, width: 34, height: 34, fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>‹</button>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#1a1a1a' }}>🧪 Tratamientos</div>
          <div style={{ fontSize: 11, color: '#aaa' }}>Registro y consulta de tratamientos</div>
        </div>
      </header>

      <div style={{ maxWidth: 720, margin: '0 auto', padding: 16 }}>
        <div style={{ display: 'flex', background: '#e9ede9', borderRadius: 10, padding: 3, marginBottom: 18 }}>
          {[{ id: 'nuevo', label: '➕ Subir tratamiento' }, { id: 'consultar', label: '🔎 Consultar' }].map(t => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)}
              style={{ flex: 1, padding: '9px 6px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600,
                background: tab === t.id ? '#fff' : 'transparent', color: tab === t.id ? '#1a1a1a' : '#8a948a',
                boxShadow: tab === t.id ? '0 1px 4px rgba(0,0,0,0.1)' : 'none' }}>{t.label}</button>
          ))}
        </div>

        {errorCarga ? (
          <div style={{ background: '#fdecea', border: '0.5px solid #f5c0bc', color: '#c0392b', borderRadius: 10, padding: '14px 16px', fontSize: 13 }}>
            No se pudieron cargar los datos de tratamientos: {errorCarga}
            <div style={{ marginTop: 6, color: '#888' }}>Comprueba que se han creado las tablas en Supabase (script SQL de tratamientos).</div>
          </div>
        ) : !cat ? (
          <div style={{ textAlign: 'center', padding: 50, color: '#bbb', fontSize: 13 }}>Cargando…</div>
        ) : tab === 'nuevo' ? (
          <NuevoTratamiento sb={sb} perfil={perfil} cat={cat} abrirNuevo={abrirNuevo} abrirEditarFinca={abrirEditarFinca} onGuardado={aviso => showToast(aviso || '✓ Tratamiento guardado')} />
        ) : (
          <Consultar sb={sb} perfil={perfil} cat={cat} abrirNuevo={abrirNuevo} abrirEditarFinca={abrirEditarFinca} onToast={showToast} />
        )}
      </div>

      {nuevo && (
        <NuevoModal
          titulo={nuevo.editar ? 'Corregir finca'
            : nuevo.tipo === 'variedad' ? `Nueva variedad de ${nuevo.extra.cultivo_nombre.toLowerCase()}`
            : nuevo.tipo === 'finca' ? `Nueva finca de ${nuevo.extra.cliente_nombre}`
            : CONF_NUEVO[nuevo.tipo].titulo}
          campos={CONF_NUEVO[nuevo.tipo].campos.map(c => (nuevo.tipo === 'finca' && c.key === 'poblacion' ? { ...c, list: nuevo.extra.poblaciones } : c))}
          inicial={nuevo.editar ? { nombre: nuevo.editar.nombre, poblacion: nuevo.editar.poblacion } : { nombre: nuevo.texto }}
          aviso={nuevo.editar ? 'El cambio afecta a todos los tratamientos de esta finca, también a los anteriores.' : null}
          onCerrar={() => setNuevo(null)}
          onGuardar={async vals => {
            if (nuevo.editar) {
              const { data, error } = await sb.from('fincas')
                .update({ nombre: vals.nombre.trim(), poblacion: vals.poblacion.trim() })
                .eq('id', nuevo.editar.id).select().single();
              if (error) {
                if (error.code === '23505') throw new Error('Este cliente ya tiene otra finca con ese nombre.');
                throw error;
              }
              setCat(prev => ({ ...prev, fincas: ordenarPorNombre(prev.fincas.map(f => (f.id === data.id ? data : f))) }));
              nuevo.aplicar(data);
              setNuevo(null);
              showToast('✓ Finca actualizada');
              return;
            }
            const creado = await crearCatalogo(nuevo.tipo, vals, nuevo.extra);
            nuevo.aplicar(creado);
            setNuevo(null);
            showToast('✓ Añadido');
          }} />
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: '#1a1a1a', color: '#fff', borderRadius: 10, padding: '10px 18px', fontSize: 13, fontWeight: 500, boxShadow: '0 4px 20px rgba(0,0,0,0.3)', zIndex: 500, whiteSpace: 'nowrap' }}>{toast}</div>
      )}
    </div>
  );
}
