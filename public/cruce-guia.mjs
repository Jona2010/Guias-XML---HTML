// Coordenadas relativas al ancho de la representación impresa de SUNAT.
const normal = s => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "")
    .toUpperCase().replace(/\s+/g, " ").trim();
const unir = fragmentos => fragmentos.map(f => f.texto).join(" ").replace(/\s+/g, " ").trim();
const numeroGuia = s => normal(s).replace(/\s/g, "").replace(/-0+(?=\d)/, "-");
const decimal = s => String(s ?? "").replace(",", ".").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
const fecha = s => s?.split("-").reverse().join("/") || "";

function cabecera(textos) {
    const buscar = re => textos.find(f => re.test(normal(f.texto)));
    const valor = (re, hasta = 1) => {
        const etiqueta = buscar(re);
        if (!etiqueta) return "";
        const resto = etiqueta.texto.split(/:\s*/).slice(1).join(":");
        return [resto, unir(textos.filter(f => f.x > etiqueta.x && f.x < hasta &&
            Math.abs(f.y - etiqueta.y) < .004))].filter(Boolean).join(" ");
    };
    const salida = buscar(/^PUNTO DE PARTIDA/);
    const llegada = buscar(/^PUNTO DE LLEGADA/);
    const direccion = (inicio, fin) => inicio ? unir(textos.filter(f =>
        f.x > inicio.x + .06 && f.y >= inicio.y - .004 && f.y < fin - .004)) : "";
    const emision = valor(/^FECHA Y HORA DE EMISION/).match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{1,2}):(\d\d)(?::\d\d)?\s*(AM|PM)?/i);
    const hora = emision && (emision[4] ? +emision[2] % 12 + (normal(emision[4]) === "PM" ? 12 : 0) : +emision[2]);
    const cliente = valor(/^DATOS DEL DESTINATARIO/);
    const ruc = buscar(/^RUC\b/);
    const titulo = buscar(/^GU[IÍ]A DE REMISION/);
    const serie = textos.filter(f => f.y < .16).map(f => f.texto.match(/\b([a-z0-9]{4}\s*-\s*\d+)\b/i)).find(Boolean);
    if (!titulo || !serie) throw new Error("No se reconoció la cabecera de una guía de SUNAT.");
    return {
        numero: serie[1], fecha: emision?.[1], hora: emision ? String(hora).padStart(2,"0") + ":" + emision[3] : "",
        remitente: unir(textos.filter(f => f.x < .62 && f.y < titulo.y && f.x > .09)),
        ruc: ruc?.texto.match(/\d{11}/)?.[0],
        cliente: cliente.split(/\s*-\s*REGISTRO /i)[0], rucCliente: cliente.match(/\b\d{11}\b/)?.[0],
        inicio: valor(/^FECHA DE INICIO DE TRASLADO/, .47),
        motivo: [valor(/^MOTIVO DE TRASLADO/, .47), valor(/^DESCRIPCION DE MOTIVO/, .47)].filter(Boolean).join(" - "),
        partida: direccion(salida, llegada?.y ?? salida?.y + .07),
        llegada: direccion(llegada, buscar(/^DATOS DEL DESTINATARIO/)?.y ?? llegada?.y + .07)
    };
}

function filas({ textos, numero }) {
    const encabezado = textos.find(f => normal(f.texto).includes("DESCRIPCION DETALLADA"));
    const pie = textos.find(f => /^UNIDAD DE MEDIDA DEL PESO/.test(normal(f.texto)));
    if (!encabezado) {
        if (pie && numero > 1 && !textos.some(f => f.y < pie.y && /\bNIU\b/.test(f.texto))) return [];
        throw new Error("No se pudo identificar la tabla de bienes en la página " + numero + ". Revisa el formato del PDF.");
    }
    const tabla = textos.filter(f => f.y > encabezado.y + .012 && f.y < (pie?.y ?? 1.35));
    const indices = tabla.filter(f => f.x < .065 && /^\d+$/.test(f.texto));
    if (!indices.length || tabla.filter(f => f.x > .88 && /^\d/.test(f.texto)).length !== indices.length)
        throw new Error("No se pudieron separar con seguridad las filas y cantidades de la página " + numero + ".");
    return indices.map((inicio, i) => {
        const fila = tabla.filter(f => f.y >= inicio.y - .004 && f.y < (indices[i+1]?.y ?? Infinity) - .004);
        const columna = (min, max) => unir(fila.filter(f => f.x >= min && f.x < max));
        const descripcion = columna(.44, .81);
        const unidad = columna(.81, .88);
        const cantidad = columna(.88, 1);
        if (!descripcion || !/^\d+(?:[.,]\d+)?$/.test(cantidad))
            throw new Error("Revisa la fila " + inicio.texto + " de la página " + numero + ". No se pudo interpretar.");
        return { linea: inicio.texto, pagina: numero, descripcion, cantidad,
            unidad: unidad.match(/\(([^)]+)\)/)?.[1] || unidad, codigo_bien: columna(.125,.21) };
    });
}

const palabras = s => [...new Set(normal(s).match(/[A-Z0-9]+/g) || [])]
    .filter(t => t.length > 2 && !/^(MARCA|MODELO|METROS|CON|PARA|SERIE|NUMERO|DEL|LAS|LOS)$/.test(t));

export function relacionar(items, bienes) {
    const destinos = bienes.map(pdf => ({ pdf, xml: [], tokens: new Set(palabras(pdf.descripcion)) }));
    const pendientes = [];
    for (const item of items) {
        const clave = normal(item.descripcion);
        const tokens = palabras(clave);
        const candidatos = destinos.map(d => {
            const exacto = clave === normal(d.pdf.descripcion);
            const comunes = tokens.filter(t => d.tokens.has(t));
            const cobertura = comunes.length / Math.max(1, tokens.length);
            const codigo = item.codigo_bien && normal(item.codigo_bien) === normal(d.pdf.codigo_bien);
            const probable = cobertura >= .5 && comunes.some(t => /^[A-Z]{4}/.test(t));
            const cantidadIgual = decimal(item.cantidad) === decimal(d.pdf.cantidad) && normal(item.unidad) === normal(d.pdf.unidad);
            return { d, puntos: exacto ? 4 + Number(cantidadIgual) : codigo ? 3 : probable ? cobertura : 0, exacto };
        }).filter(c => c.puntos).sort((a,b) => b.puntos - a.puntos);
        const mejor = candidatos[0];
        if (!mejor || (!mejor.exacto && mejor.puntos === candidatos[1]?.puntos)) {
            pendientes.push({ xml:[item], estado: mejor ? "Revisión manual" : "Sin correspondencia en PDF" });
            continue;
        }
        const libre = candidatos.find(c => c.exacto && !c.d.xml.length);
        if (mejor.exacto && !libre) {
            pendientes.push({xml:[item], estado:"Revisar duplicado XML"});
            continue;
        }
        (libre || mejor).d.xml.push(item);
    }
    for (const d of destinos) {
        const { xml, pdf } = d;
        const item = xml[0];
        d.notas = [];
        if (!item) d.estado = "Sin correspondencia en XML";
        else if (xml.length > 1) {
            d.estado = "Posible agrupación";
            d.notas.push("La cantidad del conjunto no confirma las cantidades individuales.");
        } else {
            const cambios = [];
            if (normal(item.descripcion) !== normal(pdf.descripcion)) cambios.push("descripción");
            if (decimal(item.cantidad) !== decimal(pdf.cantidad)) cambios.push("cantidad");
            if (normal(item.unidad) !== normal(pdf.unidad) || !pdf.unidad) cambios.push("unidad");
            if (normal(item.codigo_bien) !== normal(pdf.codigo_bien)) cambios.push("código");
            d.estado = cambios.length ? "Revisar " + cambios.join(", ") : "Coincidente";
        }
        for (const origen of xml) {
            const texto = normal(origen.descripcion);
            const serie = texto.match(/(?:N\/S|SERIE|S\/N)\s*[:#-]?\s*([A-Z0-9-]+)/)?.[1];
            if (serie && !d.tokens.has(serie)) {
                const otro = destinos.find(f => f.tokens.has(serie));
                d.notas.push("Serie " + serie + (otro ? " en la fila PDF " + otro.pdf.linea + ". Verifica a qué bien pertenece." : " no localizada en esta fila."));
            }
            for (const m of texto.matchAll(/\b\d+(?:[.,]\d+)?\s*(?:METROS?|MM|CM|KG|M)\b/g)) {
                if (!normal(pdf.descripcion).replace(/\s/g,"").includes(m[0].replace(/\s/g,"")))
                    d.notas.push("Línea XML " + origen.linea + " · Verifica la medida " + m[0] + ".");
            }
        }
    }
    return [...destinos, ...pendientes];
}

export function comparar(g, paginas) {
    if (paginas.some(p => !p.textos.length)) throw new Error("El PDF contiene páginas sin texto seleccionable. Usa el PDF digital de SUNAT.");
    const ordenar = (a,b) => a.y - b.y || a.x - b.x;
    paginas.forEach(p => p.textos.sort(ordenar));
    const pdf = cabecera(paginas[0].textos);
    if (!g.items.length) throw new Error("El XML no contiene líneas de bienes.");
    const bienes = paginas.flatMap(filas);
    if (!bienes.length) throw new Error("No se reconocieron bienes en el PDF.");
    if (bienes.some((bien,i) => Number(bien.linea) !== i + 1))
        throw new Error("La numeración de bienes del PDF tiene saltos o duplicados. Revisa la tabla.");
    const textos = paginas.flatMap(p => p.textos);
    const dato = re => {
        const etiqueta = textos.find(f => re.test(normal(f.texto)));
        if (!etiqueta) return "";
        const pagina = paginas.find(p => p.textos.includes(etiqueta));
        return etiqueta.texto.split(":")[1]?.trim() || unir(pagina.textos.filter(f => f.x > etiqueta.x && Math.abs(f.y-etiqueta.y)<.004));
    };
    const peso = (n,u) => n && u ? decimal(n) + " " + u : "";
    const campos = [
        ["Guía",g.numero,pdf.numero,numeroGuia],
        ["RUC remitente",g.remitente.ruc,pdf.ruc],
        ["Remitente",g.remitente.razon_social,pdf.remitente],
        ["Destinatario",g.destinatario.nombre,pdf.cliente],
        ["RUC destinatario",g.destinatario.ruc,pdf.rucCliente],
        ["Emisión",fecha(g.fecha_emision),pdf.fecha],
        ["Hora (hh:mm)",g.hora_emision?.slice(0,5),pdf.hora],
        ["Inicio de traslado",fecha(g.fecha_inicio_traslado),pdf.inicio],
        ["Motivo",g.traslado.motivo,pdf.motivo],
        ["Partida",g.partida.direccion,pdf.partida],
        ["Llegada",g.llegada.direccion,pdf.llegada],
        ["Placa",g.placa,dato(/^PLACA DE VEHICULO/)],
        ["Peso",peso(g.traslado.peso_total,g.traslado.unidad_peso),peso(dato(/^PESO BRUTO TOTAL/),dato(/^UNIDAD DE MEDIDA DEL PESO/))]
    ].map(([campo,xml,pdf,clave=normal]) => ({campo,xml,pdf,estado: !xml || !pdf ? "Sin verificar" :
        clave(xml) === clave(pdf) ? "Coincidente" : "Diferente"}));
    return { campos, mismaGuia: campos.slice(0,2).every(c => c.estado === "Coincidente"),
        totalXML:g.items.length, totalPDF:bienes.length, grupos:relacionar(g.items,bienes) };
}

export function mostrar(destino, informe) {
    const { grupos, campos, totalXML, totalPDF } = informe;
    function agregar(padre, tipo, texto, clase) {
        const nodo = document.createElement(tipo);
        if (texto) nodo.textContent = texto;
        if (clase) nodo.className = clase;
        padre.append(nodo);
        return nodo;
    }
    const panel = agregar(destino, "section", "", "informe-cruce");
    if (!informe.mismaGuia) {
        agregar(panel,"p","Atención · El número o el RUC del remitente difiere o falta. Verifica los documentos antes de interpretar los bienes.","alerta-cruce");
    }
    const filtro = agregar(panel, "label");
    const control = agregar(filtro, "input");
    control.type = "checkbox";
    filtro.append(" Solo diferencias y pendientes");
    control.onchange = () => panel.classList.toggle("filtrado", control.checked);
    const iguales = campos.filter(c => c.estado === "Coincidente").length;
    const detalles = agregar(panel,"details");
    detalles.open = iguales !== campos.length;
    agregar(detalles,"summary","Datos generales · " + iguales + " de " + campos.length + " coinciden");
    function fila(padre, titulo, estado) {
        const bloque = agregar(padre,"article","",estado === "Coincidente" ? "igual" : "revisar");
        const linea = agregar(bloque,"div","","cruce-titulo");
        agregar(linea,"strong",titulo);
        agregar(linea,"span",estado);
        return bloque;
    }
    function columna(bloque, formato, valor) {
        const col = agregar(bloque,"div");
        agregar(col,"small",formato);
        agregar(col,"div",valor || "Sin dato");
    }
    for (const c of campos) {
        const bloque = fila(detalles,c.campo,c.estado);
        columna(bloque,"XML",c.xml);
        columna(bloque,"PDF",c.pdf);
    }
    agregar(panel,"h3","Bienes · " + totalXML + " filas XML y " + totalPDF + " filas PDF");
    agregar(panel,"p","Las relaciones por descripción son sugerencias. Comprueba las series, medidas y cantidades antes de aceptar una equivalencia.");
    const texto = i => i.descripcion + " · " + i.cantidad + " " + i.unidad + (i.codigo_bien ? " · Código " + i.codigo_bien : "");
    for (const grupo of grupos) {
        const { pdf, xml, estado } = grupo;
        const bloque = fila(panel,pdf ? "PDF · pág. " + pdf.pagina + " · fila " + pdf.linea : "XML · línea " + xml[0].linea,estado);
        const izquierda = agregar(bloque,"div");
        for (const item of xml) columna(izquierda,"XML · línea " + item.linea,texto(item));
        if (!xml.length) izquierda.textContent = "Sin relación segura";
        columna(bloque,"PDF",pdf ? texto(pdf) : "Sin relación segura");
        for (const nota of grupo.notas || []) agregar(bloque,"p",nota);
    }
    if (!grupos.length) agregar(panel,"p","No se pudieron verificar los bienes.");
    else if (grupos.every(g => g.estado === "Coincidente")) agregar(panel,"p","Todos los bienes comparados coinciden.");
}
