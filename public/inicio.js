(() => {
    const pantalla = document.getElementById("inicio-sistema");
    if (!pantalla) return;

    const contenido = document.querySelector("main");
    const reducido = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let cerrando = false;
    const respaldo = setTimeout(cerrar, 4400);

    function cerrar() {
        if (cerrando) return;
        cerrando = true;
        clearTimeout(respaldo);
        document.removeEventListener("keydown", salirConEscape);
        pantalla.classList.add("saliendo");
        if (reducido) retirar();
        else setTimeout(retirar, 280);
    }

    function retirar() {
        pantalla.hidden = true;
        contenido.inert = false;
        pantalla.dispatchEvent(new Event("inicio-completo"));
    }

    function salirConEscape(evento) {
        if (evento.key === "Escape") cerrar();
    }

    document.addEventListener("keydown", salirConEscape);
    pantalla.addEventListener("animationend", evento => {
        if (evento.target.matches(".inicio-ventana")) cerrar();
    });
    contenido.inert = true;
    pantalla.classList.add("reproduciendo");
})();
