const movimientosDeBotones = new WeakMap();
const preferenciaMovimiento = matchMedia("(prefers-reduced-motion: reduce)");

function marcarPulsacion(control) {
    // Cancel the previous effect when the same control is pressed again.
    movimientosDeBotones.get(control)?.cancel();
    const pulso = "0 0 0 3px rgb(36 93 148 / 26%)";
    const pasos = preferenciaMovimiento.matches
        ? [{ boxShadow: "none" }, { boxShadow: pulso, offset: .32 }, { boxShadow: "none" }]
        : [{ scale: 1 }, { scale: .96, boxShadow: pulso, offset: .25 }, { scale: 1 }];
    const animacion = control.animate(pasos, { duration: 290, easing: "ease-out" });
    movimientosDeBotones.set(control, animacion);
}

function animarIconoLocal(icono, nombre) {
    const movimientos = {
        refresh: ["rotate(0deg)", "rotate(360deg)"],
        "search-to-x": ["scale(1)", "scale(.72) rotate(-20deg)", "scale(1)"],
        download: ["translateY(0)", "translateY(3px)", "translateY(0)"]
    };
    const posiciones = movimientos[nombre];
    if (!posiciones) return;
    movimientosDeBotones.get(icono)?.cancel();
    const animacion = icono.animate(posiciones.map(transform => ({ transform })), {
        duration: nombre === "refresh" ? 530 : 380,
        easing: nombre === "refresh" ? "ease-in-out" : "ease-out"
    });
    movimientosDeBotones.set(icono, animacion);
}

document.addEventListener("click", event => {
    const control = event.target.closest("main button:not(.indicador-cabecera), .herramientas-xml label[for=xmlfile]");
    if (control && !control.matches(":disabled")) marcarPulsacion(control);
}, { capture: true });

document.addEventListener("toggle", event => {
    const dialogo = event.target;
    if (!(dialogo instanceof HTMLDialogElement) || event.newState !== "open") return;
    movimientosDeBotones.get(dialogo)?.cancel();
    const pasos = preferenciaMovimiento.matches
        ? [{ opacity: .82 }, { opacity: 1 }]
        : [{ opacity: .72, scale: .98 }, { opacity: 1, scale: 1 }];
    movimientosDeBotones.set(dialogo, dialogo.animate(pasos, { duration: 170, easing: "ease-out" }));
}, { capture: true });

let reproductorIconos;
const iconosEnMovimiento = new WeakSet();

async function animarIcono(elemento, nombre) {
    if (!elemento || iconosEnMovimiento.has(elemento)) return;
    const icono = elemento.querySelector(".ui-icon");
    if (!icono) return;
    if (preferenciaMovimiento.matches) {
        animarIconoLocal(icono, nombre);
        return;
    }
    iconosEnMovimiento.add(elemento);
    let iniciado = false;
    try {
        reproductorIconos ??= new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "assets/vendor/lottie_light.min.js";
            script.onload = () => resolve(window.lottie);
            script.onerror = reject;
            document.head.append(script);
        }).catch(error => {
            reproductorIconos = undefined;
            throw error;
        });
        const lottie = await reproductorIconos;
        if (!elemento.isConnected) return;
        const capa = document.createElement("span");
        capa.className = "ui-icon-lottie";
        capa.setAttribute("aria-hidden", "true");
        icono.after(capa);
        const animacion = lottie.loadAnimation({
            container: capa,
            renderer: "svg",
            loop: false,
            autoplay: false,
            path: `assets/animations/${nombre}.json`
        });
        await new Promise(resolve => {
            const limite = setTimeout(resolve, 5000);
            const terminar = () => { clearTimeout(limite); resolve(); };
            animacion.addEventListener("DOMLoaded", () => {
                iniciado = true;
                icono.classList.add("ui-icon-inactivo");
                animacion.setSpeed(nombre === "download" ? 2.5 : 1.6);
                animacion.play();
            });
            ["complete", "data_failed", "error"].forEach(evento => animacion.addEventListener(evento, terminar));
        });
        animacion.destroy();
        capa.remove();
        icono.classList.remove("ui-icon-inactivo");
    } catch (error) {
        elemento.querySelector(".ui-icon-lottie")?.remove();
        icono.classList.remove("ui-icon-inactivo");
        console.debug("No se pudo reproducir el icono:", error);
    } finally {
        if (!iniciado && icono.isConnected) animarIconoLocal(icono, nombre);
        iconosEnMovimiento.delete(elemento);
    }
}

let guiasPaginaHistorial = [];
let numeroPaginaDelResumen = 1;

let ultimaGuiaEmitida = null;
let ordenEstadoConexion = 0;

function actualizarResumenHistorial(guias, total, paginaActual, datos) {
    guiasPaginaHistorial = guias;
    numeroPaginaDelResumen = paginaActual + 1;
    const incluyeUltimaEmision = Object.hasOwn(datos, "ultimaGuia");
    if (incluyeUltimaEmision) ultimaGuiaEmitida = datos.ultimaGuia;
    else if (paginaActual === 0) ultimaGuiaEmitida = guias[0] || null;

    const ultima = document.getElementById("cabecera-ultima");
    ultima.title = incluyeUltimaEmision ? "Abrir la última guía emitida" : "Abrir la primera guía del historial";
    document.getElementById("cabecera-etiqueta-ultima").textContent = incluyeUltimaEmision ? "Última guía" : "Primera del historial";
    document.getElementById("cabecera-etiqueta-emision").textContent = incluyeUltimaEmision ? "Última emisión" : "Su fecha de emisión";
    document.getElementById("resumen-total").textContent = new Intl.NumberFormat("es-PE").format(total);
    document.getElementById("resumen-ultima").textContent = ultimaGuiaEmitida?.numero || "—";
    ultima.disabled = !ultimaGuiaEmitida;
    const emision = formatearFecha(ultimaGuiaEmitida?.fecha_emision);
    document.getElementById("cabecera-emision").textContent = emision || "—";
    document.getElementById("emision-movil").textContent = emision;
    const etiquetaVersion = document.getElementById("cabecera-version");
    etiquetaVersion.hidden = !datos.version;
    etiquetaVersion.textContent = datos.version ? `v${datos.version}` : "";
    const exportar = document.getElementById("resumen-exportar");
    if (exportar) exportar.disabled = !guias.length;
}

function actualizarConexionBD(orden, respuesta) {
    if (orden < ordenEstadoConexion || respuesta.error === "__ABORTED__") return;
    let estado;
    if (respuesta.ok && respuesta.data?.ok === true) estado = ["conectada", "Conectada"];
    else if (respuesta.status === 0) estado = ["sin-conexion", "Sin conexión"];
    else if (respuesta.status >= 500 || respuesta.status < 300 || respuesta.status === 404 && !respuesta.data) {
        estado = ["error", "No disponible"];
    }
    if (!estado) return;

    ordenEstadoConexion = orden;
    const indicador = document.getElementById("cabecera-conexion");
    indicador.dataset.estado = estado[0];
    if (indicador.textContent !== estado[1]) indicador.textContent = estado[1];
}

async function obtenerGuiaParaComparar(id) {
    const { data, error } = await fetchJSON(`${API_URL}/guias/${encodeURIComponent(id)}`);
    if (error || !data?.data) throw new Error(error || "No se pudo abrir una de las guías.");
    return data.data;
}

function compararBienes(base, destino) {
    const normalizar = valor => String(valor ?? "").trim().toUpperCase();
    const codigo = item => normalizar(item.codigo_bien).replace(/^[-—]+$/, "");
    const descripcion = item => normalizar(item.descripcion);
    const firma = item => JSON.stringify([
        codigo(item), descripcion(item), item.cantidad == null || item.cantidad === "" ? "" : Number(item.cantidad),
        normalizar(item.unidad)
    ]);
    const pendientesBase = [];
    const pendientesDestino = [...destino];
    for (const item of base) {
        const indice = pendientesDestino.findIndex(candidato => firma(candidato) === firma(item));
        if (indice < 0) pendientesBase.push(item);
        else pendientesDestino.splice(indice, 1);
    }

    const modificados = [];
    const eliminados = [];
    for (const anterior of pendientesBase) {
        const mismoCodigo = nuevo => codigo(anterior) && codigo(anterior) === codigo(nuevo);
        const mismaDescripcion = nuevo =>
            (!codigo(anterior) || !codigo(nuevo)) && descripcion(anterior) && descripcion(anterior) === descripcion(nuevo);
        let indice = pendientesDestino.findIndex(mismoCodigo);
        if (indice < 0) indice = pendientesDestino.findIndex(mismaDescripcion);
        if (indice < 0) eliminados.push(anterior);
        else modificados.push([anterior, pendientesDestino.splice(indice, 1)[0]]);
    }
    return { agregados: pendientesDestino, eliminados, modificados };
}

function renderizarComparacion(contenedor, cambios, original, nueva) {
    const filas = [
        ...cambios.modificados.map(([antes, despues]) => ["modificado", "Modificado", antes, despues]),
        ...cambios.agregados.map(item => ["agregado", "Agregado", null, item]),
        ...cambios.eliminados.map(item => ["eliminado", "Eliminado", item, null])
    ];
    const describir = item => item
        ? [item.codigo_bien, item.descripcion, [item.cantidad, item.unidad].filter(v => v != null && v !== "").join(" ")].filter(Boolean).join(" · ")
        : "—";
    contenedor.innerHTML = `
        <div class="comparar-resumen">
            <span>${iconoGuia("agregado")} ${cambios.agregados.length} ${cambios.agregados.length === 1 ? "agregado" : "agregados"}</span>
            <span>${iconoGuia("eliminado")} ${cambios.eliminados.length} ${cambios.eliminados.length === 1 ? "eliminado" : "eliminados"}</span>
            <span>${iconoGuia("modificado")} ${cambios.modificados.length} ${cambios.modificados.length === 1 ? "modificado" : "modificados"}</span>
        </div>
        ${filas.length ? `<div class="comparar-tabla-scroll"><table class="comparar-tabla">
            <thead><tr>
                <th scope="col">Cambio</th>
                <th scope="col">Antes · ${escapeHtml(original.numero)}</th>
                <th scope="col">Después · ${escapeHtml(nueva.numero)}</th>
            </tr></thead>
            <tbody>${filas.map(([icono, etiqueta, antes, despues]) => `<tr>
                <th scope="row"><span class="comparar-cambio ${icono}">${iconoGuia(icono)} ${etiqueta}</span></th>
                <td data-columna="Antes · ${escapeHtml(original.numero)}">${escapeHtml(describir(antes))}</td>
                <td data-columna="Después · ${escapeHtml(nueva.numero)}">${escapeHtml(describir(despues))}</td>
            </tr>`).join("")}</tbody>
        </table></div>` : "<p>Las dos guías tienen los mismos bienes, cantidades y unidades.</p>"}
    `;
}

function exportarPaginaHistorial() {
    const pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(17);
    pdf.setTextColor(21, 59, 96);
    pdf.text("Historial de guías", 14, 22);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(`Página ${numeroPaginaDelResumen} · ${guiasPaginaHistorial.length} registros`, 14, 30);
    let y = 47;
    for (const guia of guiasPaginaHistorial) {
        const cliente = pdf.splitTextToSize(guia.destinatario_nombre || "—", 106);
        const alto = Math.max(12, cliente.length * 5 + 5);
        if (y + alto > 278) {
            pdf.addPage();
            y = 22;
        }
        pdf.text(String(guia.numero || "—"), 14, y);
        pdf.text(cliente, 53, y);
        pdf.text(formatearFecha(obtenerFechaOperativa(guia)) || "—", 169, y);
        pdf.setDrawColor(217, 226, 237);
        pdf.line(14, y + alto - 5, 196, y + alto - 5);
        y += alto;
    }
    pdf.save(`historial_guias_pagina_${numeroPaginaDelResumen}.pdf`);
    animarIcono(document.getElementById("resumen-exportar"), "download");
}

const formatoMovil = matchMedia("(max-width: 760px), (max-width: 950px) and (max-height: 520px)");
let posicionHistorialMovil = 0;

function mostrarDetalleMovil() {
    if (!formatoMovil.matches) return;
    const principal = document.querySelector("main");
    if (principal.dataset.vistaMovil !== "guia") posicionHistorialMovil = window.scrollY;
    principal.dataset.vistaMovil = "guia";
    requestAnimationFrame(() => {
        document.getElementById("panel-guia").focus({ preventScroll: true });
        window.scrollTo(0, 0);
    });
}

function enfocarPaginaHistorialMovil() {
    if (!formatoMovil.matches || document.querySelector("main").dataset.vistaMovil === "guia") return;
    const historial = document.getElementById("panel-historial");
    historial.focus({ preventScroll: true });
    historial.scrollIntoView({ block: "start" });
}

function volverAlHistorialMovil() {
    const principal = document.querySelector("main");
    delete principal.dataset.vistaMovil;
    requestAnimationFrame(() => {
        const historial = document.getElementById("panel-historial");
        const fila = historial.querySelector(".fila-activa");
        (fila && fila.getClientRects().length ? fila : historial).focus({ preventScroll: true });
        window.scrollTo(0, posicionHistorialMovil);
    });
}

document.addEventListener("DOMContentLoaded", () => {
    const plantilla = document.getElementById("tutorial-importacion");
    document.querySelectorAll("[data-tutorial]").forEach(contenedor => {
        contenedor.append(plantilla.content.cloneNode(true));
    });
    const ayuda = document.getElementById("ayuda-importacion");
    document.querySelectorAll("[data-abrir-tutorial]").forEach(boton => {
        boton.addEventListener("click", () => {
            ayuda.querySelector(".tutorial-xml").classList.remove("pausado");
            ayuda.querySelector("[data-pausar-tutorial]").textContent = "Pausar animación";
            ayuda.showModal();
        });
    });
    document.getElementById("cerrar-ayuda-importacion").addEventListener("click", () => ayuda.close());
    document.getElementById("volver-historial").addEventListener("click", volverAlHistorialMovil);
    document.getElementById("abrir-importacion-movil").addEventListener("click", evento => {
        const boton = evento.currentTarget;
        const abierta = boton.closest(".sistema-identidad").classList.toggle("importacion-movil-abierta");
        boton.setAttribute("aria-expanded", String(abierta));
    });
    document.querySelectorAll("[data-pausar-tutorial]").forEach(boton => {
        boton.addEventListener("click", () => {
            const pausado = boton.closest(".tutorial-xml").classList.toggle("pausado");
            boton.textContent = pausado ? "Reanudar animación" : "Pausar animación";
        });
    });

    const dialogo = document.getElementById("comparar-guias");
    const formulario = document.getElementById("comparar-form");
    const estado = document.getElementById("comparar-estado");
    const resultado = document.getElementById("comparar-resultado");
    const ejecutar = formulario.querySelector("[type=submit]");
    let solicitud = 0;
    const campos = [...formulario.querySelectorAll("[data-comparar-campo]")].map(seccion => {
        const buscar = seccion.querySelector('input[type="search"]');
        const lista = seccion.querySelector("select");
        const coincidencias = seccion.querySelector(".comparar-coincidencias");
        const elegida = seccion.querySelector(".comparar-elegida");
        const botonBuscar = seccion.querySelector("[data-buscar-guia]");
        let registros = [];
        let versionBusqueda = 0;

        function actualizarElegida() {
            const guia = registros.find(g => String(g.id) === lista.value);
            const fecha = guia && formatearFecha(obtenerFechaOperativa(guia));
            elegida.textContent = guia ? [guia.destinatario_nombre, fecha].filter(Boolean).join(" · ") : "";
            ejecutar.disabled = !formulario.elements.base.value || !formulario.elements.destino.value;
            resultado.replaceChildren();
            estado.textContent = "";
            solicitud++;
        }

        function cargar(guias, seleccionado = "", contexto = "Guías de la página actual") {
            registros = guias;
            lista.replaceChildren(new Option("Elige una guía", ""), ...guias.map(guia =>
                new Option(`${guia.numero} · ${guia.destinatario_nombre || "Sin cliente"}`, String(guia.id))
            ));
            lista.value = seleccionado;
            if (lista.selectedIndex < 0) lista.selectedIndex = 0;
            coincidencias.textContent = contexto;
            actualizarElegida();
        }

        async function buscarGuias() {
            const version = ++versionBusqueda;
            const termino = buscar.value.trim();
            if (!termino) {
                cargar(guiasPaginaHistorial);
                return;
            }
            coincidencias.textContent = "Buscando guías…";
            const { data, error } = await fetchJSON(`${API_URL}/buscar?q=${encodeURIComponent(termino)}`);
            if (version !== versionBusqueda || !dialogo.open) return;
            if (error) {
                coincidencias.textContent = error;
                return;
            }
            const guias = data?.data || [];
            cargar(guias, guias.length === 1 ? String(guias[0].id) : "",
                guias.length === 1 ? "1 guía encontrada" :
                guias.length ? `${guias.length} guías encontradas` : "No se encontraron guías.");
        }

        lista.addEventListener("change", actualizarElegida);
        botonBuscar.addEventListener("click", buscarGuias);
        buscar.addEventListener("keydown", evento => {
            if (evento.key !== "Enter") return;
            evento.preventDefault();
            buscarGuias();
        });

        return {
            reiniciar(seleccionada) {
                versionBusqueda++;
                buscar.value = "";
                const guias = seleccionada && !guiasPaginaHistorial.some(g => g.id === seleccionada.id)
                    ? [seleccionada, ...guiasPaginaHistorial]
                    : guiasPaginaHistorial;
                cargar(guias, seleccionada ? String(seleccionada.id) : "");
            }
        };
    });

    document.querySelectorAll("[data-abrir-comparacion]").forEach(boton => {
        boton.addEventListener("click", () => {
            const actual = ultimaGuiaCargada;
            const seleccionada = actual?.id ? {
                id: actual.id,
                numero: actual.numero,
                destinatario_nombre: actual.destinatario?.nombre,
                fecha_emision: actual.fecha_emision,
                fecha_inicio_traslado: actual.fecha_inicio_traslado
            } : guiasPaginaHistorial.find(g => g.numero === actual?.numero);
            campos[0].reiniciar(seleccionada);
            campos[1].reiniciar();
            dialogo.showModal();
            formulario.elements[seleccionada ? "destino" : "base"].focus();
        });
    });
    document.getElementById("cerrar-comparacion").addEventListener("click", () => dialogo.close());
    dialogo.addEventListener("close", () => { solicitud++; });
    formulario.addEventListener("submit", async event => {
        event.preventDefault();
        const base = formulario.elements.base.value;
        const destino = formulario.elements.destino.value;
        const id = ++solicitud;
        resultado.replaceChildren();
        if (base === destino) {
            estado.textContent = "Elige dos guías distintas.";
            return;
        }
        ejecutar.disabled = true;
        estado.textContent = "Comparando bienes…";
        try {
            const [original, nueva] = await Promise.all([
                obtenerGuiaParaComparar(base), obtenerGuiaParaComparar(destino)
            ]);
            if (id !== solicitud) return;
            estado.textContent = `${original.numero} → ${nueva.numero}`;
            renderizarComparacion(resultado, compararBienes(original.items || [], nueva.items || []), original, nueva);
        } catch (error) {
            if (id === solicitud) estado.textContent = error.message;
        } finally {
            if (id === solicitud) ejecutar.disabled = false;
        }
    });

    document.getElementById("cabecera-total").addEventListener("click", restablecerHistorial);
    document.getElementById("cabecera-ultima").addEventListener("click", () => {
        if (!ultimaGuiaEmitida) return;
        const id = ultimaGuiaEmitida.id;
        verGuiaPorId(Number(id));
    });
    document.getElementById("resumen-importar")?.addEventListener("click", () => document.getElementById("xmlfile").click());
    document.getElementById("resumen-buscar")?.addEventListener("click", () => document.getElementById("btn-toggle-avanzada").click());
    document.getElementById("resumen-exportar")?.addEventListener("click", () => {
        try { exportarPaginaHistorial(); }
        catch (error) {
            console.error("Error al exportar historial:", error);
            mostrarAlerta("No se pudo exportar el historial.", "error");
        }
    });
    document.getElementById("panel-historial").addEventListener("keydown", event => {
        if (event.target.matches("[data-guia-id], [data-ver-guia]") && ["Enter", " "].includes(event.key)) {
            event.preventDefault();
            event.target.click();
        }
    });
});
