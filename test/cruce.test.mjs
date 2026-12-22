import test from "node:test";
import assert from "node:assert/strict";
import { comparar, relacionar } from "../public/cruce-guia.mjs";

const bien = (linea, descripcion, cantidad="1") => ({ linea, descripcion, cantidad, unidad:"NIU" });

test("Cruce por descripción sin depender del orden y con decimales equivalentes", () => {
    const xml = [bien(1,"Martillo"), bien(2,"Cable", "2")];
    const grupos = relacionar(xml,[bien(1,"CABLE"),bien(2,"MARTILLO","1.00")]);
    assert.equal(grupos[0].estado, "Revisar cantidad");
    assert.equal(grupos[1].estado, "Coincidente");
});

test("La agrupación mantiene visibles medidas y series trasladadas", () => {
    const xml = [bien(1,"Soldadora MIG 160I SERIE AX789"),bien(2,"Cable tierra 1.5 metros"),bien(3,"Antorcha HT150")];
    const pdf = [bien(1,"Soldadora MIG 160I"),bien(2,"Cable tierra y antorcha HT150 N/S AX789")];
    const [maquina,grupo] = relacionar(xml,pdf);
    assert.match(maquina.notas[0], /fila PDF 2/);
    assert.equal(grupo.estado,"Posible agrupación");
    assert.match(grupo.notas.join(" "), /1.5 METROS/);
});

test("Las relaciones ambiguas no se aprueban automáticamente", () => {
    const grupos = relacionar([bien(1,"Taladro")],[bien(1,"Taladro 110V"),bien(2,"Taladro 220V")]);
    assert.equal(grupos.at(-1).estado,"Revisión manual");
});

test("El PDF escaneado no produce una coincidencia vacía", () => {
    assert.throws(() => comparar({},[{textos:[]}]), /sin texto seleccionable/);
});
