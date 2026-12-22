import { getDocument, GlobalWorkerOptions } from "./assets/vendor/pdfjs/pdf.min.mjs";

const recursos = new URL("./assets/vendor/pdfjs/", import.meta.url);
GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", recursos).href;

export async function leerTextoPDF(archivo, signal, conPosiciones = false) {
    const data = new Uint8Array(await archivo.arrayBuffer());
    signal.throwIfAborted();
    const carga = getDocument({
        data,
        stopAtErrors: true,
        disableFontFace: true,
        useWasm: false,
        cMapUrl: new URL("cmaps/", recursos).href,
        cMapPacked: true,
        standardFontDataUrl: new URL("standard_fonts/", recursos).href
    });
    let cierre;
    const cancelar = () => { cierre = carga.destroy().catch(() => {}); };
    signal.addEventListener("abort", cancelar, { once: true });
    try {
        const pdf = await carga.promise;
        const paginas = [];
        for (let numero = 1; numero <= pdf.numPages; numero++) {
            signal.throwIfAborted();
            const pagina = await pdf.getPage(numero);
            const { items } = await pagina.getTextContent();
            const lineas = [];
            let fragmentos = [];

            function cerrarLinea() {
                const texto = fragmentos.join(" ").replace(/\s+/g, " ").trim();
                if (texto) lineas.push(texto);
                fragmentos = [];
            }

            for (const item of items) {
                if ("str" in item && item.str.trim()) fragmentos.push(item.str);
                if (item.hasEOL) cerrarLinea();
            }

            cerrarLinea();
            const datos = { numero, lineas };
            if (conPosiciones) {
                const vista = pagina.getViewport({ scale: 1 });
                datos.textos = items.filter(i => i.str?.trim()).map(i => {
                    const [x, y] = vista.convertToViewportPoint(i.transform[4], i.transform[5]);
                    return { x: x / vista.width, y: y / vista.width, texto: i.str.trim() };
                });
            }
            paginas.push(datos);
            pagina.cleanup();
        }
        return paginas;
    } finally {
        signal.removeEventListener("abort", cancelar);
        await (cierre || carga.destroy());
    }
}

export function diferenciasTextoPDF(original, editado) {
    const clave = texto => texto.normalize("NFC").replace(/\s+/g, " ").trim();
    const lineas = paginas => paginas.flatMap(({ numero, lineas }) =>
        lineas.map(texto => ({ numero, texto }))
    );

    function sobrantes(primero, segundo) {
        const disponibles = new Map();
        for (const { texto } of segundo) {
            const claveLinea = clave(texto);
            disponibles.set(claveLinea, (disponibles.get(claveLinea) || 0) + 1);
        }
        return primero.filter(({ texto }) => {
            const claveLinea = clave(texto);
            const cantidad = disponibles.get(claveLinea) || 0;
            if (cantidad === 0) return true;
            disponibles.set(claveLinea, cantidad - 1);
            return false;
        });
    }

    const antes = lineas(original);
    const despues = lineas(editado);
    return { retiradas: sobrantes(antes, despues), añadidas: sobrantes(despues, antes) };
}
