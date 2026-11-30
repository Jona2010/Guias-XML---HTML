const PDF_CONFIG = {
    formato: "a4",
    orientacion: "portrait",
    unidad: "mm",
    margen: 12,
    altoPie: 17,
    colores: {
        titulo: "#153B60",
        acento: "#245D94",
        texto: "#243447",
        secundario: "#64748B",
        fondo: "#F1F5F9",
        borde: "#D9E2EC",
        blanco: "#FFFFFF",
        coincidencia: "#FFF5CD"
    },
    fuente: "Inter",
    tamanos: { numero: 22, titulo: 18, seccion: 12, dato: 10, etiqueta: 8, tabla: 10, pie: 8 }
};

let cargaRecursosPDF;

function cargarRecursosPDF() {
    if (!cargaRecursosPDF) {
        const leer = async ruta => {
            const respuesta = await fetch(ruta);
            if (!respuesta.ok) throw new Error(`No se pudo cargar ${ruta}.`);
            return respuesta.blob();
        };
        const fuente = async ruta => {
            const blob = await leer(ruta);
            return new Promise((resolve, reject) => {
                const lector = new FileReader();
                lector.onload = () => resolve(lector.result.split(",")[1]);
                lector.onerror = () => reject(lector.error);
                lector.readAsDataURL(blob);
            });
        };

        async function leerLogotipo() {
            const imagen = await createImageBitmap(await leer("Logo_XML.png"));
            const proporcionLogo = imagen.height / imagen.width;
            const canvas = document.createElement("canvas");
            canvas.width = Math.min(imagen.width, 500);
            canvas.height = Math.round(canvas.width * proporcionLogo);
            try {
                canvas.getContext("2d").drawImage(imagen, 0, 0, canvas.width, canvas.height);
                const blob = await new Promise((resolve, reject) => canvas.toBlob(
                    png => png ? resolve(png) : reject(new Error("No se pudo preparar el logotipo.")), "image/png"
                ));
                return { logo: new Uint8Array(await blob.arrayBuffer()), proporcionLogo };
            } finally {
                imagen.close();
            }
        }

        cargaRecursosPDF = Promise.all([
            fuente("assets/fonts/Inter-Regular.ttf"),
            fuente("assets/fonts/Inter-Semibold.ttf"),
            leerLogotipo()
        ]).then(([regular, semibold, imagen]) => ({ regular, semibold, ...imagen })).catch(error => {
            cargaRecursosPDF = undefined;
            throw error;
        });
    }
    return cargaRecursosPDF;
}

function crearDocumentoPDFGuia(recursos) {
    const { formato, orientacion, unidad, fuente } = PDF_CONFIG;
    const pdf = new window.jspdf.jsPDF({ format: formato, orientation: orientacion, unit: unidad, compress: true, putOnlyUsedFonts: true });
    for (const [nombre, estilo, contenido] of [
        ["Inter-Regular.ttf", "normal", recursos.regular],
        ["Inter-Semibold.ttf", "bold", recursos.semibold]
    ]) {
        pdf.addFileToVFS(nombre, contenido);
        pdf.addFont(nombre, fuente, estilo);
    }
    if (typeof pdf.autoTable !== "function") throw new Error("AutoTable no está disponible.");
    return pdf;
}

function datosParaPDFGuia(guia) {
    const fecha = valor => valor ? formatearFecha(String(valor)) : "—";
    const peso = guia.traslado?.peso_total ?? guia.peso_total;
    return {
        numero: guia.numero || "Sin número",
        emision: [fecha(guia.fecha_emision), guia.hora_emision].filter(Boolean).join(" · "),
        traslado: fecha(guia.fecha_inicio_traslado),
        remitente: guia.remitente?.razon_social || guia.remitente_nombre,
        ruc: guia.remitente?.ruc || guia.remitente_ruc,
        destinatario: guia.destinatario?.nombre || guia.destinatario_nombre,
        motivo: guia.traslado?.motivo || guia.motivo,
        peso: peso == null || peso === "" || peso === "-" ? "—" : `${peso} kg`,
        partida: guia.partida?.direccion || guia.direccion_partida,
        llegada: guia.llegada?.direccion || guia.direccion_llegada,
        items: Array.isArray(guia.items) ? guia.items : []
    };
}

function crearPaginaGuiaPDF(pdf, { logo, proporcionLogo }, numero) {
    const { margen, altoPie, colores, fuente, tamanos } = PDF_CONFIG;
    const ancho = pdf.internal.pageSize.getWidth() - margen * 2;
    const derecha = margen + ancho;
    const alto = pdf.internal.pageSize.getHeight();
    const limite = alto - altoPie;
    const texto = valor => String(valor ?? "").trim() || "—";
    let y = 0;

    function estilo(tamano, negrita = false, color = colores.texto) {
        pdf.setFont(fuente, negrita ? "bold" : "normal");
        pdf.setFontSize(tamano);
        pdf.setTextColor(color);
    }

    function escribir(valor, x, vertical, tamano, negrita = false, color, opciones) {
        estilo(tamano, negrita, color);
        pdf.text(Array.isArray(valor) ? valor : texto(valor), x, vertical, opciones);
    }

    function envolver(valor, anchoTexto, tamano, negrita = false) {
        estilo(tamano, negrita);
        return pdf.splitTextToSize(texto(valor), anchoTexto);
    }

    function linea(vertical, color = colores.borde) {
        pdf.setDrawColor(color);
        pdf.setLineWidth(.2);
        pdf.line(margen, vertical, derecha, vertical);
    }

    function cabecera(continuacion = false) {
        const anchoLogo = 40;
        const altoLogo = anchoLogo * proporcionLogo;
        pdf.addImage(logo, "PNG", margen, margen, anchoLogo, altoLogo, "logo-guias", "FAST");
        escribir("Guía de remisión", margen + 45, 21, tamanos.titulo, true, colores.titulo);
        const lineasNumero = envolver(numero, 64, tamanos.numero, true);
        escribir(lineasNumero, derecha, 21, tamanos.numero, true, colores.titulo, { align: "right" });
        const finNumero = 21 + (lineasNumero.length - 1) * 9;
        const base = Math.max(margen + altoLogo + 3, finNumero + 4);
        if (continuacion) escribir("Continuación", derecha, base + 1, tamanos.etiqueta, false, colores.secundario, { align: "right" });
        linea(base + (continuacion ? 4 : 0), colores.acento);
        y = base + (continuacion ? 9 : 6);
    }

    function reservar(espacio) {
        if (y + espacio <= limite) return;
        pdf.addPage();
        cabecera(true);
    }

    function titulo(tituloSeccion, espacioSiguiente = 8) {
        reservar(8 + espacioSiguiente);
        escribir(tituloSeccion, margen, y + 4, tamanos.seccion, true, colores.titulo);
        y += 9;
    }

    function tarjetas(campos) {
        const separacion = 4;
        const anchoTarjeta = (ancho - separacion) / 2;
        const contenido = campos.map(campo => ({
            ...campo,
            lineas: envolver(campo.valor, anchoTarjeta - 8, tamanos.dato, true)
        }));
        const altura = Math.max(...contenido.map(c => 13 + c.lineas.length * 4.2 + (c.detalle ? 4 : 0)));
        if (altura > 65) {
            for (const campo of campos) {
                bloque(campo.etiqueta, campo.valor);
                if (campo.detalle) bloque("Identificación", campo.detalle);
            }
            return;
        }
        reservar(altura + 4);
        contenido.forEach((campo, i) => {
            const x = margen + i * (anchoTarjeta + separacion);
            pdf.setFillColor(colores.fondo);
            pdf.roundedRect(x, y, anchoTarjeta, altura, 2, 2, "F");
            escribir(campo.etiqueta, x + 4, y + 4.8, tamanos.etiqueta, false, colores.secundario);
            escribir(campo.lineas, x + 4, y + 10, tamanos.dato, true);
            if (campo.detalle) escribir(campo.detalle, x + 4, y + 11 + campo.lineas.length * 4.2, 8.5);
        });
        y += altura + 4;
    }

    function iconoRuta(tipo, x, vertical) {
        pdf.setDrawColor(colores.acento);
        pdf.setLineWidth(.45);
        if (tipo === "partida") {
            pdf.circle(x, vertical, 1.6);
            pdf.line(x - 1.15, vertical + 1.1, x, vertical + 3);
            pdf.line(x, vertical + 3, x + 1.15, vertical + 1.1);
        } else {
            pdf.line(x - 1.4, vertical - 2, x - 1.4, vertical + 3);
            pdf.lines([[3, 0], [-.7, 1.1], [.7, 1.1], [-3, 0]], x - 1.4, vertical - 2);
        }
    }

    function bloque(etiqueta, valor, icono) {
        const x = margen + (icono ? 7 : 0);
        const lineas = envolver(valor, derecha - x, tamanos.dato);
        let inicio = 0;
        while (inicio < lineas.length) {
            reservar(15);
            const cantidad = Math.max(1, Math.floor((limite - y - 10) / 4.4));
            const parte = lineas.slice(inicio, inicio + cantidad);
            if (icono) iconoRuta(icono, margen + 2, y + 3);
            escribir(etiqueta + (inicio ? " · continuación" : ""), x, y + 3, tamanos.etiqueta, true, colores.secundario);
            escribir(parte, x, y + 8, tamanos.dato, false, colores.texto, { lineHeightFactor: 1.18 });
            y += parte.length * 4.4 + 8;
            inicio += parte.length;
        }
    }

    function tabla(items, coincidencias) {
        titulo(`Bienes transportados (${items.length})`, 22);
        if (!items.length) {
            escribir("Sin bienes registrados.", margen, y + 3, tamanos.dato);
            return;
        }
        const columnas = [10, 22, ancho - 65, 18, 15];
        pdf.autoTable({
            startY: y,
            margin: { top: 38, bottom: altoPie, left: margen, right: margen },
            head: [["N.º", "Código", "Descripción", "Cant.", "Und."]],
            body: items.map((item, i) => [
                texto(item.linea ?? i + 1), texto(item.codigo_bien), texto(item.descripcion),
                texto(item.cantidad), texto(item.unidad)
            ]),
            theme: "plain",
            showHead: "everyPage",
            rowPageBreak: "avoid",
            styles: { font: fuente, fontSize: tamanos.tabla, textColor: colores.texto,
                cellPadding: 2, valign: "middle", overflow: "linebreak", lineWidth: 0 },
            headStyles: { fontStyle: "bold", fontSize: 9, textColor: colores.blanco, fillColor: false },
            alternateRowStyles: { fillColor: colores.fondo },
            columnStyles: Object.fromEntries(columnas.map((cellWidth, i) =>
                [i, { cellWidth, halign: i === 2 ? "left" : "center" }])),
            willDrawPage: ({ pageNumber }) => {
                if (pageNumber > 1) cabecera(true);
            },
            didParseCell: ({ section, row, column, cell }) => {
                if (section === "head") cell.styles.halign = column.index === 2 ? "left" : "center";
                if (section !== "body") return;
                const item = items[row.index];
                if (item && coincidencias.has(String(item.id ?? item.linea))) cell.styles.fillColor = colores.coincidencia;
                if (column.index === 3) cell.styles.fontStyle = "bold";
            },
            willDrawCell: pintarBandaTablaPDF(pdf, ancho)
        });
    }

    function pie(primeraPagina) {
        const ultima = pdf.getNumberOfPages();
        const paginas = ultima - primeraPagina + 1;
        for (let i = primeraPagina; i <= ultima; i++) {
            pdf.setPage(i);
            linea(alto - 13);
            escribir("Control logístico · Uso interno", margen, alto - 8, tamanos.pie, false, colores.secundario);
            escribir(`Página ${i - primeraPagina + 1} de ${paginas}`, derecha, alto - 8, tamanos.pie, false, colores.secundario, { align: "right" });
        }
    }

    return { cabecera, tarjetas, titulo, bloque, tabla, pie };
}

function pintarBandaTablaPDF(pdf, ancho) {
    return ({ section, column, cell }) => {
        const color = section === "head" ? PDF_CONFIG.colores.titulo : cell.styles.fillColor;
        cell.styles.fillColor = false;
        // Each row is one vector band, without joins between adjacent cells.
        if (column.index === 0 && color !== false && color != null) {
            pdf.setFillColor(color);
            pdf.rect(PDF_CONFIG.margen, cell.y, ancho, cell.height, "F");
        }
    };
}

function renderizarResumenLotePDF(pdf, recursos, guias, filtros) {
    const { margen, altoPie, colores, fuente, tamanos } = PDF_CONFIG;
    const ancho = pdf.internal.pageSize.getWidth() - margen * 2;
    const derecha = margen + ancho;
    const fecha = valor => valor ? formatearFecha(valor) : "—";
    const comunes = {
        margin: { left: margen, right: margen, top: 18, bottom: altoPie },
        theme: "plain",
        rowPageBreak: "avoid",
        styles: { font: fuente, fontSize: 9, textColor: colores.texto, cellPadding: 2.5, overflow: "linebreak" },
        alternateRowStyles: { fillColor: colores.fondo }
    };
    const escribir = (valor, x, y, tamano, negrita = false, color = colores.texto) => {
        pdf.setFont(fuente, negrita ? "bold" : "normal");
        pdf.setFontSize(tamano);
        pdf.setTextColor(color);
        pdf.text(valor, x, y);
    };

    const anchoLogo = 36;
    pdf.addImage(recursos.logo, "PNG", derecha - anchoLogo, margen, anchoLogo,
        anchoLogo * recursos.proporcionLogo, "logo-guias", "FAST");
    escribir("Resultado de búsqueda de guías", margen, 20, tamanos.titulo, true, colores.titulo);
    pdf.setDrawColor(colores.borde);
    pdf.line(margen, 28, derecha, 28);

    const criterios = [
        ["Producto", filtros.producto], ["Partida", filtros.partida], ["Llegada", filtros.llegada],
        ["Desde", filtros.desde && fecha(filtros.desde)], ["Hasta", filtros.hasta && fecha(filtros.hasta)]
    ].filter(([, valor]) => valor);
    escribir("Criterios de búsqueda", margen, 37, tamanos.seccion, true, colores.titulo);
    pdf.autoTable({
        ...comunes,
        startY: 41,
        body: criterios.length ? criterios : [["Filtros", "—"]],
        columnStyles: { 0: { cellWidth: 27, fontStyle: "bold" } }
    });

    let y = pdf.lastAutoTable.finalY + 10;
    if (y + 32 > pdf.internal.pageSize.getHeight() - altoPie) {
        pdf.addPage();
        y = 20;
    }
    const total = guias.reduce((suma, guia) => suma + Number(guia.cantidad_coincidencias || 0), 0);
    escribir(`${guias.length} guías seleccionadas · ${total} coincidencias`, margen, y, tamanos.seccion, true, colores.titulo);
    if (filtros.producto) {
        escribir("Las filas amarillas identifican las coincidencias con el producto buscado.", margen, y + 6, 9, false, colores.secundario);
        y += 6;
    }
    pdf.autoTable({
        ...comunes,
        startY: y + 5,
        head: [["N.º", "Guía", "Traslado", "Producto coincidente", "Coinc."]],
        body: guias.map((guia, i) => [
            String(i + 1), guia.numero || "—", fecha(obtenerFechaOperativa(guia)),
            guia.items_coincidentes?.[0]?.descripcion || "—", String(guia.cantidad_coincidencias || 0)
        ]),
        headStyles: { fontStyle: "bold", textColor: colores.blanco, fillColor: false },
        columnStyles: {
            0: { cellWidth: 10, halign: "center" },
            1: { cellWidth: 34 },
            2: { cellWidth: 27 },
            4: { cellWidth: 17, halign: "center" }
        },
        didParseCell: ({ section, column, cell }) => {
            if (section === "head" && [0, 4].includes(column.index)) cell.styles.halign = "center";
        },
        willDrawCell: pintarBandaTablaPDF(pdf, ancho)
    });
}

function generarPDFGuia(guia, recursos, pdf = crearDocumentoPDFGuia(recursos), coincidencias = new Set()) {
    const g = datosParaPDFGuia(guia);
    const primeraPagina = pdf.getNumberOfPages();
    const pagina = crearPaginaGuiaPDF(pdf, recursos, g.numero);
    pagina.cabecera();
    pagina.tarjetas([{ etiqueta: "Emisión", valor: g.emision }, { etiqueta: "Inicio de traslado", valor: g.traslado }]);
    pagina.titulo("Información general", 22);
    pagina.tarjetas([
        { etiqueta: "Remitente", valor: g.remitente, detalle: g.ruc ? `RUC ${g.ruc}` : "" },
        { etiqueta: "Destinatario", valor: g.destinatario }
    ]);
    pagina.tarjetas([{ etiqueta: "Motivo de traslado", valor: g.motivo }, { etiqueta: "Peso bruto", valor: g.peso }]);
    pagina.titulo("Ruta de traslado", 15);
    pagina.bloque("Punto de partida", g.partida, "partida");
    pagina.bloque("Punto de llegada", g.llegada, "llegada");
    pagina.tabla(g.items, coincidencias);
    pagina.pie(primeraPagina);
    return pdf;
}

async function exportarPDF() {
    const guia = ultimaGuiaCargada;
    if (!guia) {
        mostrarAlerta("Primero selecciona o carga una guía", "error");
        return;
    }
    const boton = document.querySelector('[data-guia-accion="exportarPDF"]');
    if (boton?.disabled) return;
    if (boton) boton.disabled = true;
    try {
        const pdf = generarPDFGuia(guia, await cargarRecursosPDF());
        const nombre = String(guia.numero || "sin_numero").replace(/[<>:"/\|?*]/g, "_");
        pdf.save("guia_" + nombre + ".pdf");
        animarIcono(boton, "download");
        mostrarAlerta("PDF exportado correctamente", "success");
    } catch (error) {
        console.error("Error PDF:", error);
        mostrarAlerta("No se pudo generar el PDF. Inténtalo de nuevo.", "error");
    } finally {
        if (boton) boton.disabled = false;
    }
}
