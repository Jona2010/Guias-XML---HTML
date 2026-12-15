const test = require("node:test");
const assert = require("node:assert/strict");
const validar = require("../public/validar-guia");
const guardar = require("../guardar-guia");

const guia = {
    numero: "TEST-1", fecha_emision: "2026-01-01",
    remitente: { ruc: "20123456789", razon_social: "Emisor" },
    destinatario: { nombre: "Destino" },
    items: [{ descripcion: "Bien", cantidad: 1, unidad: "NIU" }]
};

test("El RUC de destino es opcional y debe tener once dígitos", () => {
    assert.equal(validar(guia), null);
    for (const ruc of ["12345678", "2012345678A", 20123456789]) {
        assert.match(validar({ ...guia, destinatario: { nombre: "Destino", ruc } }), /RUC del destinatario/);
    }
});

for (const ruc of ["20987654321", null]) {
    test("Guarda el documento del destinatario por separado: " + ruc, async () => {
        let cabecera;
        const conn = {
            beginTransaction() {}, commit() {}, rollback() {}, release() {},
            async query(sql, valores) {
                if (sql.startsWith("SELECT")) return [[]];
                if (sql.includes("INSERT INTO guias")) {
                    const columnas = sql.match(/guias\s*\(([^)]+)\)/)[1].split(",").map(s => s.trim());
                    assert.equal(columnas.length, valores.length);
                    assert.equal(sql.match(/\?/g).length, valores.length);
                    cabecera = Object.fromEntries(columnas.map((c,i) => [c,valores[i]]));
                }
                return [{ insertId: 1 }];
            }
        };
        const documento = { ...guia, destinatario: { nombre: "Destino", ruc } };
        assert.equal(validar(documento), null);
        assert.equal(await guardar({ getConnection: () => conn }, documento), true);
        assert.equal(cabecera.destinatario_ruc, ruc);
        assert.equal(cabecera.remitente_ruc, guia.remitente.ruc);
    });
}
