// Informe de tratamiento en PDF (A4). Se genera en el navegador, sin servidor.
// Recibe un objeto normalizado:
// { id, fecha_aplicacion:'YYYY-MM-DD', cliente:{codigo,nombre}, finca:{nombre,poblacion}|null,
//   tecnico, cultivo, variedad|null, plagas:[txt], objetivos:[txt],
//   productos:[{producto,dosis,unidad,materia_activa}], conclusiones, resultado }

const C = {
  verde: [58, 158, 63],
  verdeOscuro: [31, 92, 36],
  tinta: [26, 26, 26],
  gris: [107, 114, 107],
  grisClaro: [217, 221, 217],
  cebra: [244, 247, 244],
  fondoSuave: [247, 250, 247],
};

const M = 18;          // margen lateral
const W = 210;         // ancho A4
const H = 297;         // alto A4
const CW = W - 2 * M;  // ancho útil
const PIE_Y = 285;     // línea del pie
const LIMITE = 276;    // no escribir por debajo de aquí

const RESULTADOS = {
  satisfactorio: 'Satisfactorio',
  reaccion: 'Reacción observada',
};

function fmtFecha(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
function fmtDosis(n) {
  return String(Number(n)).replace('.', ',');
}
const UNIDADES_TXT = {
  'Kg-Lt/1000': 'Kg-Lt / 1000', 'Kg-Lt/Ha': 'Kg-Lt / Hectárea',
  'L/cuba': 'L por cuba', 'kg/cuba': 'kg por cuba', 'g/cuba': 'g por cuba', 'cc/cuba': 'cc por cuba',
};
function unidadLegible(u) {
  return UNIDADES_TXT[u] || u;
}
function slug(s) {
  return (s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
}
// Nº de informe: T + año + correlativo del año (ej. T20261). Lo asigna la base de datos.
export function referencia(inf) {
  if (inf.referencia) return inf.referencia;
  return 'T-' + String(inf.id || '').replace(/-/g, '').slice(0, 8).toUpperCase();
}

// Busca el logo en la carpeta public (acepta los nombres habituales)
const RUTAS_LOGO = ['/logo-agriauto.jpg', '/agriauto_logotipo.jpg', '/logo-agriauto.png'];
async function cargarLogo() {
  for (const ruta of RUTAS_LOGO) {
    try {
      const resp = await fetch(ruta, { cache: 'no-cache' });
      if (!resp.ok) continue;
      const blob = await resp.blob();
      if (!blob.type.startsWith('image/')) continue; // p. ej. la web devolviendo una página en vez de la imagen
      return await new Promise((ok, ko) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = ko;
        r.readAsDataURL(blob);
      });
    } catch { /* prueba la siguiente */ }
  }
  return null;
}

export async function construirPdf(inf, logo) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const ref = referencia(inf);
  const hoy = new Date();
  const emitido = `${String(hoy.getDate()).padStart(2, '0')}/${String(hoy.getMonth() + 1).padStart(2, '0')}/${hoy.getFullYear()}`;

  const color = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const relleno = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const trazo = (c) => doc.setDrawColor(c[0], c[1], c[2]);

  // ── Cabecera ──
  function cabecera() {
    let conLogo = false;
    if (logo) {
      try {
        const pr = doc.getImageProperties(logo);
        const alto = 16;
        doc.addImage(logo, /^data:image\/png/.test(logo) ? 'PNG' : 'JPEG', M, 9.5, alto * (pr.width / pr.height), alto);
        conLogo = true;
      } catch { /* sin logo */ }
    }
    if (!conLogo) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(16); color(C.verdeOscuro);
      doc.text('AGRIAUTO', M, 20.5);
    }

    doc.setFont('helvetica', 'bold'); doc.setFontSize(7); color(C.gris);
    doc.text('INFORME Nº', W - M, 14.5, { align: 'right' });
    doc.setFontSize(11); color(C.tinta);
    doc.text(ref, W - M, 20, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); color(C.gris);
    doc.text(`Emitido el ${emitido}`, W - M, 24.5, { align: 'right' });

    relleno(C.verde); doc.rect(M, 29, CW, 0.9, 'F');
  }
  cabecera();

  // ── Título ──
  let y = 39;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22); color(C.tinta);
  doc.text('Informe de tratamiento', M, y);
  const sub = [inf.cultivo, inf.finca?.nombre].filter(Boolean).join('  ·  ');
  if (sub) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); color(C.gris);
    doc.text(sub, M, y + 7);
  }
  y += 16;

  // ── Utilidades de dibujo ──
  function ajustar(txt, ancho, tam, estilo = 'normal', min = 7.5) {
    doc.setFont('helvetica', estilo);
    let t = tam;
    doc.setFontSize(t);
    while (t > min && doc.getTextWidth(txt) > ancho) { t -= 0.5; doc.setFontSize(t); }
    if (doc.getTextWidth(txt) > ancho) {
      let corto = txt;
      while (corto.length > 1 && doc.getTextWidth(corto + '…') > ancho) corto = corto.slice(0, -1);
      return corto + '…';
    }
    return txt;
  }

  function seccion(titulo) {
    if (y > LIMITE - 25) nuevaPagina();
    relleno(C.verde); doc.rect(M, y - 3.6, 1.4, 5, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); color(C.verdeOscuro);
    doc.text(titulo.toUpperCase(), M + 4, y);
    y += 6;
  }

  function nuevaPagina() {
    doc.addPage();
    cabecera();
    y = 42;
  }

  // ── Datos de la aplicación ──
  seccion('Datos de la aplicación');
  const celdas = [
    ['Cliente', inf.cliente?.nombre || '—', 'Fecha de aplicación', fmtFecha(inf.fecha_aplicacion) || '—'],
    ['Finca', inf.finca?.nombre || '—', 'Población / paraje', inf.finca?.poblacion || '—'],
    ['Cultivo', inf.cultivo || '—', 'Variedad', inf.variedad || '—'],
    ['Técnico responsable', inf.tecnico || '—', 'Nº de cliente', inf.cliente?.codigo || '—'],
  ];
  const filaH = 13.5;
  const gridH = filaH * celdas.length;
  relleno(C.fondoSuave); trazo(C.grisClaro); doc.setLineWidth(0.25);
  doc.roundedRect(M, y, CW, gridH, 1.5, 1.5, 'FD');
  doc.line(M + CW / 2, y + 2, M + CW / 2, y + gridH - 2);
  celdas.forEach((f, i) => {
    const yy = y + i * filaH;
    if (i > 0) doc.line(M + 3, yy, M + CW - 3, yy);
    [[f[0], f[1], M + 5], [f[2], f[3], M + CW / 2 + 5]].forEach(([lab, val, x]) => {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(6.8); color(C.gris);
      doc.text(lab.toUpperCase(), x, yy + 5.2);
      color(C.tinta);
      const t = ajustar(val, CW / 2 - 10, 10.5, 'bold');
      doc.text(t, x, yy + 10.6);
    });
  });
  y += gridH + 8;

  // ── Motivo del tratamiento ──
  function pildoras(items, fondo, texto) {
    let x = M;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
    items.forEach((it) => {
      const w = doc.getTextWidth(it) + 7;
      if (x + w > M + CW) { x = M; y += 8; }
      relleno(fondo); doc.roundedRect(x, y - 4.4, w, 6.4, 3.2, 3.2, 'F');
      color(texto); doc.text(it, x + 3.5, y);
      x += w + 2.5;
    });
    y += 8;
  }

  const hayPlagas = inf.plagas && inf.plagas.length > 0;
  const hayObjetivos = inf.objetivos && inf.objetivos.length > 0;
  if (hayPlagas || hayObjetivos) {
    seccion('Motivo del tratamiento');
    if (hayPlagas) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7); color(C.gris);
      doc.text('PLAGAS Y ENFERMEDADES', M, y); y += 5.5;
      pildoras(inf.plagas, [251, 238, 236], [138, 44, 32]);
    }
    if (hayObjetivos) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7); color(C.gris);
      doc.text('OBJETIVO', M, y); y += 5.5;
      pildoras(inf.objetivos, [232, 239, 248], [36, 74, 128]);
    }
    y += 2;
  }

  // ── Tabla de productos ──
  seccion('Programa de aplicación');
  const cols = { n: M, prod: M + 10, ma: M + 68, dosis: M + 146, uni: M + 150 };
  const wProd = 55, wMa = 62;

  function cabeceraTabla() {
    relleno(C.verde); doc.roundedRect(M, y, CW, 8, 1.2, 1.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(255, 255, 255);
    doc.text('Nº', cols.n + 4, y + 5.3);
    doc.text('PRODUCTO', cols.prod, y + 5.3);
    doc.text('MATERIA ACTIVA', cols.ma, y + 5.3);
    doc.text('DOSIS', cols.dosis, y + 5.3, { align: 'right' });
    doc.text('UNIDAD', cols.uni, y + 5.3);
    y += 8;
  }
  const porCuba = inf.productos.some(p => (p.unidad || '').endsWith('/cuba'));
  if (porCuba && inf.caldo_litros) {
    // misma línea que el título de la sección, alineado a la derecha
    doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); color(C.gris);
    doc.text(`Dosis por cuba de ${inf.caldo_litros} L de caldo`, M + CW, y - 6, { align: 'right' });
  }
  cabeceraTabla();

  inf.productos.forEach((p, i) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    const lineas = doc.splitTextToSize(p.producto, wProd).slice(0, 3);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    const lma = p.materia_activa ? doc.splitTextToSize(p.materia_activa, wMa).slice(0, 4) : [];
    const rowH = Math.max(9, 4 + lineas.length * 4.6, 4.4 + lma.length * 3.4);
    if (y + rowH > LIMITE) { nuevaPagina(); cabeceraTabla(); }
    if (i % 2 === 0) { relleno(C.cebra); doc.rect(M, y, CW, rowH, 'F'); }
    const base = y + rowH / 2 + 1.3 - ((lineas.length - 1) * 4.6) / 2;
    color(C.gris); doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(String(i + 1), cols.n + 4, y + rowH / 2 + 1.3);
    color(C.tinta); doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    lineas.forEach((l, k) => doc.text(l, cols.prod, base + k * 4.6));
    color(C.gris); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
    const baseMa = y + rowH / 2 + 1 - ((lma.length - 1) * 3.4) / 2;
    lma.forEach((l, k) => doc.text(l, cols.ma, baseMa + k * 3.4));
    color(C.tinta); doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(fmtDosis(p.dosis), cols.dosis, y + rowH / 2 + 1.5, { align: 'right' });
    color(C.gris); doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(unidadLegible(p.unidad), cols.uni, y + rowH / 2 + 1.3);
    y += rowH;
  });
  trazo(C.grisClaro); doc.setLineWidth(0.25); doc.line(M, y, M + CW, y);
  y += 7;

  // ── Conclusiones ──
  const etiqueta = RESULTADOS[inf.resultado];
  const concl = (inf.conclusiones || '').trim();
  if (etiqueta || concl) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    const lineas = concl ? doc.splitTextToSize(concl, CW - 12) : [];
    const altoTexto = lineas.length * 4.8;
    const alto = 8 + (etiqueta ? 8 : 0) + altoTexto + 3;
    if (y + 6 + alto > LIMITE) nuevaPagina();
    seccion('Conclusiones');
    relleno(C.fondoSuave); doc.rect(M, y, CW, alto, 'F');
    relleno(C.verde); doc.rect(M, y, 1.4, alto, 'F');
    let yy = y + 7;
    if (etiqueta) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7); color(C.gris);
      doc.text('VALORACIÓN', M + 6, yy);
      doc.setFontSize(10); color(C.verdeOscuro);
      doc.text(etiqueta, M + 6, yy + 5);
      yy += 10;
    }
    if (lineas.length) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10); color(C.tinta);
      doc.text(lineas, M + 6, yy);
    }
    y += alto + 6;
  }

  // ── Firmas ──
  let fy = Math.min(y + 8, 262);
  if (fy > 267) { nuevaPagina(); fy = 60; }
  trazo(C.gris); doc.setLineWidth(0.3);
  doc.line(M, fy, M + 74, fy);
  doc.line(M + CW - 74, fy, M + CW, fy);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(7); color(C.gris);
  doc.text('TÉCNICO RESPONSABLE', M, fy + 4.5);
  doc.text('RECIBÍ · CONFORME DEL CLIENTE', M + CW - 74, fy + 4.5);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); color(C.tinta);
  doc.text(inf.tecnico || '', M, fy + 9.2);
  if (inf.tecnico_ropo) {
    doc.setFontSize(8); color(C.gris);
    doc.text(`Nº ROPO asesor: ${inf.tecnico_ropo}`, M, fy + 13.2);
  }

  // ── Pie en todas las páginas ──
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    trazo(C.grisClaro); doc.setLineWidth(0.25); doc.line(M, PIE_Y, M + CW, PIE_Y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); color(C.gris);
    doc.text(`AGRIAUTO  ·  Informe de tratamiento ${ref}`, M, PIE_Y + 5);
    doc.text(`Página ${p} de ${n}`, W - M, PIE_Y + 5, { align: 'right' });
  }

  doc.setProperties({
    title: `Informe de tratamiento ${ref}`,
    subject: 'Informe de tratamiento',
    author: 'AGRIAUTO',
    creator: 'AGRIAUTO',
    keywords: `AGRIAUTO-TRATAMIENTO:${inf.id || ''}`,
  });
  return doc;
}

export function nombreArchivo(inf) {
  return `${referencia(inf)}_${slug(inf.cliente?.nombre)}_${slug(inf.cultivo)}_${(inf.fecha_aplicacion || '').slice(0, 10)}.pdf`;
}

export async function generarInformePdf(inf) {
  const logo = await cargarLogo();
  const doc = await construirPdf(inf, logo);
  doc.save(nombreArchivo(inf));
}
