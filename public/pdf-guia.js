const PDF_CONFIG = {
    formato: "a4",
    orientacion: "portrait",
    unidad: "mm",
    margen: 12,
    altoPie: 17,
    colores: {
        titulo: "#173B60",
        acento: "#245D94",
        texto: "#243447",
        secundario: "#506782",
        fondo: "#EEF4FA",
        borde: "#C7D8E9",
        blanco: "#FFFFFF",
        coincidencia: "#FFF5CD"
    },
    fuente: "Inter",
    tamanos: { titulo: 18, seccion: 12, dato: 10, tabla: 10, pie: 8 }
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
        rucDestino: guia.destinatario?.ruc || guia.destinatario_ruc,
        destinatario: guia.destinatario?.nombre || guia.destinatario_nombre,
        motivo: guia.traslado?.motivo || guia.motivo,
        peso: peso == null || peso === "" || peso === "-" ? "—" : `${peso} kg`,
        partida: guia.partida?.direccion || guia.direccion_partida,
        llegada: guia.llegada?.direccion || guia.direccion_llegada,
        items: Array.isArray(guia.items) ? guia.items : []
    };
}

// Sumar cantidades decimales por unidad sin redondeos de coma flotante.
function resumenCantidadesPDF(items) {
    const totales = new Map();
    for (const item of items) {
        const unidad = String(item.unidad ?? "").trim().toUpperCase();
        const partes = /^(\d+)(?:[.,](\d+))?$/.exec(String(item.cantidad ?? "").trim());
        if (!partes || !unidad || unidad === "-") return "Datos incompletos";
        const decimales = partes[2] || "";
        const actual = totales.get(unidad) || { suma: 0n, escala: 0 };
        const escala = Math.max(actual.escala, decimales.length);
        const suma = actual.suma * 10n ** BigInt(escala - actual.escala)
            + BigInt(partes[1] + decimales) * 10n ** BigInt(escala - decimales.length);
        totales.set(unidad, { suma, escala });
    }
    return Array.from(totales, ([unidad, { suma, escala }]) => {
        const valor = String(suma).padStart(escala + 1, "0");
        const entero = valor.slice(0, valor.length - escala);
        const fraccion = valor.slice(valor.length - escala).replace(/0+$/, "");
        return entero + (fraccion ? "." + fraccion : "") + " " + unidad;
    }).join("    /    ");
}

function crearPaginaGuiaPDF(pdf, { logo, proporcionLogo }, guia) {
    const { numero } = guia;
    const { margen, altoPie, colores, fuente, tamanos } = PDF_CONFIG;
    const ancho = pdf.internal.pageSize.getWidth() - margen * 2;
    const derecha = margen + ancho;
    const alto = pdf.internal.pageSize.getHeight();
    const limite = alto - altoPie;
    const texto = valor => String(valor ?? "").trim() || "—";
    const breve = guia.items.length <= 3;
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
        const anchoLogo = continuacion ? 34 : 46;
        pdf.addImage(logo, "PNG", margen, 9, anchoLogo, anchoLogo * proporcionLogo, "logo-guias", "FAST");
        const fin = { align: "right" };
        if (continuacion) {
            escribir(numero, derecha, 15, 15, true, colores.titulo, fin);
            escribir("Guía de remisión · Continuación", derecha, 21, 9, false, colores.secundario, fin);
            linea(25);
            y = 30;
            return;
        }
        const empresa = envolver(guia.remitente, ancho - 55, 13, true);
        const base = 18 + (empresa.length - 1) * 5.5;
        escribir(empresa, derecha, 18, 13, true, colores.titulo, fin);
        escribir("RUC " + texto(guia.ruc), derecha, base + 5.5, 9, false, colores.secundario, fin);
        y = base + 13;
        const serie = envolver(numero, 85, 24, true);
        const altura = 24 + (serie.length - 1) * 10;
        pdf.setFillColor(colores.titulo);
        pdf.roundedRect(margen, y, ancho, altura, 3, 3, "F");
        escribir("Guía de remisión", margen + 6, y + altura / 2 + 2.7, 21, true, colores.blanco);
        escribir(serie, derecha - 6, y + 15, 24, true, colores.blanco, fin);
        y += altura + (breve ? 9 : 7);
        const n = guia.items.length;
        campos([
            ["Emisión", guia.emision, 61], ["Inicio de traslado", guia.traslado, 55],
            ["Peso bruto", guia.peso, 43], ["Bienes", n === 1 ? "1 línea" : n + " líneas", ancho - 159]
        ], 10);
    }

    function reservar(espacio) {
        if (y + espacio <= limite) return;
        pdf.addPage();
        cabecera(true);
    }

    function titulo(indice, nombre, espacioSiguiente = 15) {
        reservar(15 + espacioSiguiente);
        escribir(indice, margen, y + 6, 11, true, colores.acento);
        escribir(nombre, margen + 9, y + 6, 14, true, colores.titulo);
        linea(y + 9.5);
        y += breve ? 17 : 13;
    }

    function campos(datos, tamano = 10.5) {
        const columnas = datos.map(([etiqueta, valor, anchoCampo, ruc]) => ({
            etiqueta, anchoCampo, ruc, lineas: envolver(valor, anchoCampo - 3, tamano, true)
        }));
        const altura = (breve ? 11 : 9.5) + Math.max(...columnas.map(c => c.lineas.length + (c.ruc ? 1 : 0))) * 4.5;
        reservar(altura);
        let x = margen;
        for (const campo of columnas) {
            escribir(campo.etiqueta.toUpperCase(), x, y + 3, 8.5, true, colores.secundario);
            escribir(campo.lineas, x, y + 9.5, tamano, true, colores.titulo);
            if (campo.ruc) {
                escribir("RUC " + campo.ruc, x, y + 9.5 + campo.lineas.length * 4.5, 9, false, colores.acento);
            }
            x += campo.anchoCampo;
        }
        y += altura + (breve ? 2 : 0);
    }

    function traslado() {
        titulo("01", "Datos del traslado", 32);
        campos([["Remitente", guia.remitente, 79, guia.ruc], ["Destinatario", guia.destinatario, ancho - 79, guia.rucDestino]]);
        campos([["Motivo de traslado", guia.motivo, ancho]]);
        if (breve) y += 4;
        titulo("02", "Ruta de traslado", 26);
        for (const [nombre, direccion] of [["Punto de partida", guia.partida], ["Punto de llegada", guia.llegada]]) {
            const lineas = envolver(direccion, ancho - 10, 9.5);
            let inicio = 0;
            while (inicio < lineas.length) {
                reservar(16);
                const cantidad = Math.floor((limite - y - 10) / 4.2);
                const parte = lineas.slice(inicio, inicio + cantidad);
                const punto = y + 3;
                pdf.setFillColor(colores.acento);
                pdf.circle(margen + 3, punto, 1.7, "F");
                escribir(nombre + (inicio ? " · continuación" : ""), margen + 10, punto + 1, 11, true, colores.acento);
                escribir(parte, margen + 10, punto + 7, 9.5, false, colores.texto, { lineHeightFactor: 1.2 });
                inicio += parte.length;
                y += (breve ? 16 : 12) + parte.length * 4.2;
                if (nombre === "Punto de partida" && y + 16 <= limite) {
                    pdf.setDrawColor(colores.acento);
                    pdf.setLineDashPattern([1, 1], 0);
                    pdf.line(margen + 3, punto + 2, margen + 3, y + 1);
                    pdf.setLineDashPattern([], 0);
                }
            }
        }
    }

    function resumen(lineas) {
        while (lineas.length) {
            reservar(16);
            const parte = lineas.splice(0, Math.floor((limite - y - 9) / 5));
            const altura = 9 + parte.length * 5;
            pdf.setFillColor(colores.fondo);
            pdf.roundedRect(margen, y, ancho, altura, 2, 2, "F");
            escribir("Resumen de cantidades", margen + 5, y + 8.5, 10, true, colores.titulo);
            escribir(parte, derecha - 5, y + 8.5, 11, true, colores.acento, { align: "right" });
            y += altura + 3;
        }
    }

    function tabla(items, coincidencias) {
        titulo("03", "Bienes transportados", 44);
        if (!items.length) {
            escribir("Sin bienes registrados.", margen, y + 3, tamanos.dato);
            return;
        }
        const totales = envolver(resumenCantidadesPDF(items), ancho - 65, 11, true);
        const columnas = [12, 23, ancho - 73, 19, 19];
        pdf.autoTable({
            startY: y,
            margin: { top: 30, bottom: altoPie + (breve ? 19 : 16) + Math.min(4, totales.length) * 5, left: margen, right: margen },
            head: [["N.º", "Código", "Descripción", "Cant.", "Und."]],
            body: items.map((item, i) => [
                texto(item.linea ?? i + 1), texto(item.codigo_bien), texto(item.descripcion),
                texto(item.cantidad), texto(item.unidad)
            ]),
            theme: "plain",
            showHead: "everyPage",
            rowPageBreak: "avoid",
            styles: { font: fuente, fontSize: tamanos.tabla, textColor: colores.texto,
                cellPadding: { vertical: breve ? 4.5 : 1.5, horizontal: 1.6 }, valign: "middle", overflow: "linebreak", lineWidth: 0 },
            headStyles: { fontStyle: "bold", fontSize: 9, cellPadding: 2, textColor: colores.blanco, fillColor: false },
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
        y = pdf.lastAutoTable.finalY + (breve ? 8 : 5);
        resumen(totales);
    }

    function pie(primeraPagina) {
        const ultima = pdf.getNumberOfPages();
        const paginas = ultima - primeraPagina + 1;
        for (let i = primeraPagina; i <= ultima; i++) {
            pdf.setPage(i);
            linea(alto - 13);
            escribir("Control logístico · Uso interno", margen, alto - 8, tamanos.pie, false, colores.secundario);
            escribir(`${numero}    ·    Página ${i - primeraPagina + 1} de ${paginas}`, derecha, alto - 8, tamanos.pie, false, colores.secundario, { align: "right" });
        }
    }

    return { cabecera, traslado, tabla, pie };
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
    const pagina = crearPaginaGuiaPDF(pdf, recursos, g);
    pagina.cabecera();
    pagina.traslado();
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
        pdf.save("GUIA_" + nombre + ".pdf");
        animarIcono(boton, "download");
        mostrarAlerta("PDF exportado correctamente", "success");
    } catch (error) {
        console.error("Error PDF:", error);
        mostrarAlerta("No se pudo generar el PDF. Inténtalo de nuevo.", "error");
    } finally {
        if (boton) boton.disabled = false;
    }
}
